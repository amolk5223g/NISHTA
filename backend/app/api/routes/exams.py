import random
import secrets
from datetime import datetime, timezone
from typing import List, Dict, Any, Optional
from fastapi import APIRouter, Depends, HTTPException, status, Request, Body, Response
from sqlalchemy.orm import Session
from backend.app.core.database import get_db
from backend.app.core.dependencies import get_current_user, require_teacher
from backend.app.models import (
    User, Classroom, ClassroomEnrollment, ExamSession, DeviceSession, Device,
    ExamQuestion, ExamSubmission, StudentAnswer, StudentQuestionAssignment,
    ActivityEvent, Notification, QuestionBank, QuestionBankItem,
    ExamQuestionSnapshot, ExamMediaSession
)
from backend.app.schemas import (
    ExamCreate, ExamUpdate, ExamResponse, ExamJoinRequest, ExamActionResponse,
    ExamGrantTimeRequest, ExamGrantTimeResponse,
    ExamQuestionCreate, ExamQuestionUpdate, ExamQuestionResponse,
    SaveAnswerRequest, StudentAnswerResponse, ExamSubmitRequest,
    ExamSubmissionResponse, EventEnvelope,
    ExamImportQuestionsFromBankRequest, ExamQuestionSnapshotResponse,
    SubmissionReviewResponse, SubmissionQuestionReview,
    GradeAnswerRequest, PublishResultsRequest,
    EvaluateCodeRequest, EvaluateCodeResponse,
    StudentQuestionAssignmentResponse
)
from backend.app.services.audit_service import log_action
from backend.app.services.code_executor import execute_code
from backend.app.services.event_service import ingest_event_envelope
from backend.app.services.pdf_service import generate_exam_result_pdf
from backend.app.websocket.manager import ws_manager

router = APIRouter(prefix="/exams", tags=["Exam Mode"])

CANONICAL_EXAM_QUESTIONS_TEMPLATE: Dict[str, Any] = {
    "schemaVersion": "1.0",
    "questions": [
        {
            "question_text": "Which OSI layer guarantees reliable end-to-end packet delivery?",
            "question_type": "mcq",
            "options": ["Physical", "Data Link", "Transport", "Session"],
            "correct_option_index": 2,
            "marks": 2,
            "explanation": "The Transport layer (Layer 4) provides reliable transmission using TCP."
        },
        {
            "question_text": "Which of the following are transport-layer protocols? (Select all that apply)",
            "question_type": "multiple_select",
            "options": ["TCP", "IP", "UDP", "ICMP"],
            "correct_answers": [0, 2],
            "marks": 3,
            "explanation": "TCP and UDP operate at the Transport layer."
        },
        {
            "question_text": "UDP establishes a 3-way handshake before sending datagrams.",
            "question_type": "true_false",
            "options": ["True", "False"],
            "correct_option_index": 1,
            "marks": 1,
            "explanation": "UDP is connectionless and does not perform a handshake."
        },
        {
            "question_text": "What does DNS stand for?",
            "question_type": "short_answer",
            "options": [],
            "correct_answers": ["Domain Name System"],
            "marks": 2,
            "explanation": "DNS translates domain names to IP addresses."
        }
    ]
}


CANONICAL_LAB_EXAM_QUESTIONS_TEMPLATE: Dict[str, Any] = {
    "schemaVersion": "1.0",
    "examType": "lab",
    "questions": [
        {
            "question_text": "Sum of Two Integers: Read two space-separated integers a and b from STDIN and print a + b.",
            "question_type": "coding",
            "marks": 10,
            "constraints": "Input: Two space-separated integers a, b (-10^9 <= a, b <= 10^9).\nOutput: Single integer a + b.",
            "sample_input": "12 30",
            "sample_output": "42",
            "allowed_languages": ["python", "c", "cpp", "java"],
            "starter_code": {
                "python": "a, b = map(int, input().split())\nprint(a + b)\n",
                "c": "#include <stdio.h>\nint main(void) {\n    long long a, b;\n    if (scanf(\"%lld %lld\", &a, &b) == 2) printf(\"%lld\\n\", a + b);\n    return 0;\n}\n",
                "cpp": "#include <iostream>\nusing namespace std;\nint main() {\n    long long a, b;\n    if (cin >> a >> b) cout << (a + b) << endl;\n    return 0;\n}\n",
                "java": "import java.util.*;\npublic class Main {\n    public static void main(String[] args) {\n        Scanner sc = new Scanner(System.in);\n        if (sc.hasNextLong()) System.out.println(sc.nextLong() + sc.nextLong());\n    }\n}\n"
            },
            "test_cases": [
                {"input": "12 30", "expected_output": "42", "is_hidden": False, "marks": 3},
                {"input": "-5 8", "expected_output": "3", "is_hidden": False, "marks": 3},
                {"input": "100000 250000", "expected_output": "350000", "is_hidden": True, "marks": 4}
            ],
            "explanation": "Read two integers from STDIN and print their arithmetic sum."
        },
        {
            "question_text": "Factorial Calculator: Read a non-negative integer N (0 <= N <= 12) and print N!.",
            "question_type": "coding",
            "marks": 10,
            "constraints": "Input: Integer N (0 <= N <= 12).\nOutput: Factorial of N (0! = 1).",
            "sample_input": "5",
            "sample_output": "120",
            "allowed_languages": ["python", "c", "cpp", "java"],
            "starter_code": {
                "python": "n = int(input().strip())\nans = 1\nfor i in range(2, n + 1):\n    ans *= i\nprint(ans)\n"
            },
            "test_cases": [
                {"input": "5", "expected_output": "120", "is_hidden": False, "marks": 3},
                {"input": "0", "expected_output": "1", "is_hidden": False, "marks": 3},
                {"input": "10", "expected_output": "3628800", "is_hidden": True, "marks": 4}
            ],
            "explanation": "Compute the product from 1 to N iteratively."
        }
    ]
}


def generate_exam_code() -> str:
    return secrets.token_hex(3).upper()


def get_or_create_student_question_assignments(
    db: Session,
    exam: ExamSession,
    student_id: str
) -> List[ExamQuestion]:
    """
    Returns the persistent randomly assigned questions for a student in this exam.
    The count is governed by exam.policy_config['questions_per_student'] (default 1).
    """
    q_pool = db.query(ExamQuestion).filter(
        ExamQuestion.exam_id == exam.id
    ).order_by(ExamQuestion.order_num).all()
    if not q_pool:
        return []

    policy = exam.policy_config or {}
    try:
        k = int(policy.get("questions_per_student", 1))
    except (ValueError, TypeError):
        k = 1
    k = max(1, min(k, len(q_pool)))

    existing_student_assignments = db.query(StudentQuestionAssignment).filter(
        StudentQuestionAssignment.exam_id == exam.id,
        StudentQuestionAssignment.student_id == student_id
    ).all()
    q_pool_by_id = {q.id: q for q in q_pool}
    valid_assigned = [
        q_pool_by_id[a.question_id]
        for a in existing_student_assignments
        if a.question_id in q_pool_by_id
    ]

    if len(valid_assigned) >= k:
        valid_assigned.sort(key=lambda q: q.order_num)
        return valid_assigned[:k]

    needed = k - len(valid_assigned)
    already_assigned_ids = {q.id for q in valid_assigned}
    available_pool = [q for q in q_pool if q.id not in already_assigned_ids]

    all_assignments = db.query(StudentQuestionAssignment).filter(
        StudentQuestionAssignment.exam_id == exam.id
    ).all()
    counts = {q.id: 0 for q in q_pool}
    for a in all_assignments:
        if a.question_id in counts:
            counts[a.question_id] += 1

    available_pool.sort(key=lambda q: (counts.get(q.id, 0), random.random()))
    newly_chosen = available_pool[:needed]
    now = datetime.now(timezone.utc)
    for q in newly_chosen:
        db.add(StudentQuestionAssignment(
            exam_id=exam.id,
            student_id=student_id,
            question_id=q.id,
            assigned_at=now
        ))
        valid_assigned.append(q)

    db.commit()
    valid_assigned.sort(key=lambda q: q.order_num)
    return valid_assigned[:k]


@router.get("/questions/template")
def get_exam_questions_template(
    exam_type: Optional[str] = None,
    current_user: User = Depends(require_teacher)
):
    """Returns canonical JSON question dataset template (theory or lab coding format)."""
    if exam_type and exam_type.strip().lower() == "lab":
        return CANONICAL_LAB_EXAM_QUESTIONS_TEMPLATE
    return CANONICAL_EXAM_QUESTIONS_TEMPLATE


@router.post("", response_model=ExamResponse, status_code=status.HTTP_201_CREATED)
def create_exam(
    req: ExamCreate,
    request: Request,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db)
):
    classroom = db.query(Classroom).filter(Classroom.id == req.classroom_id).first()
    if not classroom:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Classroom not found")

    if classroom.teacher_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied: Not your classroom")

    exam_code = req.exam_code.strip().upper() if req.exam_code else generate_exam_code()
    while db.query(ExamSession).filter(ExamSession.exam_code == exam_code).first():
        exam_code = generate_exam_code()

    scheduled_start = req.scheduled_start or datetime.now(timezone.utc)

    exam = ExamSession(
        classroom_id=classroom.id,
        teacher_id=current_user.id,
        title=req.title.strip(),
        description=req.description.strip() if req.description else None,
        exam_code=exam_code,
        duration_minutes=req.duration_minutes,
        scheduled_start=scheduled_start,
        status="draft",
        exam_type=req.exam_type or "normal",
        policy_config=req.policy_config or {}
    )
    db.add(exam)
    db.commit()
    db.refresh(exam)

    client_ip = request.client.host if request.client else None
    log_action(
        db,
        action="EXAM_CREATED",
        actor_user_id=current_user.id,
        target_resource=exam.id,
        ip_address=client_ip,
        details={"title": exam.title, "exam_code": exam.exam_code, "exam_type": exam.exam_type}
    )

    return exam


