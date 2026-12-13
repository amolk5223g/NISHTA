import { apiClient } from "./client";
import type {
  FocusSession,
  FocusClass,
  FocusClassParticipant,
  FocusClassAlert,
  FocusAnalytics,
} from "@satark/shared-types";

export const focusApi = {
  // Legacy / Personal & Linked Focus Sessions
  start: (payload: {
    goal_title: string;
    planned_duration_minutes: number;
    classroom_id?: string;
    focus_class_id?: string;
  }) =>
    apiClient<FocusSession>("/focus/sessions", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  list: () => apiClient<FocusSession[]>("/focus/sessions"),

  get: (id: string) => apiClient<FocusSession>(`/focus/sessions/${id}`),

  pause: (id: string, additional_focus_seconds: number = 0, notes?: string) =>
    apiClient<FocusSession>(`/focus/sessions/${id}/pause`, {
      method: "POST",
      body: JSON.stringify({ additional_focus_seconds, notes }),
    }),

  resume: (id: string, additional_break_seconds: number = 0) =>
    apiClient<FocusSession>(`/focus/sessions/${id}/resume`, {
      method: "POST",
      body: JSON.stringify({ additional_break_seconds }),
    }),

  complete: (
    id: string,
    additional_focus_seconds: number = 0,
    additional_break_seconds: number = 0,
    notes?: string
  ) =>
    apiClient<FocusSession>(`/focus/sessions/${id}/complete`, {
      method: "POST",
      body: JSON.stringify({ additional_focus_seconds, additional_break_seconds, notes }),
    }),

  getHistory: () => apiClient<FocusSession[]>("/focus/history"),

  getAnalytics: () => apiClient<FocusAnalytics>("/focus/analytics"),

  updatePresence: (
    sessionId: string,
    payload: {
      presence_status: "focused" | "looking_away" | "moved_from_desk" | "tab_switched" | "paused";
      actual_focus_seconds?: number;
      actual_break_seconds?: number;
      focus_score?: number;
    }
  ) =>
    apiClient<{ status: string; presence_status: string }>(`/focus/sessions/${sessionId}/presence`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  reportDistraction: (
    sessionId: string,
    payload: {
      event_type: "tab_switch" | "window_blur" | "moved_from_desk" | "looking_away";
      description?: string;
      details?: Record<string, any>;
    }
  ) =>
    apiClient<{
      status: string;
      event_id: string;
      alert_id?: string | null;
      tab_switch_count: number;
      away_from_desk_count: number;
      distraction_count: number;
      focus_score: number;
    }>(`/focus/sessions/${sessionId}/distraction`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  // Focus Classes (Teacher-led live sessions)
  createClass: (payload: {
    classroom_id: string;
    title: string;
    description?: string;
    duration_minutes: number;
    require_camera?: boolean;
    allow_tab_switch?: boolean;
    start_immediately?: boolean;
  }) =>
    apiClient<FocusClass>("/focus/classes", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listClasses: (statusFilter?: string) => {
    const q = statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : "";
    return apiClient<FocusClass[]>(`/focus/classes${q}`);
  },

  getClass: (classId: string) => apiClient<FocusClass>(`/focus/classes/${classId}`),

  joinClass: (classId: string) =>
    apiClient<FocusClass>(`/focus/classes/${classId}/join`, {
      method: "POST",
    }),

  joinClassByCode: (class_code: string) =>
    apiClient<FocusClass>("/focus/classes/join-by-code", {
      method: "POST",
      body: JSON.stringify({ class_code }),
    }),

  startClass: (classId: string) =>
    apiClient<FocusClass>(`/focus/classes/${classId}/start`, {
      method: "POST",
    }),

  endClass: (classId: string) =>
    apiClient<FocusClass>(`/focus/classes/${classId}/end`, {
      method: "POST",
    }),

  getClassParticipants: (classId: string) =>
    apiClient<FocusClassParticipant[]>(`/focus/classes/${classId}/participants`),

  getClassAlerts: (classId?: string, isAcknowledged?: boolean) => {
    const base = classId ? `/focus/classes/${classId}/alerts` : "/focus/alerts";
    const q = isAcknowledged !== undefined ? `?is_acknowledged=${isAcknowledged}` : "";
    return apiClient<FocusClassAlert[]>(`${base}${q}`);
  },

  acknowledgeAlert: (alertId: string) =>
    apiClient<FocusClassAlert>(`/focus/alerts/${alertId}/acknowledge`, {
      method: "POST",
    }),
};

export type {
  FocusSession,
  FocusClass,
  FocusClassParticipant,
  FocusClassAlert,
  FocusAnalytics,
} from "@satark/shared-types";
