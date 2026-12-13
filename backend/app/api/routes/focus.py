import uuid
import secrets
import string
from datetime import datetime, timezone, timedelta
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status, Request, Query
from sqlalchemy import func, or_
from sqlalchemy.orm import Session, joinedload
from backend.app.core.database import get_db
from backend.app.core.dependencies import get_current_user, require_teacher
from backend.app.models import (
    User,
    Classroom,
    ClassroomEnrollment,
    FocusSession,
    FocusClass,
    FocusClassParticipant,
    FocusClassAlert,
    ActivityEvent,
    Notification,
)
from backend.app.schemas import (
    FocusSessionCreate,
    FocusSessionResponse,
    FocusSessionActionRequest,
    FocusPresenceUpdateRequest,
    FocusDistractionReportRequest,
    FocusAnalyticsResponse,
    FocusDailyTrend,
    FocusClassCreate,
    FocusClassResponse,
    FocusClassJoinRequest,
    FocusClassParticipantResponse,
    FocusClassAlertResponse,
)
from backend.app.services.audit_service import log_action
from backend.app.websocket.manager import ws_manager

router = APIRouter(prefix="/focus", tags=["Focus Class & Mode"])


def _generate_focus_class_code(db: Session) -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    for _ in range(15):
        code = "".join(secrets.choice(alphabet) for _ in range(6))
        if not db.query(FocusClass).filter(FocusClass.class_code == code).first():
            return code
    return uuid.uuid4().hex[:6].upper()


def _serialize_session(s: FocusSession) -> FocusSessionResponse:
    resp = FocusSessionResponse.model_validate(s)
    if s.student:
        resp.student_name = s.student.full_name
        resp.student_email = s.student.email
    return resp


def _serialize_focus_class(
    fc: FocusClass,
    db: Session,
    current_student_id: Optional[str] = None,
    part_count_override: Optional[int] = None,
    unack_count_override: Optional[int] = None,
    my_part_override: Optional[FocusClassParticipant] = None,
) -> FocusClassResponse:
    part_count = (
        part_count_override
        if part_count_override is not None
        else db.query(FocusClassParticipant)
        .filter(FocusClassParticipant.focus_class_id == fc.id)
        .count()
    )
    unack_count = (
        unack_count_override
        if unack_count_override is not None
        else db.query(FocusClassAlert)
        .filter(
            FocusClassAlert.focus_class_id == fc.id,
            FocusClassAlert.is_acknowledged == False,
        )
        .count()
    )
    my_status = None
    my_sess_id = None
    if my_part_override is not None:
        my_status = my_part_override.status
        my_sess_id = my_part_override.focus_session_id
    elif current_student_id:
        part = (
            db.query(FocusClassParticipant)
            .filter(
                FocusClassParticipant.focus_class_id == fc.id,
                FocusClassParticipant.student_id == current_student_id,
            )
            .first()
        )
        if part:
            my_status = part.status
            my_sess_id = part.focus_session_id

    return FocusClassResponse(
        id=fc.id,
        classroom_id=fc.classroom_id,
        classroom_title=fc.classroom.title if fc.classroom else None,
        teacher_id=fc.teacher_id,
        teacher_name=fc.teacher.full_name if fc.teacher else None,
        title=fc.title,
        description=fc.description,
        class_code=fc.class_code,
        duration_minutes=fc.duration_minutes,
        require_camera=fc.require_camera,
        allow_tab_switch=fc.allow_tab_switch,
        status=fc.status,
        started_at=fc.started_at,
        ended_at=fc.ended_at,
        created_at=fc.created_at,
        participant_count=part_count,
        unacknowledged_alert_count=unack_count,
        my_participant_status=my_status,
        my_session_id=my_sess_id,
    )


def _serialize_alert(a: FocusClassAlert) -> FocusClassAlertResponse:
    return FocusClassAlertResponse(
        id=a.id,
        focus_class_id=a.focus_class_id,
        focus_session_id=a.focus_session_id,
        student_id=a.student_id,
        student_name=a.student.full_name if a.student else "Student",
        student_email=a.student.email if a.student else "",
        class_title=a.focus_class.title if a.focus_class else None,
        alert_type=a.alert_type,
        severity=a.severity,
        description=a.description,
        details=a.details or {},
        is_acknowledged=a.is_acknowledged,
        acknowledged_at=a.acknowledged_at,
        created_at=a.created_at,
    )


