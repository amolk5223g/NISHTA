from datetime import datetime
from typing import Annotated, Optional, List, Dict, Any, Literal
from pydantic import BaseModel, EmailStr, Field, ConfigDict, BeforeValidator

ID = Annotated[str, BeforeValidator(lambda v: str(v) if v is not None else None)]
OptID = Annotated[Optional[str], BeforeValidator(lambda v: str(v) if v is not None else None)]


# ==========================================
# Auth & Profile Schemas
# ==========================================
class StudentProfileResponse(BaseModel):
    id: Optional[ID] = None
    usn: Optional[str] = None
    student_id_number: Optional[str] = None
    phone_number: Optional[str] = None
    college_name: Optional[str] = None
    department: Optional[str] = None
    branch_or_major: Optional[str] = None
    division: Optional[str] = None
    semester: Optional[int] = None
    avatar_url: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class TeacherProfileResponse(BaseModel):
    id: Optional[ID] = None
    faculty_id: Optional[str] = None
    phone_number: Optional[str] = None
    college_name: Optional[str] = None
    department: Optional[str] = None
    designation: Optional[str] = None
    avatar_url: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class UserRegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=6)
    full_name: str = Field(..., min_length=2)
    role: Optional[Literal["teacher", "student"]] = "student"
    teacher_provisioning_key: Optional[str] = None
    usn: Optional[str] = None
    phone_number: Optional[str] = None
    college_name: Optional[str] = None
    department: Optional[str] = None
    division: Optional[str] = None
    semester: Optional[int] = None
    faculty_id: Optional[str] = None
    designation: Optional[str] = None


class UserLoginRequest(BaseModel):
    email: EmailStr
    password: str


class UserResponse(BaseModel):
    id: ID
    email: str
    full_name: str
    role: str
    phone_number: Optional[str] = None
    is_active: bool
    face_enrolled: bool = False
    created_at: datetime
    student_profile: Optional[StudentProfileResponse] = None
    teacher_profile: Optional[TeacherProfileResponse] = None

    model_config = ConfigDict(from_attributes=True)


class ProfileUpdateRequest(BaseModel):
    full_name: Optional[str] = Field(None, min_length=2, max_length=120)
    phone_number: Optional[str] = Field(None, max_length=30)
    college_name: Optional[str] = Field(None, max_length=150)
    department: Optional[str] = Field(None, max_length=100)
    division: Optional[str] = Field(None, max_length=20)
    semester: Optional[int] = Field(None, ge=1, le=12)
    usn: Optional[str] = Field(None, max_length=50)
    faculty_id: Optional[str] = Field(None, max_length=50)
    designation: Optional[str] = Field(None, max_length=100)


class StudentProfileUpdateRequest(BaseModel):
    full_name: Optional[str] = Field(None, min_length=2, max_length=120)
    email: Optional[EmailStr] = None
    usn: Optional[str] = Field(None, min_length=3, max_length=50)
    phone_number: Optional[str] = Field(None, max_length=30)
    department: Optional[str] = Field(None, max_length=100)
    semester: Optional[int] = Field(None, ge=1, le=12)
    division: Optional[str] = Field(None, max_length=20)
    college_name: Optional[str] = Field(None, max_length=150)


class TeacherProfileUpdateRequest(BaseModel):
    full_name: Optional[str] = Field(None, min_length=2, max_length=120)
    email: Optional[EmailStr] = None
    faculty_id: Optional[str] = Field(None, min_length=2, max_length=50)
    phone_number: Optional[str] = Field(None, max_length=30)
    department: Optional[str] = Field(None, max_length=100)
    designation: Optional[str] = Field(None, max_length=100)
    college_name: Optional[str] = Field(None, max_length=150)


class PasswordChangeRequest(BaseModel):
    current_password: str = Field(..., min_length=1)
    new_password: str = Field(..., min_length=8, max_length=128)


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserResponse


class WsTicketRequest(BaseModel):
    channel: Optional[str] = "general"


class WsTicketResponse(BaseModel):
    ticket: str
    expires_in: int = 60


