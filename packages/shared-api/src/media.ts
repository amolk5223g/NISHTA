import { apiClient } from "./client";
import type { MonitoringOverview } from "@satark/shared-types";

export const mediaApi = {
  getToken: (
    examId: string,
    payload?: { participant_name?: string; can_publish?: boolean; is_camera?: boolean }
  ) =>
    apiClient<{
      token: string;
      url: string;
      room_name: string;
      identity: string;
      participant_name: string;
      role: string;
      can_publish: boolean;
      can_subscribe: boolean;
      webrtc_mode: string;
      ice_servers: Array<{
        urls: string | string[];
        username?: string;
        credential?: string;
      }>;
      is_configured: boolean;
    }>(`/media/${examId}/token`, {
      method: "POST",
      body: JSON.stringify(payload || {}),
    }),

  getOverview: (examId: string) =>
    apiClient<MonitoringOverview>(`/media/${examId}/overview`),

  requestShare: (examId: string, studentId?: string) =>
    apiClient<{ message: string }>(`/media/${examId}/request-share`, {
      method: "POST",
      body: JSON.stringify(studentId ? { student_id: studentId } : {}),
    }),

  shareResponse: (examId: string, approved: boolean) =>
    apiClient<{ status: string; student_id: string }>(`/media/${examId}/share-response`, {
      method: "POST",
      body: JSON.stringify({ approved }),
    }),

  updateStreamState: (
    examId: string,
    payload: {
      is_sharing?: boolean;
      is_camera?: boolean;
      is_camera_streaming?: boolean;
      camera_status?: "enabled" | "disabled" | "unavailable" | string;
      connection_status?: string;
    }
  ) =>
    apiClient<{
      is_sharing: boolean;
      is_camera: boolean;
      is_camera_streaming?: boolean;
      camera_status?: string;
      student_id: string;
    }>(`/media/${examId}/stream-state`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  broadcastAnnouncement: (examId: string, message: string, priority: string = "normal") =>
    apiClient<{ message: string; recipient_count: number }>(`/media/${examId}/broadcast`, {
      method: "POST",
      body: JSON.stringify({ message, priority }),
    }),
};
