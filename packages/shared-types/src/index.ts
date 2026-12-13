// User & Auth Types
export type UserRole = "teacher" | "student" | "agent";

export interface StudentProfile {
  id?: string;
  usn?: string;
  student_id_number?: string;
  phone_number?: string;
  college_name?: string;
  department?: string;
  branch_or_major?: string;
  division?: string;
  semester?: number;
  avatar_url?: string;
}

export interface TeacherProfile {
  id?: string;
  faculty_id?: string;
  phone_number?: string;
  college_name?: string;
  department?: string;
  designation?: string;
  avatar_url?: string;
}

export interface UserResponse {
  id: string;
  email: string;
  full_name: string;
  role: "teacher" | "student";
  phone_number?: string;
  is_active: boolean;
  face_enrolled?: boolean;
  created_at: string;
  student_profile?: StudentProfile | null;
  teacher_profile?: TeacherProfile | null;
}

export interface StudentProfileUpdatePayload {
  full_name?: string;
  email?: string;
  usn?: string;
  phone_number?: string;
  department?: string;
  semester?: number;
  division?: string;
  college_name?: string;
}

export interface TeacherProfileUpdatePayload {
  full_name?: string;
  email?: string;
  faculty_id?: string;
  phone_number?: string;
  department?: string;
  designation?: string;
  college_name?: string;
}

export interface PasswordChangePayload {
  current_password: string;
  new_password: string;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  user: UserResponse;
}

