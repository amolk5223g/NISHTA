import uuid
from datetime import datetime, timezone
from typing import Tuple, Optional
from fastapi import HTTPException, status
from sqlalchemy.orm import Session
from backend.app.schemas import EventEnvelope
from backend.app.models import ActivityEvent, Device, Alert
from backend.app.services.rule_engine import evaluate_event_rules


def _normalize_uuid(raw_id: str) -> str:
    """Return canonical UUID string; deterministically map custom non-UUID IDs via UUIDv5."""
    raw_str = str(raw_id or "").strip()
    if not raw_str:
        return str(uuid.uuid4())
    try:
        return str(uuid.UUID(raw_str))
    except (ValueError, TypeError, AttributeError):
        return str(uuid.uuid5(uuid.NAMESPACE_OID, raw_str))


def ingest_event_envelope(
    db: Session,
    envelope: EventEnvelope,
    raise_on_duplicate: bool = True
) -> Tuple[Optional[ActivityEvent], bool, Optional[Alert]]:
    """
    Ingests, validates, and persists a unified event envelope.
    Enforces deduplication on event_id.
    Updates device status.
    Executes rule engine.
    """
    normalized_event_id = _normalize_uuid(envelope.event_id)
    device_id = envelope.device_id or None

    # 1. Deduplication check
    existing = db.query(ActivityEvent).filter(ActivityEvent.id == normalized_event_id).first()
    if existing:
        if raise_on_duplicate:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Duplicate event_id rejected: {envelope.event_id}"
            )
        return existing, False, None

    # 2. Update device status if device exists
    if device_id:
        device = db.query(Device).filter(Device.id == device_id).first()
        if device:
            device.last_heartbeat_at = datetime.now(timezone.utc)
            device.status = "connected"
            db.add(device)

    event_details = dict(envelope.details or {})
    if normalized_event_id != str(envelope.event_id):
        event_details.setdefault("raw_event_id", str(envelope.event_id))

    # 3. Persist Event
    event_model = ActivityEvent(
        id=normalized_event_id,
        device_id=device_id,
        student_id=envelope.student_id,
        classroom_id=envelope.classroom_id,
        session_id=envelope.session_id,
        mode=envelope.mode,
        event_category=envelope.type,
        event_type=envelope.event_type,
        source=envelope.source,
        severity=envelope.severity,
        occurred_at=envelope.occurred_at,
        details=event_details
    )
    db.add(event_model)
    db.commit()
    db.refresh(event_model)

    # 4. Evaluate Rules (generates Alert for Exam or Nudge for Focus)
    alert = evaluate_event_rules(db, event_model)

    return event_model, True, alert