# ==========================================
# Classroom Schemas
# ==========================================
class ClassroomCreate(BaseModel):
    title: str = Field(..., min_length=2, max_length=150)
    subject_code: Optional[str] = None
    description: Optional[str] = None


class ClassroomResponse(BaseModel):
    id: ID
    teacher_id: ID
    title: str
    subject_code: Optional[str] = None
    description: Optional[str] = None
    join_code: str
    is_join_code_enabled: bool = True
    is_archived: bool
    created_at: datetime
    enrolled_count: Optional[int] = 0

    model_config = ConfigDict(from_attributes=True)


class ClassroomJoinCodeStatusRequest(BaseModel):
    enabled: bool


class ClassroomJoinRequest(BaseModel):
    join_code: str = Field(..., min_length=4, max_length=10)


class EnrolledStudentResponse(BaseModel):
    student_id: ID
    full_name: str
    email: str
    enrolled_at: datetime


# ==========================================
# Device Schemas
# ==========================================
class DeviceRegisterRequest(BaseModel):
    hardware_uuid: str = Field(..., min_length=8)
    hostname: Optional[str] = None
    os_type: Literal["windows", "linux", "macos"] = "windows"
    os_version: Optional[str] = None
    agent_version: str = "1.0.0"


class DeviceHeartbeatRequest(BaseModel):
    agent_version: Optional[str] = "1.0.0"
    cpu_usage_percent: Optional[float] = None
    memory_usage_mb: Optional[float] = None
    battery_state: Optional[str] = None


class DeviceResponse(BaseModel):
    id: ID
    hardware_uuid: str
    hostname: Optional[str] = None
    os_type: str
    os_version: Optional[str] = None
    agent_version: str
    owner_user_id: OptID = None
    last_heartbeat_at: Optional[datetime] = None
    status: str
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class DeviceStatusResponse(BaseModel):
    id: ID
    status: str
    last_heartbeat_at: Optional[datetime] = None
    is_connected: bool


# ==========================================
# Device Pairing Schemas
# ==========================================
class DevicePairingCodeResponse(BaseModel):
    pairing_code: str
    expires_in_seconds: int


class DevicePairRequest(BaseModel):
    pairing_code: str
    hardware_uuid: str
    hostname: Optional[str] = None
    os_type: str
    os_version: Optional[str] = None
    agent_version: str = "1.0.0"


class DevicePairResponse(BaseModel):
    device_id: ID
    device_token: str
    student_id: ID
    student_name: str
    hardware_uuid: str
    status: str


class DeviceWsTicketResponse(BaseModel):
    ticket: str
    expires_in_seconds: int


# ==========================================
# Exam Schemas
# ==========================================
class ExamCreate(BaseModel):
    classroom_id: str
    title: str = Field(..., min_length=2, max_length=150)
    description: Optional[str] = None
    exam_code: Optional[str] = None
    duration_minutes: int = Field(60, ge=5, le=480)
    scheduled_start: Optional[datetime] = None
    exam_type: Optional[str] = "normal"  # "normal" or "lab"
    policy_config: Optional[Dict[str, Any]] = Field(default_factory=dict)


class ExamUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    duration_minutes: Optional[int] = None
    scheduled_start: Optional[datetime] = None
    exam_type: Optional[str] = None
    policy_config: Optional[Dict[str, Any]] = None
    passing_percentage: Optional[int] = None
    is_results_published: Optional[bool] = None


class ExamResponse(BaseModel):
    id: ID
    classroom_id: ID
    teacher_id: ID
    title: str
    description: Optional[str] = None
    exam_code: str
    is_access_code_enabled: bool = True
    has_joined: Optional[bool] = None
    duration_minutes: int
    scheduled_start: datetime
    actual_start: Optional[datetime] = None
    actual_end: Optional[datetime] = None
    status: str
    exam_type: Optional[str] = "normal"
    policy_config: Dict[str, Any]
    is_results_published: bool = False
    passing_percentage: Optional[int] = 40
    is_archived: bool = False
    archived_at: Optional[datetime] = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ExamJoinRequest(BaseModel):
    exam_code: str = Field(..., min_length=4, max_length=12)
    device_id: Optional[str] = None


