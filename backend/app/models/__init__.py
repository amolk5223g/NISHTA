import uuid
from datetime import datetime, timezone
from sqlalchemy import (
    Column, String, Integer, Boolean, DateTime, Text, JSON, ForeignKey, UniqueConstraint, Index
)
from sqlalchemy.types import TypeDecorator, CHAR
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import relationship
from backend.app.core.database import Base


class GUID(TypeDecorator):
    """Platform-independent GUID type.
    Stores UUID as String(36) for full cross-dialect compatibility with User.id and other tables.
    """
    impl = String(36)
    cache_ok = True

    def load_dialect_impl(self, dialect):
        if dialect.name == "postgresql":
            return dialect.type_descriptor(PG_UUID(as_uuid=False))
        return dialect.type_descriptor(String(36))

    def process_bind_param(self, value, dialect):
        if value is None:
            return value
        return str(value)

    def process_result_value(self, value, dialect):
        if value is None:
            return value
        return str(value)


def generate_uuid() -> str:
    return str(uuid.uuid4())


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "profiles"

    id = Column(GUID(), primary_key=True, default=generate_uuid)
    email = Column(String(255), unique=True, nullable=False, index=True)
    hashed_password = Column(String(255), nullable=True)
    full_name = Column(String(120), nullable=False)
    role = Column(String(20), nullable=False, index=True)  # 'teacher' or 'student'
    phone_number = Column(String(30), nullable=True)
    is_active = Column(Boolean, default=True, nullable=False)
    face_enrolled = Column(Boolean, default=False, nullable=False)
    face_biometric_data = Column(Text, nullable=True)
    face_recovery_code_hash = Column(String(255), nullable=True)
    created_at = Column(DateTime, default=utc_now, nullable=False)
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)

    # Relationships
    student_profile = relationship("StudentProfile", back_populates="user", uselist=False, cascade="all, delete-orphan")
    teacher_profile = relationship("TeacherProfile", back_populates="user", uselist=False, cascade="all, delete-orphan")
    owned_classrooms = relationship("Classroom", back_populates="teacher", foreign_keys="Classroom.teacher_id")
    enrollments = relationship("ClassroomEnrollment", back_populates="student", cascade="all, delete-orphan")
    devices = relationship("Device", back_populates="owner")
    proctored_exams = relationship("ExamSession", back_populates="teacher", foreign_keys="ExamSession.teacher_id")
    focus_sessions = relationship("FocusSession", back_populates="student", cascade="all, delete-orphan")
    notifications = relationship("Notification", back_populates="user", cascade="all, delete-orphan")
    question_banks = relationship("QuestionBank", back_populates="teacher", cascade="all, delete-orphan")


class StudentProfile(Base):
    __tablename__ = "student_profiles"

    id = Column(GUID(), primary_key=True, default=generate_uuid)
    user_id = Column(GUID(), ForeignKey("profiles.id", ondelete="CASCADE"), unique=True, nullable=False, index=True)
    usn = Column(String(50), unique=True, nullable=True, index=True)  # University Seat Number
    student_id_number = Column(String(50), nullable=True)  # synced with USN
    phone_number = Column(String(30), nullable=True)
    college_name = Column(String(150), nullable=True)
    department = Column(String(100), nullable=True)
    branch_or_major = Column(String(100), nullable=True)
    division = Column(String(20), nullable=True)
    semester = Column(Integer, nullable=True)
    avatar_url = Column(String(500), nullable=True)
    created_at = Column(DateTime, default=utc_now, nullable=False)
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)

    user = relationship("User", back_populates="student_profile")


class TeacherProfile(Base):
    __tablename__ = "teacher_profiles"

    id = Column(GUID(), primary_key=True, default=generate_uuid)
    user_id = Column(GUID(), ForeignKey("profiles.id", ondelete="CASCADE"), unique=True, nullable=False, index=True)
    faculty_id = Column(String(50), unique=True, nullable=True, index=True)  # Teacher / Faculty ID
    phone_number = Column(String(30), nullable=True)
    college_name = Column(String(150), nullable=True)
    department = Column(String(100), nullable=True)
    designation = Column(String(100), nullable=True)
    avatar_url = Column(String(500), nullable=True)
    created_at = Column(DateTime, default=utc_now, nullable=False)
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)

    user = relationship("User", back_populates="teacher_profile")