@router.get("", response_model=List[ExamResponse])
def list_exams(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    if current_user.role == "teacher":
        return db.query(ExamSession).filter(ExamSession.teacher_id == current_user.id).all()
    enrollments = db.query(ClassroomEnrollment).filter(ClassroomEnrollment.student_id == current_user.id).all()
    classroom_ids = [e.classroom_id for e in enrollments]
    return db.query(ExamSession).filter(
        ExamSession.classroom_id.in_(classroom_ids),
        ExamSession.status.in_(["scheduled", "active", "paused", "ended"])
    ).all()


@router.get("/{exam_id}", response_model=ExamResponse)
def get_exam(
    exam_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    exam = db.query(ExamSession).filter(ExamSession.id == exam_id).first()
    if not exam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found")

    if current_user.role == "teacher":
        if exam.teacher_id != current_user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")
    else:
        enrollment = db.query(ClassroomEnrollment).filter(
            ClassroomEnrollment.classroom_id == exam.classroom_id,
            ClassroomEnrollment.student_id == current_user.id
        ).first()
        if not enrollment:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not enrolled in this examination classroom")

    return exam


@router.patch("/{exam_id}", response_model=ExamResponse)
def update_exam(
    exam_id: str,
    req: ExamUpdate,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db)
):
    exam = db.query(ExamSession).filter(ExamSession.id == exam_id).first()
    if not exam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found")
    if exam.teacher_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    if req.title is not None:
        exam.title = req.title.strip()
    if req.description is not None:
        exam.description = req.description.strip() if req.description else None
    if req.duration_minutes is not None:
        exam.duration_minutes = req.duration_minutes
    if req.scheduled_start is not None:
        exam.scheduled_start = req.scheduled_start
    if req.exam_type is not None:
        exam.exam_type = req.exam_type
    if req.policy_config is not None:
        exam.policy_config = req.policy_config
    if req.passing_percentage is not None:
        exam.passing_percentage = req.passing_percentage
    if req.is_results_published is not None:
        exam.is_results_published = req.is_results_published

    db.commit()
    db.refresh(exam)
    return exam


@router.post("/{exam_id}/join", response_model=ExamResponse)
def join_exam(
    exam_id: str,
    req: ExamJoinRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    if current_user.role != "student":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Only students can join exams")

    exam = db.query(ExamSession).filter(ExamSession.id == exam_id).first()
    if not exam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found")

    if exam.exam_code != req.exam_code.strip().upper():
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid exam entry code")

    if exam.status not in ["scheduled", "active", "draft"]:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Cannot join exam in state {exam.status}")

    enrollment = db.query(ClassroomEnrollment).filter(
        ClassroomEnrollment.classroom_id == exam.classroom_id,
        ClassroomEnrollment.student_id == current_user.id
    ).first()
    if not enrollment:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Student is not enrolled in this classroom cohort")

    if req.device_id:
        device = db.query(Device).filter(Device.id == req.device_id).first()
        if device:
            dev_session = DeviceSession(
                device_id=device.id,
                student_id=current_user.id,
                session_id=exam.id,
                mode="exam",
                is_active=True
            )
            db.add(dev_session)
            db.commit()

    client_ip = request.client.host if request.client else None
    log_action(
        db,
        action="STUDENT_JOINED_EXAM",
        actor_user_id=current_user.id,
        target_resource=exam.id,
        ip_address=client_ip
    )

    return exam


@router.post("/{exam_id}/start", response_model=ExamActionResponse)
async def start_exam(
    exam_id: str,
    request: Request,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db)
):
    exam = db.query(ExamSession).filter(ExamSession.id == exam_id).first()
    if not exam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found")
    if exam.teacher_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    if exam.status not in ["draft", "scheduled"]:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Cannot start exam from status '{exam.status}'")

    now = datetime.now(timezone.utc)
    exam.status = "active"
    exam.actual_start = now

    existing_snap = db.query(ExamQuestionSnapshot).filter(ExamQuestionSnapshot.exam_id == exam.id).first()
    if not existing_snap:
        q_list = db.query(ExamQuestion).filter(ExamQuestion.exam_id == exam.id).order_by(ExamQuestion.order_num).all()
        snap_items = [
            {
                "id": str(q.id),
                "question_type": q.question_type or "mcq",
                "question_text": q.question_text,
                "options": q.options or [],
                "correct_option_index": q.correct_option_index,
                "correct_answers": q.correct_answers or [],
                "marks": q.marks,
                "order_num": q.order_num
            }
            for q in q_list
        ]
        db.add(ExamQuestionSnapshot(
            exam_id=exam.id,
            snapshot_data=snap_items,
            total_questions=len(snap_items),
            total_marks=sum(it["marks"] for it in snap_items),
            created_at=now
        ))

    media_session = db.query(ExamMediaSession).filter(ExamMediaSession.exam_id == exam.id).first()
    if not media_session:
        db.add(ExamMediaSession(
            exam_id=exam.id,
            room_name=f"satark-exam-{exam.id}",
            status="active",
            created_at=now
        ))
    else:
        media_session.status = "active"
        media_session.closed_at = None

    db.commit()

    client_ip = request.client.host if request.client else None
    log_action(db, action="EXAM_STARTED", actor_user_id=current_user.id, target_resource=exam.id, ip_address=client_ip)

    await ws_manager.broadcast_to_teachers({"type": "exam_state_changed", "exam_id": exam.id, "status": "active"})
    await ws_manager.broadcast_to_students({"type": "exam_state_changed", "exam_id": exam.id, "status": "active"})
    return ExamActionResponse(id=exam.id, status=exam.status, message="Exam session started successfully")


@router.post("/{exam_id}/pause", response_model=ExamActionResponse)
async def pause_exam(
    exam_id: str,
    request: Request,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db)
):
    exam = db.query(ExamSession).filter(ExamSession.id == exam_id).first()
    if not exam or exam.teacher_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    if exam.status != "active":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Only active exams can be paused")

    exam.status = "paused"
    db.commit()

    client_ip = request.client.host if request.client else None
    log_action(db, action="EXAM_PAUSED", actor_user_id=current_user.id, target_resource=exam.id, ip_address=client_ip)

    await ws_manager.broadcast_to_teachers({"type": "exam_state_changed", "exam_id": exam.id, "status": "paused"})
    await ws_manager.broadcast_to_students({"type": "exam_state_changed", "exam_id": exam.id, "status": "paused"})
    return ExamActionResponse(id=exam.id, status=exam.status, message="Exam session paused")


@router.post("/{exam_id}/resume", response_model=ExamActionResponse)
async def resume_exam(
    exam_id: str,
    request: Request,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db)
):
    exam = db.query(ExamSession).filter(ExamSession.id == exam_id).first()
    if not exam or exam.teacher_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    if exam.status != "paused":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Only paused exams can be resumed")

    exam.status = "active"
    db.commit()

    client_ip = request.client.host if request.client else None
    log_action(db, action="EXAM_RESUMED", actor_user_id=current_user.id, target_resource=exam.id, ip_address=client_ip)

    await ws_manager.broadcast_to_teachers({"type": "exam_state_changed", "exam_id": exam.id, "status": "active"})
    await ws_manager.broadcast_to_students({"type": "exam_state_changed", "exam_id": exam.id, "status": "active"})
    return ExamActionResponse(id=exam.id, status=exam.status, message="Exam session resumed")


@router.post("/{exam_id}/end", response_model=ExamActionResponse)
async def end_exam(
    exam_id: str,
    request: Request,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db)
):
    exam = db.query(ExamSession).filter(ExamSession.id == exam_id).first()
    if not exam or exam.teacher_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    if exam.status == "ended":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Exam already ended")

    now = datetime.now(timezone.utc)
    exam.status = "ended"
    exam.actual_end = now

    media_session = db.query(ExamMediaSession).filter(ExamMediaSession.exam_id == exam.id).first()
    if media_session:
        media_session.status = "ended"
        media_session.closed_at = now

    db.commit()

    client_ip = request.client.host if request.client else None
    log_action(db, action="EXAM_ENDED", actor_user_id=current_user.id, target_resource=exam.id, ip_address=client_ip)

    await ws_manager.broadcast_to_teachers({"type": "exam_state_changed", "exam_id": exam.id, "status": "ended"})
    await ws_manager.broadcast_to_students({"type": "exam_state_changed", "exam_id": exam.id, "status": "ended"})
    return ExamActionResponse(id=exam.id, status=exam.status, message="Exam session finalized and sealed")


@router.post("/{exam_id}/grant-time", response_model=ExamGrantTimeResponse)
async def grant_exam_time(
    exam_id: str,
    req: ExamGrantTimeRequest,
    request: Request,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db)
):
    exam = db.query(ExamSession).filter(ExamSession.id == exam_id).first()
    if not exam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found")
    if exam.teacher_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    if exam.status not in ["active", "paused"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot grant additional time when exam is in '{exam.status}' state"
        )

    exam.duration_minutes += req.additional_minutes
    db.commit()

    client_ip = request.client.host if request.client else None
    log_action(
        db,
        action="EXAM_TIME_EXTENDED",
        actor_user_id=current_user.id,
        target_resource=exam.id,
        ip_address=client_ip,
        details={"additional_minutes": req.additional_minutes, "new_duration_minutes": exam.duration_minutes}
    )

    await ws_manager.broadcast_to_teachers({
        "type": "exam_time_granted",
        "exam_id": exam.id,
        "additional_minutes": req.additional_minutes,
        "duration_minutes": exam.duration_minutes
    })
    await ws_manager.broadcast_to_students({
        "type": "exam_time_granted",
        "exam_id": exam.id,
        "additional_minutes": req.additional_minutes,
        "duration_minutes": exam.duration_minutes
    })

    return ExamGrantTimeResponse(
        exam_id=exam.id,
        duration_minutes=exam.duration_minutes,
        additional_minutes=req.additional_minutes,
        message=f"Successfully granted {req.additional_minutes} additional minutes to the examination"
    )