class ExamJoinByCodeRequest(BaseModel):
    exam_code: str = Field(..., min_length=4, max_length=12)
    device_id: Optional[str] = None


class ExamAccessCodeStatusRequest(BaseModel):
    enabled: bool


class ExamActionResponse(BaseModel):
    id: ID
    status: str
    message: str


class ExamGrantTimeRequest(BaseModel):
    additional_minutes: int = Field(..., ge=1, le=180)


class ExamGrantTimeResponse(BaseModel):
    exam_id: ID
    duration_minutes: int
    additional_minutes: int
    message: str


class ClassroomAnnouncementCreate(BaseModel):
    title: str = Field(..., min_length=2, max_length=150)
    message: str = Field(..., min_length=2)


class ClassroomAnnouncementResponse(BaseModel):
    classroom_id: ID
    title: str
    message: str
    recipients_count: int
    created_at: datetime


# ==========================================
# Exam Question & Submission Schemas
# ==========================================
QuestionType = Literal["mcq", "multiple_select", "true_false", "short_answer", "coding"]


class ExamQuestionCreate(BaseModel):
    title: Optional[str] = None
    question_text: str = Field(..., min_length=2)
    question_type: QuestionType = "mcq"
    options: List[str] = Field(default_factory=list)
    correct_option_index: Optional[int] = None
    correct_answers: Optional[List[Any]] = Field(default_factory=list)
    marks: int = Field(1, ge=1, le=100)
    order_num: Optional[int] = 1
    explanation: Optional[str] = None
    test_cases: Optional[List[Dict[str, Any]]] = Field(default_factory=list)
    input_format: Optional[str] = None
    output_format: Optional[str] = None
    constraints: Optional[str] = None
    sample_input: Optional[str] = None
    sample_output: Optional[str] = None
    allowed_languages: Optional[List[str]] = Field(default_factory=lambda: ["c", "cpp", "java", "python"])
    starter_code: Optional[Dict[str, str]] = Field(default_factory=dict)


class ExamQuestionUpdate(BaseModel):
    title: Optional[str] = None
    question_text: Optional[str] = None
    question_type: Optional[QuestionType] = None
    options: Optional[List[str]] = None
    correct_option_index: Optional[int] = None
    correct_answers: Optional[List[Any]] = None
    marks: Optional[int] = None
    order_num: Optional[int] = None
    explanation: Optional[str] = None
    test_cases: Optional[List[Dict[str, Any]]] = None
    input_format: Optional[str] = None
    output_format: Optional[str] = None
    constraints: Optional[str] = None
    sample_input: Optional[str] = None
    sample_output: Optional[str] = None
    allowed_languages: Optional[List[str]] = None
    starter_code: Optional[Dict[str, str]] = None


class ExamQuestionResponse(BaseModel):
    id: ID
    exam_id: ID
    title: Optional[str] = None
    question_text: str
    question_type: str = "mcq"
    options: List[str] = Field(default_factory=list)
    marks: int
    order_num: int
    explanation: Optional[str] = None
    # Omitted or None for students until exam concludes
    correct_option_index: Optional[int] = None
    correct_answers: Optional[List[Any]] = None
    test_cases: Optional[List[Dict[str, Any]]] = Field(default_factory=list)
    input_format: Optional[str] = None
    output_format: Optional[str] = None
    constraints: Optional[str] = None
    sample_input: Optional[str] = None
    sample_output: Optional[str] = None
    allowed_languages: Optional[List[str]] = Field(default_factory=list)
    starter_code: Optional[Dict[str, str]] = Field(default_factory=dict)
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class SaveAnswerRequest(BaseModel):
    question_id: str
    selected_option_index: Optional[int] = None
    selected_options: Optional[List[int]] = None
    text_answer: Optional[str] = None
    code: Optional[str] = None
    language: Optional[str] = None


