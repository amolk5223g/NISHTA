from datetime import datetime, timezone
from typing import List, Dict, Any, Optional
from fastapi import APIRouter, Depends, HTTPException, status, Request
from sqlalchemy.orm import Session, joinedload
from backend.app.core.database import get_db
from backend.app.core.dependencies import get_current_user, require_teacher
from backend.app.models import (
    User, ClassroomEnrollment, ExamSession, ExamParticipation, DeviceSession, Device,
    Alert, ActivityEvent, ExamMediaSession, MediaShareRequest, MediaSessionParticipant, AuditLog,
    ExamSubmission
)
from backend.app.schemas import (
    LiveKitTokenRequest, LiveKitTokenResponse, MediaShareStatusResponse
)
from backend.app.services.audit_service import log_action
from backend.app.services.webrtc_service import generate_webrtc_session_config, is_webrtc_available
from backend.app.websocket.manager import ws_manager

router = APIRouter(prefix="/media", tags=["Live WebRTC & Monitoring"])


def get_or_create_exam_media_session(db: Session, exam_id: str) -> ExamMediaSession:
    media_session = db.query(ExamMediaSession).filter(ExamMediaSession.exam_id == exam_id).first()
    if not media_session:
        room_name = f"satark-exam-{exam_id}"
        media_session = ExamMediaSession(
            exam_id=exam_id,
            room_name=room_name,
            status="active",
            created_at=datetime.now(timezone.utc)
        )
        db.add(media_session)
        db.commit()
        db.refresh(media_session)
    return media_session