# ==========================================
# Focus Class Teacher & Student Workflow
# ==========================================
@router.post("/classes", response_model=FocusClassResponse, status_code=status.HTTP_201_CREATED)
async def create_focus_class(
    req: FocusClassCreate,
    request: Request,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db),
):
    classroom = db.query(Classroom).filter(Classroom.id == req.classroom_id).first()
    if not classroom:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Classroom not found")
    if classroom.teacher_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You do not own this classroom")

    now = datetime.now(timezone.utc)
    fc = FocusClass(
        classroom_id=classroom.id,
        teacher_id=current_user.id,
        title=req.title.strip(),
        description=req.description.strip() if req.description else None,
        class_code=_generate_focus_class_code(db),
        duration_minutes=req.duration_minutes,
        require_camera=req.require_camera,
        allow_tab_switch=req.allow_tab_switch,
        status="active" if req.start_immediately else "waiting",
        started_at=now if req.start_immediately else None,
    )
    db.add(fc)
    db.commit()
    db.refresh(fc)

    client_ip = request.client.host if request.client else None
    log_action(
        db,
        action="FOCUS_CLASS_CREATED",
        actor_user_id=current_user.id,
        target_resource=fc.id,
        ip_address=client_ip,
        details={"title": fc.title, "classroom_id": fc.classroom_id, "status": fc.status, "class_code": fc.class_code},
    )

    # Notify enrolled students in real time
    enrollments = (
        db.query(ClassroomEnrollment)
        .filter(ClassroomEnrollment.classroom_id == classroom.id)
        .all()
    )
    for enr in enrollments:
        notif = Notification(
            user_id=enr.student_id,
            title=f"Focus Class {'Started' if fc.status == 'active' else 'Lobby Open'}: {fc.title}",
            message=f"{current_user.full_name} opened Focus Class '{fc.title}' in {classroom.title} (Code: {fc.class_code}). Open Focus Class to join.",
            notification_type="focus_class",
        )
        db.add(notif)
        db.flush()
        await ws_manager.send_to_student(
            enr.student_id,
            {
                "type": "focus_class_started" if fc.status == "active" else "focus_class_created",
                "focus_class_id": fc.id,
                "classroom_id": fc.classroom_id,
                "title": fc.title,
                "class_code": fc.class_code,
                "status": fc.status,
                "duration_minutes": fc.duration_minutes,
            },
        )
    db.commit()

    return _serialize_focus_class(fc, db)


def _batch_serialize_focus_classes(
    classes: List[FocusClass],
    db: Session,
    current_student_id: Optional[str] = None,
) -> List[FocusClassResponse]:
    if not classes:
        return []
    class_ids = [fc.id for fc in classes]

    part_counts = dict(
        db.query(FocusClassParticipant.focus_class_id, func.count(FocusClassParticipant.id))
        .filter(FocusClassParticipant.focus_class_id.in_(class_ids))
        .group_by(FocusClassParticipant.focus_class_id)
        .all()
    )
    unack_counts = dict(
        db.query(FocusClassAlert.focus_class_id, func.count(FocusClassAlert.id))
        .filter(
            FocusClassAlert.focus_class_id.in_(class_ids),
            FocusClassAlert.is_acknowledged == False,
        )
        .group_by(FocusClassAlert.focus_class_id)
        .all()
    )
    my_parts = {}
    if current_student_id:
        for p in (
            db.query(FocusClassParticipant)
            .filter(
                FocusClassParticipant.focus_class_id.in_(class_ids),
                FocusClassParticipant.student_id == current_student_id,
            )
            .all()
        ):
            my_parts[p.focus_class_id] = p

    return [
        _serialize_focus_class(
            fc,
            db,
            current_student_id=current_student_id,
            part_count_override=int(part_counts.get(fc.id, 0)),
            unack_count_override=int(unack_counts.get(fc.id, 0)),
            my_part_override=my_parts.get(fc.id),
        )
        for fc in classes
    ]