class StudentAnswerResponse(BaseModel):
    id: ID
    exam_id: ID
    question_id: ID
    selected_option_index: Optional[int] = None
    selected_options: Optional[List[int]] = None
    text_answer: Optional[str] = None
    code_submission: Optional[str] = None
    code_language: Optional[str] = None
    test_case_results: Optional[List[Dict[str, Any]]] = None
    is_correct: Optional[bool] = None
    marks_awarded: Optional[int] = 0
    answered_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ExamSubmitRequest(BaseModel):
    answers: Optional[List[SaveAnswerRequest]] = Field(default_factory=list)


class StudentQuestionAssignmentResponse(BaseModel):
    id: ID
    exam_id: ID
    student_id: ID
    student_name: str
    student_email: str
    question_id: ID
    question_text: str
    question_type: str
    marks: int
    assigned_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ExamSubmissionResponse(BaseModel):
    id: ID
    exam_id: ID
    student_id: ID
    student_name: Optional[str] = None
    score: Optional[int] = None
    total_marks: Optional[int] = None
    percentage: Optional[float] = None
    status: str
    is_passed: Optional[bool] = None
    tab_switch_count: Optional[int] = 0
    is_blocked: Optional[bool] = False
    assigned_question_id: Optional[str] = None
    assigned_question_text: Optional[str] = None
    assigned_question_type: Optional[str] = None
    submitted_at: datetime

    model_config = ConfigDict(from_attributes=True)


class EvaluateCodeRequest(BaseModel):
    question_id: str
    language: str
    code: str
    custom_input: Optional[str] = None


class EvaluateCodeResponse(BaseModel):
    status: str
    stdout: Optional[str] = None
    stderr: Optional[str] = None
    execution_time_ms: float = 0.0
    total_test_cases: int = 0
    passed_test_cases: int = 0
    test_cases: List[Dict[str, Any]] = Field(default_factory=list)
    passed: bool = False
    test_cases_total: int = 0
    test_cases_passed: int = 0
    marks_awarded: float = 0.0
    marks_total: float = 0.0
    results: List[Dict[str, Any]] = Field(default_factory=list)


class SubmissionQuestionReview(BaseModel):
    question_id: str
    question_text: str
    question_type: str
    options: List[str] = Field(default_factory=list)
    marks: int
    order_num: int
    correct_option_index: Optional[int] = None
    correct_answers: Optional[List[Any]] = None
    explanation: Optional[str] = None
    selected_option_index: Optional[int] = None
    selected_options: Optional[List[int]] = None
    text_answer: Optional[str] = None
    code_submission: Optional[str] = None
    code_language: Optional[str] = None
    test_case_results: Optional[List[Dict[str, Any]]] = None
    is_correct: Optional[bool] = None
    marks_awarded: int = 0
    manual_score: Optional[int] = None
    feedback: Optional[str] = None


class SubmissionReviewResponse(BaseModel):
    submission_id: str
    exam_id: str
    student_id: str
    student_name: str
    score: int
    total_marks: int
    percentage: float
    status: str
    is_passed: Optional[bool] = None
    passing_percentage: Optional[int] = 40
    is_results_published: bool = False
    questions: List[SubmissionQuestionReview] = Field(default_factory=list)


class GradeAnswerRequest(BaseModel):
    manual_score: int = Field(..., ge=0)
    feedback: Optional[str] = None


class PublishResultsRequest(BaseModel):
    passing_percentage: Optional[int] = Field(40, ge=0, le=100)


class ExamImportQuestionsFromBankRequest(BaseModel):
    item_ids: List[str] = Field(..., min_length=1)


class ExamQuestionSnapshotResponse(BaseModel):
    id: ID
    exam_id: ID
    snapshot_data: List[Dict[str, Any]] = Field(default_factory=list)
    total_questions: int = 0
    total_marks: int = 0
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