class Classroom(Base):
    __tablename__ = "classrooms"

    id = Column(GUID(), primary_key=True, default=generate_uuid)
    teacher_id = Column(GUID(), ForeignKey("profiles.id", ondelete="RESTRICT"), nullable=False, index=True)
    title = Column(String(150), nullable=False)
    subject_code = Column(String(30), nullable=True)
    description = Column(Text, nullable=True)
    join_code = Column(String(8), unique=True, nullable=False, index=True)
    join_code_hash = Column(String(128), nullable=True)
    is_join_code_enabled = Column(Boolean, default=True, nullable=False)
    is_archived = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime, default=utc_now, nullable=False)

    teacher = relationship("User", back_populates="owned_classrooms", foreign_keys=[teacher_id])
    enrollments = relationship("ClassroomEnrollment", back_populates="classroom", cascade="all, delete-orphan")
    exams = relationship("ExamSession", back_populates="classroom")
    focus_sessions = relationship("FocusSession", back_populates="classroom")
    focus_classes = relationship("FocusClass", back_populates="classroom", cascade="all, delete-orphan")
    notes = relationship("ClassNote", back_populates="classroom", cascade="all, delete-orphan")


class ClassroomEnrollment(Base):
    __tablename__ = "classroom_enrollments"

    id = Column(GUID(), primary_key=True, default=generate_uuid)
    classroom_id = Column(GUID(), ForeignKey("classrooms.id", ondelete="CASCADE"), nullable=False, index=True)
    student_id = Column(GUID(), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    enrolled_at = Column(DateTime, default=utc_now, nullable=False)

    __table_args__ = (
        UniqueConstraint("classroom_id", "student_id", name="uq_classroom_student"),
    )

    classroom = relationship("Classroom", back_populates="enrollments")
    student = relationship("User", back_populates="enrollments")


class Device(Base):
    __tablename__ = "devices"

    id = Column(GUID(), primary_key=True, default=generate_uuid)
    hardware_uuid = Column(String(100), unique=True, nullable=False, index=True)
    hostname = Column(String(120), nullable=True)
    os_type = Column(String(20), nullable=False)  # 'windows', 'linux', 'macos'
    os_version = Column(String(50), nullable=True)
    agent_version = Column(String(20), nullable=False)
    owner_user_id = Column(GUID(), ForeignKey("profiles.id", ondelete="SET NULL"), nullable=True, index=True)
    last_heartbeat_at = Column(DateTime, nullable=True)
    status = Column(String(20), default="offline", nullable=False, index=True)  # 'connected', 'inactive', 'offline'
    created_at = Column(DateTime, default=utc_now, nullable=False)

    owner = relationship("User", back_populates="devices")
    sessions = relationship("DeviceSession", back_populates="device", cascade="all, delete-orphan")
    events = relationship("ActivityEvent", back_populates="device")


class DeviceSession(Base):
    __tablename__ = "device_sessions"

    id = Column(GUID(), primary_key=True, default=generate_uuid)
    device_id = Column(GUID(), ForeignKey("devices.id", ondelete="RESTRICT"), nullable=False, index=True)
    student_id = Column(GUID(), ForeignKey("profiles.id", ondelete="RESTRICT"), nullable=False, index=True)
    session_id = Column(String(36), nullable=False, index=True)  # exam_sessions.id or focus_sessions.id
    mode = Column(String(10), nullable=False)  # 'exam' or 'focus'
    connected_at = Column(DateTime, default=utc_now, nullable=False)
    disconnected_at = Column(DateTime, nullable=True)
    is_active = Column(Boolean, default=True, nullable=False)

    device = relationship("Device", back_populates="sessions")
    student = relationship("User")


class ExamSession(Base):
    __tablename__ = "exam_sessions"

    id = Column(GUID(), primary_key=True, default=generate_uuid)
    classroom_id = Column(GUID(), ForeignKey("classrooms.id", ondelete="RESTRICT"), nullable=False, index=True)
    teacher_id = Column(GUID(), ForeignKey("profiles.id", ondelete="RESTRICT"), nullable=False, index=True)
    title = Column(String(150), nullable=False)
    description = Column(Text, nullable=True)
    exam_code = Column(String(10), unique=True, nullable=False, index=True)
    exam_code_hash = Column(String(128), nullable=True)
    is_access_code_enabled = Column(Boolean, default=True, nullable=False)
    duration_minutes = Column(Integer, default=60, nullable=False)
    scheduled_start = Column(DateTime, nullable=False)
    actual_start = Column(DateTime, nullable=True)
    actual_end = Column(DateTime, nullable=True)
    status = Column(String(20), default="draft", nullable=False, index=True)  # 'draft', 'scheduled', 'active', 'paused', 'ended'
    exam_type = Column(String(20), default="normal", nullable=False, index=True)  # 'normal' or 'lab'
    policy_config = Column(JSON, default=dict, nullable=False)  # Configurable rules (window_blur, blacklist, etc.)
    is_results_published = Column(Boolean, default=False, nullable=False)
    passing_percentage = Column(Integer, default=40, nullable=False)
    is_archived = Column(Boolean, default=False, nullable=False, index=True)
    archived_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=utc_now, nullable=False)

    classroom = relationship("Classroom", back_populates="exams")
    teacher = relationship("User", back_populates="proctored_exams", foreign_keys=[teacher_id])
    alerts = relationship("Alert", back_populates="exam", cascade="all, delete-orphan")
    questions = relationship("ExamQuestion", back_populates="exam", cascade="all, delete-orphan", order_by="ExamQuestion.order_num")
    submissions = relationship("ExamSubmission", back_populates="exam", cascade="all, delete-orphan")
    snapshots = relationship("ExamQuestionSnapshot", back_populates="exam", cascade="all, delete-orphan")
    media_session = relationship("ExamMediaSession", back_populates="exam", uselist=False, cascade="all, delete-orphan")
    media_requests = relationship("MediaShareRequest", back_populates="exam", cascade="all, delete-orphan")
    media_participants = relationship("MediaSessionParticipant", back_populates="exam", cascade="all, delete-orphan")
    participations = relationship("ExamParticipation", back_populates="exam", cascade="all, delete-orphan")