@router.post("/{exam_id}/token")
def get_media_token(
    exam_id: str,
    req: Optional[LiveKitTokenRequest] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Issues role-scoped, short-lived LiveKit SFU access token for an authorized exam room.
    - Teachers receive room subscription permissions.
    - Students receive screen publication permissions (with subscription blocked).
    """
    exam = db.query(ExamSession).filter(ExamSession.id == exam_id, ExamSession.is_archived.is_(False)).first()
    if not exam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found")

    room_name = f"satark-exam-{exam.id}"
    media_session = get_or_create_exam_media_session(db, exam.id)

    if current_user.role == "teacher":
        if exam.teacher_id != current_user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied: Not your exam")
        can_pub = False
        can_sub = True
    else:
        # Student authorization
        enrollment = db.query(ClassroomEnrollment).filter(
            ClassroomEnrollment.classroom_id == exam.classroom_id,
            ClassroomEnrollment.student_id == current_user.id
        ).first()
        if not enrollment:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not enrolled in this classroom cohort")

        participation = db.query(ExamParticipation).filter(
            ExamParticipation.exam_id == exam.id,
            ExamParticipation.student_id == current_user.id
        ).first()
        if not participation:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access code verification required before starting proctoring media")

        if exam.status not in ["active", "scheduled"]:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Exam media unavailable in '{exam.status}' status")

        existing_sub = db.query(ExamSubmission).filter(
            ExamSubmission.exam_id == exam.id,
            ExamSubmission.student_id == current_user.id
        ).first()
        if existing_sub:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Examination already submitted; media stream closed.")

        can_pub = True
        can_sub = False  # Privacy: Students cannot subscribe to other students' screens

    # Register participant
    participant = db.query(MediaSessionParticipant).filter(
        MediaSessionParticipant.exam_id == exam.id,
        MediaSessionParticipant.user_id == current_user.id
    ).first()

    now = datetime.now(timezone.utc)
    if participant:
        participant.connection_status = "connected"
        participant.left_at = None
    else:
        participant = MediaSessionParticipant(
            exam_id=exam.id,
            user_id=current_user.id,
            role=current_user.role,
            is_sharing_screen=False,
            is_camera_on=False,
            connection_status="connected",
            joined_at=now
        )
        db.add(participant)
    db.commit()

    token_data = generate_webrtc_session_config(
        user_id=current_user.id,
        user_name=current_user.full_name,
        role=current_user.role,
        room_name=room_name,
        exam_id=exam.id,
        can_publish=can_pub,
        can_subscribe=can_sub
    )

    return token_data


@router.get("/{exam_id}/overview")
def get_monitoring_overview(
    exam_id: str,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db)
):
    """
    Returns full multi-student live monitoring telemetry for the teacher live workspace.
    Includes connection status, device metadata, screen sharing state, and recent alerts.
    """
    exam = db.query(ExamSession).filter(ExamSession.id == exam_id, ExamSession.is_archived.is_(False)).first()
    if not exam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found")
    if exam.teacher_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    media_session = get_or_create_exam_media_session(db, exam.id)

    # All enrolled students eager-loaded with student profile (avoids N+1 queries)
    enrollments = (
        db.query(ClassroomEnrollment)
        .options(
            joinedload(ClassroomEnrollment.student).joinedload(User.student_profile)
        )
        .filter(ClassroomEnrollment.classroom_id == exam.classroom_id)
        .all()
    )

    # Query device sessions for this exam
    device_sessions = (
        db.query(DeviceSession)
        .options(joinedload(DeviceSession.device))
        .filter(
            DeviceSession.session_id == str(exam_id),
            DeviceSession.is_active == True
        )
        .all()
    )
    device_by_student = {str(ds.student_id): ds.device for ds in device_sessions if ds.device}

    # Query active media share requests
    share_requests = db.query(MediaShareRequest).filter(
        MediaShareRequest.exam_id == exam.id
    ).all()
    request_by_student = {str(sr.student_id): sr for sr in share_requests}

    # Query media participants
    participants = db.query(MediaSessionParticipant).filter(
        MediaSessionParticipant.exam_id == exam.id
    ).all()
    participant_by_student = {str(p.user_id): p for p in participants}

    # Query alerts for this exam
    alerts = db.query(Alert).filter(Alert.session_id == exam.id).order_by(Alert.created_at.asc()).all()
    alerts_by_student: Dict[str, List[Alert]] = {}
    for a in alerts:
        alerts_by_student.setdefault(str(a.student_id), []).append(a)

    # Batch query submissions & activity events for this exam (eliminates per-student N+1 queries)
    submissions = db.query(ExamSubmission).filter(
        ExamSubmission.exam_id == str(exam_id)
    ).all()
    submission_by_student = {str(s.student_id): s for s in submissions}

    exam_events = (
        db.query(ActivityEvent)
        .filter(ActivityEvent.session_id == str(exam_id))
        .order_by(ActivityEvent.occurred_at.desc())
        .all()
    )
    last_event_by_student: Dict[str, ActivityEvent] = {}
    tab_switch_count_by_student: Dict[str, int] = {}
    for ev in exam_events:
        sid = str(ev.student_id)
        if sid not in last_event_by_student:
            last_event_by_student[sid] = ev
        if ev.event_type == "tab_switch":
            tab_switch_count_by_student[sid] = tab_switch_count_by_student.get(sid, 0) + 1

    student_cards = []
    sharing_count = 0
    connected_count = 0

    for en in enrollments:
        student = en.student
        if not student:
            continue

        student_id_str = str(student.id)
        dev = device_by_student.get(student_id_str)
        part = participant_by_student.get(student_id_str)
        req_obj = request_by_student.get(student_id_str)
        st_alerts = alerts_by_student.get(student_id_str, [])

        is_sharing = bool(part and part.is_sharing_screen)
        is_camera = bool(part and (part.is_camera_on or getattr(part, "is_camera_streaming", False)))
        raw_cam_status = getattr(part, "camera_status", None) if part else None
        if raw_cam_status in ("enabled", "disabled", "unavailable"):
            camera_status = "enabled" if is_camera else raw_cam_status
        else:
            camera_status = "enabled" if is_camera else "disabled"

        if is_sharing or is_camera:
            sharing_count += 1

        conn_status = "offline"
        if part and part.connection_status == "connected":
            conn_status = "connected"
            connected_count += 1
        elif dev and dev.status == "connected":
            conn_status = "connected"
            connected_count += 1

        share_status = "not_started"
        if req_obj:
            share_status = req_obj.status
        if is_sharing:
            share_status = "sharing"
        elif is_camera:
            share_status = "camera_active"

        last_event = last_event_by_student.get(student_id_str)
        usn_val = student.student_profile.usn if student.student_profile else None
        roll_num = (
            usn_val
            or (student.student_profile.student_id_number if student.student_profile else None)
            or "N/A"
        )

        tab_switch_count = tab_switch_count_by_student.get(student_id_str, 0)
        sub = submission_by_student.get(student_id_str)

        is_locked = (tab_switch_count >= 3) and (sub is None)

        exam_status = "offline"
        if sub:
            exam_status = "submitted"
        elif is_locked:
            exam_status = "blocked"
        elif tab_switch_count == 2:
            exam_status = "warning_2"
        elif tab_switch_count == 1:
            exam_status = "warning_1"
        elif conn_status == "connected":
            exam_status = "active"

        student_cards.append({
            "student_id": student.id,
            "student_name": student.full_name,
            "email": student.email,
            "usn": usn_val,
            "roll_number": roll_num,
            "device_id": dev.id if dev else None,
            "device_hostname": dev.hostname if dev else None,
            "os_type": dev.os_type if dev else "browser",
            "os_version": dev.os_version if dev else None,
            "connection_status": conn_status,
            "is_sharing_screen": is_sharing,
            "is_camera_on": is_camera,
            "is_camera_streaming": is_camera,
            "camera_status": camera_status,
            "share_status": share_status,
            "alert_count": len(st_alerts),
            "unacknowledged_alerts": sum(1 for a in st_alerts if not a.is_acknowledged),
            "tab_switch_count": tab_switch_count,
            "is_locked": is_locked,
            "exam_status": exam_status,
            "is_submitted": bool(sub),
            "score": sub.score if sub else None,
            "total_marks": sub.total_marks if sub else None,
            "last_activity_at": last_event.occurred_at.isoformat() if last_event else None,
            "recent_alerts": [
                {
                    "id": a.id,
                    "alert_type": a.alert_type,
                    "severity": a.severity,
                    "description": a.description,
                    "is_acknowledged": a.is_acknowledged,
                    "created_at": a.created_at.isoformat()
                } for a in st_alerts[-5:]
            ]
        })

    return {
        "exam_id": exam.id,
        "title": exam.title,
        "classroom_id": exam.classroom_id,
        "exam_code": exam.exam_code,
        "status": exam.status,
        "duration_minutes": exam.duration_minutes,
        "actual_start": exam.actual_start.isoformat() if exam.actual_start else None,
        "room_name": media_session.room_name,
        "is_livekit_configured": False,
        "is_webrtc_configured": is_webrtc_available(),
        "total_enrolled": len(enrollments),
        "connected_count": connected_count,
        "active_streamers": sharing_count,
        "total_alerts": len(alerts),
        "students": student_cards
    }


@router.post("/{exam_id}/request-share")
async def request_student_screen_share(
    exam_id: str,
    payload: Dict[str, Any],
    request: Request,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db)
):
    """
    Teacher explicitly requests a student (or all students) to initiate browser screen sharing.
    Dispatches real-time WebSocket prompt to the student portal.
    """
    exam = db.query(ExamSession).filter(ExamSession.id == exam_id).first()
    if not exam or exam.teacher_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    target_student_id = payload.get("student_id")
    now = datetime.now(timezone.utc)

    target_ids = []
    if target_student_id:
        target_ids.append(str(target_student_id))
    else:
        # Request all enrolled students
        enrollments = db.query(ClassroomEnrollment).filter(ClassroomEnrollment.classroom_id == exam.classroom_id).all()
        target_ids = [str(e.student_id) for e in enrollments]

    for st_id in target_ids:
        req_record = db.query(MediaShareRequest).filter(
            MediaShareRequest.exam_id == exam.id,
            MediaShareRequest.student_id == st_id
        ).first()
        if req_record:
            req_record.status = "pending"
            req_record.requested_at = now
            req_record.responded_at = None
        else:
            req_record = MediaShareRequest(
                exam_id=exam.id,
                student_id=st_id,
                teacher_id=current_user.id,
                status="pending",
                requested_at=now
            )
            db.add(req_record)

        # Send WebSocket request to student
        await ws_manager.send_to_student(st_id, {
            "type": "screen_share_request",
            "exam_id": exam.id,
            "exam_title": exam.title,
            "teacher_id": current_user.id,
            "teacher_name": current_user.full_name,
            "timestamp": now.isoformat()
        })

    db.commit()

    client_ip = request.client.host if request.client else None
    log_action(
        db,
        action="SCREEN_SHARE_REQUESTED_BY_TEACHER",
        actor_user_id=current_user.id,
        target_resource=exam.id,
        ip_address=client_ip,
        details={"targets": target_ids}
    )

    return {"message": f"Screen share request dispatched to {len(target_ids)} student(s)"}


@router.post("/{exam_id}/share-response")
async def respond_to_share_request(
    exam_id: str,
    payload: Dict[str, Any],
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Student submits explicit consent response (approved or rejected) for screen sharing.
    """
    if current_user.role != "student":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Students only")

    exam = db.query(ExamSession).filter(ExamSession.id == exam_id).first()
    if not exam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found")

    participation = db.query(ExamParticipation).filter(
        ExamParticipation.exam_id == exam.id,
        ExamParticipation.student_id == current_user.id
    ).first()
    if not participation:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access code verification required")

    approved = bool(payload.get("approved"))
    status_str = "approved" if approved else "rejected"
    now = datetime.now(timezone.utc)

    req_record = db.query(MediaShareRequest).filter(
        MediaShareRequest.exam_id == exam.id,
        MediaShareRequest.student_id == current_user.id
    ).first()

    if req_record:
        req_record.status = status_str
        req_record.responded_at = now
    else:
        req_record = MediaShareRequest(
            exam_id=exam.id,
            student_id=current_user.id,
            teacher_id=exam.teacher_id,
            status=status_str,
            requested_at=now,
            responded_at=now
        )
        db.add(req_record)
    db.commit()

    # Inform teacher via WebSocket
    await ws_manager.send_to_teacher(exam.teacher_id, {
        "type": "screen_share_consent_response",
        "exam_id": exam.id,
        "student_id": current_user.id,
        "student_name": current_user.full_name,
        "approved": approved,
        "timestamp": now.isoformat()
    })

    client_ip = request.client.host if request.client else None
    log_action(
        db,
        action="SCREEN_SHARE_CONSENT_" + ("APPROVED" if approved else "REJECTED"),
        actor_user_id=current_user.id,
        target_resource=exam.id,
        ip_address=client_ip
    )

    return {"status": status_str, "student_id": current_user.id}


@router.post("/{exam_id}/stream-state")
async def update_stream_state(
    exam_id: str,
    payload: Dict[str, Any],
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Student publishes live track status: 'sharing' or 'stopped'.
    Maintains server state and notifies teacher live grid immediately.
    """
    exam = db.query(ExamSession).filter(ExamSession.id == exam_id, ExamSession.is_archived.is_(False)).first()
    if not exam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found")

    if current_user.role == "student":
        participation = db.query(ExamParticipation).filter(
            ExamParticipation.exam_id == exam.id,
            ExamParticipation.student_id == current_user.id
        ).first()
        if not participation:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access code verification required")

    now = datetime.now(timezone.utc)
    participant = db.query(MediaSessionParticipant).filter(
        MediaSessionParticipant.exam_id == exam.id,
        MediaSessionParticipant.user_id == current_user.id
    ).first()

    has_submitted = False
    if current_user.role == "student":
        has_submitted = bool(db.query(ExamSubmission.id).filter(
            ExamSubmission.exam_id == exam.id,
            ExamSubmission.student_id == current_user.id
        ).first())

    force_disconnected = (
        payload.get("connection_status") == "disconnected"
        or exam.status == "ended"
        or has_submitted
    )

    raw_camera_status = str(payload.get("camera_status") or "").strip().lower()
    if raw_camera_status not in ("enabled", "disabled", "unavailable"):
        raw_camera_status = ""

    if force_disconnected:
        effective_sharing = False
        effective_camera = False
        effective_cam_status = "disabled"
        if participant:
            participant.is_sharing_screen = False
            participant.is_camera_on = False
            participant.is_camera_streaming = False
            participant.camera_status = "disabled"
            participant.connection_status = "disconnected"
            participant.left_at = now
        else:
            participant = MediaSessionParticipant(
                exam_id=exam.id,
                user_id=current_user.id,
                role=current_user.role,
                is_sharing_screen=False,
                is_camera_on=False,
                is_camera_streaming=False,
                camera_status="disabled",
                connection_status="disconnected",
                left_at=now,
            )
            db.add(participant)
    elif not participant:
        effective_sharing = bool(payload.get("is_sharing", False))
        effective_camera = bool(payload.get("is_camera", payload.get("is_camera_streaming", False)))
        effective_cam_status = raw_camera_status or ("enabled" if effective_camera else "disabled")
        participant = MediaSessionParticipant(
            exam_id=exam.id,
            user_id=current_user.id,
            role=current_user.role,
            is_sharing_screen=effective_sharing,
            is_camera_on=effective_camera,
            is_camera_streaming=bool(payload.get("is_camera_streaming", effective_camera)),
            camera_status=effective_cam_status,
            connection_status="connected" if (effective_sharing or effective_camera or effective_cam_status == "unavailable") else "idle"
        )
        db.add(participant)
    else:
        if "is_sharing" in payload:
            participant.is_sharing_screen = bool(payload.get("is_sharing"))
        if "is_camera" in payload or "is_camera_streaming" in payload:
            cam_flag = bool(payload.get("is_camera", payload.get("is_camera_streaming", False)))
            participant.is_camera_on = cam_flag
            participant.is_camera_streaming = bool(payload.get("is_camera_streaming", cam_flag))
            participant.camera_status = raw_camera_status or ("enabled" if cam_flag else "disabled")
        elif raw_camera_status:
            participant.camera_status = raw_camera_status
            if raw_camera_status != "enabled":
                participant.is_camera_on = False
                participant.is_camera_streaming = False

        effective_sharing = bool(participant.is_sharing_screen)
        effective_camera = bool(participant.is_camera_on or participant.is_camera_streaming)
        effective_cam_status = participant.camera_status or ("enabled" if effective_camera else "disabled")
        if effective_sharing or effective_camera or payload.get("connection_status") == "connected":
            participant.connection_status = "connected"
            participant.left_at = None
        elif effective_cam_status == "unavailable":
            participant.connection_status = "connected"
            participant.left_at = None
        else:
            participant.connection_status = "idle"

    # Also update request record
    req_record = db.query(MediaShareRequest).filter(
        MediaShareRequest.exam_id == exam.id,
        MediaShareRequest.student_id == current_user.id
    ).first()
    if req_record:
        req_record.status = "sharing" if (effective_sharing or effective_camera) else "stopped"

    db.commit()

    # Notify teacher dashboard over WebSocket
    await ws_manager.send_to_teacher(exam.teacher_id, {
        "type": "student_stream_state",
        "exam_id": exam.id,
        "student_id": current_user.id,
        "student_name": current_user.full_name,
        "is_sharing_screen": effective_sharing,
        "is_camera_on": effective_camera,
        "is_camera_streaming": bool(participant.is_camera_streaming),
        "camera_status": effective_cam_status,
        "connection_status": participant.connection_status,
        "timestamp": now.isoformat()
    })

    return {
        "is_sharing": effective_sharing,
        "is_camera": effective_camera,
        "is_camera_streaming": bool(participant.is_camera_streaming),
        "camera_status": effective_cam_status,
        "student_id": current_user.id,
    }


@router.post("/{exam_id}/broadcast")
async def broadcast_announcement(
    exam_id: str,
    payload: Dict[str, Any],
    request: Request,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db)
):
    """
    Teacher broadcasts an examination announcement or instruction to all participating students.
    """
    exam = db.query(ExamSession).filter(ExamSession.id == exam_id).first()
    if not exam or exam.teacher_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    message_text = payload.get("message", "").strip()
    if not message_text:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Message cannot be empty")

    now = datetime.now(timezone.utc)
    announcement_payload = {
        "type": "exam_announcement",
        "exam_id": exam.id,
        "exam_title": exam.title,
        "teacher_name": current_user.full_name,
        "message": message_text,
        "priority": payload.get("priority", "normal"),
        "timestamp": now.isoformat()
    }

    # Broadcast to all students in classroom
    enrollments = db.query(ClassroomEnrollment).filter(ClassroomEnrollment.classroom_id == exam.classroom_id).all()
    for en in enrollments:
        await ws_manager.send_to_student(en.student_id, announcement_payload)

    client_ip = request.client.host if request.client else None
    log_action(
        db,
        action="TEACHER_EXAM_ANNOUNCEMENT",
        actor_user_id=current_user.id,
        target_resource=exam.id,
        ip_address=client_ip,
        details={"message": message_text}
    )

    return {"message": "Announcement broadcast successfully", "recipient_count": len(enrollments)}