# ==========================================
# Focus Schemas
# ==========================================
class FocusSessionCreate(BaseModel):
    goal_title: str = Field(..., min_length=2, max_length=200)
    planned_duration_minutes: int = Field(25, ge=1, le=240)
    classroom_id: Optional[str] = None
    focus_class_id: Optional[str] = None


class FocusSessionResponse(BaseModel):
    id: ID
    student_id: ID
    classroom_id: OptID = None
    focus_class_id: OptID = None
    goal_title: str
    planned_duration_minutes: int
    actual_focus_seconds: int
    actual_break_seconds: int
    tab_switch_count: int = 0
    away_from_desk_count: int = 0
    distraction_count: int = 0
    focus_score: int = 100
    last_presence_status: str = "focused"
    last_heartbeat_at: Optional[datetime] = None
    status: str
    started_at: datetime
    ended_at: Optional[datetime] = None
    notes: Optional[str] = None
    student_name: Optional[str] = None
    student_email: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class FocusSessionActionRequest(BaseModel):
    additional_focus_seconds: Optional[int] = 0
    additional_break_seconds: Optional[int] = 0
    notes: Optional[str] = None


class FocusPresenceUpdateRequest(BaseModel):
    presence_status: Literal["focused", "looking_away", "moved_from_desk", "tab_switched", "paused"] = "focused"
    actual_focus_seconds: Optional[int] = None
    actual_break_seconds: Optional[int] = None
    focus_score: Optional[int] = None


class FocusDistractionReportRequest(BaseModel):
    event_type: Literal["tab_switch", "window_blur", "moved_from_desk", "looking_away"]
    details: Optional[Dict[str, Any]] = Field(default_factory=dict)
    description: Optional[str] = None


class FocusClassCreate(BaseModel):
    classroom_id: str
    title: str = Field(..., min_length=2, max_length=150)
    description: Optional[str] = None
    duration_minutes: int = Field(45, ge=5, le=240)
    require_camera: bool = True
    allow_tab_switch: bool = False
    start_immediately: bool = False


class FocusClassParticipantResponse(BaseModel):
    id: ID
    focus_class_id: ID
    student_id: ID
    student_name: str
    student_email: str
    focus_session_id: OptID = None
    status: str
    presence_status: str
    tab_switch_count: int = 0
    away_from_desk_count: int = 0
    distraction_count: int = 0
    focus_score: int = 100
    actual_focus_seconds: int = 0
    joined_at: datetime
    last_seen_at: datetime

    model_config = ConfigDict(from_attributes=True)


class FocusClassAlertResponse(BaseModel):
    id: ID
    focus_class_id: ID
    focus_session_id: OptID = None
    student_id: ID
    student_name: str
    student_email: str
    class_title: Optional[str] = None
    alert_type: str
    severity: str
    description: str
    details: Dict[str, Any] = Field(default_factory=dict)
    is_acknowledged: bool = False
    acknowledged_at: Optional[datetime] = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class FocusClassResponse(BaseModel):
    id: ID
    classroom_id: ID
    classroom_title: Optional[str] = None
    teacher_id: ID
    teacher_name: Optional[str] = None
    title: str
    description: Optional[str] = None
    class_code: str
    duration_minutes: int
    require_camera: bool
    allow_tab_switch: bool
    status: str
    started_at: Optional[datetime] = None
    ended_at: Optional[datetime] = None
    created_at: datetime
    participant_count: int = 0
    unacknowledged_alert_count: int = 0
    my_participant_status: Optional[str] = None
    my_session_id: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class FocusClassJoinRequest(BaseModel):
    class_code: Optional[str] = None


class FocusDailyTrend(BaseModel):
    date: str
    focus_minutes: int
    break_minutes: int


class FocusAnalyticsResponse(BaseModel):
    daily_focus_seconds: int
    weekly_focus_seconds: int
    total_completed_sessions: int
    total_abandoned_sessions: int
    total_break_seconds: int
    completion_rate_percentage: float
    daily_trends: List[FocusDailyTrend]