# ==========================================
# Question Management, Bank Import & Snapshot
# ==========================================
@router.post("/{exam_id}/questions", response_model=ExamQuestionResponse, status_code=status.HTTP_201_CREATED)
def create_exam_question(
    exam_id: str,
    req: ExamQuestionCreate,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db)
):
    exam = db.query(ExamSession).filter(ExamSession.id == exam_id).first()
    if not exam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found")
    if exam.teacher_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied: Not your exam")

    if exam.status not in ["draft", "scheduled"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot add questions when exam is in '{exam.status}' state. Only draft or scheduled exams can be edited."
        )

    q_type = req.question_type or "mcq"
    options = req.options or []
    correct_idx = req.correct_option_index
    correct_answers = req.correct_answers or []

    if q_type == "mcq":
        if len(options) < 2:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="MCQ questions must have at least 2 options")
        if correct_idx is None or correct_idx < 0 or correct_idx >= len(options):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="correct_option_index must be a valid option index")
    elif q_type == "true_false":
        if not options or len(options) != 2:
            options = ["True", "False"]
        if correct_idx is None and correct_answers:
            first_ans = str(correct_answers[0]).strip().lower()
            correct_idx = 0 if first_ans in ("true", "0", "yes") else 1 if first_ans in ("false", "1", "no") else None
        if correct_idx is None or correct_idx not in (0, 1):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="True/False correct_option_index must be 0 (True) or 1 (False)")
    elif q_type == "multiple_select":
        if len(options) < 2:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Multiple-select questions must have at least 2 options")
        if not correct_answers:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Multiple-select questions require at least one correct answer in correct_answers")
        valid_indices = []
        for a in correct_answers:
            try:
                idx = int(a)
                if 0 <= idx < len(options):
                    valid_indices.append(idx)
            except (ValueError, TypeError):
                pass
        if not valid_indices:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="correct_answers must contain valid option indices")
        correct_answers = sorted(list(set(valid_indices)))
    elif q_type == "short_answer":
        if not correct_answers and options:
            correct_answers = [options[0]]
        if not correct_answers:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Short-answer questions require an acceptable answer string")
    elif q_type == "coding":
        if not options and req.allowed_languages:
            options = req.allowed_languages

    max_order = db.query(ExamQuestion.order_num).filter(ExamQuestion.exam_id == exam_id).order_by(ExamQuestion.order_num.desc()).first()
    order_num = (max_order[0] + 1) if max_order else 1
    if req.order_num is not None:
        order_num = req.order_num

    question = ExamQuestion(
        exam_id=exam.id,
        question_text=req.question_text.strip(),
        question_type=q_type,
        options=options,
        correct_option_index=correct_idx,
        correct_answers=correct_answers,
        marks=req.marks,
        order_num=order_num,
        explanation=req.explanation.strip() if req.explanation else None,
        test_cases=req.test_cases or [],
        constraints=req.constraints,
        sample_input=req.sample_input,
        sample_output=req.sample_output,
        allowed_languages=req.allowed_languages or ["c", "cpp", "java", "python"],
        starter_code=req.starter_code or {}
    )
    db.add(question)
    db.commit()
    db.refresh(question)
    return question


@router.get("/{exam_id}/questions", response_model=List[ExamQuestionResponse])
def get_exam_questions(
    exam_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    exam = db.query(ExamSession).filter(ExamSession.id == exam_id).first()
    if not exam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found")

    if current_user.role == "teacher":
        if exam.teacher_id != current_user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")
        return db.query(ExamQuestion).filter(ExamQuestion.exam_id == exam_id).order_by(ExamQuestion.order_num).all()

    enrollment = db.query(ClassroomEnrollment).filter(
        ClassroomEnrollment.classroom_id == exam.classroom_id,
        ClassroomEnrollment.student_id == current_user.id
    ).first()
    if not enrollment:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not enrolled in this examination classroom")

    policy = exam.policy_config or {}
    is_random_assignment = bool(policy.get("random_question_assignment", False))

    if is_random_assignment:
        questions = get_or_create_student_question_assignments(db, exam, current_user.id)
    else:
        questions = db.query(ExamQuestion).filter(ExamQuestion.exam_id == exam_id).order_by(ExamQuestion.order_num).all()

    sanitized = []
    show_answers = (exam.status == "ended")
    for q in questions:
        sanitized_tc = []
        for i, tc in enumerate(q.test_cases or [], start=1):
            is_hid = bool(tc.get("is_hidden", False))
            if is_hid and not show_answers:
                sanitized_tc.append({
                    "index": i,
                    "is_hidden": True,
                    "marks": tc.get("marks", 1)
                })
            else:
                sanitized_tc.append({
                    "index": i,
                    "is_hidden": is_hid,
                    "input": tc.get("input", ""),
                    "expected_output": tc.get("expected_output", ""),
                    "marks": tc.get("marks", 1)
                })

        sanitized.append(ExamQuestionResponse(
            id=q.id,
            exam_id=q.exam_id,
            question_text=q.question_text,
            question_type=q.question_type or "mcq",
            options=q.options or [],
            marks=q.marks,
            order_num=q.order_num,
            explanation=q.explanation if show_answers else None,
            correct_option_index=q.correct_option_index if show_answers else None,
            correct_answers=q.correct_answers if show_answers else None,
            test_cases=sanitized_tc,
            constraints=q.constraints,
            sample_input=q.sample_input,
            sample_output=q.sample_output,
            allowed_languages=q.allowed_languages or ["c", "cpp", "java", "python"],
            starter_code=q.starter_code or {},
            created_at=q.created_at
        ))
    return sanitized


@router.get("/{exam_id}/question-assignments", response_model=List[StudentQuestionAssignmentResponse])
def get_exam_question_assignments(
    exam_id: str,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db)
):
    """Returns list of question assignments for each student in the exam."""
    exam = db.query(ExamSession).filter(ExamSession.id == exam_id).first()
    if not exam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found")
    if exam.teacher_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    assignments = db.query(StudentQuestionAssignment).filter(
        StudentQuestionAssignment.exam_id == exam_id
    ).all()

    results = []
    for a in assignments:
        student = db.query(User).filter(User.id == a.student_id).first()
        question = db.query(ExamQuestion).filter(ExamQuestion.id == a.question_id).first()
        if student and question:
            results.append(StudentQuestionAssignmentResponse(
                id=a.id,
                exam_id=a.exam_id,
                student_id=a.student_id,
                student_name=student.full_name,
                student_email=student.email,
                question_id=a.question_id,
                question_text=question.question_text,
                question_type=question.question_type or "mcq",
                marks=question.marks,
                assigned_at=a.assigned_at
            ))
    return results


@router.post("/{exam_id}/randomize-assignments")
def randomize_exam_question_assignments(
    exam_id: str,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db)
):
    """
    Randomly assigns K questions to each enrolled student in the classroom
    with balanced distribution across the question pool.
    """
    exam = db.query(ExamSession).filter(ExamSession.id == exam_id).first()
    if not exam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found")
    if exam.teacher_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    q_pool = db.query(ExamQuestion).filter(ExamQuestion.exam_id == exam_id).all()
    if not q_pool:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No questions uploaded for this exam yet")

    enrollments = db.query(ClassroomEnrollment).filter(
        ClassroomEnrollment.classroom_id == exam.classroom_id
    ).all()
    if not enrollments:
        return {"message": "No students currently enrolled in this classroom", "count": 0}

    existing_answers = db.query(StudentAnswer).filter(StudentAnswer.exam_id == exam_id).count()
    if existing_answers > 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot re-randomize assignments: Students have already submitted answers")

    db.query(StudentQuestionAssignment).filter(StudentQuestionAssignment.exam_id == exam_id).delete()
    db.commit()

    policy = exam.policy_config or {}
    try:
        k = int(policy.get("questions_per_student", 1))
    except (ValueError, TypeError):
        k = 1
    k = max(1, min(k, len(q_pool)))

    shuffled_students = [e.student_id for e in enrollments]
    random.shuffle(shuffled_students)

    counts = {q.id: 0 for q in q_pool}
    assignments_created = []
    now = datetime.now(timezone.utc)

    for stu_id in shuffled_students:
        sorted_pool = sorted(q_pool, key=lambda q: (counts[q.id], random.random()))
        chosen_qs = sorted_pool[:k]
        for chosen_q in chosen_qs:
            counts[chosen_q.id] += 1
            assignment = StudentQuestionAssignment(
                exam_id=exam_id,
                student_id=stu_id,
                question_id=chosen_q.id,
                assigned_at=now
            )
            db.add(assignment)
            assignments_created.append(assignment)

    db.commit()

    return {
        "message": f"Successfully assigned {k} questions randomly to each of the {len(shuffled_students)} students ({len(assignments_created)} total assignments)",
        "count": len(assignments_created)
    }


