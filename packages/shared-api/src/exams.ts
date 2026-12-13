import { apiClient, getApiBaseUrl } from "./client";
import type {
  ExamQuestion,
  StudentAnswer,
  ExamSubmission,
  SubmissionReviewResponse,
  EvaluateCodeResult,
  StudentQuestionAssignment,
} from "@satark/shared-types";

export type { SubmissionReviewResponse };

export interface ExamSession {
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
  status: "draft" | "scheduled" | "active" | "paused" | "ended";
  exam_type?: "normal" | "lab";
  policy_config: Record<string, any>;
  is_results_published?: boolean;
  passing_percentage?: number;
  is_archived?: boolean;
  archived_at?: string | null;
  created_at: string;
}

export interface ExamActionResponse {
  id: string;
  status: string;
  message: string;
}

export const examsApi = {
  list: () => apiClient<ExamSession[]>("/exams"),

  getDashboardStats: () =>
    apiClient<{ total_submissions: number; submissions_by_exam: Record<string, number> }>("/exams/dashboard/stats"),

  get: (id: string) => apiClient<ExamSession>(`/exams/${id}`),

  delete: (id: string) =>
    apiClient<{ status: string; archived: boolean; deleted: boolean; exam_id: string; message: string }>(
      `/exams/${id}`,
      { method: "DELETE" }
    ),

  create: (payload: {
    classroom_id: string;
    title: string;
    description?: string;
    exam_code?: string;
    duration_minutes: number;
    scheduled_start?: string;
    exam_type?: "normal" | "lab";
    policy_config?: Record<string, any>;
  }) =>
    apiClient<ExamSession>("/exams", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateExam: (examId: string, data: Record<string, any>) =>
    apiClient<ExamSession>(`/exams/${examId}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  join: (id: string, exam_code: string, device_id?: string) =>
    apiClient<ExamSession>(`/exams/${id}/join`, {
      method: "POST",
      body: JSON.stringify({ exam_code, device_id }),
    }),

  joinByCode: (exam_code: string, device_id?: string) =>
    apiClient<ExamSession>("/exams/join-by-code", {
      method: "POST",
      body: JSON.stringify({ exam_code, device_id }),
    }),

  regenerateCode: (id: string) =>
    apiClient<ExamSession>(`/exams/${id}/regenerate-code`, {
      method: "POST",
    }),

  setAccessCodeStatus: (id: string, enabled: boolean) =>
    apiClient<ExamSession>(`/exams/${id}/access-code-status`, {
      method: "PATCH",
      body: JSON.stringify({ enabled }),
    }),

  start: (id: string) =>
    apiClient<ExamActionResponse>(`/exams/${id}/start`, {
      method: "POST",
    }),

  pause: (id: string) =>
    apiClient<ExamActionResponse>(`/exams/${id}/pause`, {
      method: "POST",
    }),

  resume: (id: string) =>
    apiClient<ExamActionResponse>(`/exams/${id}/resume`, {
      method: "POST",
    }),

  end: (id: string) =>
    apiClient<ExamActionResponse>(`/exams/${id}/end`, {
      method: "POST",
    }),

  grantTime: (id: string, additionalMinutes: number) =>
    apiClient<{ exam_id: string; duration_minutes: number; additional_minutes: number; message: string }>(
      `/exams/${id}/grant-time`,
      {
        method: "POST",
        body: JSON.stringify({ additional_minutes: additionalMinutes }),
      }
    ),

  // Questions APIs
  getQuestions: (examId: string) =>
    apiClient<ExamQuestion[]>(`/exams/${examId}/questions`),

  createQuestion: (
    examId: string,
    payload: {
      question_text: string;
      question_type?: string;
      options?: string[];
      correct_option_index?: number | null;
      correct_answers?: any[];
      marks?: number;
      order_num?: number;
      explanation?: string;
      test_cases?: any[];
      constraints?: string;
      sample_input?: string;
      sample_output?: string;
      allowed_languages?: string[];
      starter_code?: Record<string, string>;
    }
  ) =>
    apiClient<ExamQuestion>(`/exams/${examId}/questions`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateQuestion: (
    examId: string,
    questionId: string,
    payload: {
      question_text?: string;
      question_type?: string;
      options?: string[];
      correct_option_index?: number | null;
      correct_answers?: any[];
      marks?: number;
      order_num?: number;
      explanation?: string;
      test_cases?: any[];
      constraints?: string;
      sample_input?: string;
      sample_output?: string;
      allowed_languages?: string[];
      starter_code?: Record<string, string>;
    }
  ) =>
    apiClient<ExamQuestion>(`/exams/${examId}/questions/${questionId}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deleteQuestion: (examId: string, questionId: string) =>
    apiClient<{ message: string }>(`/exams/${examId}/questions/${questionId}`, {
      method: "DELETE",
    }),

  getQuestionsTemplate: (examType?: "normal" | "lab") =>
    apiClient<any>(
      examType ? `/exams/questions/template?exam_type=${encodeURIComponent(examType)}` : "/exams/questions/template"
    ),

  importQuestionsJson: (examId: string, payload: any, preview: boolean = false) =>
    apiClient<any>(`/exams/${examId}/questions/import-json?preview=${preview}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  exportQuestionsJson: (examId: string) =>
    apiClient<any>(`/exams/${examId}/questions/export-json`),

  importFromBank: (examId: string, itemIds: string[]) =>
    apiClient<ExamQuestion[]>(`/exams/${examId}/import-from-bank`, {
      method: "POST",
      body: JSON.stringify({ item_ids: itemIds }),
    }),

  createSnapshot: (examId: string) =>
    apiClient<any>(`/exams/${examId}/snapshot`, {
      method: "POST",
    }),

  getSnapshot: (examId: string) =>
    apiClient<any>(`/exams/${examId}/snapshot`),

  getQuestionAssignments: (examId: string) =>
    apiClient<StudentQuestionAssignment[]>(`/exams/${examId}/question-assignments`),

  randomizeAssignments: (examId: string) =>
    apiClient<{ message: string; count: number }>(`/exams/${examId}/randomize-assignments`, {
      method: "POST",
    }),

  // Student Answers, Code Eval & Submission APIs
  saveAnswer: (
    examId: string,
    payload: {
      question_id: string;
      selected_option_index?: number | null;
      selected_options?: number[];
      text_answer?: string | null;
      code?: string | null;
      language?: string | null;
    }
  ) =>
    apiClient<StudentAnswer>(`/exams/${examId}/answers`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getAnswers: (examId: string) =>
    apiClient<StudentAnswer[]>(`/exams/${examId}/answers`),

  evaluateCode: (
    examId: string,
    payload: {
      question_id: string;
      language: string;
      code: string;
      custom_input?: string;
    }
  ) =>
    apiClient<EvaluateCodeResult>(`/exams/${examId}/evaluate-code`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  submitExam: (
    examId: string,
    payload: {
      answers?: {
        question_id: string;
        selected_option_index?: number | null;
        selected_options?: number[];
        text_answer?: string | null;
        code?: string | null;
        language?: string | null;
      }[];
    } = {}
  ) =>
    apiClient<ExamSubmission>(`/exams/${examId}/submit`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getSubmissions: (examId: string) =>
    apiClient<ExamSubmission[]>(`/exams/${examId}/submissions`),

  getSubmissionReview: (examId: string, submissionId: string) =>
    apiClient<SubmissionReviewResponse>(`/exams/${examId}/submissions/${submissionId}/review`),

  gradeAnswer: (
    examId: string,
    submissionId: string,
    questionId: string,
    payload: { manual_score: number; feedback?: string }
  ) =>
    apiClient<ExamSubmission>(
      `/exams/${examId}/submissions/${submissionId}/answers/${questionId}/grade`,
      {
        method: "PUT",
        body: JSON.stringify(payload),
      }
    ),

  publishResults: (examId: string, payload: { passing_percentage?: number } = {}) =>
    apiClient<ExamSession>(`/exams/${examId}/publish-results`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  downloadPdf: async (examId: string, submissionId: string, filename?: string): Promise<void> => {
    const baseUrl = getApiBaseUrl();
    const token = typeof window !== "undefined" ? localStorage.getItem("auth_token") : null;
    const res = await fetch(`${baseUrl}/reports/exams/${examId}/submissions/${submissionId}/pdf`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      throw new Error(`Failed to download scorecard PDF (${res.status})`);
    }
    const blob = await res.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename || `SATARK_Result_${examId}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
  },

  // Tab-Switch Enforcement & Lockout Re-admission
  sendTabSwitch: (
    examId: string,
    payload: {
      event_id?: string;
      occurred_at?: string;
      details?: Record<string, any>;
      device_id?: string;
    }
  ) =>
    apiClient<{ status: string; event_id: string; alert_triggered: boolean; is_locked?: boolean; tab_switch_number?: number }>(
      `/exams/${examId}/tab-switch`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    ),

  requestUnlock: (examId: string, payload: { reason?: string; tab_switch_number?: number } = {}) =>
    apiClient<{ status: string; message: string }>(`/exams/${examId}/request-unlock`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  unlockStudent: (examId: string, studentId: string) =>
    apiClient<{ status: string; student_id: string; student_name: string; message: string }>(
      `/exams/${examId}/students/${studentId}/unlock`,
      {
        method: "POST",
      }
    ),
};

export type { ExamQuestion, StudentAnswer, ExamSubmission, EvaluateCodeResult, TestCase } from "@satark/shared-types";
