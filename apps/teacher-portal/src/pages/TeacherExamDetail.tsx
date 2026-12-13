import React, { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { examsApi, ExamSession, ExamQuestion, ExamSubmission } from "@/api/exams";
import { alertsApi, Alert } from "@/api/alerts";
import { devicesApi, Device } from "@/api/devices";
import { questionBanksApi } from "@satark/shared-api";
import type {
  QuestionBank,
  QuestionBankItem,
  StudentQuestionAssignment,
  SubmissionReviewResponse,
  TestCase,
} from "@satark/shared-types";
import {
  ArrowLeft,
  Play,
  Pause,
  RotateCcw,
  Square,
  Clock,
  ShieldCheck,
  AlertTriangle,
  Monitor,
  CheckCircle,
  Loader2,
  Copy,
  Check,
  Plus,
  Trash2,
  Edit,
  Eye,
  HelpCircle,
  Users,
  Database,
  Upload,
  Download,
  FileJson,
  Shuffle,
  Unlock,
  Lock,
  Terminal,
  Award,
  Camera,
  RefreshCw,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { useRealtimeSocket } from "@/hooks/useRealtimeSocket";
import { useWebRTCStream } from "@/hooks/useWebRTCStream";
import { TeacherScreenViewerModal } from "@/components/webrtc/TeacherScreenViewerModal";

interface LockedCandidate {
  student_id: string;
  student_name: string;
  student_email?: string;
  reason?: string;
  tab_switch_number?: number;
}

const ALL_LANGUAGES = ["c", "cpp", "java", "python"];

export const TeacherExamDetail: React.FC = () => {
  const { id, examId } = useParams<{ id?: string; examId?: string }>();
  const effectiveExamId = examId || id;
  const navigate = useNavigate();

  const [exam, setExam] = useState<ExamSession | null>(null);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [questions, setQuestions] = useState<ExamQuestion[]>([]);
  const [submissions, setSubmissions] = useState<ExamSubmission[]>([]);
  const [assignments, setAssignments] = useState<StudentQuestionAssignment[]>([]);
  const [lockedStudents, setLockedStudents] = useState<LockedCandidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  // Realtime WS + WebRTC
  const { lastMessage, send } = useRealtimeSocket({
    channel: "teacher",
    onMessage: (msg) => {
      if (msg.exam_id && msg.exam_id !== effectiveExamId) return;
      if (msg.type === "student_locked" || msg.type === "student_unlock_requested") {
        setLockedStudents((prev) => {
          const exists = prev.some((s) => s.student_id === msg.student_id);
          if (exists) return prev;
          return [
            ...prev,
            {
              student_id: msg.student_id,
              student_name: msg.student_name || "Candidate",
              student_email: msg.student_email,
              reason: msg.reason,
              tab_switch_number: msg.tab_switch_number,
            },
          ];
        });
      } else if (msg.type === "student_unlocked_confirmed") {
        setLockedStudents((prev) => prev.filter((s) => s.student_id !== msg.student_id));
      } else if (msg.type === "student_submission") {
        loadExamDetails();
      }
    },
  });

  const {
    isViewing,
    remoteStream,
    activePeerId,
    requestScreenShare,
    stopScreenShare,
  } = useWebRTCStream({
    role: "teacher",
    sendMessage: send,
    lastMessage,
  });

  // Question Form State (supports mcq, multiple_select, true_false, short_answer, coding)
  const [qDialogOpen, setQDialogOpen] = useState(false);
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [qType, setQType] = useState<"mcq" | "multiple_select" | "true_false" | "short_answer" | "coding">("mcq");
  const [qTitle, setQTitle] = useState("");
  const [qText, setQText] = useState("");
  const [qOptionA, setQOptionA] = useState("");
  const [qOptionB, setQOptionB] = useState("");
  const [qOptionC, setQOptionC] = useState("");
  const [qOptionD, setQOptionD] = useState("");
  const [qCorrectIdx, setQCorrectIdx] = useState<number>(0);
  const [qCorrectMulti, setQCorrectMulti] = useState<number[]>([0]);
  const [qShortAnswers, setQShortAnswers] = useState("");
  const [qExplanation, setQExplanation] = useState("");
  const [qMarks, setQMarks] = useState<number>(1);
  // Coding fields
  const [qAllowedLangs, setQAllowedLangs] = useState<string[]>(["c", "cpp", "java", "python"]);
  const [qInputFormat, setQInputFormat] = useState("");
  const [qOutputFormat, setQOutputFormat] = useState("");
  const [qConstraints, setQConstraints] = useState("1 <= N <= 10^5");
  const [qSampleInput, setQSampleInput] = useState("");
  const [qSampleOutput, setQSampleOutput] = useState("");
  const [qStarterCode, setQStarterCode] = useState<Record<string, string>>({});
  const [qTestCases, setQTestCases] = useState<TestCase[]>([
    { input: "", expected_output: "", is_hidden: false, marks: 5 },
  ]);
  const [savingQuestion, setSavingQuestion] = useState(false);

  // Import from Question Bank State
  const [bankDialogOpen, setBankDialogOpen] = useState(false);
  const [banks, setBanks] = useState<QuestionBank[]>([]);
  const [selectedBankId, setSelectedBankId] = useState<string>("");
  const [bankItems, setBankItems] = useState<QuestionBankItem[]>([]);
  const [selectedBankItemIds, setSelectedBankItemIds] = useState<string[]>([]);
  const [importingBank, setImportingBank] = useState(false);

  // Import JSON Modal State
  const [jsonDialogOpen, setJsonDialogOpen] = useState(false);
  const [jsonText, setJsonText] = useState("");
  const [jsonPreviewResult, setJsonPreviewResult] = useState<any | null>(null);
  const [importingJson, setImportingJson] = useState(false);

  // Random Assignment View Modal
  const [assignmentModalOpen, setAssignmentModalOpen] = useState(false);
  const [randomizing, setRandomizing] = useState(false);

  // Preview, Grading, & Publishing State
  const [previewOpen, setPreviewOpen] = useState(false);
  const [publishDialogOpen, setPublishDialogOpen] = useState(false);
  const [passingPct, setPassingPct] = useState<number>(40);
  const [publishing, setPublishing] = useState(false);

  const [reviewDialogOpen, setReviewDialogOpen] = useState(false);
  const [activeReview, setActiveReview] = useState<SubmissionReviewResponse | null>(null);
  const [gradeInputs, setGradeInputs] = useState<Record<string, { score: number; feedback: string }>>({});
  const [savingGradeQId, setSavingGradeQId] = useState<string | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletingExam, setDeletingExam] = useState(false);

  const loadExamDetails = async (includeQuestions = true) => {
    if (!effectiveExamId) return;
    try {
      const promises: Promise<any>[] = [
        examsApi.get(effectiveExamId),
        alertsApi.list(effectiveExamId).catch(() => []),
        devicesApi.list().catch(() => []),
        examsApi.getSubmissions(effectiveExamId).catch(() => []),
      ];
      if (includeQuestions) {
        promises.push(examsApi.getQuestions(effectiveExamId).catch(() => []));
      }

      const results = await Promise.all(promises);
      const exmData: ExamSession = results[0];
      const altData = results[1];
      const devData = results[2];
      const subData = results[3];
      const qData = includeQuestions ? results[4] : undefined;

      setExam(exmData);
      setPassingPct(exmData.passing_percentage ?? 40);
      setAlerts(Array.isArray(altData) ? altData : []);
      setDevices(Array.isArray(devData) ? devData : []);
      setSubmissions(Array.isArray(subData) ? subData : []);
      if (includeQuestions) {
        setQuestions(Array.isArray(qData) ? qData : []);
        if (exmData.policy_config?.random_question_assignment) {
          examsApi
            .getQuestionAssignments(effectiveExamId)
            .then((asg) => setAssignments(Array.isArray(asg) ? asg : []))
            .catch(() => {});
        }
      }
    } catch {
      toast.error("Failed to load examination details");
      navigate("/exams");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadExamDetails(true);
    const interval = setInterval(() => loadExamDetails(false), 20000);
    return () => clearInterval(interval);
  }, [effectiveExamId]);

  const isLabExam = Boolean(exam?.exam_type === "lab" || exam?.policy_config?.exam_type === "lab");
  const isEditable = exam?.status === "draft" || exam?.status === "scheduled";

  const handleOpenAddQuestion = () => {
    setEditingQuestionId(null);
    setQType(isLabExam ? "coding" : "mcq");
    setQTitle("");
    setQText("");
    setQOptionA("");
    setQOptionB("");
    setQOptionC("");
    setQOptionD("");
    setQCorrectIdx(0);
    setQCorrectMulti([0]);
    setQShortAnswers("");
    setQExplanation("");
    setQMarks(isLabExam ? 10 : 1);
    setQAllowedLangs(["c", "cpp", "java", "python"]);
    setQInputFormat("");
    setQOutputFormat("");
    setQConstraints("1 <= N <= 10^5");
    setQSampleInput("");
    setQSampleOutput("");
    setQStarterCode({});
    setQTestCases([{ input: "", expected_output: "", is_hidden: false, marks: isLabExam ? 10 : 5 }]);
    setQDialogOpen(true);
  };

  const handleOpenEditQuestion = (q: ExamQuestion) => {
    setEditingQuestionId(q.id);
    const qt = (q.question_type || "mcq") as any;
    setQType(qt);
    setQTitle(q.title || "");
    setQText(q.question_text);
    setQOptionA(q.options?.[0] || "");
    setQOptionB(q.options?.[1] || "");
    setQOptionC(q.options?.[2] || "");
    setQOptionD(q.options?.[3] || "");
    setQCorrectIdx(q.correct_option_index ?? 0);
    setQCorrectMulti(Array.isArray(q.correct_answers) ? q.correct_answers.map(Number) : [0]);
    setQShortAnswers(Array.isArray(q.correct_answers) ? q.correct_answers.join(", ") : "");
    setQExplanation(q.explanation || "");
    setQMarks(q.marks);
    setQAllowedLangs(q.allowed_languages && q.allowed_languages.length ? q.allowed_languages : ["c", "cpp", "java", "python"]);
    setQInputFormat(q.input_format || "");
    setQOutputFormat(q.output_format || "");
    setQConstraints(q.constraints || "");
    setQSampleInput(q.sample_input || "");
    setQSampleOutput(q.sample_output || "");
    setQStarterCode(q.starter_code || {});
    setQTestCases(
      q.test_cases && q.test_cases.length > 0
        ? q.test_cases
        : [{ input: "", expected_output: "", is_hidden: false, marks: 5 }]
    );
    setQDialogOpen(true);
  };

  const handleSaveQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveExamId) return;
    if (!qText.trim()) {
      toast.error(qType === "coding" ? "Please enter problem description" : "Please enter question prompt");
      return;
    }

    let payload: any = {
      title: qTitle.trim() || undefined,
      question_text: qText.trim(),
      question_type: qType,
      marks: qMarks,
      explanation: qExplanation.trim() || undefined,
    };

    if (qType === "mcq") {
      const options = [qOptionA.trim(), qOptionB.trim(), qOptionC.trim(), qOptionD.trim()].filter(Boolean);
      if (options.length < 2) {
        toast.error("Please enter at least 2 options");
        return;
      }
      payload.options = options;
      payload.correct_option_index = qCorrectIdx;
    } else if (qType === "true_false") {
      payload.options = ["True", "False"];
      payload.correct_option_index = qCorrectIdx === 1 ? 1 : 0;
    } else if (qType === "multiple_select") {
      const options = [qOptionA.trim(), qOptionB.trim(), qOptionC.trim(), qOptionD.trim()].filter(Boolean);
      if (options.length < 2 || qCorrectMulti.length === 0) {
        toast.error("Enter at least 2 options and check at least 1 correct answer");
        return;
      }
      payload.options = options;
      payload.correct_answers = qCorrectMulti.filter((i) => i < options.length);
    } else if (qType === "short_answer") {
      const accepted = qShortAnswers
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (accepted.length === 0) {
        toast.error("Enter at least one acceptable short answer keyword");
        return;
      }
      payload.options = [];
      payload.correct_answers = accepted;
    } else if (qType === "coding") {
      const cleanedCases = qTestCases
        .filter((tc) => tc.expected_output.trim() !== "")
        .map((tc) => ({
          input: tc.input,
          expected_output: tc.expected_output,
          is_hidden: Boolean(tc.is_hidden),
          marks: Math.max(1, Number(tc.marks) || 1),
        }));

      if (cleanedCases.length === 0 && !qSampleOutput.trim()) {
        toast.error("Add Expected Output for at least one test case or Sample Expected Output for strict grading.");
        return;
      }

      payload.options = qAllowedLangs.length ? qAllowedLangs : ["python"];
      payload.allowed_languages = qAllowedLangs.length ? qAllowedLangs : ["python"];
      payload.input_format = qInputFormat.trim() || undefined;
      payload.output_format = qOutputFormat.trim() || undefined;
      payload.constraints = qConstraints;
      payload.sample_input = qSampleInput;
      payload.sample_output = qSampleOutput;
      payload.starter_code = qStarterCode;
      payload.test_cases = cleanedCases;
    }

    setSavingQuestion(true);
    try {
      if (editingQuestionId) {
        await examsApi.updateQuestion(effectiveExamId, editingQuestionId, payload);
        toast.success("Question updated");
      } else {
        await examsApi.createQuestion(effectiveExamId, {
          ...payload,
          order_num: questions.length + 1,
        });
        toast.success("Question added");
      }
      setQDialogOpen(false);
      loadExamDetails();
    } catch (err: any) {
      toast.error(err.message || "Failed to save question");
    } finally {
      setSavingQuestion(false);
    }
  };

  const handleDeleteQuestion = async (questionId: string) => {
    if (!effectiveExamId) return;
    if (!window.confirm("Delete this question?")) return;
    try {
      await examsApi.deleteQuestion(effectiveExamId, questionId);
      toast.success("Question removed");
      loadExamDetails();
    } catch (err: any) {
      toast.error(err.message || "Failed to delete question");
    }
  };

  const handleToggleRandomAssignment = async (enable: boolean) => {
    if (!effectiveExamId || !exam) return;
    try {
      const nextPolicy = {
        ...(exam.policy_config || {}),
        random_question_assignment: enable,
        questions_per_student: exam.policy_config?.questions_per_student || 1,
      };
      const updated = await examsApi.updateExam(effectiveExamId, { policy_config: nextPolicy });
      setExam(updated);
      toast.success(`Random Question Assignment ${enable ? "Enabled" : "Disabled"}`);
      loadExamDetails();
    } catch (err: any) {
      toast.error(err.message || "Failed to update policy");
    }
  };

  const handleChangeQuestionsPerStudent = async (count: number) => {
    if (!effectiveExamId || !exam) return;
    try {
      const updated = await examsApi.updateExam(effectiveExamId, {
        policy_config: {
          ...(exam.policy_config || {}),
          random_question_assignment: true,
          questions_per_student: count,
        },
      });
      setExam(updated);
      toast.success(`Assigned questions per student updated to ${count}`);
    } catch (err: any) {
      toast.error(err.message || "Failed to update count");
    }
  };

  const handleRandomizeAssignments = async () => {
    if (!effectiveExamId) return;
    setRandomizing(true);
    try {
      const res = await examsApi.randomizeAssignments(effectiveExamId);
      toast.success(res.message);
      const asg = await examsApi.getQuestionAssignments(effectiveExamId);
      setAssignments(asg);
      setAssignmentModalOpen(true);
    } catch (err: any) {
      toast.error(err.message || "Failed to randomize assignments");
    } finally {
      setRandomizing(false);
    }
  };

  const handleOpenBankImport = async () => {
    setBankDialogOpen(true);
    try {
      const list = await questionBanksApi.list();
      setBanks(list);
      if (list.length > 0) {
        const firstId = list[0].id;
        setSelectedBankId(firstId);
        const detail = await questionBanksApi.get(firstId);
        setBankItems(detail.items || []);
        setSelectedBankItemIds([]);
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to load Question Banks");
    }
  };

  const handleSelectBank = async (bankId: string) => {
    setSelectedBankId(bankId);
    setSelectedBankItemIds([]);
    try {
      const detail = await questionBanksApi.get(bankId);
      setBankItems(detail.items || []);
    } catch {
      toast.error("Failed to load bank items");
    }
  };

  const handleImportSelectedFromBank = async () => {
    if (!effectiveExamId || selectedBankItemIds.length === 0) return;
    setImportingBank(true);
    try {
      const added = await examsApi.importFromBank(effectiveExamId, selectedBankItemIds);
      toast.success(`Imported ${added.length} question(s) from Question Bank`);
      setBankDialogOpen(false);
      loadExamDetails();
    } catch (err: any) {
      toast.error(err.message || "Failed to import from bank");
    } finally {
      setImportingBank(false);
    }
  };

  const handlePreviewJson = async () => {
    if (!effectiveExamId || !jsonText.trim()) return;
    setImportingJson(true);
    try {
      const parsed = JSON.parse(jsonText);
      const res = await examsApi.importQuestionsJson(effectiveExamId, parsed, true);
      setJsonPreviewResult(res);
      if (res.errors && res.errors.length > 0) {
        toast.warning(`Validation found ${res.errors.length} issue(s)`);
      } else {
        toast.success(`Validated ${res.total_valid} question(s) cleanly`);
      }
    } catch (err: any) {
      toast.error(err.message || "Invalid JSON dataset");
    } finally {
      setImportingJson(false);
    }
  };

  const handleCommitJsonImport = async () => {
    if (!effectiveExamId || !jsonText.trim()) return;
    setImportingJson(true);
    try {
      const parsed = JSON.parse(jsonText);
      const res = await examsApi.importQuestionsJson(effectiveExamId, parsed, false);
      toast.success(`Imported ${res.imported_count} question(s) into exam`);
      setJsonDialogOpen(false);
      setJsonText("");
      setJsonPreviewResult(null);
      loadExamDetails();
    } catch (err: any) {
      toast.error(err.message || "Import failed");
    } finally {
      setImportingJson(false);
    }
  };

  const handleExportJson = async () => {
    if (!effectiveExamId) return;
    try {
      const data = await examsApi.exportQuestionsJson(effectiveExamId);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `SATARK_${exam?.exam_code || effectiveExamId}_Questions.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Exported exam questions JSON");
    } catch (err: any) {
      toast.error(err.message || "Export failed");
    }
  };

  const handleDownloadTemplate = async (forceType?: "normal" | "lab") => {
    try {
      const targetType = forceType || (exam?.exam_type === "lab" ? "lab" : "normal");
      const tpl = await examsApi.getQuestionsTemplate(targetType);
      setJsonText(JSON.stringify(tpl, null, 2));
      setJsonPreviewResult(null);
      toast.info(
        targetType === "lab"
          ? "Loaded Lab Exam coding template (programs, starter code & test cases)"
          : "Loaded theory question JSON template"
      );
    } catch {
      toast.error("Failed to load template");
    }
  };

  const handleDownloadSampleJsonFile = async () => {
    try {
      const targetType = exam?.exam_type === "lab" ? "lab" : "normal";
      const tpl = await examsApi.getQuestionsTemplate(targetType);
      const blob = new Blob([JSON.stringify(tpl, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download =
        targetType === "lab"
          ? "practical_lab_exam_questions.json"
          : "theory_exam_questions_template.json";
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Downloaded JSON file");
    } catch {
      toast.error("Failed to download JSON template file");
    }
  };

  const handleJsonFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      setJsonText(JSON.stringify(parsed, null, 2));
      if (effectiveExamId) {
        const res = await examsApi.importQuestionsJson(effectiveExamId, parsed, true);
        setJsonPreviewResult(res);
        if (res.errors && res.errors.length > 0) {
          toast.warning(`Loaded ${file.name} (${res.errors.length} validation issue(s))`);
        } else {
          toast.success(`Loaded ${file.name}: ${res.total_valid} question(s) validated!`);
        }
      }
    } catch (err: any) {
      toast.error(err.message || "Invalid JSON file");
    }
  };

  const handleUnlockStudent = async (studentId: string) => {
    if (!effectiveExamId) return;
    try {
      const res = await examsApi.unlockStudent(effectiveExamId, studentId);
      toast.success(res.message || "Student unlocked");
      setLockedStudents((prev) => prev.filter((s) => s.student_id !== studentId));
    } catch (err: any) {
      toast.error(err.message || "Failed to unlock student");
    }
  };

  const handleOpenReview = async (submissionId: string) => {
    if (!effectiveExamId) return;
    try {
      const rev = await examsApi.getSubmissionReview(effectiveExamId, submissionId);
      setActiveReview(rev);
      const initGrades: Record<string, { score: number; feedback: string }> = {};
      rev.questions.forEach((q) => {
        initGrades[q.question_id] = {
          score: q.manual_score ?? q.marks_awarded ?? 0,
          feedback: q.feedback || "",
        };
      });
      setGradeInputs(initGrades);
      setReviewDialogOpen(true);
    } catch (err: any) {
      toast.error(err.message || "Failed to open submission review");
    }
  };

  const handleSaveManualGrade = async (questionId: string) => {
    if (!effectiveExamId || !activeReview) return;
    const entry = gradeInputs[questionId];
    if (!entry) return;
    setSavingGradeQId(questionId);
    try {
      await examsApi.gradeAnswer(effectiveExamId, activeReview.submission_id, questionId, {
        manual_score: Number(entry.score),
        feedback: entry.feedback || undefined,
      });
      toast.success("Manual score & feedback saved");
      const refreshed = await examsApi.getSubmissionReview(effectiveExamId, activeReview.submission_id);
      setActiveReview(refreshed);
      loadExamDetails();
    } catch (err: any) {
      toast.error(err.message || "Failed to save grade");
    } finally {
      setSavingGradeQId(null);
    }
  };

  const handlePublishResults = async () => {
    if (!effectiveExamId) return;
    setPublishing(true);
    try {
      const updated = await examsApi.publishResults(effectiveExamId, {
        passing_percentage: Number(passingPct),
      });
      setExam(updated);
      setPublishDialogOpen(false);
      toast.success("Results published! Students can now inspect scores & download PDF certificates.");
      loadExamDetails();
    } catch (err: any) {
      toast.error(err.message || "Failed to publish results");
    } finally {
      setPublishing(false);
    }
  };

  const handleDownloadPdf = async (submissionId: string, studentName?: string) => {
    if (!effectiveExamId) return;
    try {
      await examsApi.downloadPdf(
        effectiveExamId,
        submissionId,
        `SATARK_Scorecard_${exam?.exam_code}_${(studentName || "Student").replace(/\s+/g, "_")}.pdf`
      );
      toast.success("Scorecard PDF downloaded");
    } catch (err: any) {
      toast.error(err.message || "Failed to download PDF");
    }
  };

  const handleCopyPin = () => {
    if (exam) {
      navigator.clipboard.writeText(exam.exam_code);
      setCopied(true);
      toast.success("Exam PIN copied!");
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleRegenerateExamPin = async () => {
    if (!effectiveExamId) return;
    try {
      const updated = await examsApi.regenerateCode(effectiveExamId);
      setExam(updated);
      toast.success("New exam entry PIN generated!");
    } catch (err: any) {
      toast.error(err?.message || "Failed to regenerate exam PIN");
    }
  };

  const handleToggleExamPinStatus = async () => {
    if (!effectiveExamId || !exam) return;
    const nextEnabled = exam.is_access_code_enabled === false;
    try {
      const updated = await examsApi.setAccessCodeStatus(effectiveExamId, nextEnabled);
      setExam(updated);
      toast.success(nextEnabled ? "Exam access PIN enabled" : "Exam access PIN disabled");
    } catch (err: any) {
      toast.error(err?.message || "Failed to toggle exam access PIN");
    }
  };

  const handleAcknowledge = async (alertId: string) => {
    try {
      await alertsApi.acknowledge(alertId, "Acknowledged by proctor");
      toast.success("Alert acknowledged");
      loadExamDetails();
    } catch {
      toast.error("Failed to acknowledge alert");
    }
  };

  const handleStart = async () => {
    if (!effectiveExamId) return;
    try {
      await examsApi.start(effectiveExamId);
      toast.success("Exam session started!");
      loadExamDetails();
    } catch (err: any) {
      toast.error(err.message || "Failed to start exam");
    }
  };

  const handlePause = async () => {
    if (!effectiveExamId) return;
    try {
      await examsApi.pause(effectiveExamId);
      toast.info("Exam paused");
      loadExamDetails();
    } catch (err: any) {
      toast.error(err.message || "Failed to pause exam");
    }
  };

  const handleResume = async () => {
    if (!effectiveExamId) return;
    try {
      await examsApi.resume(effectiveExamId);
      toast.success("Exam resumed");
      loadExamDetails();
    } catch (err: any) {
      toast.error(err.message || "Failed to resume exam");
    }
  };

  const handleEnd = async () => {
    if (!effectiveExamId) return;
    if (!window.confirm("Stop this examination immediately and close all connected student sessions?")) return;
    try {
      await examsApi.end(effectiveExamId);
      toast.success("Examination stopped and finalized");
      loadExamDetails(false);
    } catch (err: any) {
      toast.error(err.message || "Failed to stop exam");
    }
  };

  const handleConfirmDeleteExam = async () => {
    if (!effectiveExamId) return;
    setDeletingExam(true);
    try {
      const res = await examsApi.delete(effectiveExamId);
      toast.success(res.message || "Examination deleted");
      setDeleteDialogOpen(false);
      navigate("/exams", { replace: true });
    } catch (err: any) {
      toast.error(err.message || "Failed to delete exam");
    } finally {
      setDeletingExam(false);
    }
  };

  const handleGrantTime = async (minutes: number) => {
    if (!effectiveExamId) return;
    try {
      const res = await examsApi.grantTime(effectiveExamId, minutes);
      toast.success(`Granted +${minutes}m! New duration: ${res.duration_minutes}m`);
      loadExamDetails();
    } catch (err: any) {
      toast.error(err.message || "Failed to grant time");
    }
  };

  if (loading || !exam) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-[#16A34A]" />
        <p className="text-sm text-stone-500 font-medium">Loading examination workspace...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="outline" size="sm" onClick={() => navigate("/exams")} className="rounded-xl">
          <ArrowLeft className="w-4 h-4 mr-1" /> All Examinations
        </Button>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            onClick={() => navigate(`/exams/${exam.id}/live`)}
            className="bg-[#16A34A] hover:bg-[#15803D] text-white font-bold text-xs rounded-xl gap-1.5"
          >
            <Camera className="w-3.5 h-3.5" /> Live Monitoring Grid
          </Button>
          <Button variant="outline" size="sm" onClick={() => setPreviewOpen(true)} className="rounded-xl text-xs gap-1.5">
            <Eye className="w-3.5 h-3.5" /> Preview
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPublishDialogOpen(true)}
            className="rounded-xl text-xs gap-1.5 border-emerald-300 text-emerald-700 hover:bg-emerald-50"
          >
            <Award className="w-3.5 h-3.5" />
            {exam.is_results_published ? "Results Published" : "Publish Results"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setDeleteDialogOpen(true)}
            className="rounded-xl text-xs gap-1.5 border-rose-200 text-rose-600 hover:bg-rose-50 hover:text-rose-700"
          >
            <Trash2 className="w-3.5 h-3.5" /> Delete Exam
          </Button>
        </div>
      </div>

      {/* Hero Header Card */}
      <div className="rounded-3xl bg-white border border-stone-200/80 p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6 border-l-4 border-l-[#16A34A] shadow-xs">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <Badge variant="outline" className="text-xs uppercase font-bold bg-[#F0FDF4] text-[#16A34A] border-emerald-200">
              {exam.status}
            </Badge>
            <Badge className={isLabExam ? "bg-purple-100 text-purple-800 border-purple-200" : "bg-blue-100 text-blue-800 border-blue-200"}>
              {isLabExam ? "Lab Exam (Coding)" : "Theory Exam"}
            </Badge>
            <span className="text-xs text-stone-500">Duration: {exam.duration_minutes} mins</span>
            <span className="text-xs text-stone-500">Questions: {questions.length}</span>
          </div>
          <h1 className="text-2xl font-extrabold text-slate-900">{exam.title}</h1>
          <p className="text-xs text-stone-500 mt-1 max-w-xl">
            {exam.description || "Proctored academic assessment session"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="px-4 py-2.5 rounded-2xl bg-[#FAF9F6] border border-stone-200 flex items-center gap-2.5">
            <div>
              <span className="text-[10px] uppercase font-bold text-stone-400 block">
                Entry PIN {exam.is_access_code_enabled === false ? "(Disabled)" : ""}
              </span>
              <span className="font-mono text-base font-extrabold text-[#16A34A] tracking-widest">{exam.exam_code}</span>
            </div>
            <Button size="sm" variant="ghost" onClick={handleCopyPin} className="h-8 w-8 p-0" title="Copy PIN">
              {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
            </Button>
            <Button size="sm" variant="ghost" onClick={handleRegenerateExamPin} className="h-8 w-8 p-0" title="Regenerate Exam PIN">
              <RefreshCw className="w-3.5 h-3.5 text-slate-600" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={handleToggleExamPinStatus}
              className={`h-8 px-2 text-[11px] font-bold ${exam.is_access_code_enabled === false ? "text-emerald-600" : "text-rose-600"}`}
              title={exam.is_access_code_enabled === false ? "Enable Exam PIN" : "Disable Exam PIN"}
            >
              {exam.is_access_code_enabled === false ? <Unlock className="w-3.5 h-3.5 mr-1" /> : <Lock className="w-3.5 h-3.5 mr-1" />}
              {exam.is_access_code_enabled === false ? "Enable" : "Disable"}
            </Button>
          </div>

          {isEditable && (
            <Button onClick={handleStart} className="bg-[#16A34A] hover:bg-[#15803D] text-white font-bold text-xs rounded-xl gap-1.5 h-10">
              <Play className="w-4 h-4" /> Start Exam
            </Button>
          )}
          {exam.status === "active" && (
            <>
              <Button variant="outline" onClick={() => handleGrantTime(10)} className="text-xs rounded-xl h-10 gap-1">
                <Clock className="w-3.5 h-3.5" /> +10m
              </Button>
              <Button variant="outline" onClick={handlePause} className="text-xs rounded-xl h-10 gap-1">
                <Pause className="w-3.5 h-3.5" /> Pause
              </Button>
              <Button variant="destructive" onClick={handleEnd} className="text-xs rounded-xl h-10 gap-1">
                <Square className="w-3.5 h-3.5" /> Stop Exam
              </Button>
            </>
          )}
          {exam.status === "paused" && (
            <>
              <Button onClick={handleResume} className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs rounded-xl h-10 gap-1">
                <RotateCcw className="w-3.5 h-3.5" /> Resume
              </Button>
              <Button variant="destructive" onClick={handleEnd} className="text-xs rounded-xl h-10 gap-1">
                <Square className="w-3.5 h-3.5" /> Stop Exam
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Locked Students Alert Banner */}
      {lockedStudents.length > 0 && (
        <div className="rounded-2xl bg-rose-50 border border-rose-200 p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-rose-800 font-bold text-xs">
            <Lock className="w-4 h-4" /> Locked Candidates Awaiting Re-Admission ({lockedStudents.length})
          </div>
          <div className="flex flex-wrap gap-2">
            {lockedStudents.map((ls) => (
              <div key={ls.student_id} className="flex items-center gap-3 bg-white border border-rose-200 px-3 py-2 rounded-xl text-xs">
                <div>
                  <p className="font-bold text-slate-900">{ls.student_name}</p>
                  <p className="text-[11px] text-rose-600">{ls.reason || "Tab switch lockout"}</p>
                </div>
                <Button
                  size="sm"
                  onClick={() => handleUnlockStudent(ls.student_id)}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] h-7 rounded-lg gap-1"
                >
                  <Unlock className="w-3 h-3" /> Unlock
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Main Tabs */}
      <Tabs defaultValue="questions" className="space-y-4">
        <TabsList className="bg-stone-100 p-1 rounded-2xl border border-stone-200/80">
          <TabsTrigger value="questions" className="rounded-xl text-xs font-bold">
            Questions & Problems ({questions.length})
          </TabsTrigger>
          <TabsTrigger value="submissions" className="rounded-xl text-xs font-bold">
            Submissions & Grading ({submissions.length})
          </TabsTrigger>
          <TabsTrigger value="monitoring" className="rounded-xl text-xs font-bold">
            Alerts & Devices ({alerts.length})
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: QUESTIONS MANAGEMENT */}
        <TabsContent value="questions" className="space-y-4">
          {/* Random Question Assignment Banner */}
          <div className="p-4 rounded-2xl border border-emerald-200/80 bg-[#F0FDF4]/60 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-white border border-emerald-200 flex items-center justify-center text-[#16A34A] shrink-0">
                <Shuffle className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-slate-900">Automatic Random Question Assignment</h4>
                <p className="text-[11px] text-stone-600 mt-0.5">
                  Randomly assign a subset of questions to each enrolled student for randomized paper sets.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {Boolean(exam.policy_config?.random_question_assignment) && (
                <>
                  <select
                    value={exam.policy_config?.questions_per_student || 1}
                    onChange={(e) => handleChangeQuestionsPerStudent(Number(e.target.value))}
                    className="h-8 rounded-xl border border-emerald-300 bg-white px-2.5 text-xs font-bold text-slate-800"
                  >
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                      <option key={n} value={n}>
                        {n} / student
                      </option>
                    ))}
                  </select>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleRandomizeAssignments}
                    disabled={randomizing}
                    className="h-8 text-xs rounded-xl border-emerald-300 bg-white"
                  >
                    {randomizing ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" /> : <Shuffle className="w-3.5 h-3.5 mr-1" />}
                    Distribute Now
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setAssignmentModalOpen(true)}
                    className="h-8 text-xs rounded-xl border-emerald-300 bg-white"
                  >
                    View ({assignments.length})
                  </Button>
                </>
              )}
              <Button
                size="sm"
                variant={exam.policy_config?.random_question_assignment ? "default" : "outline"}
                onClick={() => handleToggleRandomAssignment(!exam.policy_config?.random_question_assignment)}
                className={
                  exam.policy_config?.random_question_assignment
                    ? "h-8 text-xs rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white"
                    : "h-8 text-xs rounded-xl bg-white"
                }
              >
                {exam.policy_config?.random_question_assignment ? "Enabled" : "Enable Random"}
              </Button>
            </div>
          </div>

          {/* Question Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {isEditable && (
                <>
                  <Button
                    size="sm"
                    onClick={handleOpenAddQuestion}
                    className="bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold rounded-xl gap-1.5"
                  >
                    <Plus className="w-4 h-4" /> {isLabExam ? "Add Coding Problem" : "Add Question"}
                  </Button>
                  <Button size="sm" variant="outline" onClick={handleOpenBankImport} className="text-xs rounded-xl gap-1.5">
                    <Database className="w-3.5 h-3.5 text-[#16A34A]" /> Import from Bank
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setJsonDialogOpen(true)} className="text-xs rounded-xl gap-1.5">
                    <Upload className="w-3.5 h-3.5 text-[#16A34A]" /> Import JSON
                  </Button>
                </>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" onClick={handleExportJson} className="text-xs rounded-xl gap-1.5">
                <Download className="w-3.5 h-3.5" /> Export JSON
              </Button>
            </div>
          </div>

          {/* Question Cards List */}
          {questions.length === 0 ? (
            <Card className="rounded-3xl border-stone-200/80 py-14 text-center">
              <CardContent className="space-y-3">
                {isLabExam ? <Terminal className="w-10 h-10 text-purple-400 mx-auto" /> : <HelpCircle className="w-10 h-10 text-stone-300 mx-auto" />}
                <h3 className="text-sm font-bold text-slate-900">
                  {isLabExam ? "No Coding Problems Added" : "No Questions Added Yet"}
                </h3>
                <p className="text-xs text-stone-500 max-w-sm mx-auto">
                  {isLabExam
                    ? "Create programming problems with sample inputs and hidden test cases."
                    : "Add MCQ, multi-select, true/false, short answer, or import from your Question Bank."}
                </p>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {questions.map((q, idx) => (
                <Card key={q.id} className="rounded-2xl border-stone-200/80 shadow-xs">
                  <CardContent className="p-5 space-y-3">
                    <div className="flex items-start justify-between gap-4">
                      <div className="space-y-1 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Badge variant="outline" className="font-mono text-[10px] font-bold bg-[#F0FDF4] text-[#16A34A] border-emerald-200">
                            Q{idx + 1}
                          </Badge>
                          <Badge variant="secondary" className="text-[10px] uppercase">
                            {(q.question_type || "mcq").replace("_", " ")}
                          </Badge>
                          <Badge variant="outline" className="text-[10px] font-bold">
                            {q.marks} Marks
                          </Badge>
                        </div>
                        {q.title && (
                          <p className="text-sm font-extrabold text-slate-900">{q.title}</p>
                        )}
                        <p className="text-sm font-bold text-slate-900 whitespace-pre-wrap">{q.question_text}</p>
                      </div>

                      {isEditable && (
                        <div className="flex items-center gap-1 shrink-0">
                          <Button size="sm" variant="ghost" onClick={() => handleOpenEditQuestion(q)} className="h-8 w-8 p-0">
                            <Edit className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => handleDeleteQuestion(q.id)}
                            className="h-8 w-8 p-0 text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      )}
                    </div>

                    {q.question_type === "coding" ? (
                      <div className="p-3 rounded-xl bg-purple-50/70 border border-purple-200/70 text-xs space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-purple-900">Languages:</span>
                          {(q.allowed_languages || []).map((lang) => (
                            <Badge key={lang} variant="outline" className="text-[10px] uppercase bg-white">
                              {lang}
                            </Badge>
                          ))}
                          <span className="ml-auto font-mono text-[11px] text-purple-700">
                            {(q.test_cases || []).length} Test Case(s) ({(q.test_cases || []).filter((t) => t.is_hidden).length} Hidden)
                          </span>
                        </div>
                        {q.constraints && <p className="text-stone-600 font-mono text-[11px]">Constraints: {q.constraints}</p>}
                      </div>
                    ) : q.question_type === "short_answer" ? (
                      <div className="text-xs text-stone-600 bg-stone-50 px-3 py-2 rounded-xl border border-stone-200/60">
                        <strong>Accepted Keywords:</strong> {(q.correct_answers || []).join(", ")}
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {(q.options || []).map((opt, oIdx) => {
                          const isCorr =
                            q.question_type === "multiple_select"
                              ? (q.correct_answers || []).includes(oIdx)
                              : q.correct_option_index === oIdx;
                          return (
                            <div
                              key={oIdx}
                              className={`px-3 py-2 rounded-xl border text-xs flex items-center gap-2 ${
                                isCorr
                                  ? "bg-emerald-50 border-emerald-300 text-emerald-900 font-semibold"
                                  : "bg-stone-50 border-stone-200 text-stone-600"
                              }`}
                            >
                              <span className="font-mono font-bold">{String.fromCharCode(65 + oIdx)}.</span>
                              <span className="flex-1">{opt}</span>
                              {isCorr && <CheckCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        {/* TAB 2: SUBMISSIONS & GRADING */}
        <TabsContent value="submissions" className="space-y-4">
          <Card className="rounded-3xl border-stone-200/80 shadow-xs">
            <CardHeader className="flex flex-row items-center justify-between border-b border-stone-100">
              <CardTitle className="text-base font-bold flex items-center gap-2">
                <Users className="w-4 h-4 text-[#16A34A]" /> Candidate Submissions ({submissions.length})
              </CardTitle>
              <Button
                size="sm"
                onClick={() => setPublishDialogOpen(true)}
                className="bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold rounded-xl gap-1.5"
              >
                <Award className="w-3.5 h-3.5" />
                {exam.is_results_published ? "Update Published Results" : "Publish Results"}
              </Button>
            </CardHeader>
            <CardContent className="pt-4">
              {submissions.length === 0 ? (
                <div className="py-12 text-center text-xs text-stone-400">
                  No candidate submissions recorded yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="border-b border-stone-200 text-stone-500">
                      <tr>
                        <th className="py-2.5 px-3">Candidate</th>
                        <th className="py-2.5 px-3">Score</th>
                        <th className="py-2.5 px-3">Result</th>
                        <th className="py-2.5 px-3">Tab Switches</th>
                        <th className="py-2.5 px-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {submissions.map((sub) => (
                        <tr key={sub.id} className="hover:bg-stone-50/70">
                          <td className="py-3 px-3">
                            <p className="font-bold text-slate-900">{sub.student_name || sub.student_id}</p>
                            {sub.assigned_question_text && (
                              <p className="text-[10px] text-stone-400 truncate max-w-xs">
                                Assigned: {sub.assigned_question_text}
                              </p>
                            )}
                          </td>
                          <td className="py-3 px-3 font-mono font-bold">
                            {sub.score ?? 0} / {sub.total_marks ?? 0} ({sub.percentage ?? 0}%)
                          </td>
                          <td className="py-3 px-3">
                            <Badge
                              variant="outline"
                              className={
                                sub.is_passed
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                  : "bg-rose-50 text-rose-700 border-rose-200"
                              }
                            >
                              {sub.is_passed ? "PASS" : "FAIL"}
                            </Badge>
                          </td>
                          <td className="py-3 px-3 font-mono">
                            {sub.tab_switch_count ?? 0}
                            {sub.is_blocked && (
                              <Badge variant="destructive" className="ml-2 text-[9px]">
                                Locked
                              </Badge>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right space-x-2">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleOpenReview(sub.id)}
                              className="h-7 text-[11px] rounded-lg"
                            >
                              Review & Grade
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleDownloadPdf(sub.id, sub.student_name)}
                              className="h-7 text-[11px] rounded-lg gap-1"
                            >
                              <Download className="w-3 h-3" /> PDF
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 3: MONITORING & ALERTS */}
        <TabsContent value="monitoring" className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card className="rounded-3xl border-stone-200/80 shadow-xs">
              <CardHeader className="border-b border-stone-100">
                <CardTitle className="text-sm font-bold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-500" /> Exam Alerts ({alerts.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-4 space-y-3">
                {alerts.length === 0 ? (
                  <p className="text-xs text-stone-400 text-center py-8">No proctoring alerts raised.</p>
                ) : (
                  alerts.map((al) => (
                    <div key={al.id} className="p-3 rounded-xl border border-stone-200 bg-[#FAF9F6] flex items-start justify-between gap-2 text-xs">
                      <div>
                        <p className="font-bold text-slate-900">{al.alert_type}</p>
                        <p className="text-stone-600 mt-0.5">{al.description}</p>
                      </div>
                      {!al.is_acknowledged && (
                        <Button size="sm" variant="outline" onClick={() => handleAcknowledge(al.id)} className="h-7 text-[11px]">
                          Acknowledge
                        </Button>
                      )}
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card className="rounded-3xl border-stone-200/80 shadow-xs">
              <CardHeader className="border-b border-stone-100">
                <CardTitle className="text-sm font-bold flex items-center gap-2">
                  <Monitor className="w-4 h-4 text-[#16A34A]" /> Candidate Devices ({devices.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-4 space-y-3">
                {devices.length === 0 ? (
                  <p className="text-xs text-stone-400 text-center py-8">No connected desktop agent devices.</p>
                ) : (
                  devices.map((dev) => (
                    <div key={dev.id} className="p-3 rounded-xl border border-stone-200 bg-[#FAF9F6] flex items-center justify-between gap-2 text-xs">
                      <div>
                        <p className="font-bold text-slate-900">{dev.hostname || dev.hardware_uuid}</p>
                        <p className="text-stone-500">
                          {dev.os_type} • Status: {dev.status}
                        </p>
                      </div>
                      {dev.owner_user_id && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => requestScreenShare(dev.owner_user_id!, effectiveExamId)}
                          className="h-7 text-[11px]"
                        >
                          Request Screen
                        </Button>
                      )}
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>

      {/* ADD / EDIT QUESTION MODAL */}
      <Dialog open={qDialogOpen} onOpenChange={setQDialogOpen}>
        <DialogContent className="sm:max-w-2xl rounded-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingQuestionId ? "Edit Question" : isLabExam ? "Add Lab Coding Problem" : "Add Question"}</DialogTitle>
            <DialogDescription>Configure question details, marking, and automated evaluation options.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveQuestion} className="space-y-4 pt-2">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
              {(["mcq", "multiple_select", "true_false", "short_answer", "coding"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setQType(t)}
                  className={`py-2 px-2 rounded-xl text-[11px] font-bold border transition-all ${
                    qType === t ? "bg-[#16A34A] text-white border-[#16A34A]" : "bg-stone-50 text-stone-600 border-stone-200"
                  }`}
                >
                  {t.replace("_", " ").toUpperCase()}
                </button>
              ))}
            </div>

            {qType === "coding" && (
              <div>
                <Label className="text-xs font-bold">Question Title *</Label>
                <Input
                  value={qTitle}
                  onChange={(e) => setQTitle(e.target.value)}
                  placeholder="e.g. Sum of Two Numbers"
                  className="mt-1 h-9 text-xs"
                />
              </div>
            )}

            <div>
              <Label className="text-xs font-bold">
                {qType === "coding" ? "Problem Description *" : "Question Prompt *"}
              </Label>
              <Textarea
                value={qText}
                onChange={(e) => setQText(e.target.value)}
                required
                rows={3}
                placeholder={qType === "coding" ? "Describe the problem, task requirements, and edge cases..." : "Enter question statement..."}
                className="mt-1 text-xs rounded-xl"
              />
            </div>

            {qType === "coding" ? (
              <div className="space-y-4 p-4 rounded-2xl bg-purple-50/50 border border-purple-200">
                <div>
                  <Label className="text-xs font-bold block mb-1.5">Allowed Programming Languages</Label>
                  <div className="flex flex-wrap gap-2">
                    {ALL_LANGUAGES.map((lang) => (
                      <label key={lang} className="flex items-center gap-1.5 text-xs font-semibold bg-white px-3 py-1.5 rounded-xl border border-stone-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={qAllowedLangs.includes(lang)}
                          onChange={(e) =>
                            setQAllowedLangs((prev) =>
                              e.target.checked ? [...prev, lang] : prev.filter((l) => l !== lang)
                            )
                          }
                        />
                        {lang.toUpperCase()}
                      </label>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs font-bold">Input Format</Label>
                    <Textarea
                      value={qInputFormat}
                      onChange={(e) => setQInputFormat(e.target.value)}
                      rows={2}
                      placeholder="e.g. Two space-separated integers A and B"
                      className="mt-1 text-xs"
                    />
                  </div>
                  <div>
                    <Label className="text-xs font-bold">Output Format</Label>
                    <Textarea
                      value={qOutputFormat}
                      onChange={(e) => setQOutputFormat(e.target.value)}
                      rows={2}
                      placeholder="e.g. Single integer representing A + B"
                      className="mt-1 text-xs"
                    />
                  </div>
                </div>

                <div>
                  <Label className="text-xs font-bold">Constraints</Label>
                  <Input
                    value={qConstraints}
                    onChange={(e) => setQConstraints(e.target.value)}
                    placeholder="e.g. 1 <= N <= 10^5"
                    className="mt-1 h-8 text-xs font-mono"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs font-bold">Sample Input</Label>
                    <Textarea value={qSampleInput} onChange={(e) => setQSampleInput(e.target.value)} rows={2} placeholder="e.g. 2 3" className="mt-1 text-xs font-mono" />
                  </div>
                  <div>
                    <Label className="text-xs font-bold">Expected Sample Output</Label>
                    <Textarea value={qSampleOutput} onChange={(e) => setQSampleOutput(e.target.value)} rows={2} placeholder="e.g. 5" className="mt-1 text-xs font-mono" />
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label className="text-xs font-bold">
                      Automated Test Cases (Public &amp; Hidden) • Total Test Marks:{" "}
                      <span className="font-mono text-purple-700">
                        {qTestCases.reduce((sum, tc) => sum + Math.max(0, Number(tc.marks) || 0), 0)}
                      </span>
                    </Label>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          const sum = qTestCases.reduce((acc, tc) => acc + Math.max(0, Number(tc.marks) || 0), 0);
                          if (sum > 0) setQMarks(sum);
                        }}
                        className="h-7 text-[11px] rounded-lg"
                      >
                        Sync Total Marks
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setQTestCases((prev) => {
                            const next = [...prev, { input: "", expected_output: "", is_hidden: false, marks: 5 }];
                            const sum = next.reduce((acc, tc) => acc + Math.max(0, Number(tc.marks) || 0), 0);
                            if (sum > 0) setQMarks(sum);
                            return next;
                          });
                        }}
                        className="h-7 text-[11px] rounded-lg"
                      >
                        <Plus className="w-3 h-3 mr-1" /> Add Case
                      </Button>
                    </div>
                  </div>
                  {qTestCases.map((tc, idx) => (
                    <div key={idx} className="p-3 rounded-xl bg-white border border-stone-200 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-bold">Test Case #{idx + 1}</span>
                        <div className="flex items-center gap-3">
                          <label className="flex items-center gap-1 text-[11px] font-semibold">
                            <span>Marks:</span>
                            <Input
                              type="number"
                              min={1}
                              max={100}
                              value={tc.marks ?? 5}
                              onChange={(e) => {
                                const val = Math.max(1, Number(e.target.value) || 1);
                                setQTestCases((prev) => {
                                  const next = prev.map((item, i) => (i === idx ? { ...item, marks: val } : item));
                                  const sum = next.reduce((acc, item) => acc + Math.max(0, Number(item.marks) || 0), 0);
                                  if (sum > 0) setQMarks(sum);
                                  return next;
                                });
                              }}
                              className="h-6 w-14 text-[11px] font-mono px-1.5"
                            />
                          </label>
                          <label className="flex items-center gap-1 text-[11px] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(tc.is_hidden)}
                              onChange={(e) =>
                                setQTestCases((prev) => prev.map((item, i) => (i === idx ? { ...item, is_hidden: e.target.checked } : item)))
                              }
                            />
                            Hidden
                          </label>
                          {qTestCases.length > 1 && (
                            <button
                              type="button"
                              onClick={() => {
                                setQTestCases((prev) => {
                                  const next = prev.filter((_, i) => i !== idx);
                                  const sum = next.reduce((acc, item) => acc + Math.max(0, Number(item.marks) || 0), 0);
                                  if (sum > 0) setQMarks(sum);
                                  return next;
                                });
                              }}
                              className="text-rose-600 text-[11px]"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <Textarea
                          placeholder="STDIN input (e.g. 2 3)"
                          value={tc.input}
                          onChange={(e) =>
                            setQTestCases((prev) => prev.map((item, i) => (i === idx ? { ...item, input: e.target.value } : item)))
                          }
                          rows={2}
                          className="text-xs font-mono"
                        />
                        <Textarea
                          placeholder="Expected STDOUT (e.g. 5)"
                          value={tc.expected_output}
                          onChange={(e) =>
                            setQTestCases((prev) => prev.map((item, i) => (i === idx ? { ...item, expected_output: e.target.value } : item)))
                          }
                          rows={2}
                          className="text-xs font-mono"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : qType === "short_answer" ? (
              <div>
                <Label className="text-xs font-bold">Acceptable Answer Keywords (comma-separated) *</Label>
                <Input
                  value={qShortAnswers}
                  onChange={(e) => setQShortAnswers(e.target.value)}
                  placeholder="e.g. Network Address Translation, NAT"
                  className="mt-1 h-9 text-xs"
                />
              </div>
            ) : qType === "true_false" ? (
              <div className="flex gap-3">
                {["True", "False"].map((lbl, idx) => (
                  <button
                    key={lbl}
                    type="button"
                    onClick={() => setQCorrectIdx(idx)}
                    className={`flex-1 py-2.5 rounded-xl border text-xs font-bold ${
                      qCorrectIdx === idx ? "bg-emerald-50 border-emerald-500 text-emerald-800" : "bg-stone-50 border-stone-200"
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            ) : (
              <div className="space-y-2">
                <Label className="text-xs font-bold">Answer Options *</Label>
                {[
                  { label: "Option A", val: qOptionA, set: setQOptionA, idx: 0 },
                  { label: "Option B", val: qOptionB, set: setQOptionB, idx: 1 },
                  { label: "Option C", val: qOptionC, set: setQOptionC, idx: 2 },
                  { label: "Option D", val: qOptionD, set: setQOptionD, idx: 3 },
                ].map((opt) => (
                  <div key={opt.idx} className="flex items-center gap-2">
                    {qType === "multiple_select" ? (
                      <input
                        type="checkbox"
                        checked={qCorrectMulti.includes(opt.idx)}
                        onChange={(e) =>
                          setQCorrectMulti((prev) =>
                            e.target.checked ? [...prev, opt.idx] : prev.filter((x) => x !== opt.idx)
                          )
                        }
                      />
                    ) : (
                      <input
                        type="radio"
                        name="correct_option"
                        checked={qCorrectIdx === opt.idx}
                        onChange={() => setQCorrectIdx(opt.idx)}
                      />
                    )}
                    <span className="text-xs font-mono font-bold w-16">{opt.label}:</span>
                    <Input
                      value={opt.val}
                      onChange={(e) => opt.set(e.target.value)}
                      required={opt.idx < 2}
                      placeholder={`Option ${String.fromCharCode(65 + opt.idx)}`}
                      className="h-8 text-xs flex-1"
                    />
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label className="text-xs font-bold">Marks</Label>
                <Input
                  type="number"
                  min={1}
                  max={100}
                  value={qMarks}
                  onChange={(e) => setQMarks(Number(e.target.value))}
                  className="mt-1 h-8 text-xs font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <Label className="text-xs font-bold">Explanation (Optional)</Label>
                <Input
                  value={qExplanation}
                  onChange={(e) => setQExplanation(e.target.value)}
                  placeholder="Shown in graded review..."
                  className="mt-1 h-8 text-xs"
                />
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" size="sm" onClick={() => setQDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={savingQuestion} className="bg-[#16A34A] hover:bg-[#15803D] text-white font-bold">
                {savingQuestion ? "Saving..." : editingQuestionId ? "Update Question" : "Save Question"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* IMPORT FROM QUESTION BANK DIALOG */}
      <Dialog open={bankDialogOpen} onOpenChange={setBankDialogOpen}>
        <DialogContent className="sm:max-w-2xl rounded-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Database className="w-4 h-4 text-[#16A34A]" /> Import from Question Bank
            </DialogTitle>
            <DialogDescription className="text-xs">
              Select stored questions from your institutional banks to add into this examination.
            </DialogDescription>
          </DialogHeader>
          {banks.length === 0 ? (
            <p className="text-xs text-stone-500 py-8 text-center">No Question Banks created yet. Visit Question Bank page first.</p>
          ) : (
            <div className="space-y-4">
              <select
                value={selectedBankId}
                onChange={(e) => handleSelectBank(e.target.value)}
                className="w-full h-9 rounded-xl border border-stone-200 px-3 text-xs"
              >
                {banks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title} ({b.subject} • {b.item_count} questions)
                  </option>
                ))}
              </select>
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {bankItems.map((it) => {
                  const checked = selectedBankItemIds.includes(it.id);
                  return (
                    <label key={it.id} className="flex items-start gap-2.5 p-3 rounded-xl border border-stone-200 hover:bg-stone-50 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setSelectedBankItemIds((prev) =>
                            e.target.checked ? [...prev, it.id] : prev.filter((id) => id !== it.id)
                          )
                        }
                        className="mt-0.5"
                      />
                      <div className="flex-1">
                        <p className="font-bold text-slate-900">{it.question_text}</p>
                        <span className="text-[10px] text-stone-500">
                          {it.marks} Marks • {it.difficulty}
                        </span>
                      </div>
                    </label>
                  );
                })}
              </div>
              <DialogFooter>
                <Button variant="outline" size="sm" onClick={() => setBankDialogOpen(false)}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  onClick={handleImportSelectedFromBank}
                  disabled={importingBank || selectedBankItemIds.length === 0}
                  className="bg-[#16A34A] hover:bg-[#15803D] text-white"
                >
                  Import Selected ({selectedBankItemIds.length})
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* JSON IMPORT DIALOG */}
      <Dialog open={jsonDialogOpen} onOpenChange={setJsonDialogOpen}>
        <DialogContent className="sm:max-w-2xl rounded-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileJson className="w-4 h-4 text-[#16A34A]" /> Bulk Import JSON Questions
            </DialogTitle>
            <DialogDescription className="text-xs">
              Upload or paste structured JSON for theory MCQs or practical lab problems and test cases.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                Upload .json File
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={handleJsonFileUpload}
                  className="hidden"
                />
              </label>

              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => handleDownloadTemplate("lab")}
                className="text-xs rounded-xl gap-1.5"
              >
                <Terminal className="w-3.5 h-3.5 text-[#16A34A]" />
                Load Lab Coding Template
              </Button>

              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => handleDownloadTemplate("normal")}
                className="text-xs rounded-xl"
              >
                Load Theory Template
              </Button>

              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleDownloadSampleJsonFile}
                className="text-xs rounded-xl gap-1"
              >
                <Download className="w-3.5 h-3.5" />
                Download Sample JSON
              </Button>
            </div>
            <Textarea
              value={jsonText}
              onChange={(e) => setJsonText(e.target.value)}
              rows={10}
              placeholder='Upload practical_lab_exam_questions.json or paste {"questions": [...]}'
              className="font-mono text-xs rounded-xl"
            />
            {jsonPreviewResult && (
              <div className="p-3 rounded-xl bg-stone-50 border border-stone-200 text-xs space-y-1">
                <div>
                  Valid: <strong>{jsonPreviewResult.total_valid}</strong> • Errors:{" "}
                  <strong>{jsonPreviewResult.total_invalid || 0}</strong>
                </div>
                {Array.isArray(jsonPreviewResult.errors) && jsonPreviewResult.errors.length > 0 && (
                  <ul className="list-disc list-inside text-rose-600">
                    {jsonPreviewResult.errors.map((er: any, idx: number) => (
                      <li key={idx}>{er.message}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <DialogFooter className="gap-2">
              <Button variant="outline" size="sm" onClick={handlePreviewJson} disabled={importingJson}>
                Dry Run Preview
              </Button>
              <Button size="sm" onClick={handleCommitJsonImport} disabled={importingJson} className="bg-[#16A34A] hover:bg-[#15803D] text-white">
                Import Questions
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      {/* RANDOM ASSIGNMENTS VIEW DIALOG */}
      <Dialog open={assignmentModalOpen} onOpenChange={setAssignmentModalOpen}>
        <DialogContent className="sm:max-w-2xl rounded-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Random Question Assignments ({assignments.length})</DialogTitle>
            <DialogDescription className="text-xs">
              View per-student randomized question sets distributed across enrolled candidates.
            </DialogDescription>
          </DialogHeader>
          {assignments.length === 0 ? (
            <p className="text-xs text-stone-500 py-6 text-center">Click "Distribute Now" to assign questions to enrolled candidates.</p>
          ) : (
            <div className="space-y-2 max-h-80 overflow-y-auto">
              {assignments.map((a) => (
                <div key={a.id} className="p-3 rounded-xl border border-stone-200 text-xs flex items-center justify-between gap-3">
                  <div>
                    <p className="font-bold text-slate-900">{a.student_name}</p>
                    <p className="text-stone-400">{a.student_email}</p>
                  </div>
                  <div className="text-right max-w-xs">
                    <p className="font-semibold text-slate-800 truncate">{a.question_text}</p>
                    <span className="text-[10px] text-emerald-700 font-bold">{a.marks} Marks</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* SUBMISSION REVIEW & MANUAL GRADING DIALOG */}
      <Dialog open={reviewDialogOpen} onOpenChange={setReviewDialogOpen}>
        <DialogContent className="sm:max-w-3xl rounded-3xl max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Submission Review: {activeReview?.student_name}</DialogTitle>
            <DialogDescription className="text-xs">
              Score: {activeReview?.score} / {activeReview?.total_marks} ({activeReview?.percentage}%)
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {activeReview?.questions.map((qr, i) => (
              <div key={qr.question_id} className="p-4 rounded-2xl border border-stone-200 bg-[#FAF9F6] space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900">Q{i + 1}. {qr.question_text}</span>
                  <Badge variant="outline">
                    {qr.marks_awarded} / {qr.marks} Marks
                  </Badge>
                </div>
                {qr.code_submission ? (
                  <pre className="p-3 rounded-xl bg-slate-900 text-slate-100 text-[11px] overflow-x-auto">
                    {qr.code_submission}
                  </pre>
                ) : (
                  <p className="text-stone-700">
                    <strong>Candidate Answer:</strong>{" "}
                    {qr.text_answer ??
                      (qr.selected_option_index !== null && qr.selected_option_index !== undefined
                        ? qr.options[qr.selected_option_index]
                        : qr.selected_options?.map((idx) => qr.options[idx]).join(", ") || "Not Attempted")}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-stone-200/70">
                  <Input
                    type="number"
                    min={0}
                    max={qr.marks}
                    value={gradeInputs[qr.question_id]?.score ?? 0}
                    onChange={(e) =>
                      setGradeInputs((prev) => ({
                        ...prev,
                        [qr.question_id]: { ...prev[qr.question_id], score: Number(e.target.value) },
                      }))
                    }
                    className="w-20 h-8 text-xs font-mono"
                  />
                  <Input
                    placeholder="Instructor feedback..."
                    value={gradeInputs[qr.question_id]?.feedback ?? ""}
                    onChange={(e) =>
                      setGradeInputs((prev) => ({
                        ...prev,
                        [qr.question_id]: { ...prev[qr.question_id], feedback: e.target.value },
                      }))
                    }
                    className="flex-1 h-8 text-xs"
                  />
                  <Button
                    size="sm"
                    onClick={() => handleSaveManualGrade(qr.question_id)}
                    disabled={savingGradeQId === qr.question_id}
                    className="h-8 text-xs bg-[#16A34A] hover:bg-[#15803D] text-white"
                  >
                    {savingGradeQId === qr.question_id ? "Saving..." : "Save Grade"}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* PUBLISH RESULTS DIALOG */}
      <Dialog open={publishDialogOpen} onOpenChange={setPublishDialogOpen}>
        <DialogContent className="sm:max-w-md rounded-3xl">
          <DialogHeader>
            <DialogTitle>Publish Exam Results</DialogTitle>
            <DialogDescription className="text-xs">
              Students will immediately gain access to scorecards, feedback, and downloadable PDF certificates.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <Label className="text-xs font-bold">Passing Percentage (%)</Label>
            <Input
              type="number"
              min={0}
              max={100}
              value={passingPct}
              onChange={(e) => setPassingPct(Number(e.target.value))}
              className="h-9 text-xs font-mono"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setPublishDialogOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={handlePublishResults} disabled={publishing} className="bg-[#16A34A] hover:bg-[#15803D] text-white">
              {publishing ? "Publishing..." : "Publish Results Now"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* PREVIEW DIALOG */}
      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto rounded-3xl">
          <DialogHeader>
            <DialogTitle>Candidate Exam Preview</DialogTitle>
            <DialogDescription className="text-xs">
              Preview questions and mark weightings as presented to enrolled students.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {questions.map((q, idx) => (
              <div key={q.id} className="p-4 rounded-2xl border border-stone-200 bg-white space-y-2 text-xs">
                <div className="flex items-center justify-between font-bold">
                  <span>Question {idx + 1}</span>
                  <span>{q.marks} Marks</span>
                </div>
                <p className="text-sm font-semibold">{q.question_text}</p>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* DELETE EXAM CONFIRMATION DIALOG */}
      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent className="sm:max-w-md rounded-3xl bg-white">
          <DialogHeader>
            <DialogTitle className="text-base font-extrabold text-rose-700">Delete Examination?</DialogTitle>
            <DialogDescription className="text-xs text-stone-500">
              Remove &quot;{exam.title}&quot; from active examinations? Exams with existing submissions or academic records are safely archived instead of permanently purged.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 pt-2">
            <Button variant="outline" onClick={() => setDeleteDialogOpen(false)} disabled={deletingExam} className="rounded-xl text-xs">
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleConfirmDeleteExam} disabled={deletingExam} className="rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700">
              {deletingExam ? "Deleting..." : "Confirm Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* WEBRTC SCREEN VIEWER */}
      <TeacherScreenViewerModal
        isOpen={isViewing || !!remoteStream}
        studentId={activePeerId}
        remoteStream={remoteStream}
        onClose={() => stopScreenShare()}
      />
    </div>
  );
};