@router.put("/{exam_id}/questions/{question_id}", response_model=ExamQuestionResponse)
def update_exam_question(
    exam_id: str,
    question_id: str,
    req: ExamQuestionUpdate,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db)
):
    exam = db.query(ExamSession).filter(ExamSession.id == exam_id).first()
    if not exam or exam.teacher_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    if exam.status not in ["draft", "scheduled"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot modify questions when exam is in '{exam.status}' state."
        )

    question = db.query(ExamQuestion).filter(
        ExamQuestion.id == question_id,
        ExamQuestion.exam_id == exam_id
    ).first()
    if not question:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Question not found")

    if req.question_text is not None:
        question.question_text = req.question_text.strip()
    if req.question_type is not None:
        question.question_type = req.question_type
    if req.options is not None:
        question.options = req.options
    if req.correct_option_index is not None:
        question.correct_option_index = req.correct_option_index
    if req.correct_answers is not None:
        question.correct_answers = req.correct_answers
    if req.marks is not None:
        question.marks = req.marks
    if req.order_num is not None:
        question.order_num = req.order_num
    if req.explanation is not None:
        question.explanation = req.explanation
    if req.test_cases is not None:
        question.test_cases = req.test_cases
    if req.constraints is not None:
        question.constraints = req.constraints
    if req.sample_input is not None:
        question.sample_input = req.sample_input
    if req.sample_output is not None:
        question.sample_output = req.sample_output
    if req.allowed_languages is not None:
        question.allowed_languages = req.allowed_languages
    if req.starter_code is not None:
        question.starter_code = req.starter_code

    db.commit()
    db.refresh(question)
    return question


@router.delete("/{exam_id}/questions/{question_id}")
def delete_exam_question(
    exam_id: str,
    question_id: str,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db)
):
    exam = db.query(ExamSession).filter(ExamSession.id == exam_id).first()
    if not exam or exam.teacher_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    if exam.status not in ["draft", "scheduled"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot delete questions when exam is in '{exam.status}' state."
        )

    question = db.query(ExamQuestion).filter(
        ExamQuestion.id == question_id,
        ExamQuestion.exam_id == exam_id
    ).first()
    if not question:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Question not found")

    db.delete(question)
    db.commit()
    return {"message": "Question deleted successfully"}


@router.post("/{exam_id}/questions/import-json")
def import_questions_json(
    exam_id: str,
    payload: Any = Body(...),
    preview: Optional[bool] = False,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db)
):
    """
    Validates and optionally imports a JSON question dataset into an exam.
    Supports preview/dry_run mode before actual persistence.
    """
    exam = db.query(ExamSession).filter(ExamSession.id == exam_id).first()
    if not exam or exam.teacher_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    if not preview and exam.status not in ["draft", "scheduled"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot import questions when exam is in '{exam.status}' state."
        )

    if isinstance(payload, list):
        questions_raw = payload
    elif isinstance(payload, dict):
        questions_raw = payload.get("questions")
        if questions_raw is None and "question_text" in payload:
            questions_raw = [payload]
    else:
        questions_raw = None

    if not isinstance(questions_raw, list):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="'questions' must be an array of questions.")
    if len(questions_raw) == 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="'questions' array cannot be empty.")

    errors = []
    valid_questions = []

    for idx, q in enumerate(questions_raw):
        prefix = f"Question #{idx + 1}"
        if not isinstance(q, dict):
            errors.append({"index": idx, "message": f"{prefix}: Question must be an object."})
            continue

        q_text = str(q.get("question_text") or q.get("question") or q.get("title") or "").strip()
        q_type = str(q.get("question_type") or q.get("type") or "mcq").strip().lower()
        options = q.get("options") if isinstance(q.get("options"), list) else []
        options = [str(o) for o in options]
        correct_idx = q.get("correct_option_index", q.get("correctOptionIndex"))
        correct_answers = q.get("correct_answers") if isinstance(q.get("correct_answers"), list) else []
        marks = int(q.get("marks") or 1)
        explanation = q.get("explanation")

        raw_tcs = q.get("test_cases") if q.get("test_cases") is not None else q.get("testCases")
        normalized_tcs = []
        raw_langs = q.get("allowed_languages") if q.get("allowed_languages") is not None else q.get("allowedLanguages")
        allowed_langs = [str(l).strip().lower() for l in raw_langs] if isinstance(raw_langs, list) and raw_langs else ["c", "cpp", "java", "python"]
        raw_starter = q.get("starter_code") if q.get("starter_code") is not None else q.get("starterCode")
        starter_code = raw_starter if isinstance(raw_starter, dict) else {}
        sample_in = q.get("sample_input") if q.get("sample_input") is not None else q.get("sampleInput")
        sample_out = q.get("sample_output") if q.get("sample_output") is not None else q.get("sampleOutput")

        q_errs = []
        if not q_text or len(q_text) < 2:
            q_errs.append("question_text is required.")

        if q_type == "mcq":
            if len(options) < 2:
                q_errs.append("MCQ requires at least 2 options.")
            if correct_idx is None or not isinstance(correct_idx, int) or correct_idx < 0 or correct_idx >= len(options):
                q_errs.append("Invalid correct_option_index.")
        elif q_type == "true_false":
            if not options or len(options) != 2:
                options = ["True", "False"]
            if correct_idx is None and correct_answers:
                first_ans = str(correct_answers[0]).strip().lower()
                correct_idx = 0 if first_ans in ("true", "0", "yes") else 1 if first_ans in ("false", "1", "no") else None
            if correct_idx not in (0, 1):
                q_errs.append("True/False requires correct_option_index 0/1 or correct_answers ['True'/'False'].")
        elif q_type == "multiple_select":
            if len(options) < 2:
                q_errs.append("Multiple-select requires at least 2 options.")
            if not correct_answers:
                q_errs.append("Multiple-select requires correct_answers indices.")
        elif q_type == "short_answer":
            if not correct_answers and options:
                correct_answers = [options[0]]
            if not correct_answers:
                q_errs.append("Short-answer requires at least one entry in correct_answers.")
        elif q_type == "coding":
            if raw_tcs is not None:
                if not isinstance(raw_tcs, list):
                    q_errs.append("test_cases must be an array.")
                else:
                    for tc_i, tc in enumerate(raw_tcs):
                        if not isinstance(tc, dict):
                            q_errs.append(f"Test case #{tc_i + 1} must be an object.")
                            continue
                        exp_out = tc.get("expected_output", tc.get("expectedOutput"))
                        if exp_out is None:
                            q_errs.append(f"Test case #{tc_i + 1} requires expected_output.")
                            continue
                        normalized_tcs.append({
                            "input": str(tc.get("input", "")),
                            "expected_output": str(exp_out),
                            "is_hidden": bool(tc.get("is_hidden", tc.get("isHidden", False))),
                            "marks": int(tc.get("marks") or 1),
                        })
        else:
            q_errs.append(f"Unsupported question_type '{q_type}'.")

        if q_errs:
            errors.append({"index": idx, "message": f"{prefix}: " + "; ".join(q_errs)})
        else:
            valid_questions.append({
                "question_text": q_text,
                "question_type": q_type,
                "options": options,
                "correct_option_index": correct_idx,
                "correct_answers": correct_answers,
                "marks": marks,
                "explanation": str(explanation).strip() if explanation else None,
                "test_cases": normalized_tcs,
                "constraints": q.get("constraints"),
                "sample_input": sample_in,
                "sample_output": sample_out,
                "allowed_languages": allowed_langs,
                "starter_code": starter_code
            })

    if preview:
        return {
            "is_preview": True,
            "total_valid": len(valid_questions),
            "total_invalid": len(errors),
            "imported_count": 0,
            "errors": errors,
            "questions": valid_questions
        }

    if errors:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={"message": "Some questions failed validation", "errors": errors}
        )

    max_order_row = db.query(ExamQuestion.order_num).filter(ExamQuestion.exam_id == exam_id).order_by(ExamQuestion.order_num.desc()).first()
    next_order = (max_order_row[0] + 1) if max_order_row else 1

    created = []
    for item in valid_questions:
        q_obj = ExamQuestion(
            exam_id=exam_id,
            question_text=item["question_text"],
            question_type=item["question_type"],
            options=item["options"],
            correct_option_index=item["correct_option_index"],
            correct_answers=item["correct_answers"],
            marks=item["marks"],
            order_num=next_order,
            explanation=item["explanation"],
            test_cases=item["test_cases"],
            constraints=item["constraints"],
            sample_input=item["sample_input"],
            sample_output=item["sample_output"],
            allowed_languages=item["allowed_languages"],
            starter_code=item["starter_code"]
        )
        next_order += 1
        db.add(q_obj)
        created.append(q_obj)

    db.commit()
    for q_obj in created:
        db.refresh(q_obj)

    return {
        "is_preview": False,
        "total_valid": len(created),
        "total_invalid": 0,
        "imported_count": len(created),
        "errors": [],
        "questions": [ExamQuestionResponse.model_validate(q_obj).model_dump() for q_obj in created]
    }


