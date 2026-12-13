import { apiClient } from "./client";

export type SupportedLanguage = "c" | "cpp" | "java" | "python";

export interface RuntimeInfo {
  language: string;
  name: string;
  is_available: boolean;
  version?: string | null;
  binary_path?: string | null;
  error_message?: string | null;
  setup_guide?: {
    title?: string;
    description?: string;
    quick_command?: string;
    steps?: string[];
    verification_command?: string;
  } | null;
}

export interface CompilerStatus {
  status: "healthy" | "partial" | "unavailable" | string;
  all_available: boolean;
  summary: string;
  runtimes: Record<string, RuntimeInfo>;
  isolation_info?: Record<string, any>;
}

export interface PracticeFile {
  id: string;
  user_id: string;
  language: SupportedLanguage | string;
  filename: string;
  code: string;
  stdin?: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ExecuteCodeResponse {
  status: "success" | "compilation_error" | "runtime_error" | "timed_out" | "system_error" | string;
  stdout: string;
  stderr: string;
  compilation_error?: string | null;
  exit_code?: number | null;
  execution_time_ms: number;
  memory_kb?: number | null;
  security_enforced?: Record<string, any>;
}

export interface SampleProgram {
  id: string;
  title: string;
  description: string;
  filename: string;
  language: string;
  code: string;
  stdin?: string;
}

export const compilerApi = {
  getStatus: () => apiClient<CompilerStatus>("/compiler/health"),

  getFiles: (language?: SupportedLanguage | string) =>
    apiClient<PracticeFile[]>(
      language ? `/compiler/files?language=${encodeURIComponent(language)}` : "/compiler/files"
    ),

  getSamples: (language: SupportedLanguage | string) =>
    apiClient<SampleProgram[]>(`/compiler/samples/${encodeURIComponent(language)}`),

  createFile: (payload: {
    language: SupportedLanguage | string;
    filename: string;
    code?: string;
    stdin?: string;
  }) =>
    apiClient<PracticeFile>("/compiler/files", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateFile: (
    fileId: string,
    payload: {
      filename?: string;
      code?: string;
      stdin?: string;
      is_active?: boolean;
    }
  ) =>
    apiClient<PracticeFile>(`/compiler/files/${fileId}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deleteFile: (fileId: string) =>
    apiClient<{ message: string }>(`/compiler/files/${fileId}`, {
      method: "DELETE",
    }),

  execute: (payload: {
    language: SupportedLanguage | string;
    code: string;
    stdin?: string;
    filename?: string;
  }) =>
    apiClient<ExecuteCodeResponse>("/compiler/execute", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};