class ExamParticipation(Base):
    __tablename__ = "exam_participations"

    id = Column(GUID(), primary_key=True, default=generate_uuid)
    exam_id = Column(GUID(), ForeignKey("exam_sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    student_id = Column(GUID(), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    device_id = Column(GUID(), ForeignKey("devices.id", ondelete="SET NULL"), nullable=True)
    status = Column(String(20), default="joined", nullable=False)  # 'joined', 'submitted', 'locked'
    access_verified_at = Column(DateTime, default=utc_now, nullable=False)
    joined_at = Column(DateTime, default=utc_now, nullable=False)

    __table_args__ = (
        UniqueConstraint("exam_id", "student_id", name="uq_exam_student_participation"),
    )

    exam = relationship("ExamSession", back_populates="participations")
    student = relationship("User")


class FocusSession(Base):
    __tablename__ = "focus_sessions"

    id = Column(GUID(), primary_key=True, default=generate_uuid)
    student_id = Column(GUID(), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    classroom_id = Column(GUID(), ForeignKey("classrooms.id", ondelete="SET NULL"), nullable=True, index=True)
    focus_class_id = Column(GUID(), ForeignKey("focus_classes.id", ondelete="SET NULL"), nullable=True, index=True)
    goal_title = Column(String(200), nullable=False)
    planned_duration_minutes = Column(Integer, default=25, nullable=False)
    actual_focus_seconds = Column(Integer, default=0, nullable=False)
    actual_break_seconds = Column(Integer, default=0, nullable=False)
    tab_switch_count = Column(Integer, default=0, nullable=False)
    away_from_desk_count = Column(Integer, default=0, nullable=False)
    distraction_count = Column(Integer, default=0, nullable=False)
    focus_score = Column(Integer, default=100, nullable=False)
    last_presence_status = Column(String(30), default="focused", nullable=False)
    last_heartbeat_at = Column(DateTime, nullable=True)
    status = Column(String(20), default="active", nullable=False, index=True)  # 'active', 'paused', 'completed', 'abandoned'
    started_at = Column(DateTime, default=utc_now, nullable=False)
    ended_at = Column(DateTime, nullable=True)
    notes = Column(Text, nullable=True)

    student = relationship("User", back_populates="focus_sessions")
    classroom = relationship("Classroom", back_populates="focus_sessions")
    focus_class = relationship("FocusClass", back_populates="sessions")


class FocusClass(Base):
    __tablename__ = "focus_classes"

    id = Column(GUID(), primary_key=True, default=generate_uuid)
    classroom_id = Column(GUID(), ForeignKey("classrooms.id", ondelete="CASCADE"), nullable=False, index=True)
    teacher_id = Column(GUID(), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(150), nullable=False)
    description = Column(Text, nullable=True)
    class_code = Column(String(12), unique=True, nullable=False, index=True)
    duration_minutes = Column(Integer, default=45, nullable=False)
    require_camera = Column(Boolean, default=True, nullable=False)
    allow_tab_switch = Column(Boolean, default=False, nullable=False)
    status = Column(String(20), default="waiting", nullable=False, index=True)  # 'waiting', 'active', 'ended'
    started_at = Column(DateTime, nullable=True)
    ended_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=utc_now, nullable=False)

    classroom = relationship("Classroom", back_populates="focus_classes")
    teacher = relationship("User", foreign_keys=[teacher_id])
    sessions = relationship("FocusSession", back_populates="focus_class")
    participants = relationship("FocusClassParticipant", back_populates="focus_class", cascade="all, delete-orphan")
    alerts = relationship("FocusClassAlert", back_populates="focus_class", cascade="all, delete-orphan")


class FocusClassParticipant(Base):
    __tablename__ = "focus_class_participants"

    id = Column(GUID(), primary_key=True, default=generate_uuid)
    focus_class_id = Column(GUID(), ForeignKey("focus_classes.id", ondelete="CASCADE"), nullable=False, index=True)
    student_id = Column(GUID(), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    focus_session_id = Column(GUID(), ForeignKey("focus_sessions.id", ondelete="SET NULL"), nullable=True)
    status = Column(String(30), default="joined", nullable=False)  # 'joined', 'active', 'paused', 'completed'
    presence_status = Column(String(30), default="waiting", nullable=False)  # 'waiting', 'focused', 'looking_away', 'moved_from_desk', 'tab_switched', 'completed'
    joined_at = Column(DateTime, default=utc_now, nullable=False)
    last_seen_at = Column(DateTime, default=utc_now, nullable=False)

    __table_args__ = (
        UniqueConstraint("focus_class_id", "student_id", name="uq_focus_class_student"),
    )

    focus_class = relationship("FocusClass", back_populates="participants")
    student = relationship("User", foreign_keys=[student_id])
    focus_session = relationship("FocusSession", foreign_keys=[focus_session_id])


class FocusClassAlert(Base):
    __tablename__ = "focus_class_alerts"

    id = Column(GUID(), primary_key=True, default=generate_uuid)
    focus_class_id = Column(GUID(), ForeignKey("focus_classes.id", ondelete="CASCADE"), nullable=False, index=True)
    focus_session_id = Column(GUID(), ForeignKey("focus_sessions.id", ondelete="SET NULL"), nullable=True, index=True)
    student_id = Column(GUID(), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    alert_type = Column(String(50), nullable=False)  # 'tab_switch', 'window_blur', 'moved_from_desk', 'looking_away'
    severity = Column(String(20), default="high", nullable=False)
    description = Column(Text, nullable=False)
    details = Column(JSON, default=dict, nullable=True)
    is_acknowledged = Column(Boolean, default=False, nullable=False, index=True)
    acknowledged_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=utc_now, nullable=False)

    focus_class = relationship("FocusClass", back_populates="alerts")
    focus_session = relationship("FocusSession", foreign_keys=[focus_session_id])
    student = relationship("User", foreign_keys=[student_id])


class ActivityEvent(Base):
    __tablename__ = "activity_events"

    id = Column(GUID(), primary_key=True)  # event_id (UUIDv4) for duplicate rejection
    device_id = Column(GUID(), ForeignKey("devices.id", ondelete="SET NULL"), nullable=True, index=True)
    student_id = Column(GUID(), ForeignKey("profiles.id", ondelete="RESTRICT"), nullable=False, index=True)
    classroom_id = Column(GUID(), ForeignKey("classrooms.id", ondelete="SET NULL"), nullable=True, index=True)
    session_id = Column(String(36), nullable=False, index=True)
    mode = Column(String(10), nullable=False)  # 'exam' or 'focus'
    event_category = Column(String(30), nullable=False)  # 'activity_event', 'heartbeat', 'connectivity_event'
    event_type = Column(String(50), nullable=False, index=True)
    source = Column(String(20), default="agent", nullable=False)  # 'agent', 'server', 'demo', 'web_client'
    severity = Column(String(20), default="low", nullable=False)  # 'low', 'medium', 'high', 'critical'
    occurred_at = Column(DateTime, nullable=False, index=True)
    received_at = Column(DateTime, default=utc_now, nullable=False)
    details = Column(JSON, default=dict, nullable=False)

    device = relationship("Device", back_populates="events")
    student = relationship("User")


class Alert(Base):
    __tablename__ = "alerts"

    id = Column(GUID(), primary_key=True, default=generate_uuid)
    session_id = Column(GUID(), ForeignKey("exam_sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    student_id = Column(GUID(), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    device_id = Column(GUID(), ForeignKey("devices.id", ondelete="SET NULL"), nullable=True, index=True)
    primary_event_id = Column(GUID(), ForeignKey("activity_events.id", ondelete="SET NULL"), nullable=True)
    alert_type = Column(String(50), nullable=False)
    severity = Column(String(20), nullable=False)  # 'low', 'medium', 'high', 'critical'
    description = Column(Text, nullable=False)
    evidence_summary = Column(JSON, default=dict, nullable=True)
    is_acknowledged = Column(Boolean, default=False, nullable=False, index=True)
    acknowledged_by = Column(GUID(), ForeignKey("profiles.id", ondelete="SET NULL"), nullable=True)
    acknowledged_at = Column(DateTime, nullable=True)
    proctor_notes = Column(Text, nullable=True)
    created_at = Column(DateTime, default=utc_now, nullable=False)

    exam = relationship("ExamSession", back_populates="alerts")
    student = relationship("User", foreign_keys=[student_id])
    device = relationship("Device")
    reviewer = relationship("User", foreign_keys=[acknowledged_by])


class Notification(Base):
    __tablename__ = "notifications"

    id = Column(GUID(), primary_key=True, default=generate_uuid)
    user_id = Column(GUID(), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(150), nullable=False)
    message = Column(Text, nullable=False)
    notification_type = Column(String(30), nullable=False)  # 'exam_announcement', 'focus_nudge', 'security'
    is_read = Column(Boolean, default=False, nullable=False, index=True)
    created_at = Column(DateTime, default=utc_now, nullable=False)

    user = relationship("User", back_populates="notifications")


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(GUID(), primary_key=True, default=generate_uuid)
    actor_user_id = Column(GUID(), ForeignKey("profiles.id", ondelete="SET NULL"), nullable=True, index=True)
    action = Column(String(80), nullable=False)  # 'EXAM_STARTED', 'ALERT_ACKNOWLEDGED', etc.
    target_resource = Column(String(80), nullable=True)
    ip_address = Column(String(45), nullable=True)
    details = Column(JSON, default=dict, nullable=True)
    timestamp = Column(DateTime, default=utc_now, nullable=False, index=True)

    actor = relationship("User", foreign_keys=[actor_user_id])


class ExamQuestion(Base):
    __tablename__ = "exam_questions"

    id = Column(GUID(), primary_key=True, default=generate_uuid)
    exam_id = Column(GUID(), ForeignKey("exam_sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    question_type = Column(String(20), default="mcq", nullable=False)  # 'mcq', 'multiple_select', 'true_false', 'short_answer', 'coding'
    title = Column(String(200), nullable=True)
    question_text = Column(Text, nullable=False)
    options = Column(JSON, nullable=False)  # List[str]
    correct_option_index = Column(Integer, nullable=True)  # for mcq and true_false
    correct_answers = Column(JSON, default=list, nullable=True)  # List[int] for multi-select, List[str] for short_answer
    marks = Column(Integer, default=1, nullable=False)
    order_num = Column(Integer, default=1, nullable=False)
    explanation = Column(Text, nullable=True)
    test_cases = Column(JSON, default=list, nullable=True)  # List of dicts: {"input": str, "expected_output": str, "is_hidden": bool, "marks": int}
    input_format = Column(Text, nullable=True)
    output_format = Column(Text, nullable=True)
    constraints = Column(Text, nullable=True)
    sample_input = Column(Text, nullable=True)
    sample_output = Column(Text, nullable=True)
    allowed_languages = Column(JSON, default=list, nullable=True)  # e.g. ["c", "cpp", "java", "python"]
    starter_code = Column(JSON, default=dict, nullable=True)  # e.g. {"python": "...", "cpp": "..."}
    created_at = Column(DateTime, default=utc_now, nullable=False)
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)

    exam = relationship("ExamSession", back_populates="questions")
    answers = relationship("StudentAnswer", back_populates="question", cascade="all, delete-orphan")


class ExamSubmission(Base):
    __tablename__ = "exam_submissions"

    id = Column(GUID(), primary_key=True, default=generate_uuid)
    exam_id = Column(GUID(), ForeignKey("exam_sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    student_id = Column(GUID(), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    score = Column(Integer, default=0, nullable=False)
    total_marks = Column(Integer, default=0, nullable=False)
    percentage = Column(Integer, default=0, nullable=False)
    status = Column(String(20), default="submitted", nullable=False, index=True)  # 'submitted', 'graded'
    is_passed = Column(Boolean, nullable=True)
    tab_switch_count = Column(Integer, default=0, nullable=False)
    is_blocked = Column(Boolean, default=False, nullable=False)
    submitted_at = Column(DateTime, default=utc_now, nullable=False)
    created_at = Column(DateTime, default=utc_now, nullable=False)

    __table_args__ = (
        UniqueConstraint("exam_id", "student_id", name="uq_exam_student_submission"),
    )

    exam = relationship("ExamSession", back_populates="submissions")
    student = relationship("User")
    answers = relationship("StudentAnswer", back_populates="submission", cascade="all, delete-orphan")


class StudentAnswer(Base):
    __tablename__ = "student_answers"

    id = Column(GUID(), primary_key=True, default=generate_uuid)
    submission_id = Column(GUID(), ForeignKey("exam_submissions.id", ondelete="CASCADE"), nullable=True, index=True)
    exam_id = Column(GUID(), ForeignKey("exam_sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    student_id = Column(GUID(), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    question_id = Column(GUID(), ForeignKey("exam_questions.id", ondelete="CASCADE"), nullable=False, index=True)
    selected_option_index = Column(Integer, nullable=True)
    selected_options = Column(JSON, default=list, nullable=True)  # List[int] for multi-select
    text_answer = Column(Text, nullable=True)  # string for short_answer
    is_correct = Column(Boolean, nullable=True)
    marks_awarded = Column(Integer, default=0, nullable=False)
    manual_score = Column(Integer, nullable=True)
    feedback = Column(Text, nullable=True)
    code_submission = Column(Text, nullable=True)  # Student code for programming questions
    code_language = Column(String(20), nullable=True)  # 'c', 'cpp', 'java', 'python'
    test_case_results = Column(JSON, default=list, nullable=True)  # Detailed per-testcase execution outcome
    answered_at = Column(DateTime, default=utc_now, nullable=False)

    __table_args__ = (
        UniqueConstraint("exam_id", "student_id", "question_id", name="uq_exam_student_question_answer"),
    )

    question = relationship("ExamQuestion", back_populates="answers")
    submission = relationship("ExamSubmission", back_populates="answers")
    student = relationship("User")
    exam = relationship("ExamSession")


class StudentQuestionAssignment(Base):
    __tablename__ = "student_question_assignments"

    id = Column(GUID(), primary_key=True, default=generate_uuid)
    exam_id = Column(GUID(), ForeignKey("exam_sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    student_id = Column(GUID(), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    question_id = Column(GUID(), ForeignKey("exam_questions.id", ondelete="CASCADE"), nullable=False, index=True)
    assigned_at = Column(DateTime, default=utc_now, nullable=False)

    __table_args__ = (
        UniqueConstraint("exam_id", "student_id", "question_id", name="uq_exam_student_question_assignment"),
    )

    exam = relationship("ExamSession")
    student = relationship("User", foreign_keys=[student_id])
    question = relationship("ExamQuestion", foreign_keys=[question_id])


class QuestionBank(Base):
    __tablename__ = "question_banks"

    id = Column(GUID(), primary_key=True, default=generate_uuid)
    teacher_id = Column(GUID(), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(150), nullable=False)
    subject = Column(String(100), nullable=False, index=True)
    topic = Column(String(100), nullable=True)
    description = Column(Text, nullable=True)
    created_at = Column(DateTime, default=utc_now, nullable=False)
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)

    teacher = relationship("User", back_populates="question_banks")
    items = relationship("QuestionBankItem", back_populates="bank", cascade="all, delete-orphan", order_by="QuestionBankItem.created_at")


class QuestionBankItem(Base):
    __tablename__ = "question_bank_items"

    id = Column(GUID(), primary_key=True, default=generate_uuid)
    bank_id = Column(GUID(), ForeignKey("question_banks.id", ondelete="CASCADE"), nullable=False, index=True)
    external_id = Column(String(50), nullable=True, index=True)
    question_type = Column(String(20), default="mcq", nullable=False)
    question_text = Column(Text, nullable=False)
    options = Column(JSON, nullable=False)  # List[str]
    correct_option_index = Column(Integer, nullable=False)
    marks = Column(Integer, default=1, nullable=False)
    negative_marks = Column(Integer, default=0, nullable=False)
    difficulty = Column(String(20), default="medium", nullable=False)  # 'easy', 'medium', 'hard'
    topic = Column(String(100), nullable=True)
    explanation = Column(Text, nullable=True)
    created_at = Column(DateTime, default=utc_now, nullable=False)
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)

    bank = relationship("QuestionBank", back_populates="items")


class ExamQuestionSnapshot(Base):
    __tablename__ = "exam_question_snapshots"

    id = Column(GUID(), primary_key=True, default=generate_uuid)
    exam_id = Column(GUID(), ForeignKey("exam_sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    snapshot_data = Column(JSON, nullable=False)  # List of serialized questions with answers, order, marks
    total_questions = Column(Integer, nullable=False, default=0)
    total_marks = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime, default=utc_now, nullable=False)

    exam = relationship("ExamSession", back_populates="snapshots")


class ExamMediaSession(Base):
    __tablename__ = "exam_media_sessions"

    id = Column(GUID(), primary_key=True, default=generate_uuid)
    exam_id = Column(GUID(), ForeignKey("exam_sessions.id", ondelete="CASCADE"), unique=True, nullable=False, index=True)
    room_name = Column(String(100), unique=True, nullable=False, index=True)
    status = Column(String(20), default="active", nullable=False)  # 'active', 'ended'
    created_at = Column(DateTime, default=utc_now, nullable=False)
    closed_at = Column(DateTime, nullable=True)

    exam = relationship("ExamSession", back_populates="media_session")


class MediaShareRequest(Base):
    __tablename__ = "media_share_requests"

    id = Column(GUID(), primary_key=True, default=generate_uuid)
    exam_id = Column(GUID(), ForeignKey("exam_sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    student_id = Column(GUID(), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    teacher_id = Column(GUID(), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    status = Column(String(20), default="pending", nullable=False)  # 'pending', 'approved', 'rejected', 'sharing', 'stopped'
    requested_at = Column(DateTime, default=utc_now, nullable=False)
    responded_at = Column(DateTime, nullable=True)

    exam = relationship("ExamSession", back_populates="media_requests")
    student = relationship("User", foreign_keys=[student_id])
    teacher = relationship("User", foreign_keys=[teacher_id])


class MediaSessionParticipant(Base):
    __tablename__ = "media_session_participants"

    id = Column(GUID(), primary_key=True, default=generate_uuid)
    exam_id = Column(GUID(), ForeignKey("exam_sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(GUID(), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    role = Column(String(20), nullable=False)  # 'teacher', 'student'
    is_sharing_screen = Column(Boolean, default=False, nullable=False)
    is_camera_on = Column(Boolean, default=False, nullable=False)
    is_camera_streaming = Column(Boolean, default=False, nullable=False)
    camera_status = Column(String(30), default="disabled", nullable=False)  # 'enabled', 'disabled', 'unavailable'
    connection_status = Column(String(20), default="connected", nullable=False)  # 'connected', 'disconnected'
    joined_at = Column(DateTime, default=utc_now, nullable=False)
    left_at = Column(DateTime, nullable=True)

    exam = relationship("ExamSession", back_populates="media_participants")
    user = relationship("User", foreign_keys=[user_id])


class PracticeFile(Base):
    __tablename__ = "practice_files"

    id = Column(GUID(), primary_key=True, default=generate_uuid)
    user_id = Column(GUID(), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    language = Column(String(20), nullable=False, index=True)  # 'c', 'cpp', 'java', 'python'
    filename = Column(String(100), nullable=False)
    code = Column(Text, nullable=False, default="")
    stdin = Column(Text, nullable=True, default="")
    is_active = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime, default=utc_now, nullable=False)
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)

    user = relationship("User", backref="practice_files")

    __table_args__ = (
        UniqueConstraint("user_id", "language", "filename", name="uq_user_lang_filename"),
    )


class ClassNote(Base):
    __tablename__ = "class_notes"

    id = Column(GUID(), primary_key=True, default=generate_uuid)
    classroom_id = Column(GUID(), ForeignKey("classrooms.id", ondelete="CASCADE"), nullable=False, index=True)
    teacher_id = Column(GUID(), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(200), nullable=False)
    description = Column(Text, nullable=True)
    subject = Column(String(100), nullable=True)
    topic = Column(String(150), nullable=True)
    category = Column(String(50), nullable=False, default="Lecture Notes")  # 'Lecture Notes', 'Syllabus', 'Reference', 'Assignment', 'Worksheet', 'Cheatsheet'
    original_filename = Column(String(255), nullable=False)
    stored_filename = Column(String(255), nullable=False)
    relative_path = Column(String(500), nullable=False)  # class_notes/{class_id}/{note_id}/{stored_filename}
    file_size_bytes = Column(Integer, nullable=False, default=0)
    mime_type = Column(String(120), nullable=False, default="application/octet-stream")
    file_extension = Column(String(20), nullable=False)  # '.pdf', '.docx', etc.
    is_published = Column(Boolean, default=True, nullable=False, index=True)
    download_count = Column(Integer, default=0, nullable=False)
    created_at = Column(DateTime, default=utc_now, nullable=False)
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)

    # Relationships
    classroom = relationship("Classroom", back_populates="notes")
    teacher = relationship("User", foreign_keys=[teacher_id])