@router.get("/{exam_id}/questions/export-json")
def export_questions_json(
    exam_id: str,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db)
):
    """Exports all exam questions in standard JSON dataset format."""
    exam = db.query(ExamSession).filter(ExamSession.id == exam_id).first()
    if not exam or exam.teacher_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    questions = db.query(ExamQuestion).filter(ExamQuestion.exam_id == exam_id).order_by(ExamQuestion.order_num).all()
    q_data = []
    for q in questions:
        q_data.append({
            "order_num": q.order_num,
            "question_type": q.question_type or "mcq",
            "question_text": q.question_text,
            "options": q.options or [],
            "correct_option_index": q.correct_option_index,
            "correct_answers": q.correct_answers or [],
            "marks": q.marks,
            "explanation": q.explanation,
            "test_cases": q.test_cases or [],
            "constraints": q.constraints,
            "sample_input": q.sample_input,
            "sample_output": q.sample_output,
            "allowed_languages": q.allowed_languages or ["c", "cpp", "java", "python"],
            "starter_code": q.starter_code or {}
        })

    return {
        "schemaVersion": "1.0",
        "exam_title": exam.title,
        "exam_code": exam.exam_code,
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "total_questions": len(q_data),
        "total_marks": sum(q["marks"] for q in q_data),
        "questions": q_data
    }


@router.post("/{exam_id}/import-from-bank", response_model=List[ExamQuestionResponse])
def import_questions_from_bank(
    exam_id: str,
    req: ExamImportQuestionsFromBankRequest,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db)
):
    """Imports selected items from teacher's Question Banks into the exam."""
    exam = db.query(ExamSession).filter(ExamSession.id == exam_id).first()
    if not exam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found")
    if exam.teacher_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    if exam.status not in ["draft", "scheduled"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot import questions when exam is in '{exam.status}' state."
        )

    items = (
        db.query(QuestionBankItem)
        .join(QuestionBank, QuestionBankItem.bank_id == QuestionBank.id)
        .filter(
            QuestionBankItem.id.in_(req.item_ids),
            QuestionBank.teacher_id == current_user.id
        )
        .all()
    )
    if not items:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No matching question bank items found")

    items_by_id = {str(it.id): it for it in items}
    max_order_row = db.query(ExamQuestion.order_num).filter(ExamQuestion.exam_id == exam_id).order_by(ExamQuestion.order_num.desc()).first()
    next_order = (max_order_row[0] + 1) if max_order_row else 1

    created = []
    for item_id in req.item_ids:
        it = items_by_id.get(str(item_id))
        if not it:
            continue
        q_obj = ExamQuestion(
            exam_id=exam.id,
            question_text=it.question_text,
            question_type=it.question_type or "mcq",
            options=it.options or [],
            correct_option_index=it.correct_option_index,
            marks=it.marks or 1,
            order_num=next_order,
            explanation=it.explanation
        )
        next_order += 1
        db.add(q_obj)
        created.append(q_obj)

    db.commit()
    for q_obj in created:
        db.refresh(q_obj)

    return created


@router.post("/{exam_id}/snapshot", response_model=ExamQuestionSnapshotResponse)
def create_exam_snapshot(
    exam_id: str,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db)
):
    """Creates or refreshes an immutable question snapshot for the exam."""
    exam = db.query(ExamSession).filter(ExamSession.id == exam_id).first()
    if not exam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found")
    if exam.teacher_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    q_list = db.query(ExamQuestion).filter(ExamQuestion.exam_id == exam_id).order_by(ExamQuestion.order_num).all()
    snap_items = [
        {
            "id": str(q.id),
            "question_type": q.question_type or "mcq",
            "question_text": q.question_text,
            "options": q.options or [],
            "correct_option_index": q.correct_option_index,
            "correct_answers": q.correct_answers or [],
            "marks": q.marks,
            "order_num": q.order_num,
            "explanation": q.explanation
        }
        for q in q_list
    ]
    now = datetime.now(timezone.utc)
    snap = db.query(ExamQuestionSnapshot).filter(ExamQuestionSnapshot.exam_id == exam_id).first()
    if snap:
        snap.snapshot_data = snap_items
        snap.total_questions = len(snap_items)
        snap.total_marks = sum(it["marks"] for it in snap_items)
        snap.created_at = now
    else:
        snap = ExamQuestionSnapshot(
            exam_id=exam.id,
            snapshot_data=snap_items,
            total_questions=len(snap_items),
            total_marks=sum(it["marks"] for it in snap_items),
            created_at=now
        )
        db.add(snap)

    db.commit()
    db.refresh(snap)
    return snap