@router.get("/classes", response_model=List[FocusClassResponse])
def list_focus_classes(
    status_filter: Optional[str] = Query(None, alias="status"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.role == "teacher":
        query = (
            db.query(FocusClass)
            .options(joinedload(FocusClass.classroom), joinedload(FocusClass.teacher))
            .filter(FocusClass.teacher_id == current_user.id)
        )
        if status_filter:
            query = query.filter(FocusClass.status == status_filter)
        classes = query.order_by(FocusClass.created_at.desc()).all()
        return _batch_serialize_focus_classes(classes, db)

    enrolled_classroom_ids = [
        r.classroom_id
        for r in db.query(ClassroomEnrollment).filter(ClassroomEnrollment.student_id == current_user.id).all()
    ]
    joined_class_ids = [
        r.focus_class_id
        for r in db.query(FocusClassParticipant).filter(FocusClassParticipant.student_id == current_user.id).all()
    ]
    query = db.query(FocusClass).options(joinedload(FocusClass.classroom), joinedload(FocusClass.teacher))
    if enrolled_classroom_ids or joined_class_ids:
        conditions = []
        if enrolled_classroom_ids:
            conditions.append(FocusClass.classroom_id.in_(enrolled_classroom_ids))
        if joined_class_ids:
            conditions.append(FocusClass.id.in_(joined_class_ids))
        query = query.filter(or_(*conditions))
    else:
        return []

    if status_filter:
        query = query.filter(FocusClass.status == status_filter)
    classes = query.order_by(FocusClass.created_at.desc()).all()
    return _batch_serialize_focus_classes(classes, db, current_student_id=current_user.id)


@router.get("/classes/{class_id}", response_model=FocusClassResponse)
def get_focus_class(
    class_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    fc = db.query(FocusClass).filter(FocusClass.id == class_id).first()
    if not fc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Focus class not found")

    if current_user.role == "teacher":
        if fc.teacher_id != current_user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")
        return _serialize_focus_class(fc, db)

    enrolled = (
        db.query(ClassroomEnrollment)
        .filter(
            ClassroomEnrollment.classroom_id == fc.classroom_id,
            ClassroomEnrollment.student_id == current_user.id,
        )
        .first()
    )
    part = (
        db.query(FocusClassParticipant)
        .filter(
            FocusClassParticipant.focus_class_id == fc.id,
            FocusClassParticipant.student_id == current_user.id,
        )
        .first()
    )
    if not enrolled and not part:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not enrolled or joined in this Focus Class")
    return _serialize_focus_class(fc, db, current_student_id=current_user.id)


@router.post("/classes/join-by-code", response_model=FocusClassResponse)
async def join_focus_class_by_code(
    req: FocusClassJoinRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.role != "student":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only students can join a Focus Class")
    code = (req.class_code or "").strip().upper()
    if not code:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Focus Class code is required")
    fc = db.query(FocusClass).filter(FocusClass.class_code == code).first()
    if not fc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invalid Focus Class code")
    return await _join_focus_class_impl(fc, current_user, db)


@router.post("/classes/{class_id}/join", response_model=FocusClassResponse)
async def join_focus_class(
    class_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.role != "student":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only students can join a Focus Class")
    fc = db.query(FocusClass).filter(FocusClass.id == class_id).first()
    if not fc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Focus class not found")
    return await _join_focus_class_impl(fc, current_user, db)


async def _join_focus_class_impl(fc: FocusClass, student: User, db: Session) -> FocusClassResponse:
    if fc.status == "ended":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="This Focus Class has already ended")

    now = datetime.now(timezone.utc)
    part = (
        db.query(FocusClassParticipant)
        .filter(
            FocusClassParticipant.focus_class_id == fc.id,
            FocusClassParticipant.student_id == student.id,
        )
        .first()
    )
    if not part:
        part = FocusClassParticipant(
            focus_class_id=fc.id,
            student_id=student.id,
            status="joined" if fc.status == "waiting" else "active",
            presence_status="waiting" if fc.status == "waiting" else "focused",
            joined_at=now,
            last_seen_at=now,
        )
        db.add(part)
        db.flush()

    if fc.status == "active" and not part.focus_session_id:
        existing_sess = (
            db.query(FocusSession)
            .filter(
                FocusSession.focus_class_id == fc.id,
                FocusSession.student_id == student.id,
                FocusSession.status.in_(["active", "paused"]),
            )
            .first()
        )
        if not existing_sess:
            existing_sess = FocusSession(
                student_id=student.id,
                classroom_id=fc.classroom_id,
                focus_class_id=fc.id,
                goal_title=fc.title,
                planned_duration_minutes=fc.duration_minutes,
                actual_focus_seconds=0,
                actual_break_seconds=0,
                tab_switch_count=0,
                away_from_desk_count=0,
                distraction_count=0,
                focus_score=100,
                last_presence_status="focused",
                last_heartbeat_at=now,
                status="active",
            )
            db.add(existing_sess)
            db.flush()
        part.focus_session_id = existing_sess.id
        part.status = "active"
        part.presence_status = "focused"
    part.last_seen_at = now
    db.commit()

    await ws_manager.send_to_teacher(
        fc.teacher_id,
        {
            "type": "focus_student_joined",
            "focus_class_id": fc.id,
            "class_title": fc.title,
            "student_id": student.id,
            "student_name": student.full_name,
            "student_email": student.email,
            "status": part.status,
            "presence_status": part.presence_status,
            "focus_session_id": part.focus_session_id,
            "joined_at": now.isoformat(),
        },
    )

    return _serialize_focus_class(fc, db, current_student_id=student.id)


@router.post("/classes/{class_id}/start", response_model=FocusClassResponse)
async def start_focus_class(
    class_id: str,
    request: Request,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db),
):
    fc = db.query(FocusClass).filter(FocusClass.id == class_id).first()
    if not fc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Focus class not found")
    if fc.teacher_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")
    if fc.status == "ended":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot restart an ended Focus Class")

    now = datetime.now(timezone.utc)
    fc.status = "active"
    if not fc.started_at:
        fc.started_at = now

    # Create active FocusSessions for all joined waiting participants
    participants = (
        db.query(FocusClassParticipant)
        .filter(FocusClassParticipant.focus_class_id == fc.id)
        .all()
    )
    sessions_by_student = {}
    for p in participants:
        if not p.focus_session_id:
            sess = FocusSession(
                student_id=p.student_id,
                classroom_id=fc.classroom_id,
                focus_class_id=fc.id,
                goal_title=fc.title,
                planned_duration_minutes=fc.duration_minutes,
                actual_focus_seconds=0,
                actual_break_seconds=0,
                tab_switch_count=0,
                away_from_desk_count=0,
                distraction_count=0,
                focus_score=100,
                last_presence_status="focused",
                last_heartbeat_at=now,
                status="active",
            )
            db.add(sess)
            db.flush()
            p.focus_session_id = sess.id
        p.status = "active"
        p.presence_status = "focused"
        p.last_seen_at = now
        sessions_by_student[p.student_id] = p.focus_session_id

    db.commit()

    client_ip = request.client.host if request.client else None
    log_action(db, action="FOCUS_CLASS_STARTED", actor_user_id=current_user.id, target_resource=fc.id, ip_address=client_ip)

    # Notify both joined participants and enrolled students
    enrollments = (
        db.query(ClassroomEnrollment)
        .filter(ClassroomEnrollment.classroom_id == fc.classroom_id)
        .all()
    )
    notified_students = {e.student_id for e in enrollments} | {p.student_id for p in participants}
    for sid in notified_students:
        await ws_manager.send_to_student(
            sid,
            {
                "type": "focus_class_started",
                "focus_class_id": fc.id,
                "classroom_id": fc.classroom_id,
                "title": fc.title,
                "status": "active",
                "duration_minutes": fc.duration_minutes,
                "session_id": sessions_by_student.get(sid),
                "started_at": now.isoformat(),
            },
        )

    return _serialize_focus_class(fc, db)


@router.post("/classes/{class_id}/end", response_model=FocusClassResponse)
async def end_focus_class(
    class_id: str,
    request: Request,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db),
):
    fc = db.query(FocusClass).filter(FocusClass.id == class_id).first()
    if not fc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Focus class not found")
    if fc.teacher_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    now = datetime.now(timezone.utc)
    fc.status = "ended"
    fc.ended_at = now

    active_sessions = (
        db.query(FocusSession)
        .filter(
            FocusSession.focus_class_id == fc.id,
            FocusSession.status.in_(["active", "paused"]),
        )
        .all()
    )
    for sess in active_sessions:
        sess.status = "completed"
        sess.ended_at = now

    participants = (
        db.query(FocusClassParticipant)
        .filter(FocusClassParticipant.focus_class_id == fc.id)
        .all()
    )
    notified_students = set()
    for p in participants:
        p.status = "completed"
        p.presence_status = "completed"
        p.last_seen_at = now
        notified_students.add(p.student_id)

    db.commit()

    client_ip = request.client.host if request.client else None
    log_action(db, action="FOCUS_CLASS_ENDED", actor_user_id=current_user.id, target_resource=fc.id, ip_address=client_ip)

    for sid in notified_students:
        await ws_manager.send_to_student(
            sid,
            {
                "type": "focus_class_ended",
                "focus_class_id": fc.id,
                "title": fc.title,
                "ended_at": now.isoformat(),
            },
        )

    return _serialize_focus_class(fc, db)


@router.get("/classes/{class_id}/participants", response_model=List[FocusClassParticipantResponse])
def list_focus_class_participants(
    class_id: str,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db),
):
    fc = db.query(FocusClass).filter(FocusClass.id == class_id).first()
    if not fc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Focus class not found")
    if fc.teacher_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    participants = (
        db.query(FocusClassParticipant)
        .options(joinedload(FocusClassParticipant.student), joinedload(FocusClassParticipant.focus_session))
        .filter(FocusClassParticipant.focus_class_id == fc.id)
        .order_by(FocusClassParticipant.joined_at.asc())
        .all()
    )
    result = []
    for p in participants:
        sess = p.focus_session
        result.append(
            FocusClassParticipantResponse(
                id=p.id,
                focus_class_id=p.focus_class_id,
                student_id=p.student_id,
                student_name=p.student.full_name if p.student else "Student",
                student_email=p.student.email if p.student else "",
                focus_session_id=p.focus_session_id,
                status=p.status,
                presence_status=p.presence_status,
                tab_switch_count=sess.tab_switch_count if sess else 0,
                away_from_desk_count=sess.away_from_desk_count if sess else 0,
                distraction_count=sess.distraction_count if sess else 0,
                focus_score=sess.focus_score if sess else 100,
                actual_focus_seconds=sess.actual_focus_seconds if sess else 0,
                joined_at=p.joined_at,
                last_seen_at=p.last_seen_at,
            )
        )
    return result


@router.get("/alerts", response_model=List[FocusClassAlertResponse])
@router.get("/classes/{class_id}/alerts", response_model=List[FocusClassAlertResponse])
def list_focus_class_alerts(
    class_id: Optional[str] = None,
    is_acknowledged: Optional[bool] = Query(None),
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db),
):
    teacher_class_ids = [
        fc.id for fc in db.query(FocusClass).filter(FocusClass.teacher_id == current_user.id).all()
    ]
    if not teacher_class_ids:
        return []
    query = db.query(FocusClassAlert).options(
        joinedload(FocusClassAlert.student),
        joinedload(FocusClassAlert.focus_class),
    ).filter(FocusClassAlert.focus_class_id.in_(teacher_class_ids))
    if class_id:
        if class_id not in teacher_class_ids:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")
        query = query.filter(FocusClassAlert.focus_class_id == class_id)
    if is_acknowledged is not None:
        query = query.filter(FocusClassAlert.is_acknowledged == is_acknowledged)
    alerts = query.order_by(FocusClassAlert.created_at.desc()).limit(100).all()
    return [_serialize_alert(a) for a in alerts]


