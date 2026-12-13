import { apiClient } from "./client";
import type {
  QuestionBank,
  QuestionBankItem,
  QuestionBankDataset,
  QuestionValidationSummary,
} from "@satark/shared-types";

export const questionBanksApi = {
  list: (params?: { search?: string; subject?: string }) => {
    const q = new URLSearchParams();
    if (params?.search) q.set("search", params.search);
    if (params?.subject) q.set("subject", params.subject);
    const qs = q.toString();
    return apiClient<QuestionBank[]>(`/question-banks${qs ? `?${qs}` : ""}`);
  },

  get: (bankId: string) =>
    apiClient<QuestionBank & { items: QuestionBankItem[] }>(`/question-banks/${bankId}`),

  create: (payload: {
    title: string;
    subject: string;
    topic?: string;
    description?: string;
  }) =>
    apiClient<QuestionBank>("/question-banks", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  update: (
    bankId: string,
    payload: { title?: string; subject?: string; topic?: string; description?: string }
  ) =>
    apiClient<QuestionBank>(`/question-banks/${bankId}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  delete: (bankId: string) =>
    apiClient<{ message: string }>(`/question-banks/${bankId}`, {
      method: "DELETE",
    }),

  getTemplate: () => apiClient<QuestionBankDataset>("/question-banks/template"),

  exportJson: (bankId: string) =>
    apiClient<QuestionBankDataset>(`/question-banks/${bankId}/export`),

  validateJson: (dataset: any) =>
    apiClient<QuestionValidationSummary>("/question-banks/validate-json", {
      method: "POST",
      body: JSON.stringify(dataset),
    }),

  importJson: (payload: {
    bank_id?: string | null;
    title?: string;
    subject?: string;
    topic?: string;
    description?: string;
    dataset: QuestionBankDataset | any;
  }) =>
    apiClient<QuestionBank & { items: QuestionBankItem[] }>("/question-banks/import-json", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  addItem: (
    bankId: string,
    payload: {
      external_id?: string;
      question_type?: string;
      question_text: string;
      options: string[];
      correct_option_index: number;
      marks?: number;
      negative_marks?: number;
      difficulty?: string;
      topic?: string;
      explanation?: string;
    }
  ) =>
    apiClient<QuestionBankItem>(`/question-banks/${bankId}/items`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateItem: (
    bankId: string,
    itemId: string,
    payload: {
      external_id?: string;
      question_type?: string;
      question_text?: string;
      options?: string[];
      correct_option_index?: number;
      marks?: number;
      negative_marks?: number;
      difficulty?: string;
      topic?: string;
      explanation?: string;
    }
  ) =>
    apiClient<QuestionBankItem>(`/question-banks/${bankId}/items/${itemId}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deleteItem: (bankId: string, itemId: string) =>
    apiClient<{ message: string }>(`/question-banks/${bankId}/items/${itemId}`, {
      method: "DELETE",
    }),
};