export interface RegisterPayload {
  email: string;
  password: string;
  full_name: string;
  role?: "teacher" | "student";
  teacher_provisioning_key?: string;
  usn?: string;
  phone_number?: string;
  college_name?: string;
  department?: string;
  division?: string;
  semester?: number;
  faculty_id?: string;
  designation?: string;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export interface WsTicketResponse {
  ticket: string;
  expires_in: number;
}

// Classroom Types
export interface Classroom {
  id: string;
  teacher_id: string;
  title: string;
  name?: string;
  code?: string;
  subject_code?: string;
  description?: string;
  join_code: string;
  is_join_code_enabled?: boolean;
  is_archived: boolean;
  created_at: string;
  enrolled_count?: number;
}

export interface EnrolledStudent {
  student_id: string;
  full_name: string;
  email: string;
  enrolled_at: string;
}

// Exam Types
export interface PolicyConfig {
  require_face_tracking?: boolean;
  prohibit_tab_switch?: boolean;
  require_device_agent?: boolean;
  allow_multiple_attempts?: boolean;
  max_warnings?: number;
  random_question_assignment?: boolean;
  questions_per_student?: number;
  [key: string]: any;
}

export interface Exam {
  id: string;
  classroom_id: string;
  teacher_id: string;
  title: string;
  description?: string;
  exam_code: string;
  is_access_code_enabled?: boolean;
  has_joined?: boolean | null;
  duration_minutes: number;
  scheduled_start: string;
  actual_start?: string;
  actual_end?: string;
  status: "draft" | "scheduled" | "active" | "paused" | "ended" | "concluded" | "cancelled";
  exam_type?: "normal" | "lab";
  policy_config: PolicyConfig;
  is_results_published?: boolean;
  passing_percentage?: number;
  created_at: string;
}

export type QuestionType = "mcq" | "multiple_select" | "true_false" | "short_answer" | "coding";

export interface TestCase {
  id?: string;
  index?: number;
  input: string;
  expected_output: string;
  is_hidden?: boolean;
  marks?: number;
}

export interface ExamQuestion {
  id: string;
  exam_id: string;
  title?: string | null;
  question_text: string;
  question_type?: QuestionType;
  options: string[];
  marks: number;
  order_num: number;
  correct_option_index?: number | null;
  correct_answers?: any[];
  explanation?: string | null;
  test_cases?: TestCase[];
  input_format?: string | null;
  output_format?: string | null;
  constraints?: string | null;
  sample_input?: string | null;
  sample_output?: string | null;
  allowed_languages?: string[];
  starter_code?: Record<string, string>;
  created_at: string;
}

export interface ExamSubmission {
  id: string;
  exam_id: string;
  student_id: string;
  student_name?: string;
  score?: number | null;
  total_score?: number | null;
  total_marks?: number | null;
  percentage?: number | null;
  status: "in_progress" | "submitted" | "auto_graded" | "reviewed" | "graded" | "terminated";
  is_passed?: boolean | null;
  tab_switch_count?: number;
  is_blocked?: boolean;
  assigned_question_id?: string | null;
  assigned_question_text?: string | null;
  assigned_question_type?: string | null;
  submitted_at: string;
}

export interface StudentQuestionAssignment {
  id: string;
  exam_id: string;
  student_id: string;
  student_name: string;
  student_email: string;
  question_id: string;
  question_text: string;
  question_type: string;
  marks: number;
  assigned_at: string;
}

export interface StudentAnswer {
  id: string;
  exam_id: string;
  question_id: string;
  selected_option_index?: number | null;
  selected_options?: number[];
  text_answer?: string | null;
  code_submission?: string | null;
  code_language?: string | null;
  test_case_results?: any[];
  is_correct?: boolean | null;
  marks_awarded?: number;
  manual_score?: number | null;
  feedback?: string | null;
  answered_at: string;
}

export interface SubmissionQuestionReview {
  question_id: string;
  question_text: string;
  question_type: string;
  options: string[];
  marks: number;
  order_num: number;
  correct_option_index?: number | null;
  correct_answers?: any[];
  explanation?: string | null;
  selected_option_index?: number | null;
  selected_options?: number[];
  text_answer?: string | null;
  code_submission?: string | null;
  code_language?: string | null;
  test_case_results?: any[];
  is_correct?: boolean | null;
  marks_awarded: number;
  manual_score?: number | null;
  feedback?: string | null;
}

export interface SubmissionReviewResponse {
  submission_id: string;
  exam_id: string;
  student_id: string;
  student_name: string;
  score: number;
  total_marks: number;
  percentage: number;
  status: string;
  is_passed?: boolean | null;
  passing_percentage?: number | null;
  is_results_published: boolean;
  questions: SubmissionQuestionReview[];
}

export interface EvaluateCodeResult {
  status: string;
  stdout: string;
  stderr: string;
  execution_time_ms: number;
  total_test_cases: number;
  passed_test_cases: number;
  test_cases: Array<{
    index: number;
    is_hidden: boolean;
    passed: boolean;
    status?: string;
    input?: string;
    expected_output?: string;
    actual_output?: string;
    execution_time_ms: number;
  }>;
  passed?: boolean;
  test_cases_total?: number;
  test_cases_passed?: number;
  marks_awarded?: number;
  marks_total?: number;
  results?: any[];
}

// Question Bank Types
export interface QuestionBankItem {
  id: string;
  bank_id: string;
  external_id?: string | null;
  question_type: string;
  question_text: string;
  options: string[];
  correct_option_index: number;
  marks: number;
  negative_marks: number;
  difficulty: string;
  topic?: string | null;
  explanation?: string | null;
  created_at: string;
  updated_at: string;
}

export interface QuestionBank {
  id: string;
  teacher_id: string;
  title: string;
  subject: string;
  topic?: string | null;
  description?: string | null;
  item_count: number;
  total_marks: number;
  created_at: string;
  updated_at: string;
}

export interface QuestionBankDataset {
  schemaVersion: string;
  title: string;
  subject: string;
  topic?: string | null;
  description?: string | null;
  questions: Array<{
    externalId?: string;
    type?: string;
    question: string;
    options: string[];
    correctOptionIndex: number;
    marks?: number;
    negativeMarks?: number;
    difficulty?: string;
    topic?: string;
    explanation?: string;
  }>;
}

export interface QuestionValidationSummary {
  valid: boolean;
  schema_version: string;
  total_questions: number;
  valid_count: number;
  invalid_count: number;
  valid_questions: any[];
  errors: Array<{ index?: number; externalId?: string; field?: string; message: string }>;
}

// Class Notes Types
export interface ClassNote {
  id: string;
  classroom_id: string;
  classroom_title?: string | null;
  classroom_subject_code?: string | null;
  teacher_id: string;
  teacher_name?: string | null;
  title: string;
  description?: string | null;
  subject?: string | null;
  topic?: string | null;
  category: string;
  original_filename: string;
  file_size_bytes: number;
  mime_type: string;
  file_extension: string;
  is_published: boolean;
  download_count: number;
  created_at: string;
  updated_at: string;
  download_url: string;
  preview_url: string;
}

// Live Monitoring & WebRTC Types
export interface StudentMonitoringCard {
  student_id: string;
  student_name: string;
  email: string;
  usn?: string | null;
  roll_number: string;
  device_id?: string | null;
  device_hostname?: string | null;
  os_type?: string | null;
  os_version?: string | null;
  connection_status: "connected" | "offline" | string;
  is_sharing_screen: boolean;
  is_camera_on: boolean;
  is_camera_streaming?: boolean;
  camera_status?: "enabled" | "disabled" | "unavailable" | string;
  share_status: string;
  alert_count: number;
  unacknowledged_alerts: number;
  tab_switch_count: number;
  is_locked: boolean;
  exam_status: string;
  is_submitted: boolean;
  score?: number | null;
  total_marks?: number | null;
  last_activity_at?: string | null;
  recent_alerts?: Array<{
    id: string;
    alert_type: string;
    severity: string;
    description: string;
    is_acknowledged: boolean;
    created_at: string;
  }>;
}

export interface MonitoringOverview {
  exam_id: string;
  title: string;
  classroom_id: string;
  exam_code: string;
  status: string;
  duration_minutes: number;
  actual_start?: string | null;
  room_name: string;
  is_livekit_configured: boolean;
  is_webrtc_configured: boolean;
  total_enrolled: number;
  connected_count: number;
  active_streamers: number;
  total_alerts: number;
  students: StudentMonitoringCard[];
}

// Device Types
export interface Device {
  id: string;
  hardware_uuid: string;
  hostname?: string;
  os_type: string;
  os_version?: string;
  agent_version: string;
  owner_user_id?: string;
  last_heartbeat_at?: string;
  status: "registered" | "active" | "connected" | "offline" | "inactive" | "disconnected" | "revoked";
  created_at: string;
}

export interface DevicePairResponse {
  device_id: string;
  device_token: string;
  student_id: string;
  student_name: string;
  hardware_uuid: string;
  status: string;
}

// Focus Types
export interface FocusSession {
  id: string;
  student_id: string;
  classroom_id?: string | null;
  focus_class_id?: string | null;
  goal_title: string;
  planned_duration_minutes: number;
  actual_focus_seconds: number;
  actual_break_seconds: number;
  tab_switch_count?: number;
  away_from_desk_count?: number;
  distraction_count?: number;
  focus_score?: number;
  last_presence_status?: string;
  last_heartbeat_at?: string | null;
  status: "active" | "paused" | "completed" | "abandoned";
  started_at: string;
  ended_at?: string | null;
  notes?: string | null;
  student_name?: string | null;
  student_email?: string | null;
}

export interface FocusClass {
  id: string;
  classroom_id: string;
  classroom_title?: string | null;
  teacher_id: string;
  teacher_name?: string | null;
  title: string;
  description?: string | null;
  class_code: string;
  duration_minutes: number;
  require_camera: boolean;
  allow_tab_switch: boolean;
  status: "waiting" | "active" | "ended";
  started_at?: string | null;
  ended_at?: string | null;
  created_at: string;
  participant_count: number;
  unacknowledged_alert_count: number;
  my_participant_status?: string | null;
  my_session_id?: string | null;
}

export interface FocusClassParticipant {
  id: string;
  focus_class_id: string;
  student_id: string;
  student_name: string;
  student_email: string;
  focus_session_id?: string | null;
  status: string;
  presence_status: string;
  tab_switch_count: number;
  away_from_desk_count: number;
  distraction_count: number;
  focus_score: number;
  actual_focus_seconds: number;
  joined_at: string;
  last_seen_at: string;
}

export interface FocusClassAlert {
  id: string;
  focus_class_id: string;
  focus_session_id?: string | null;
  student_id: string;
  student_name: string;
  student_email: string;
  class_title?: string | null;
  alert_type: string;
  severity: "low" | "medium" | "high" | "critical" | string;
  description: string;
  details: Record<string, any>;
  is_acknowledged: boolean;
  acknowledged_at?: string | null;
  created_at: string;
}

export interface FocusDailyTrend {
  date: string;
  focus_minutes: number;
  break_minutes: number;
}

export interface FocusAnalytics {
  daily_focus_seconds: number;
  weekly_focus_seconds: number;
  total_completed_sessions: number;
  total_abandoned_sessions: number;
  total_break_seconds: number;
  completion_rate_percentage: number;
  daily_trends: FocusDailyTrend[];
}

// Alerts & Notifications
export interface Alert {
  id: string;
  session_id: string;
  student_id: string;
  device_id?: string;
  primary_event_id?: string;
  alert_type: string;
  severity: "low" | "medium" | "high" | "critical";
  description: string;
  evidence_summary?: Record<string, any>;
  is_acknowledged: boolean;
  acknowledged_by?: string;
  acknowledged_at?: string;
  proctor_notes?: string;
  created_at: string;
}

export interface NotificationItem {
  id: string;
  user_id: string;
  title: string;
  message: string;
  notification_type: string;
  is_read: boolean;
  created_at: string;
}

// WebRTC & Streaming
export interface WebRTCMessage {
  type: "webrtc_offer" | "webrtc_answer" | "webrtc_ice" | "request_stream" | "stop_stream";
  sender_id: string;
  recipient_id: string;
  payload: any;
}