@router.post("/alerts/{alert_id}/acknowledge", response_model=FocusClassAlertResponse)
def acknowledge_focus_alert(
    alert_id: str,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db),
):
    alert = db.query(FocusClassAlert).filter(FocusClassAlert.id == alert_id).first()
    if not alert:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Focus alert not found")
    if not alert.focus_class or alert.focus_class.teacher_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")
    alert.is_acknowledged = True
    alert.acknowledged_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(alert)
    return _serialize_alert(alert)


# ==========================================
# Real-time Presence & Distraction Reporting
# ==========================================
@router.post("/sessions/{session_id}/presence")
async def update_focus_presence(
    session_id: str,
    req: FocusPresenceUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    session = db.query(FocusSession).filter(FocusSession.id == session_id).first()
    if not session:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Focus session not found")
    if session.student_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    now = datetime.now(timezone.utc)
    if req.actual_focus_seconds is not None and req.actual_focus_seconds >= session.actual_focus_seconds:
        session.actual_focus_seconds = req.actual_focus_seconds
    if req.actual_break_seconds is not None and req.actual_break_seconds >= session.actual_break_seconds:
        session.actual_break_seconds = req.actual_break_seconds
    if req.focus_score is not None:
        session.focus_score = max(0, min(100, req.focus_score))
    session.last_presence_status = req.presence_status
    session.last_heartbeat_at = now

    if session.focus_class_id:
        part = (
            db.query(FocusClassParticipant)
            .filter(
                FocusClassParticipant.focus_class_id == session.focus_class_id,
                FocusClassParticipant.student_id == current_user.id,
            )
            .first()
        )
        if part:
            part.presence_status = req.presence_status
            part.last_seen_at = now

    db.commit()

    teacher_id = None
    if session.focus_class:
        teacher_id = session.focus_class.teacher_id
    elif session.classroom:
        teacher_id = session.classroom.teacher_id

    if teacher_id:
        await ws_manager.send_to_teacher(
            teacher_id,
            {
                "type": "focus_presence_update",
                "focus_class_id": session.focus_class_id,
                "focus_session_id": session.id,
                "student_id": current_user.id,
                "student_name": current_user.full_name,
                "presence_status": session.last_presence_status,
                "actual_focus_seconds": session.actual_focus_seconds,
                "tab_switch_count": session.tab_switch_count,
                "away_from_desk_count": session.away_from_desk_count,
                "distraction_count": session.distraction_count,
                "focus_score": session.focus_score,
                "updated_at": now.isoformat(),
            },
        )

    return {"status": "ok", "presence_status": session.last_presence_status}


@router.post("/sessions/{session_id}/distraction")
async def report_focus_distraction(
    session_id: str,
    req: FocusDistractionReportRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    session = db.query(FocusSession).filter(FocusSession.id == session_id).first()
    if not session:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Focus session not found")
    if session.student_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    now = datetime.now(timezone.utc)
    ev_type = req.event_type

    session.distraction_count = (session.distraction_count or 0) + 1
    if ev_type in ("tab_switch", "window_blur"):
        session.tab_switch_count = (session.tab_switch_count or 0) + 1
        session.last_presence_status = "tab_switched"
        severity = "high"
        alert_title = f"Focus Tab Switch Alert: {current_user.full_name}"
        default_desc = (
            f"{current_user.full_name} switched away from the Focus Class website or opened another tab "
            f"in '{session.goal_title}' (Tab switch #{session.tab_switch_count})."
        )
        notif_type = "focus_tab_switch"
    elif ev_type == "moved_from_desk":
        session.away_from_desk_count = (session.away_from_desk_count or 0) + 1
        session.last_presence_status = "moved_from_desk"
        severity = "critical"
        alert_title = f"Student Moved From Desk: {current_user.full_name}"
        default_desc = (
            f"{current_user.full_name} moved away from their desk (no face detected in webcam) "
            f"during '{session.goal_title}'."
        )
        notif_type = "focus_moved_from_desk"
    else:
        session.last_presence_status = "looking_away"
        severity = "medium"
        alert_title = f"Attention Drift: {current_user.full_name}"
        default_desc = (
            f"{current_user.full_name} appears distracted / looking away from screen "
            f"during '{session.goal_title}'."
        )
        notif_type = "focus_looking_away"

    desc = (req.description or "").strip() or default_desc
    other_distractions = max(
        0,
        session.distraction_count - session.tab_switch_count - session.away_from_desk_count,
    )
    session.focus_score = max(
        10,
        100 - session.tab_switch_count * 8 - session.away_from_desk_count * 7 - other_distractions * 4,
    )
    session.last_heartbeat_at = now

    if session.focus_class_id:
        part = (
            db.query(FocusClassParticipant)
            .filter(
                FocusClassParticipant.focus_class_id == session.focus_class_id,
                FocusClassParticipant.student_id == current_user.id,
            )
            .first()
        )
        if part:
            part.presence_status = session.last_presence_status
            part.last_seen_at = now

    # Record activity telemetry event
    event = ActivityEvent(
        id=str(uuid.uuid4()),
        student_id=current_user.id,
        classroom_id=session.classroom_id,
        session_id=session.id,
        mode="focus",
        event_category="activity_event",
        event_type=ev_type,
        source="web_client",
        severity=severity,
        occurred_at=now,
        details=req.details or {},
    )
    db.add(event)

    teacher_id = None
    class_title = session.goal_title
    if session.focus_class:
        teacher_id = session.focus_class.teacher_id
        class_title = session.focus_class.title
    elif session.classroom:
        teacher_id = session.classroom.teacher_id

    fc_alert = None
    notif = None
    if session.focus_class_id:
        fc_alert = FocusClassAlert(
            focus_class_id=session.focus_class_id,
            focus_session_id=session.id,
            student_id=current_user.id,
            alert_type=ev_type,
            severity=severity,
            description=desc,
            details={
                **(req.details or {}),
                "tab_switch_count": session.tab_switch_count,
                "away_from_desk_count": session.away_from_desk_count,
                "distraction_count": session.distraction_count,
            },
        )
        db.add(fc_alert)
        db.flush()

    if teacher_id:
        notif = Notification(
            user_id=teacher_id,
            title=alert_title,
            message=desc,
            notification_type=notif_type,
        )
        db.add(notif)
        db.flush()

    db.commit()

    if teacher_id:
        if notif:
            await ws_manager.send_to_teacher(
                teacher_id,
                {
                    "type": "new_notification",
                    "notification": {
                        "id": notif.id,
                        "title": notif.title,
                        "message": notif.message,
                        "notification_type": notif.notification_type,
                        "is_read": notif.is_read,
                        "created_at": notif.created_at.isoformat(),
                    },
                },
            )
        await ws_manager.send_to_teacher(
            teacher_id,
            {
                "type": "focus_class_alert",
                "focus_class_id": session.focus_class_id,
                "focus_session_id": session.id,
                "student_id": current_user.id,
                "student_name": current_user.full_name,
                "student_email": current_user.email,
                "class_title": class_title,
                "alert": _serialize_alert(fc_alert).model_dump(mode="json") if fc_alert else {
                    "id": event.id,
                    "focus_class_id": session.focus_class_id,
                    "focus_session_id": session.id,
                    "student_id": current_user.id,
                    "student_name": current_user.full_name,
                    "student_email": current_user.email,
                    "class_title": class_title,
                    "alert_type": ev_type,
                    "severity": severity,
                    "description": desc,
                    "is_acknowledged": False,
                    "created_at": now.isoformat(),
                },
                "tab_switch_count": session.tab_switch_count,
                "away_from_desk_count": session.away_from_desk_count,
                "distraction_count": session.distraction_count,
                "focus_score": session.focus_score,
            },
        )

    return {
        "status": "recorded",
        "event_id": event.id,
        "alert_id": fc_alert.id if fc_alert else None,
        "tab_switch_count": session.tab_switch_count,
        "away_from_desk_count": session.away_from_desk_count,
        "distraction_count": session.distraction_count,
        "focus_score": session.focus_score,
    }


# ==========================================
# Legacy & Personal Focus Session Endpoints
# ==========================================
@router.post("/sessions", response_model=FocusSessionResponse, status_code=status.HTTP_201_CREATED)
def start_focus_session(
    req: FocusSessionCreate,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.role != "student":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only students can start personal focus sessions",
        )

    session = FocusSession(
        student_id=current_user.id,
        classroom_id=req.classroom_id,
        focus_class_id=req.focus_class_id,
        goal_title=req.goal_title.strip(),
        planned_duration_minutes=req.planned_duration_minutes,
        actual_focus_seconds=0,
        actual_break_seconds=0,
        tab_switch_count=0,
        away_from_desk_count=0,
        distraction_count=0,
        focus_score=100,
        last_presence_status="focused",
        status="active",
    )
    db.add(session)
    db.commit()
    db.refresh(session)

    client_ip = request.client.host if request.client else None
    log_action(
        db,
        action="FOCUS_SESSION_STARTED",
        actor_user_id=current_user.id,
        target_resource=session.id,
        ip_address=client_ip,
        details={"goal_title": session.goal_title, "planned_minutes": session.planned_duration_minutes},
    )

    return _serialize_session(session)


@router.get("/sessions", response_model=List[FocusSessionResponse])
def list_focus_sessions(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.role == "teacher":
        sessions = (
            db.query(FocusSession)
            .filter(FocusSession.status.in_(["active", "paused"]))
            .order_by(FocusSession.started_at.desc())
            .all()
        )
        return [_serialize_session(s) for s in sessions]
    sessions = (
        db.query(FocusSession)
        .filter(FocusSession.student_id == current_user.id)
        .order_by(FocusSession.started_at.desc())
        .all()
    )
    return [_serialize_session(s) for s in sessions]


@router.get("/history", response_model=List[FocusSessionResponse])
def get_focus_history(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sessions = (
        db.query(FocusSession)
        .filter(
            FocusSession.student_id == current_user.id,
            FocusSession.status == "completed",
        )
        .order_by(FocusSession.ended_at.desc())
        .all()
    )
    return [_serialize_session(s) for s in sessions]


@router.get("/analytics", response_model=FocusAnalyticsResponse)
def get_focus_analytics(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Computes real, persisted Focus Mode analytics: daily/weekly study totals,
    break duration, completion rates, and 7-day chronological progression.
    """
    now = datetime.now(timezone.utc)
    today_start = datetime(now.year, now.month, now.day, tzinfo=timezone.utc)
    seven_days_ago = today_start - timedelta(days=6)

    base_query = db.query(FocusSession)
    if current_user.role != "teacher":
        base_query = base_query.filter(FocusSession.student_id == current_user.id)

    all_sessions = base_query.all()
    completed_sessions = [s for s in all_sessions if s.status == "completed"]
    abandoned_sessions = [s for s in all_sessions if s.status == "abandoned"]

    def to_utc(dt):
        if not dt:
            return None
        return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt

    daily_focus_seconds = sum(
        s.actual_focus_seconds
        for s in all_sessions
        if s.started_at and to_utc(s.started_at) >= today_start
    )
    weekly_focus_seconds = sum(
        s.actual_focus_seconds
        for s in all_sessions
        if s.started_at and to_utc(s.started_at) >= seven_days_ago
    )
    total_break_seconds = sum(s.actual_break_seconds for s in all_sessions)

    total_count = len(all_sessions)
    completed_count = len(completed_sessions)
    completion_rate = round((completed_count / total_count * 100.0), 1) if total_count > 0 else 100.0

    daily_trends = []
    for i in range(7):
        day_date = (seven_days_ago + timedelta(days=i)).date()
        day_sessions = [
            s
            for s in all_sessions
            if s.started_at and to_utc(s.started_at).date() == day_date
        ]
        focus_mins = sum(s.actual_focus_seconds for s in day_sessions) // 60
        break_mins = sum(s.actual_break_seconds for s in day_sessions) // 60
        daily_trends.append(
            FocusDailyTrend(
                date=day_date.strftime("%a %d"),
                focus_minutes=focus_mins,
                break_minutes=break_mins,
            )
        )

    return FocusAnalyticsResponse(
        daily_focus_seconds=daily_focus_seconds,
        weekly_focus_seconds=weekly_focus_seconds,
        total_completed_sessions=completed_count,
        total_abandoned_sessions=len(abandoned_sessions),
        total_break_seconds=total_break_seconds,
        completion_rate_percentage=completion_rate,
        daily_trends=daily_trends,
    )


@router.get("/sessions/{session_id}", response_model=FocusSessionResponse)
def get_focus_session(
    session_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    session = db.query(FocusSession).filter(FocusSession.id == session_id).first()
    if not session:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Focus session not found")

    if current_user.role != "teacher" and session.student_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    return _serialize_session(session)


@router.post("/sessions/{session_id}/pause", response_model=FocusSessionResponse)
def pause_focus_session(
    session_id: str,
    req: FocusSessionActionRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    session = db.query(FocusSession).filter(FocusSession.id == session_id).first()
    if not session:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Focus session not found")
    if session.student_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only session owner can pause focus session")

    if session.status != "active":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Cannot pause focus session in status {session.status}")

    session.status = "paused"
    session.last_presence_status = "paused"
    if req.additional_focus_seconds:
        session.actual_focus_seconds += req.additional_focus_seconds
    if req.notes:
        session.notes = req.notes

    if session.focus_class_id:
        part = (
            db.query(FocusClassParticipant)
            .filter(
                FocusClassParticipant.focus_class_id == session.focus_class_id,
                FocusClassParticipant.student_id == current_user.id,
            )
            .first()
        )
        if part:
            part.status = "paused"
            part.presence_status = "paused"

    db.commit()
    db.refresh(session)

    client_ip = request.client.host if request.client else None
    log_action(db, action="FOCUS_SESSION_PAUSED", actor_user_id=current_user.id, target_resource=session.id, ip_address=client_ip)

    return _serialize_session(session)


@router.post("/sessions/{session_id}/resume", response_model=FocusSessionResponse)
def resume_focus_session(
    session_id: str,
    req: FocusSessionActionRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    session = db.query(FocusSession).filter(FocusSession.id == session_id).first()
    if not session:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Focus session not found")
    if session.student_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only session owner can resume focus session")

    if session.status != "paused":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Cannot resume focus session in status {session.status}")

    session.status = "active"
    session.last_presence_status = "focused"
    if req.additional_break_seconds:
        session.actual_break_seconds += req.additional_break_seconds

    if session.focus_class_id:
        part = (
            db.query(FocusClassParticipant)
            .filter(
                FocusClassParticipant.focus_class_id == session.focus_class_id,
                FocusClassParticipant.student_id == current_user.id,
            )
            .first()
        )
        if part:
            part.status = "active"
            part.presence_status = "focused"

    db.commit()
    db.refresh(session)

    client_ip = request.client.host if request.client else None
    log_action(db, action="FOCUS_SESSION_RESUMED", actor_user_id=current_user.id, target_resource=session.id, ip_address=client_ip)

    return _serialize_session(session)


@router.post("/sessions/{session_id}/complete", response_model=FocusSessionResponse)
def complete_focus_session(
    session_id: str,
    req: FocusSessionActionRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    session = db.query(FocusSession).filter(FocusSession.id == session_id).first()
    if not session:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Focus session not found")
    if session.student_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only session owner can complete focus session")

    now = datetime.now(timezone.utc)
    session.status = "completed"
    session.last_presence_status = "completed"
    session.ended_at = now
    if req.additional_focus_seconds:
        session.actual_focus_seconds += req.additional_focus_seconds
    if req.additional_break_seconds:
        session.actual_break_seconds += req.additional_break_seconds
    if req.notes:
        session.notes = req.notes

    if session.focus_class_id:
        part = (
            db.query(FocusClassParticipant)
            .filter(
                FocusClassParticipant.focus_class_id == session.focus_class_id,
                FocusClassParticipant.student_id == current_user.id,
            )
            .first()
        )
        if part:
            part.status = "completed"
            part.presence_status = "completed"

    db.commit()
    db.refresh(session)

    client_ip = request.client.host if request.client else None
    log_action(
        db,
        action="FOCUS_SESSION_COMPLETED",
        actor_user_id=current_user.id,
        target_resource=session.id,
        ip_address=client_ip,
        details={"focus_seconds": session.actual_focus_seconds, "break_seconds": session.actual_break_seconds},
    )

    return _serialize_session(session)
