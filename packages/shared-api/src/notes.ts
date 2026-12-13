import { apiClient, getApiBaseUrl } from "./client";
import type { ClassNote } from "@satark/shared-types";

async function formPost<T>(endpoint: string, formData: FormData): Promise<T> {
  const token = typeof window !== "undefined" ? localStorage.getItem("auth_token") : null;
  const headers: Record<string, string> = {};
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  const baseUrl = getApiBaseUrl();
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method: "POST",
    headers,
    body: formData,
  });
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try {
      const err = await res.json();
      msg = typeof err.detail === "string" ? err.detail : err.message || msg;
    } catch {
      // ignore parse failure
    }
    throw new Error(msg);
  }
  return res.json();
}

export const notesApi = {
  listStudentEnrolledNotes: (params?: {
    search?: string;
    category?: string;
    subject?: string;
    classroom_id?: string;
  }) => {
    const q = new URLSearchParams();
    if (params?.search) q.set("search", params.search);
    if (params?.category) q.set("category", params.category);
    if (params?.subject) q.set("subject", params.subject);
    if (params?.classroom_id) q.set("classroom_id", params.classroom_id);
    const qs = q.toString();
    return apiClient<ClassNote[]>(`/notes/student/enrolled${qs ? `?${qs}` : ""}`);
  },

  listAllTeacherNotes: (params?: {
    classroom_id?: string;
    subject?: string;
    category?: string;
    search?: string;
  }) => {
    const q = new URLSearchParams();
    if (params?.classroom_id) q.set("classroom_id", params.classroom_id);
    if (params?.subject) q.set("subject", params.subject);
    if (params?.category) q.set("category", params.category);
    if (params?.search) q.set("search", params.search);
    const qs = q.toString();
    return apiClient<ClassNote[]>(`/notes/teacher/all${qs ? `?${qs}` : ""}`);
  },

  listClassroomNotes: (
    classroomId: string,
    params?: { search?: string; category?: string; subject?: string }
  ) => {
    const q = new URLSearchParams();
    if (params?.search) q.set("search", params.search);
    if (params?.category) q.set("category", params.category);
    if (params?.subject) q.set("subject", params.subject);
    const qs = q.toString();
    return apiClient<ClassNote[]>(`/classrooms/${classroomId}/notes${qs ? `?${qs}` : ""}`);
  },

  uploadNote: (
    classroomId: string,
    payload: {
      title: string;
      description?: string;
      subject?: string;
      topic?: string;
      category?: string;
      is_published?: boolean;
      file: File;
    }
  ) => {
    const fd = new FormData();
    fd.append("title", payload.title);
    if (payload.description) fd.append("description", payload.description);
    if (payload.subject) fd.append("subject", payload.subject);
    if (payload.topic) fd.append("topic", payload.topic);
    fd.append("category", payload.category || "Lecture Notes");
    fd.append("is_published", String(payload.is_published ?? true));
    fd.append("file", payload.file);
    return formPost<ClassNote>(`/classrooms/${classroomId}/notes`, fd);
  },

  uploadBatchNotes: (
    classroomId: string,
    files: File[],
    meta?: { category?: string; subject?: string; topic?: string; is_published?: boolean }
  ) => {
    const fd = new FormData();
    files.forEach((f) => fd.append("files", f));
    if (meta?.category) fd.append("category", meta.category);
    if (meta?.subject) fd.append("subject", meta.subject);
    if (meta?.topic) fd.append("topic", meta.topic);
    fd.append("is_published", String(meta?.is_published ?? true));
    return formPost<ClassNote[]>(`/classrooms/${classroomId}/notes/batch`, fd);
  },

  updateNote: (
    noteId: string,
    payload: {
      title?: string;
      description?: string;
      subject?: string;
      topic?: string;
      category?: string;
      is_published?: boolean;
    }
  ) =>
    apiClient<ClassNote>(`/notes/${noteId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  replaceNoteFile: (noteId: string, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return formPost<ClassNote>(`/notes/${noteId}/replace-file`, fd);
  },

  deleteNote: (noteId: string) =>
    apiClient<{ message: string }>(`/notes/${noteId}`, {
      method: "DELETE",
    }),

  getPreviewUrl: (noteId: string): string => {
    const baseUrl = getApiBaseUrl();
    const token = typeof window !== "undefined" ? localStorage.getItem("auth_token") : null;
    return `${baseUrl}/notes/${noteId}/preview${token ? `?token=${encodeURIComponent(token)}` : ""}`;
  },

  downloadNoteBlob: async (noteId: string, filename: string): Promise<void> => {
    const baseUrl = getApiBaseUrl();
    const token = typeof window !== "undefined" ? localStorage.getItem("auth_token") : null;
    const res = await fetch(`${baseUrl}/notes/${noteId}/download`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      throw new Error(`Failed to download file (${res.status})`);
    }
    const blob = await res.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
  },
};