# ==========================================
# Unified Event Envelope Schemas
# ==========================================
class EventEnvelope(BaseModel):
    event_id: str = Field(..., description="Unique UUIDv4 for duplicate detection")
    type: Literal["activity_event", "heartbeat", "connectivity_event", "session_event", "alert_event"]
    event_type: str = Field(..., description="Granular event type: restricted_website, window_blur, tab_switch, etc.")
    device_id: Optional[str] = None
    student_id: str
    classroom_id: Optional[str] = None
    session_id: str
    mode: Literal["exam", "focus"]
    occurred_at: datetime
    source: Literal["agent", "server", "demo", "web_client"] = "agent"
    severity: Literal["low", "medium", "high", "critical"] = "low"
    details: Dict[str, Any] = Field(default_factory=dict)


class EventBatchRequest(BaseModel):
    events: List[EventEnvelope]


class EventIngestResponse(BaseModel):
    received: int
    persisted: int
    duplicates_skipped: int
    alerts_triggered: int


# ==========================================
# Alert & Notification Schemas
# ==========================================
class AlertResponse(BaseModel):
    id: ID
    session_id: ID
    student_id: ID
    device_id: OptID = None
    primary_event_id: OptID = None
    alert_type: str
    severity: str
    description: str
    evidence_summary: Optional[Dict[str, Any]] = None
    is_acknowledged: bool
    acknowledged_by: OptID = None
    acknowledged_at: Optional[datetime] = None
    proctor_notes: Optional[str] = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class AlertAcknowledgeRequest(BaseModel):
    proctor_notes: Optional[str] = None


class NotificationResponse(BaseModel):
    id: ID
    user_id: ID
    title: str
    message: str
    notification_type: str
    is_read: bool
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


# ==========================================
# Audit Schemas
# ==========================================
class AuditLogResponse(BaseModel):
    id: ID
    actor_user_id: OptID = None
    action: str
    target_resource: OptID = None
    ip_address: Optional[str] = None
    details: Optional[Dict[str, Any]] = None
    timestamp: datetime

    model_config = ConfigDict(from_attributes=True)


# ==========================================
# Question Bank & Canonical Dataset Schemas
# ==========================================
class QuestionBankCreate(BaseModel):
    title: str = Field(..., min_length=2, max_length=150)
    subject: str = Field(..., min_length=2, max_length=100)
    topic: Optional[str] = None
    description: Optional[str] = None


class QuestionBankUpdate(BaseModel):
    title: Optional[str] = None
    subject: Optional[str] = None
    topic: Optional[str] = None
    description: Optional[str] = None


class QuestionBankItemCreate(BaseModel):
    external_id: Optional[str] = None
    question_type: Optional[str] = "mcq"
    question_text: str = Field(..., min_length=2)
    options: List[str] = Field(..., min_length=2)
    correct_option_index: int = Field(..., ge=0)
    marks: int = Field(1, ge=1, le=100)
    negative_marks: int = Field(0, ge=0)
    difficulty: str = "medium"
    topic: Optional[str] = None
    explanation: Optional[str] = None


class QuestionBankItemUpdate(BaseModel):
    external_id: Optional[str] = None
    question_type: Optional[str] = None
    question_text: Optional[str] = None
    options: Optional[List[str]] = None
    correct_option_index: Optional[int] = None
    marks: Optional[int] = None
    negative_marks: Optional[int] = None
    difficulty: Optional[str] = None
    topic: Optional[str] = None
    explanation: Optional[str] = None


class QuestionBankItemResponse(BaseModel):
    id: ID
    bank_id: ID
    external_id: Optional[str] = None
    question_type: str = "mcq"
    question_text: str
    options: List[str]
    correct_option_index: int
    marks: int
    negative_marks: int = 0
    difficulty: str = "medium"
    topic: Optional[str] = None
    explanation: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class QuestionBankResponse(BaseModel):
    id: ID
    teacher_id: ID
    title: str
    subject: str
    topic: Optional[str] = None
    description: Optional[str] = None
    item_count: int = 0
    total_marks: int = 0
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class QuestionBankDetailResponse(QuestionBankResponse):
    items: List[QuestionBankItemResponse] = Field(default_factory=list)


