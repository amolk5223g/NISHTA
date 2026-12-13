import { apiClient } from "./client";
import type {
  UserResponse,
  StudentProfileUpdatePayload,
  TeacherProfileUpdatePayload,
  PasswordChangePayload,
} from "@satark/shared-types";

export const profileApi = {
  getMe: () => apiClient<UserResponse>("/profile/me"),

  updateStudentProfile: (payload: StudentProfileUpdatePayload) =>
    apiClient<UserResponse>("/profile/student", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  updateTeacherProfile: (payload: TeacherProfileUpdatePayload) =>
    apiClient<UserResponse>("/profile/teacher", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  uploadAvatar: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return apiClient<{ avatar_url: string; provider: string; user: UserResponse }>(
      "/profile/avatar",
      {
        method: "POST",
        body: form,
      }
    );
  },

  changePassword: (payload: PasswordChangePayload) =>
    apiClient<{ message: string }>("/profile/change-password", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};