@router.get("/{exam_id}/snapshot", response_model=ExamQuestionSnapshotResponse)
def get_exam_snapshot(
    exam_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    exam = db.query(ExamSession).filter(ExamSession.id == exam_id).first()
    if not exam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found")

    if current_user.role == "teacher":
        if exam.teacher_id != current_user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")
    else:
        enrollment = db.query(ClassroomEnrollment).filter(
            ClassroomEnrollment.classroom_id == exam.classroom_id,
            ClassroomEnrollment.student_id == current_user.id
        ).first()
        if not enrollment:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not enrolled in this examination classroom")

    snap = db.query(ExamQuestionSnapshot).filter(ExamQuestionSnapshot.exam_id == exam_id).first()
    if not snap:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam snapshot not created yet")

    if current_user.role != "teacher" and exam.status != "ended":
        sanitized_data = []
        for sq in (snap.snapshot_data or []):
            sq_copy = {
                k: v for k, v in sq.items()
                if k not in ("correct_option_index", "correct_answers", "explanation")
            }
            sanitized_data.append(sq_copy)
        return ExamQuestionSnapshotResponse(
            id=snap.id,
            exam_id=snap.exam_id,
            snapshot_data=sanitized_data,
            total_questions=snap.total_questions,
            total_marks=snap.total_marks,
            created_at=snap.created_at
        )

    return snap


# ==========================================
# Student Answers, Code Eval & Submissions
# ==========================================
@router.post("/{exam_id}/answers", response_model=StudentAnswerResponse)
def save_student_answer(
    exam_id: str,
    req: SaveAnswerRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    if current_user.role != "student":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only students can save answers")

    exam = db.query(ExamSession).filter(ExamSession.id == exam_id).first()
    if not exam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found")

    if exam.status != "active":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Cannot save answer: Exam status is '{exam.status}'")

    submission = db.query(ExamSubmission).filter(
        ExamSubmission.exam_id == exam_id,
        ExamSubmission.student_id == current_user.id
    ).first()
    if submission:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Exam already submitted")

    question = db.query(ExamQuestion).filter(
        ExamQuestion.id == req.question_id,
        ExamQuestion.exam_id == exam_id
    ).first()
    if not question:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Question not found in this exam")

    now = datetime.now(timezone.utc)
    answer = db.query(StudentAnswer).filter(
        StudentAnswer.exam_id == exam_id,
        StudentAnswer.student_id == current_user.id,
        StudentAnswer.question_id == req.question_id
    ).first()

    if answer:
        if req.selected_option_index is not None:
            answer.selected_option_index = req.selected_option_index
        if req.selected_options is not None:
            answer.selected_options = req.selected_options
        if req.text_answer is not None:
            answer.text_answer = req.text_answer
        if req.code is not None:
            answer.code_submission = req.code
            answer.text_answer = req.code
        if req.language is not None:
            answer.code_language = req.language
        answer.answered_at = now
    else:
        answer = StudentAnswer(
            exam_id=exam_id,
            student_id=current_user.id,
            question_id=req.question_id,
            selected_option_index=req.selected_option_index,
            selected_options=req.selected_options or [],
            text_answer=req.code if req.code is not None else req.text_answer,
            code_submission=req.code,
            code_language=req.language,
            answered_at=now
        )
        db.add(answer)

    db.commit()
    db.refresh(answer)
    return answer


@router.get("/{exam_id}/answers", response_model=List[StudentAnswerResponse])
def get_student_answers(
    exam_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    if current_user.role != "student":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Students only")

    return db.query(StudentAnswer).filter(
        StudentAnswer.exam_id == exam_id,
        StudentAnswer.student_id == current_user.id
    ).all()


@router.post("/{exam_id}/evaluate-code", response_model=EvaluateCodeResponse)
def evaluate_student_code(
    exam_id: str,
    req: EvaluateCodeRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Executes student programming solution in the sandboxed compiler environment.
    Runs against custom input or validates against problem test cases with instant feedback.
    """
    exam = db.query(ExamSession).filter(ExamSession.id == exam_id).first()
    if not exam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found")

    if current_user.role != "student":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Students only")

    if exam.status != "active":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Cannot execute code: Exam status is '{exam.status}'")

    question = db.query(ExamQuestion).filter(
        ExamQuestion.id == req.question_id,
        ExamQuestion.exam_id == exam_id
    ).first()
    if not question:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Question not found")

    if req.custom_input is not None:
        exec_res = execute_code(
            language=req.language,
            code=req.code,
            stdin=req.custom_input,
            timeout_seconds=5.0
        )
        return EvaluateCodeResponse(
            status=exec_res.get("status", "success"),
            stdout=exec_res.get("stdout", ""),
            stderr=exec_res.get("stderr", "") or exec_res.get("compilation_error", ""),
            execution_time_ms=exec_res.get("execution_time_ms", 0.0),
            total_test_cases=0,
            passed_test_cases=0,
            test_cases=[]
        )

    test_cases = question.test_cases or []
    if not test_cases:
        default_in = question.sample_input or ""
        exec_res = execute_code(
            language=req.language,
            code=req.code,
            stdin=default_in,
            timeout_seconds=5.0
        )
        is_succ = (exec_res.get("status") == "success")
        return EvaluateCodeResponse(
            status=exec_res.get("status", "success"),
            stdout=exec_res.get("stdout", ""),
            stderr=exec_res.get("stderr", "") or exec_res.get("compilation_error", ""),
            execution_time_ms=exec_res.get("execution_time_ms", 0.0),
            total_test_cases=1,
            passed_test_cases=1 if is_succ else 0,
            test_cases=[{
                "index": 1,
                "is_hidden": False,
                "passed": is_succ,
                "input": default_in,
                "expected_output": question.sample_output or "",
                "actual_output": exec_res.get("stdout", "").strip(),
                "execution_time_ms": exec_res.get("execution_time_ms", 0.0)
            }],
            passed=is_succ,
            test_cases_total=1,
            test_cases_passed=1 if is_succ else 0,
            marks_awarded=float(question.marks or 1) if is_succ else 0.0,
            marks_total=float(question.marks or 1)
        )

    results = []
    passed_count = 0
    overall_status = "success"

    for idx, tc in enumerate(test_cases, start=1):
        tc_in = tc.get("input", "")
        tc_expected = (tc.get("expected_output") or "").strip()
        is_hidden = bool(tc.get("is_hidden", False))

        tc_res = execute_code(
            language=req.language,
            code=req.code,
            stdin=tc_in,
            timeout_seconds=5.0
        )

        tc_out = (tc_res.get("stdout") or "").strip()
        tc_status = tc_res.get("status", "success")

        norm_actual = "\n".join(line.rstrip() for line in tc_out.splitlines()).strip()
        norm_expected = "\n".join(line.rstrip() for line in tc_expected.splitlines()).strip()

        passed = (tc_status == "success" and norm_actual == norm_expected)
        if passed:
            passed_count += 1
        elif overall_status == "success":
            overall_status = tc_status if tc_status != "success" else "failed"

        item = {
            "index": idx,
            "is_hidden": is_hidden,
            "passed": passed,
            "status": "passed" if passed else (tc_status if tc_status != "success" else "wrong_answer"),
            "execution_time_ms": tc_res.get("execution_time_ms", 0.0)
        }
        if not is_hidden:
            item["input"] = tc_in
            item["expected_output"] = tc_expected
            item["actual_output"] = tc_out
        else:
            item["input"] = "[HIDDEN TEST CASE]"
            item["expected_output"] = "[HIDDEN TEST CASE]"
            item["actual_output"] = "[PASSED]" if passed else "[OUTPUT SECURED]"

        results.append(item)

    total_count = len(test_cases)
    is_all_passed = (passed_count == total_count and total_count > 0)
    q_marks = float(question.marks or 1)
    marks_awarded = round((float(passed_count) / float(total_count) * q_marks), 2) if total_count > 0 else 0.0

    return EvaluateCodeResponse(
        status=overall_status,
        stdout="",
        stderr="",
        execution_time_ms=sum(r.get("execution_time_ms", 0.0) for r in results),
        total_test_cases=total_count,
        passed_test_cases=passed_count,
        test_cases=results,
        passed=is_all_passed,
        test_cases_total=total_count,
        test_cases_passed=passed_count,
        marks_awarded=marks_awarded,
        marks_total=q_marks,
        results=results
    )


@router.post("/{exam_id}/submit", response_model=ExamSubmissionResponse)
async def submit_exam(
    exam_id: str,
    req: ExamSubmitRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    if current_user.role != "student":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only students can submit exams")

    exam = db.query(ExamSession).filter(ExamSession.id == exam_id).first()
    if not exam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found")

    if exam.status == "ended":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Examination has concluded; submissions closed")

    existing_sub = db.query(ExamSubmission).filter(
        ExamSubmission.exam_id == exam_id,
        ExamSubmission.student_id == current_user.id
    ).first()
    if existing_sub:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Duplicate submission rejected: Your examination was already submitted"
        )

    now = datetime.now(timezone.utc)

    if req.answers:
        for a in req.answers:
            ans_record = db.query(StudentAnswer).filter(
                StudentAnswer.exam_id == exam_id,
                StudentAnswer.student_id == current_user.id,
                StudentAnswer.question_id == a.question_id
            ).first()
            if ans_record:
                if a.selected_option_index is not None:
                    ans_record.selected_option_index = a.selected_option_index
                if a.selected_options is not None:
                    ans_record.selected_options = a.selected_options
                if a.text_answer is not None:
                    ans_record.text_answer = a.text_answer
                if a.code is not None:
                    ans_record.code_submission = a.code
                    ans_record.text_answer = a.code
                if a.language is not None:
                    ans_record.code_language = a.language
                ans_record.answered_at = now
            else:
                db.add(StudentAnswer(
                    exam_id=exam_id,
                    student_id=current_user.id,
                    question_id=a.question_id,
                    selected_option_index=a.selected_option_index,
                    selected_options=a.selected_options or [],
                    text_answer=a.code if a.code is not None else a.text_answer,
                    code_submission=a.code,
                    code_language=a.language,
                    answered_at=now
                ))
        db.commit()

    policy = exam.policy_config or {}
    is_random_assignment = bool(policy.get("random_question_assignment", False))

    if is_random_assignment:
        assignments = db.query(StudentQuestionAssignment).filter(
            StudentQuestionAssignment.exam_id == exam_id,
            StudentQuestionAssignment.student_id == current_user.id
        ).all()
        if assignments:
            assigned_q_ids = [a.question_id for a in assignments]
            questions = db.query(ExamQuestion).filter(ExamQuestion.id.in_(assigned_q_ids)).order_by(ExamQuestion.order_num).all()
        else:
            questions = db.query(ExamQuestion).filter(ExamQuestion.exam_id == exam_id).order_by(ExamQuestion.order_num).all()
    else:
        questions = db.query(ExamQuestion).filter(ExamQuestion.exam_id == exam_id).order_by(ExamQuestion.order_num).all()

    student_answers = db.query(StudentAnswer).filter(
        StudentAnswer.exam_id == exam_id,
        StudentAnswer.student_id == current_user.id
    ).all()
    ans_by_q = {a.question_id: a for a in student_answers}

    total_marks = sum(q.marks for q in questions)
    score = 0

    for q in questions:
        ans = ans_by_q.get(q.id)
        if not ans:
            continue

        q_type = q.question_type or "mcq"
        is_correct = False

        if q_type in ("mcq", "true_false"):
            if ans.selected_option_index is not None and ans.selected_option_index == q.correct_option_index:
                is_correct = True
        elif q_type == "multiple_select":
            stu_picks = sorted(list(set(ans.selected_options or [])))
            corr_picks = sorted(list(set(q.correct_answers or [])))
            if stu_picks and stu_picks == corr_picks:
                is_correct = True
        elif q_type == "short_answer":
            stu_text = (ans.text_answer or "").strip().lower()
            accept_list = [str(x).strip().lower() for x in (q.correct_answers or []) if str(x).strip()]
            if not accept_list and q.options:
                accept_list = [str(x).strip().lower() for x in q.options if str(x).strip()]
            if stu_text and stu_text in accept_list:
                is_correct = True
        elif q_type == "coding":
            code = (ans.code_submission or ans.text_answer or "").strip()
            lang = ans.code_language or "python"
            test_cases = q.test_cases or []

            if not code:
                ans.is_correct = False
                ans.marks_awarded = 0
                ans.test_case_results = []
                continue
            if not test_cases:
                ans.is_correct = True
                ans.marks_awarded = q.marks
                score += q.marks
                ans.test_case_results = [{"index": 1, "passed": True}]
                continue

            passed_tc = 0
            tc_results = []
            for idx, tc in enumerate(test_cases, start=1):
                tc_in = tc.get("input", "")
                tc_exp = (tc.get("expected_output") or "").strip()
                res = execute_code(lang, code, stdin=tc_in, timeout_seconds=5.0)
                out = (res.get("stdout") or "").strip()
                norm_act = "\n".join(line.rstrip() for line in out.splitlines()).strip()
                norm_exp = "\n".join(line.rstrip() for line in tc_exp.splitlines()).strip()
                passed = (res.get("status") == "success" and norm_act == norm_exp)
                if passed:
                    passed_tc += 1
                tc_results.append({
                    "index": idx,
                    "passed": passed,
                    "is_hidden": bool(tc.get("is_hidden", False)),
                    "execution_time_ms": res.get("execution_time_ms", 0.0)
                })
            ans.test_case_results = tc_results
            if passed_tc == len(test_cases):
                ans.is_correct = True
                ans.marks_awarded = q.marks
                score += q.marks
            else:
                ans.is_correct = False
                awarded = round((passed_tc / len(test_cases)) * q.marks)
                ans.marks_awarded = awarded
                score += awarded
            continue

        ans.is_correct = is_correct
        if is_correct:
            ans.marks_awarded = q.marks
            score += q.marks
        else:
            ans.marks_awarded = 0

    percentage = round((score / total_marks * 100), 2) if total_marks > 0 else 0.0
    passing_pct = getattr(exam, "passing_percentage", 40) or 40
    is_passed = (percentage >= passing_pct)

    tab_events_count = db.query(ActivityEvent).filter(
        ActivityEvent.student_id == current_user.id,
        ActivityEvent.session_id == exam_id,
        ActivityEvent.event_type == "tab_switch"
    ).count()
    is_blocked = (tab_events_count >= 3)

    submission = ExamSubmission(
        exam_id=exam_id,
        student_id=current_user.id,
        score=score,
        total_marks=total_marks,
        percentage=percentage,
        is_passed=is_passed,
        status="submitted",
        tab_switch_count=tab_events_count,
        is_blocked=is_blocked,
        submitted_at=now
    )
    db.add(submission)
    db.commit()
    db.refresh(submission)

    for ans in student_answers:
        ans.submission_id = submission.id
    db.commit()

    client_ip = request.client.host if request.client else None
    log_action(
        db,
        action="STUDENT_EXAM_SUBMITTED",
        actor_user_id=current_user.id,
        target_resource=exam_id,
        ip_address=client_ip,
        details={"score": score, "total_marks": total_marks, "percentage": percentage}
    )

    await ws_manager.broadcast_to_teachers({
        "type": "student_submission",
        "exam_id": exam_id,
        "student_id": current_user.id,
        "student_name": current_user.full_name,
        "submitted_at": now.isoformat()
    })

    show_score = bool(getattr(exam, "is_results_published", False))
    return ExamSubmissionResponse(
        id=submission.id,
        exam_id=submission.exam_id,
        student_id=submission.student_id,
        student_name=current_user.full_name,
        score=submission.score if show_score else None,
        total_marks=submission.total_marks if show_score else None,
        percentage=submission.percentage if show_score else None,
        is_passed=submission.is_passed if show_score else None,
        status=submission.status,
        submitted_at=submission.submitted_at,
        tab_switch_count=submission.tab_switch_count,
        is_blocked=submission.is_blocked
    )


@router.get("/{exam_id}/submissions", response_model=List[ExamSubmissionResponse])
def get_exam_submissions(
    exam_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    exam = db.query(ExamSession).filter(ExamSession.id == exam_id).first()
    if not exam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found")

    if current_user.role == "teacher":
        if exam.teacher_id != current_user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")
        subs = db.query(ExamSubmission).filter(ExamSubmission.exam_id == exam_id).all()
        results = []
        for s in subs:
            resp = ExamSubmissionResponse.model_validate(s)
            resp.student_name = s.student.full_name if s.student else "Unknown Student"
            resp.is_passed = s.is_passed

            assignments = db.query(StudentQuestionAssignment).filter(
                StudentQuestionAssignment.exam_id == exam_id,
                StudentQuestionAssignment.student_id == s.student_id
            ).all()
            if assignments:
                assigned_qs = [a.question for a in assignments if a.question]
                if assigned_qs:
                    resp.assigned_question_id = assigned_qs[0].id
                    if len(assigned_qs) == 1:
                        resp.assigned_question_text = assigned_qs[0].question_text
                        resp.assigned_question_type = assigned_qs[0].question_type
                    else:
                        resp.assigned_question_text = f"{len(assigned_qs)} Assigned Questions"
                        resp.assigned_question_type = assigned_qs[0].question_type
            elif s.answers and len(s.answers) > 0 and s.answers[0].question:
                resp.assigned_question_id = s.answers[0].question_id
                resp.assigned_question_text = s.answers[0].question.question_text
                resp.assigned_question_type = s.answers[0].question.question_type

            results.append(resp)
        return results

    sub = db.query(ExamSubmission).filter(
        ExamSubmission.exam_id == exam_id,
        ExamSubmission.student_id == current_user.id
    ).first()
    if not sub:
        return []
    resp = ExamSubmissionResponse.model_validate(sub)
    resp.student_name = current_user.full_name
    show_score = bool(getattr(exam, "is_results_published", False))
    if not show_score:
        resp.score = None
        resp.total_marks = None
        resp.percentage = None
        resp.is_passed = None
    else:
        resp.is_passed = sub.is_passed
    return [resp]


@router.get("/{exam_id}/submissions/{submission_id}/review", response_model=SubmissionReviewResponse)
def get_submission_review(
    exam_id: str,
    submission_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Returns full question-by-question grading review of a candidate's submission.
    """
    exam = db.query(ExamSession).filter(ExamSession.id == exam_id).first()
    if not exam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found")

    sub = db.query(ExamSubmission).filter(
        ExamSubmission.id == submission_id,
        ExamSubmission.exam_id == exam_id
    ).first()
    if not sub:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Submission not found")

    if current_user.role == "teacher":
        if exam.teacher_id != current_user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")
    else:
        if sub.student_id != current_user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")
        if not getattr(exam, "is_results_published", False):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Exam results have not been published by your instructor yet."
            )

    policy = exam.policy_config or {}
    if policy.get("random_question_assignment"):
        assignments = db.query(StudentQuestionAssignment).filter(
            StudentQuestionAssignment.exam_id == exam_id,
            StudentQuestionAssignment.student_id == sub.student_id
        ).all()
        if assignments:
            assigned_q_ids = [a.question_id for a in assignments]
            questions = db.query(ExamQuestion).filter(ExamQuestion.id.in_(assigned_q_ids)).order_by(ExamQuestion.order_num).all()
        else:
            questions = db.query(ExamQuestion).filter(ExamQuestion.exam_id == exam_id).order_by(ExamQuestion.order_num).all()
    else:
        questions = db.query(ExamQuestion).filter(ExamQuestion.exam_id == exam_id).order_by(ExamQuestion.order_num).all()

    answers = db.query(StudentAnswer).filter(
        StudentAnswer.exam_id == exam_id,
        StudentAnswer.student_id == sub.student_id
    ).all()
    ans_by_q = {a.question_id: a for a in answers}

    question_reviews = []
    for q in questions:
        ans = ans_by_q.get(q.id)
        question_reviews.append(SubmissionQuestionReview(
            question_id=str(q.id),
            question_text=q.question_text,
            question_type=q.question_type or "mcq",
            options=q.options or [],
            marks=q.marks,
            order_num=q.order_num,
            correct_option_index=q.correct_option_index,
            correct_answers=q.correct_answers or [],
            explanation=q.explanation,
            selected_option_index=ans.selected_option_index if ans else None,
            selected_options=ans.selected_options if ans else [],
            text_answer=ans.text_answer if ans else None,
            code_submission=ans.code_submission if ans else None,
            code_language=ans.code_language if ans else None,
            test_case_results=ans.test_case_results if ans else [],
            is_correct=ans.is_correct if ans else False,
            marks_awarded=ans.marks_awarded if ans else 0,
            manual_score=ans.manual_score if ans else None,
            feedback=ans.feedback if ans else None
        ))

    student = db.query(User).filter(User.id == sub.student_id).first()
    student_name = student.full_name if student else "Unknown Student"
    passing_pct = getattr(exam, "passing_percentage", 40) or 40

    return SubmissionReviewResponse(
        submission_id=str(sub.id),
        exam_id=str(sub.exam_id),
        student_id=str(sub.student_id),
        student_name=student_name,
        score=sub.score or 0,
        total_marks=sub.total_marks or 0,
        percentage=float(sub.percentage or 0.0),
        status=sub.status,
        is_passed=sub.is_passed,
        passing_percentage=passing_pct,
        is_results_published=bool(getattr(exam, "is_results_published", False)),
        questions=question_reviews
    )


@router.put("/{exam_id}/submissions/{submission_id}/answers/{question_id}/grade", response_model=ExamSubmissionResponse)
def grade_submission_answer(
    exam_id: str,
    submission_id: str,
    question_id: str,
    req: GradeAnswerRequest,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db)
):
    """Manually grades a candidate's subjective or coding answer and recalculates total score."""
    exam = db.query(ExamSession).filter(ExamSession.id == exam_id).first()
    if not exam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found")
    if exam.teacher_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    sub = db.query(ExamSubmission).filter(
        ExamSubmission.id == submission_id,
        ExamSubmission.exam_id == exam_id
    ).first()
    if not sub:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Submission not found")

    question = db.query(ExamQuestion).filter(
        ExamQuestion.id == question_id,
        ExamQuestion.exam_id == exam_id
    ).first()
    if not question:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Question not found")

    if req.manual_score > question.marks:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Score cannot exceed max marks ({question.marks})")

    ans = db.query(StudentAnswer).filter(
        StudentAnswer.exam_id == exam_id,
        StudentAnswer.student_id == sub.student_id,
        StudentAnswer.question_id == question_id
    ).first()
    now = datetime.now(timezone.utc)
    if not ans:
        ans = StudentAnswer(
            submission_id=sub.id,
            exam_id=exam_id,
            student_id=sub.student_id,
            question_id=question_id,
            answered_at=now
        )
        db.add(ans)

    ans.manual_score = req.manual_score
    ans.marks_awarded = req.manual_score
    ans.feedback = req.feedback
    ans.is_correct = (req.manual_score > 0)
    db.flush()

    all_answers = db.query(StudentAnswer).filter(
        StudentAnswer.exam_id == exam_id,
        StudentAnswer.student_id == sub.student_id
    ).all()
    new_score = sum(a.marks_awarded or 0 for a in all_answers)
    total_marks = sub.total_marks or sum(q.marks for q in db.query(ExamQuestion).filter(ExamQuestion.exam_id == exam_id).all())
    new_pct = round((new_score / total_marks * 100), 2) if total_marks > 0 else 0.0
    passing_pct = getattr(exam, "passing_percentage", 40) or 40

    sub.score = new_score
    sub.total_marks = total_marks
    sub.percentage = new_pct
    sub.is_passed = (new_pct >= passing_pct)
    sub.status = "graded"

    db.commit()
    db.refresh(sub)

    resp = ExamSubmissionResponse.model_validate(sub)
    student = db.query(User).filter(User.id == sub.student_id).first()
    resp.student_name = student.full_name if student else "Unknown Student"
    return resp


@router.post("/{exam_id}/publish-results", response_model=ExamResponse)
def publish_exam_results(
    exam_id: str,
    req: PublishResultsRequest = Body(default=PublishResultsRequest()),
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db)
):
    """Publishes exam results and certificates to students, recomputing pass/fail status."""
    exam = db.query(ExamSession).filter(ExamSession.id == exam_id).first()
    if not exam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found")
    if exam.teacher_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    passing_pct = req.passing_percentage if req.passing_percentage is not None else 40
    exam.passing_percentage = passing_pct
    exam.is_results_published = True

    subs = db.query(ExamSubmission).filter(ExamSubmission.exam_id == exam_id).all()
    for sub in subs:
        sub.is_passed = ((sub.percentage or 0) >= passing_pct)

    db.commit()
    db.refresh(exam)
    return exam


@router.get("/{exam_id}/submissions/{submission_id}/pdf")
def download_submission_pdf(
    exam_id: str,
    submission_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Downloads certified academic result transcript PDF for a submission."""
    exam = db.query(ExamSession).filter(ExamSession.id == exam_id).first()
    if not exam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found")

    sub = db.query(ExamSubmission).filter(
        ExamSubmission.id == submission_id,
        ExamSubmission.exam_id == exam_id
    ).first()
    if not sub:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Submission not found")

    if current_user.role == "teacher":
        if exam.teacher_id != current_user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")
    else:
        if sub.student_id != current_user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")
        if not getattr(exam, "is_results_published", False):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Exam results have not been published by your instructor yet."
            )

    classroom = db.query(Classroom).filter(Classroom.id == exam.classroom_id).first()
    student = db.query(User).filter(User.id == sub.student_id).first()
    questions = db.query(ExamQuestion).filter(ExamQuestion.exam_id == exam_id).order_by(ExamQuestion.order_num).all()
    answers = db.query(StudentAnswer).filter(
        StudentAnswer.exam_id == exam_id,
        StudentAnswer.student_id == sub.student_id
    ).all()

    q_dicts = [
        {
            "id": str(q.id),
            "question_text": q.question_text,
            "question_type": q.question_type or "mcq",
            "options": q.options or [],
            "marks": q.marks,
            "explanation": q.explanation
        }
        for q in questions
    ]
    a_dicts = [
        {
            "question_id": str(a.question_id),
            "selected_option_index": a.selected_option_index,
            "selected_options": a.selected_options or [],
            "text_answer": a.text_answer or a.code_submission,
            "marks_awarded": a.marks_awarded,
            "is_correct": a.is_correct,
            "feedback": a.feedback
        }
        for a in answers
    ]

    passing_pct = getattr(exam, "passing_percentage", 40) or 40
    is_passed = sub.is_passed if sub.is_passed is not None else ((sub.percentage or 0) >= passing_pct)

    pdf_bytes = generate_exam_result_pdf(
        exam_title=exam.title,
        exam_code=exam.exam_code,
        classroom_name=classroom.title if classroom else "Classroom",
        duration_minutes=exam.duration_minutes,
        student_name=student.full_name if student else "Candidate",
        student_email=student.email if student else "",
        submitted_at=sub.submitted_at,
        score=sub.score or 0,
        total_marks=sub.total_marks or 0,
        percentage=float(sub.percentage or 0.0),
        is_passed=bool(is_passed),
        passing_percentage=passing_pct,
        questions=q_dicts,
        answers=a_dicts
    )

    safe_name = (student.full_name if student else "Candidate").replace(" ", "_")
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f"attachment; filename=SATARK_Result_{exam.exam_code}_{safe_name}.pdf"
        }
    )


# ==========================================
# Feature 2: Tab-Switch Enforcement & Unlock
# ==========================================
@router.post("/{exam_id}/tab-switch")
async def record_tab_switch_event(
    exam_id: str,
    req: Dict[str, Any],
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Ingests browser visibilitychange tab_switch event from authenticated student web client.
    Generates explainable teacher alert, persists event, and broadcasts over WebSocket.
    """
    if current_user.role != "student":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Students only")

    exam = db.query(ExamSession).filter(ExamSession.id == exam_id).first()
    if not exam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found")

    if exam.status != "active":
        return {"status": "ignored", "message": f"Exam is '{exam.status}'"}

    event_id = req.get("event_id") or secrets.token_hex(16)
    occurred_at_str = req.get("occurred_at")
    occurred_at = datetime.fromisoformat(occurred_at_str) if occurred_at_str else datetime.now(timezone.utc)
    details = req.get("details") or {}
    device_id = req.get("device_id")
    is_locked = bool(details.get("is_locked") or req.get("is_locked"))
    switch_count = details.get("tab_switch_number") or req.get("tab_switch_number", 1)

    envelope = EventEnvelope(
        event_id=event_id,
        type="activity_event",
        event_type="tab_switch",
        device_id=device_id,
        student_id=current_user.id,
        classroom_id=exam.classroom_id,
        session_id=exam.id,
        mode="exam",
        source="web_client",
        severity="critical" if is_locked else ("high" if switch_count >= 2 else "medium"),
        occurred_at=occurred_at,
        details={
            **details,
            "student_name": current_user.full_name,
            "student_email": current_user.email,
            "exam_title": exam.title,
            "is_locked": is_locked,
            "tab_switch_number": switch_count
        }
    )

    event_model, is_new, alert = ingest_event_envelope(db, envelope, raise_on_duplicate=False)
    if is_new and alert:
        await ws_manager.broadcast_alert({
            "id": alert.id,
            "session_id": alert.session_id,
            "student_id": alert.student_id,
            "student_name": current_user.full_name,
            "student_email": current_user.email,
            "exam_title": exam.title,
            "device_id": alert.device_id,
            "alert_type": alert.alert_type,
            "severity": alert.severity,
            "description": alert.description,
            "evidence_summary": alert.evidence_summary,
            "created_at": alert.created_at.isoformat(),
            "is_locked": is_locked,
            "tab_switch_number": switch_count
        })

    if is_locked or switch_count >= 3:
        try:
            notif = Notification(
                user_id=exam.teacher_id,
                title=f"Student Terminated: {current_user.full_name}",
                message=f"Student {current_user.full_name} ({current_user.email}) was blocked from '{exam.title}' after reaching the maximum tab-switching limit ({switch_count} violations).",
                notification_type="student_terminated"
            )
            db.add(notif)
            db.commit()
        except Exception:
            pass

    await ws_manager.broadcast_to_teachers({
        "type": "tab_switch_alert",
        "exam_id": exam.id,
        "student_id": current_user.id,
        "student_name": current_user.full_name,
        "student_email": current_user.email,
        "tab_switch_number": switch_count,
        "is_locked": is_locked,
        "timestamp": occurred_at.isoformat()
    })

    if is_locked:
        await ws_manager.broadcast_to_teachers({
            "type": "student_locked",
            "exam_id": exam.id,
            "student_id": current_user.id,
            "student_name": current_user.full_name,
            "student_email": current_user.email,
            "reason": "tab_switch_limit_exceeded",
            "tab_switch_number": switch_count,
            "timestamp": occurred_at.isoformat()
        })

    return {
        "status": "recorded",
        "event_id": event_id,
        "alert_triggered": bool(alert),
        "is_locked": is_locked,
        "tab_switch_number": switch_count
    }


@router.post("/{exam_id}/request-unlock")
async def request_exam_unlock(
    exam_id: str,
    req: Dict[str, Any] = Body(default={}),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Student endpoint to request re-admission after exceeding maximum tab-switch count."""
    if current_user.role != "student":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only students can request unlock")

    exam = db.query(ExamSession).filter(ExamSession.id == exam_id).first()
    if not exam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found")

    reason = req.get("reason", "Student requested re-admission after 3 tab switches.")
    tab_count = req.get("tab_switch_number", 3)

    log_action(
        db,
        actor_user_id=current_user.id,
        action="STUDENT_REQUESTED_EXAM_UNLOCK",
        target_resource=exam.id,
        details={
            "student_name": current_user.full_name,
            "student_email": current_user.email,
            "exam_title": exam.title,
            "reason": reason,
            "tab_switch_number": tab_count
        }
    )

    await ws_manager.broadcast_to_teachers({
        "type": "student_unlock_requested",
        "exam_id": exam.id,
        "student_id": current_user.id,
        "student_name": current_user.full_name,
        "student_email": current_user.email,
        "exam_title": exam.title,
        "reason": reason,
        "tab_switch_number": tab_count,
        "requested_at": datetime.now(timezone.utc).isoformat()
    })

    return {
        "status": "requested",
        "message": "Re-admission request forwarded to your proctor. Awaiting instructor authorization."
    }


@router.post("/{exam_id}/students/{student_id}/unlock")
async def unlock_student_exam(
    exam_id: str,
    student_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Teacher/Proctor endpoint to grant re-admission and unlock a student's exam session."""
    if current_user.role not in ("teacher", "admin"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Instructor authorization required")

    exam = db.query(ExamSession).filter(ExamSession.id == exam_id).first()
    if not exam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found")

    target_student = db.query(User).filter(User.id == student_id).first()
    if not target_student:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student not found")

    log_action(
        db,
        actor_user_id=current_user.id,
        action="TEACHER_GRANTED_EXAM_UNLOCK",
        target_resource=student_id,
        details={
            "exam_id": exam.id,
            "exam_title": exam.title,
            "teacher_name": current_user.full_name,
            "student_name": target_student.full_name,
            "student_email": target_student.email
        }
    )

    await ws_manager.send_to_student(student_id, {
        "type": "exam_unlocked",
        "exam_id": exam.id,
        "teacher_id": current_user.id,
        "teacher_name": current_user.full_name,
        "message": f"Instructor {current_user.full_name} has granted permission to resume your assessment."
    })

    await ws_manager.broadcast_to_teachers({
        "type": "student_unlocked_confirmed",
        "exam_id": exam.id,
        "student_id": student_id,
        "student_name": target_student.full_name,
        "teacher_id": current_user.id,
        "teacher_name": current_user.full_name,
        "unlocked_at": datetime.now(timezone.utc).isoformat()
    })

    return {
        "status": "unlocked",
        "student_id": student_id,
        "student_name": target_student.full_name,
        "message": f"Student {target_student.full_name} has been granted re-admission to the exam."
    }