class QuestionBankDataset(BaseModel):
    schemaVersion: str = "1.0"
    title: str
    subject: str
    topic: Optional[str] = None
    description: Optional[str] = None
    questions: List[Dict[str, Any]]

    model_config = ConfigDict(extra="allow")


class ImportDatasetRequest(BaseModel):
    bank_id: Optional[str] = None
    title: Optional[str] = None
    subject: Optional[str] = None
    topic: Optional[str] = None
    description: Optional[str] = None
    dataset: QuestionBankDataset


class QuestionValidationSummary(BaseModel):
    valid: bool
    schema_version: str = "1.0"
    total_questions: int = 0
    valid_count: int = 0
    invalid_count: int = 0
    valid_questions: List[Dict[str, Any]] = Field(default_factory=list)
    errors: List[Dict[str, Any]] = Field(default_factory=list)


# ==========================================
# Live WebRTC & Media Monitoring Schemas
# ==========================================
class LiveKitTokenRequest(BaseModel):
    participant_name: Optional[str] = None
    can_publish: Optional[bool] = None
    is_camera: Optional[bool] = False

    model_config = ConfigDict(extra="allow")


class LiveKitTokenResponse(BaseModel):
    token: str
    url: str = ""
    room_name: str
    identity: str
    participant_name: str
    role: str
    can_publish: bool
    can_subscribe: bool
    webrtc_mode: str = "native_p2p_star"
    ice_servers: List[Dict[str, Any]] = Field(default_factory=list)
    is_configured: bool = True


class MediaShareStatusResponse(BaseModel):
    exam_id: str
    student_id: str
    status: str
    is_sharing_screen: bool = False
    is_camera_on: bool = False


# ==========================================
# Compiler & Coding Practice Schemas
# ==========================================
class ExecuteCodeRequest(BaseModel):
    language: str
    code: str
    stdin: Optional[str] = ""
    filename: Optional[str] = None


class ExecuteCodeResponse(BaseModel):
    status: str
    stdout: str = ""
    stderr: str = ""
    compilation_error: Optional[str] = None
    exit_code: Optional[int] = 0
    execution_time_ms: float = 0.0
    memory_kb: Optional[float] = None
    security_enforced: Dict[str, Any] = Field(default_factory=dict)


class CompilerStatusResponse(BaseModel):
    status: str
    all_available: bool
    summary: str
    runtimes: Dict[str, Any]
    isolation_info: Dict[str, Any]


class PracticeFileCreate(BaseModel):
    language: Literal["c", "cpp", "java", "python"]
    filename: str
    code: Optional[str] = ""
    stdin: Optional[str] = ""


class PracticeFileUpdate(BaseModel):
    filename: Optional[str] = None
    code: Optional[str] = None
    stdin: Optional[str] = None
    is_active: Optional[bool] = None


class PracticeFileResponse(BaseModel):
    id: ID
    user_id: ID
    language: str
    filename: str
    code: str
    stdin: Optional[str] = ""
    is_active: bool
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class SampleProgram(BaseModel):
    id: str
    title: str
    description: str
    filename: str
    language: str
    code: str
    stdin: Optional[str] = ""


# ==========================================
# Class Notes & Study Material Schemas
# ==========================================
class ClassNoteResponse(BaseModel):
    id: str
    classroom_id: str
    classroom_title: Optional[str] = None
    classroom_subject_code: Optional[str] = None
    teacher_id: str
    teacher_name: Optional[str] = None
    title: str
    description: Optional[str] = None
    subject: Optional[str] = None
    topic: Optional[str] = None
    category: str
    original_filename: str
    file_size_bytes: int
    mime_type: str
    file_extension: str
    is_published: bool
    download_count: int
    created_at: datetime
    updated_at: datetime
    download_url: str
    preview_url: str

    model_config = ConfigDict(from_attributes=True)


class ClassNoteUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    subject: Optional[str] = None
    topic: Optional[str] = None
    category: Optional[str] = None
    is_published: Optional[bool] = None
