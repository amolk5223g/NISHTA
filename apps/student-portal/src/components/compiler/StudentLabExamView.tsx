import React, { useState, useEffect, useRef, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import {
  examsApi,
  type ExamSession,
  type ExamQuestion,
  type StudentAnswer,
  type ExamSubmission,
  type EvaluateCodeResult,
  type TestCase,
} from "@satark/shared-api";
import {
  compilerApi,
  type SupportedLanguage,
  type ExecuteCodeResponse,
} from "@/api/compiler";
import { CodeMirrorEditor } from "./CodeMirrorEditor";
import { useRealtimeSocket } from "@/hooks/useRealtimeSocket";
import { useWebRTCStream } from "@/hooks/useWebRTCStream";
import { StudentScreenShareModal } from "@/components/webrtc/StudentScreenShareModal";
import {
  Play,
  Save,
  RotateCcw,
  Check,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Clock,
  Lock,
  Unlock,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  FileCode,
  Code,
  Copy,
  Loader2,
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Maximize2,
  Minimize2,
  Radio,
  Video,
  UserCheck,
  RefreshCw,
  HelpCircle,
  Layers,
  Monitor,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { toast } from "sonner";

interface StudentLabExamViewProps {
  examId: string;
  onExit: () => void;
}

const SUPPORTED_LANGUAGES: { id: SupportedLanguage; label: string; ext: string }[] = [
  { id: "python", label: "Python 3", ext: ".py" },
  { id: "cpp", label: "C++ (G++)", ext: ".cpp" },
  { id: "c", label: "C (GCC)", ext: ".c" },
  { id: "java", label: "Java (OpenJDK)", ext: ".java" },
];

const playAlertBeep = (urgent = false) => {
  try {
    const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = urgent ? "sawtooth" : "sine";
    osc.frequency.setValueAtTime(urgent ? 880 : 440, ctx.currentTime);
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (urgent ? 0.4 : 0.2));
  } catch {}
};

export const StudentLabExamView: React.FC<StudentLabExamViewProps> = ({
  examId,
  onExit,
}) => {
  const navigate = useNavigate();

  // Exam and Question metadata
  const [exam, setExam] = useState<ExamSession | null>(null);
  const [questions, setQuestions] = useState<ExamQuestion[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [submission, setSubmission] = useState<ExamSubmission | null>(null);
  const [loading, setLoading] = useState(true);

  // Coding state per question (stored by question id)
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [languages, setLanguages] = useState<Record<string, SupportedLanguage>>({});
  const [customStdin, setCustomStdin] = useState<string>("");

  // Execution & Evaluation
  const [isRunningCustom, setIsRunningCustom] = useState(false);
  const [customRunResult, setCustomRunResult] = useState<ExecuteCodeResponse | null>(null);
  const [isEvaluatingCases, setIsEvaluatingCases] = useState(false);
  const [testCaseResults, setTestCaseResults] = useState<Record<string, EvaluateCodeResult | null>>({});
  const [activeBottomTab, setActiveBottomTab] = useState<"output" | "stdin" | "testcases">("testcases");

  // Autosave
  const [saveStatus, setSaveStatus] = useState<"saved" | "saving" | "unsaved">("saved");
  const autosaveTimerRef = useRef<NodeJS.Timeout | null>(null);
  const lastSavedRef = useRef<Record<string, { code: string; language: string }>>({});

  // Countdown timer
  const [timeLeftSeconds, setTimeLeftSeconds] = useState<number>(0);

  // Anti-Cheating Tab Switch Monitoring (Exact 3-Warning Protocol)
  const [tabSwitchCount, setTabSwitchCount] = useState<number>(0);
  const [showTabWarning, setShowTabWarning] = useState<boolean>(false);
  const [tabWarningLevel, setTabWarningLevel] = useState<1 | 2 | null>(null);
  const [isExamLocked, setIsExamLocked] = useState<boolean>(false);
  const [lockReason, setLockReason] = useState<string>("");
  const [isRequestingUnlock, setIsRequestingUnlock] = useState<boolean>(false);
  const [unlockRequestSent, setUnlockRequestSent] = useState<boolean>(false);
  const lastTabSwitchTime = useRef<number>(0);

  // Submission Dialog & Result Review
  const [submitDialogOpen, setSubmitDialogOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [resultModalOpen, setResultModalOpen] = useState(false);
  const [submittedData, setSubmittedData] = useState<ExamSubmission | null>(null);

  // WebRTC Live Screen Sharing (Star Topology)
  const { send, lastMessage } = useRealtimeSocket({
    channel: "student",
    onMessage: (msg) => {
      if (msg.type === "exam_unlocked") {
        setIsExamLocked(false);
        setTabSwitchCount(0);
        setUnlockRequestSent(false);
        setTabWarningLevel(null);
        setShowTabWarning(false);
        playAlertBeep(false);
        toast.success(
          msg.message || "Permission granted by instructor! You may now resume your Lab Exam.",
          { duration: 8000 }
        );
      }
    },
  });

  const {
    incomingRequest,
    isSharing,
    isCameraActive,
    startScreenShare,
    acceptScreenShare,
    rejectScreenShare,
    stopScreenShare,
    startCameraStream,
    stopCameraShare,
    isMobile,
  } = useWebRTCStream({
    role: "student",
    sendMessage: send,
    lastMessage,
    examId,
  });

  const currentQuestion = questions[currentIdx] || null;
  const currentLang = currentQuestion
    ? languages[currentQuestion.id] ||
      (currentQuestion.allowed_languages && currentQuestion.allowed_languages.length
        ? (currentQuestion.allowed_languages[0] as SupportedLanguage)
        : "python")
    : "python";
  const currentCode = currentQuestion ? codes[currentQuestion.id] ?? "" : "";

  // Keep latest onExit in ref so parent renders never re-trigger loadExamWorkspace
  const onExitRef = useRef(onExit);
  useEffect(() => {
    onExitRef.current = onExit;
  }, [onExit]);

  const [screenShareSkipped, setScreenShareSkipped] = useState(false);

  // 1. Load Exam Data, Questions, Existing Answers & Submissions
  const loadExamWorkspace = useCallback(async () => {
    if (!examId) return;
    try {
      setLoading(true);
      const [exmData, qData, ansData, subData] = await Promise.all([
        examsApi.get(examId),
        examsApi.getQuestions(examId).catch(() => []),
        examsApi.getAnswers(examId).catch(() => []),
        examsApi.getSubmissions(examId).catch(() => []),
      ]);

      setExam(exmData);
      setQuestions(qData);

      // Compute initial timer remaining
      if (exmData.actual_start && exmData.status === "active") {
        const start = new Date(exmData.actual_start).getTime();
        const durationMs = exmData.duration_minutes * 60 * 1000;
        const now = Date.now();
        const rem = Math.max(0, Math.floor((start + durationMs - now) / 1000));
        setTimeLeftSeconds(rem);
      } else {
        setTimeLeftSeconds(exmData.duration_minutes * 60);
      }

      // Populate existing answers
      const codeMap: Record<string, string> = {};
      const langMap: Record<string, SupportedLanguage> = {};
      const lastSaved: Record<string, { code: string; language: string }> = {};

      qData.forEach((q) => {
        const defaultLang = (
          q.allowed_languages && q.allowed_languages.length
            ? q.allowed_languages[0]
            : "python"
        ) as SupportedLanguage;

        codeMap[q.id] = q.starter_code?.[defaultLang] || (q.starter_code as any)?.default || "";
        langMap[q.id] = defaultLang;
        lastSaved[q.id] = { code: codeMap[q.id], language: defaultLang };
      });

      ansData.forEach((a: StudentAnswer) => {
        if (a.code_submission !== undefined && a.code_submission !== null) {
          codeMap[a.question_id] = a.code_submission;
        }
        if (a.code_language) {
          langMap[a.question_id] = a.code_language as SupportedLanguage;
        }
        lastSaved[a.question_id] = {
          code: codeMap[a.question_id] || "",
          language: langMap[a.question_id] || "python",
        };
      });

      setCodes(codeMap);
      setLanguages(langMap);
      lastSavedRef.current = lastSaved;

      if (subData && subData.length > 0) {
        setSubmission(subData[0]);
        setSubmittedData(subData[0]);
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to load Lab Exam workspace");
      onExitRef.current();
    } finally {
      setLoading(false);
    }
  }, [examId]);

  useEffect(() => {
    loadExamWorkspace();
  }, [loadExamWorkspace]);

  // 2. Countdown Timer (ticks when exam active, not locked, not submitted)
  useEffect(() => {
    if (!exam || exam.status !== "active" || submission || isExamLocked || timeLeftSeconds <= 0) {
      return;
    }
    const timer = setInterval(() => {
      setTimeLeftSeconds((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          toast.warning("Lab Exam duration expired! Submitting assessment automatically.");
          handleSubmitExam(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [exam, submission, isExamLocked, timeLeftSeconds]);

  // 3. Tab-Switch Detection Anti-Cheating System (Exact 3-Warning Rule)
  useEffect(() => {
    if (!examId || !exam || exam.status !== "active" || submission || isExamLocked) {
      return;
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        const now = Date.now();
        // 3-second debounce to avoid event storms on rapid focus flips
        if (now - lastTabSwitchTime.current > 3000) {
          lastTabSwitchTime.current = now;
          setTabSwitchCount((prev) => {
            const nextCount = prev + 1;
            const eventId = "tab_evt_" + Math.random().toString(36).substring(2, 10) + "_" + now;

            if (nextCount === 1) {
              playAlertBeep(false);
              setTabWarningLevel(1);
              setShowTabWarning(true);
              examsApi.sendTabSwitch(examId, {
                event_id: eventId,
                occurred_at: new Date().toISOString(),
                details: {
                  reason: "visibility_hidden",
                  tab_switch_number: 1,
                  question_viewed: currentIdx + 1,
                  is_locked: false,
                },
              }).catch(() => {});

              send({
                type: "tab_switch_alert",
                exam_id: examId,
                tab_switch_number: 1,
                is_locked: false,
              });
            } else if (nextCount === 2) {
              playAlertBeep(true);
              setTabWarningLevel(2);
              setShowTabWarning(true);
              examsApi.sendTabSwitch(examId, {
                event_id: eventId,
                occurred_at: new Date().toISOString(),
                details: {
                  reason: "visibility_hidden",
                  tab_switch_number: 2,
                  question_viewed: currentIdx + 1,
                  is_locked: false,
                },
              }).catch(() => {});

              send({
                type: "tab_switch_alert",
                exam_id: examId,
                tab_switch_number: 2,
                is_locked: false,
              });
            } else if (nextCount >= 3) {
              playAlertBeep(true);
              setTabWarningLevel(null);
              setShowTabWarning(false);
              setIsExamLocked(true);
              setLockReason("Maximum allowed tab switches exceeded (3/3). Exam session terminated and locked.");

              // Persist current code immediately
              if (currentQuestion) {
                const codeToSave = codes[currentQuestion.id] || "";
                const langToSave = languages[currentQuestion.id] || "python";
                examsApi.saveAnswer(examId, {
                  question_id: currentQuestion.id,
                  code: codeToSave,
                  language: langToSave,
                }).catch(() => {});
              }

              examsApi.sendTabSwitch(examId, {
                event_id: eventId,
                occurred_at: new Date().toISOString(),
                details: {
                  reason: "visibility_hidden",
                  tab_switch_number: nextCount,
                  question_viewed: currentIdx + 1,
                  is_locked: true,
                },
              }).catch(() => {});

              send({
                type: "student_locked",
                exam_id: examId,
                reason: "tab_switch_limit_exceeded",
                tab_switch_number: nextCount,
              });
            }

            return nextCount;
          });
        }
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [examId, exam, submission, currentIdx, isExamLocked, currentQuestion, codes, languages, send]);

  // 4. Request Re-Admission from Teacher
  const handleRequestUnlock = async () => {
    if (!examId || isRequestingUnlock) return;
    setIsRequestingUnlock(true);
    try {
      await examsApi.requestUnlock(examId, {
        tab_switch_number: tabSwitchCount || 3,
        reason: "Candidate requested re-admission after 3 tab switches in Lab Exam.",
      });

      send({
        type: "request_exam_unlock",
        exam_id: examId,
        tab_switch_number: tabSwitchCount || 3,
      });

      setUnlockRequestSent(true);
      toast.success("Permission request sent to instructor dashboard. Please wait for authorization.");
    } catch (err: any) {
      toast.error(err.message || "Failed to submit unlock request");
    } finally {
      setIsRequestingUnlock(false);
    }
  };

  // 5. Code change & Debounced Autosave to examsApi.saveAnswer
  const triggerAutosave = useCallback(
    (qId: string, newCode: string, newLang: string) => {
      const last = lastSavedRef.current[qId];
      if (last && last.code === newCode && last.language === newLang) {
        return;
      }

      setSaveStatus("unsaved");
      if (autosaveTimerRef.current) {
        clearTimeout(autosaveTimerRef.current);
      }

      autosaveTimerRef.current = setTimeout(async () => {
        try {
          setSaveStatus("saving");
          await examsApi.saveAnswer(examId, {
            question_id: qId,
            code: newCode,
            language: newLang,
          });
          lastSavedRef.current[qId] = { code: newCode, language: newLang };
          setSaveStatus("saved");
        } catch {
          setSaveStatus("unsaved");
        }
      }, 1500);
    },
    [examId]
  );

  const handleCodeChange = (val: string) => {
    if (!currentQuestion || isExamLocked || !!submission) return;
    setCodes((prev) => ({ ...prev, [currentQuestion.id]: val }));
    triggerAutosave(currentQuestion.id, val, currentLang);
  };

  const handleLanguageChange = (lang: SupportedLanguage) => {
    if (!currentQuestion || isExamLocked || !!submission) return;
    setLanguages((prev) => ({ ...prev, [currentQuestion.id]: lang }));
    triggerAutosave(currentQuestion.id, currentCode, lang);
  };

  const handleManualSave = async () => {
    if (!currentQuestion || !examId) return;
    setSaveStatus("saving");
    try {
      await examsApi.saveAnswer(examId, {
        question_id: currentQuestion.id,
        code: currentCode,
        language: currentLang,
      });
      lastSavedRef.current[currentQuestion.id] = { code: currentCode, language: currentLang };
      setSaveStatus("saved");
      toast.success("Code saved successfully");
    } catch (err: any) {
      setSaveStatus("unsaved");
      toast.error(err.message || "Failed to save code");
    }
  };

  // 6. Execute Code against Custom STDIN (Interactive Test)
  const handleRunCustom = async () => {
    if (!currentCode.trim()) {
      toast.warning("Cannot execute empty code");
      return;
    }
    setIsRunningCustom(true);
    setActiveBottomTab("output");
    try {
      const res = await compilerApi.execute({
        language: currentLang,
        code: currentCode,
        stdin: customStdin,
      });
      setCustomRunResult(res);
      if (res.status === "success") {
        toast.success("Code executed successfully");
      } else if (res.status === "timed_out") {
        toast.warning("Execution timed out (5s limit)");
      } else {
        toast.error(`Execution failed (${res.status})`);
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to run code");
    } finally {
      setIsRunningCustom(false);
    }
  };

  // 7. Evaluate Code against all Question Test Cases (Public + Hidden)
  const handleRunTestCases = async () => {
    if (!currentQuestion || !examId) return;
    if (!currentCode.trim()) {
      toast.warning("Please write code before running test cases");
      return;
    }

    setIsEvaluatingCases(true);
    setActiveBottomTab("testcases");
    try {
      const result = await examsApi.evaluateCode(examId, {
        question_id: currentQuestion.id,
        code: currentCode,
        language: currentLang,
      });
      setTestCaseResults((prev) => ({ ...prev, [currentQuestion.id]: result }));

      if (result.passed) {
        toast.success(`All ${result.test_cases_total} test cases passed! (+${result.marks_awarded} marks)`);
      } else {
        toast.info(
          `Evaluated: ${result.test_cases_passed}/${result.test_cases_total} test cases passed (${result.marks_awarded}/${result.marks_total} marks)`
        );
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to evaluate test cases");
    } finally {
      setIsEvaluatingCases(false);
    }
  };

  // 8. Submit Lab Exam
  const handleSubmitExam = async (isAuto = false) => {
    if (!examId || isSubmitting) return;
    setIsSubmitting(true);
    try {
      // Build answers payload array
      const payloadAnswers = questions.map((q) => ({
        question_id: q.id,
        code: codes[q.id] || "",
        language: languages[q.id] || "python",
      }));

      const subRes = await examsApi.submitExam(examId, {
        answers: payloadAnswers,
      });

      setSubmission(subRes);
      setSubmittedData(subRes);
      setSubmitDialogOpen(false);
      setResultModalOpen(true);

      if (isAuto) {
        toast.warning("Lab Exam auto-submitted due to time limit expiration.");
      } else {
        toast.success("Lab Exam submitted successfully!");
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to submit Lab Exam");
    } finally {
      setIsSubmitting(false);
    }
  };

  // 9. Format timer MM:SS
  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  };

  // 10. Pre-Exam Screen Share Authorization Gate
  const handleAuthorizeScreenShare = async () => {
    try {
      await startScreenShare();
      toast.success("Live screen streaming authorized and active.");
    } catch (err: any) {
      toast.error(err.message || "Screen capture permission is required for supervision.");
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-[#D97706]" />
        <p className="text-xs text-stone-500 font-medium">Initializing dedicated Lab Exam environment...</p>
      </div>
    );
  }

  // Pre-Exam Screen Share Gate: Only when exam policy explicitly mandates screen_share
  const requiresScreenShare = Boolean(
    exam?.policy_config?.screen_share === true || exam?.policy_config?.require_screen_share === true
  );
  if (exam?.status === "active" && !submission && requiresScreenShare && !isSharing && !screenShareSkipped) {
    return (
      <div className="max-w-xl mx-auto my-12 p-6 rounded-3xl bg-white border border-stone-200 shadow-xl space-y-6 animate-in fade-in zoom-in-95">
        <div className="text-center space-y-2">
          <div className="w-14 h-14 rounded-2xl bg-[#FFF2E5] text-[#D97706] flex items-center justify-center mx-auto shadow-inner">
            <Monitor className="w-7 h-7" />
          </div>
          <Badge variant="outline" className="bg-cyan-50 text-cyan-700 border-cyan-200 font-bold text-[10px]">
            💻 Dedicated Lab Exam Environment
          </Badge>
          <h2 className="text-xl font-black text-slate-900">{exam.title}</h2>
          <p className="text-xs text-stone-500 max-w-md mx-auto">
            Supervised Coding Assessment: Your screen stream is monitored in real-time by the instructor.
            Grant screen share permission to enter the compiler.
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200 text-xs text-amber-900 space-y-2">
          <div className="flex items-center gap-2 font-bold text-amber-800">
            <ShieldAlert className="w-4 h-4 text-[#D97706]" />
            Anti-Cheating Supervision Policy
          </div>
          <ul className="list-disc list-inside space-y-1 text-[11px] text-amber-800/90 pl-1">
            <li>Keep this window focused throughout the entire assessment.</li>
            <li>Tab-Switch Warning 1: First violation triggers an instant warning banner.</li>
            <li>Tab-Switch Warning 2: Final warning is issued to your workstation.</li>
            <li>Tab-Switch Violation 3: Automatically BLOCKS your exam and disables submissions.</li>
          </ul>
        </div>

        <div className="space-y-2.5 pt-2">
          <Button
            onClick={handleAuthorizeScreenShare}
            className="w-full h-11 text-xs font-bold bg-[#D97706] hover:bg-[#B45309] text-white rounded-xl shadow-xs gap-2"
          >
            <Video className="w-4 h-4" /> Authorize Screen Share & Enter Lab Exam
          </Button>

          <Button
            variant="outline"
            onClick={() => setScreenShareSkipped(true)}
            className="w-full text-xs text-slate-700 hover:text-slate-900 rounded-xl"
          >
            Enter Lab Exam Directly (Screen Share Optional)
          </Button>

          <Button
            variant="ghost"
            onClick={() => onExitRef.current()}
            className="w-full text-xs text-stone-500 hover:text-slate-900 rounded-xl"
          >
            <ArrowLeft className="w-3.5 h-3.5 mr-1" /> Return to Practice Sandbox
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-[calc(100vh-140px)] w-full min-h-0 bg-[#FBFBFA]">
      {/* ========================================================= */}
      {/* 1. TOP EXAM HEADER BAR                                    */}
      {/* ========================================================= */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-white border border-stone-200/90 rounded-2xl mb-3 shadow-xs">
        {/* Left: Exam Details & Question Switcher */}
        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant="ghost"
            size="sm"
            onClick={onExit}
            className="h-8 text-xs text-stone-600 hover:text-slate-900 rounded-xl"
          >
            <ArrowLeft className="w-3.5 h-3.5 mr-1 text-[#D97706]" /> Sandbox
          </Button>

          <div className="h-5 w-px bg-stone-200 hidden sm:block" />

          <div>
            <div className="flex items-center gap-2">
              <span className="font-black text-sm text-slate-900 truncate max-w-[200px] sm:max-w-xs">
                {exam?.title || "Lab Exam"}
              </span>
              <Badge variant="outline" className="text-[10px] bg-cyan-50 text-cyan-700 border-cyan-300 font-bold">
                💻 Lab Exam
              </Badge>
            </div>
            <span className="text-[10px] text-stone-400 font-mono">
              Exam Code: {exam?.exam_code || examId.slice(0, 8)}
            </span>
          </div>

          <div className="h-5 w-px bg-stone-200 hidden md:block" />

          {/* Question Tabs */}
          <div className="flex items-center gap-1">
            {questions.map((q, idx) => (
              <button
                key={q.id}
                onClick={() => setCurrentIdx(idx)}
                className={`px-3 py-1 rounded-xl text-xs font-bold transition-all ${
                  currentIdx === idx
                    ? "bg-[#D97706] text-white shadow-xs"
                    : "bg-stone-100 hover:bg-stone-200/70 text-slate-700"
                }`}
              >
                Q{idx + 1} ({q.marks || 1}m)
              </button>
            ))}
          </div>
        </div>

        {/* Right: Anti-Cheat Pill, Screen Stream, Timer & Submit */}
        <div className="flex items-center gap-2.5 flex-wrap">
          {/* Supervision & Tab Warning Pill */}
          <div className="flex items-center gap-1.5">
            {tabSwitchCount === 0 ? (
              <Badge variant="outline" className="text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200 font-bold">
                <ShieldCheck className="w-3 h-3 text-emerald-600 mr-1" /> 0/3 Warnings
              </Badge>
            ) : tabSwitchCount === 1 ? (
              <Badge className="text-[10px] bg-yellow-100 text-yellow-800 border-yellow-300 font-bold animate-pulse">
                <AlertTriangle className="w-3 h-3 text-yellow-600 mr-1" /> 1/3 Warning
              </Badge>
            ) : tabSwitchCount === 2 ? (
              <Badge className="text-[10px] bg-amber-100 text-amber-800 border-amber-300 font-bold animate-pulse">
                <AlertTriangle className="w-3 h-3 text-amber-600 mr-1" /> 2/3 Final Warning
              </Badge>
            ) : (
              <Badge variant="destructive" className="text-[10px] bg-rose-600 text-white font-bold animate-ping">
                <Lock className="w-3 h-3 mr-1" /> 3/3 BLOCKED
              </Badge>
            )}

            {isSharing && (
              <Badge variant="outline" className="text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200 font-mono hidden sm:inline-flex">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse mr-1" /> Screen Transmitting
              </Badge>
            )}
          </div>

          {/* Countdown Timer */}
          <div
            className={`px-3 py-1 rounded-xl font-mono font-bold text-xs flex items-center gap-1.5 border ${
              timeLeftSeconds < 300
                ? "bg-rose-50 text-rose-700 border-rose-300 animate-pulse"
                : "bg-stone-50 text-slate-800 border-stone-200"
            }`}
          >
            <Clock className="w-3.5 h-3.5 text-[#D97706]" />
            <span>{formatTimer(timeLeftSeconds)}</span>
          </div>

          {/* Autosave Status */}
          <div className="hidden lg:flex items-center text-[10px] text-stone-400 font-medium">
            {saveStatus === "saving" ? (
              <span className="flex items-center gap-1 text-[#D97706]">
                <Loader2 className="w-3 h-3 animate-spin" /> Saving...
              </span>
            ) : saveStatus === "saved" ? (
              <span className="flex items-center gap-1 text-emerald-600">
                <Check className="w-3 h-3" /> Saved
              </span>
            ) : (
              <span className="text-stone-400">Unsaved</span>
            )}
          </div>

          {/* Submit Exam Button */}
          {!submission ? (
            <Button
              size="sm"
              onClick={() => setSubmitDialogOpen(true)}
              disabled={isExamLocked}
              className="h-8 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl shadow-xs gap-1.5"
            >
              <CheckCircle2 className="w-3.5 h-3.5" /> Submit Lab Exam
            </Button>
          ) : (
            <Button
              size="sm"
              onClick={() => setResultModalOpen(true)}
              className="h-8 text-xs font-bold bg-purple-600 hover:bg-purple-700 text-white rounded-xl shadow-xs gap-1.5"
            >
              <Check className="w-3.5 h-3.5" /> View Result
            </Button>
          )}
        </div>
      </div>

      {/* ========================================================= */}
      {/* 2. MAIN WORKSPACE (Split Left: Problem, Right: Code)      */}
      {/* ========================================================= */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 flex-1 min-h-0">
        {/* LEFT COLUMN: Problem Statement & Test Case Specs (5 Cols) */}
        <div className="lg:col-span-5 flex flex-col bg-white border border-stone-200/90 rounded-2xl overflow-hidden shadow-xs">
          <div className="p-3.5 border-b border-stone-100 bg-[#FCFBF8] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="font-mono text-[10px] bg-white">
                Q{currentIdx + 1} of {questions.length}
              </Badge>
              <span className="font-bold text-xs text-slate-900 truncate">
                {currentQuestion?.question_text || "Coding Problem"}
              </span>
            </div>
            <Badge variant="secondary" className="text-[10px] font-bold">
              {currentQuestion?.marks || 1} Marks
            </Badge>
          </div>

          <div className="p-4 overflow-y-auto flex-1 space-y-4 text-xs">
            {/* Description */}
            <div className="space-y-1.5">
              <span className="text-[10px] uppercase font-bold text-stone-400 tracking-wider">
                Problem Statement
              </span>
              <p className="text-slate-800 leading-relaxed font-sans whitespace-pre-wrap">
                {currentQuestion?.question_text}
              </p>
            </div>

            {/* Question Description / Requirements */}
            {currentQuestion?.constraints && (
              <div className="p-3.5 rounded-xl bg-purple-50/40 border border-purple-200/60 space-y-1.5">
                <span className="text-[10px] uppercase font-bold text-purple-700 tracking-wider block">
                  Question Description & Requirements
                </span>
                <p className="font-sans text-xs text-slate-800 whitespace-pre-wrap leading-relaxed">
                  {currentQuestion.constraints}
                </p>
              </div>
            )}

            {/* Sample Input / Output */}
            {(currentQuestion?.sample_input || currentQuestion?.sample_output) && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] uppercase font-bold text-stone-400 tracking-wider">
                    Sample Examples
                  </span>
                  {currentQuestion?.sample_input && (
                    <button
                      onClick={() => {
                        setCustomStdin(currentQuestion.sample_input || "");
                        setActiveBottomTab("stdin");
                        toast.info("Sample input copied to Custom STDIN");
                      }}
                      className="text-[10px] text-[#D97706] hover:underline flex items-center gap-1 font-semibold"
                    >
                      <Copy className="w-3 h-3" /> Use as STDIN
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {currentQuestion?.sample_input && (
                    <div className="p-2.5 rounded-xl bg-stone-50 border border-stone-200">
                      <span className="text-[10px] text-stone-500 font-bold block mb-1">
                        Sample Input:
                      </span>
                      <pre className="font-mono text-[11px] bg-white p-2 rounded-lg border border-stone-200 overflow-x-auto">
                        {currentQuestion.sample_input}
                      </pre>
                    </div>
                  )}

                  {currentQuestion?.sample_output && (
                    <div className="p-2.5 rounded-xl bg-stone-50 border border-stone-200">
                      <span className="text-[10px] text-stone-500 font-bold block mb-1">
                        Sample Output:
                      </span>
                      <pre className="font-mono text-[11px] bg-white p-2 rounded-lg border border-stone-200 overflow-x-auto">
                        {currentQuestion.sample_output}
                      </pre>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Test Cases Overview */}
            {currentQuestion?.test_cases && currentQuestion.test_cases.length > 0 && (
              <div className="p-3 rounded-xl bg-cyan-50/50 border border-cyan-200 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] uppercase font-bold text-cyan-800 tracking-wider">
                    Automated Test Cases ({currentQuestion.test_cases.length})
                  </span>
                  <span className="text-[10px] text-cyan-700 font-mono">
                    {currentQuestion.test_cases.filter((t) => !t.is_hidden).length} Public •{" "}
                    {currentQuestion.test_cases.filter((t) => t.is_hidden).length} Hidden
                  </span>
                </div>
                <p className="text-[11px] text-cyan-800">
                  Click 'Run Test Cases' on the right to test your program against all automated test cases.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN: CodeMirror 6 Editor & Execution Panel (7 Cols) */}
        <div className="lg:col-span-7 flex flex-col bg-[#1E293B] rounded-2xl overflow-hidden border border-slate-700 shadow-md">
          {/* Editor Sub-Header (Language Switcher, Run Buttons) */}
          <div className="p-2.5 px-3 bg-[#0F172A] border-b border-slate-700 flex flex-wrap items-center justify-between gap-2">
            {/* Language Selector */}
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-slate-400 font-mono font-medium hidden sm:inline">
                Language:
              </span>
              <div className="flex items-center gap-1 bg-slate-800 p-0.5 rounded-xl">
                {SUPPORTED_LANGUAGES.filter((lang) => {
                  if (
                    currentQuestion?.allowed_languages &&
                    currentQuestion.allowed_languages.length > 0
                  ) {
                    return currentQuestion.allowed_languages.includes(lang.id);
                  }
                  return true;
                }).map((lang) => (
                  <button
                    key={lang.id}
                    disabled={isExamLocked || !!submission}
                    onClick={() => handleLanguageChange(lang.id)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all ${
                      currentLang === lang.id
                        ? "bg-[#D97706] text-white shadow-xs"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    {lang.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Actions: Run Code, Run Test Cases, Save */}
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={isRunningCustom || isEvaluatingCases || isExamLocked || !!submission}
                onClick={handleRunCustom}
                className="h-7 text-xs bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700 hover:text-white rounded-lg gap-1"
              >
                {isRunningCustom ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Play className="w-3 h-3 text-emerald-400" />
                )}
                Run (Custom STDIN)
              </Button>

              <Button
                size="sm"
                disabled={isRunningCustom || isEvaluatingCases || isExamLocked || !!submission}
                onClick={handleRunTestCases}
                className="h-7 text-xs font-bold bg-[#D97706] hover:bg-[#B45309] text-white rounded-lg shadow-xs gap-1"
              >
                {isEvaluatingCases ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Terminal className="w-3 h-3" />
                )}
                Run Test Cases
              </Button>

              <Button
                size="sm"
                variant="ghost"
                onClick={handleManualSave}
                disabled={isExamLocked || !!submission}
                className="h-7 w-7 p-0 text-slate-400 hover:text-white"
                title="Save Code"
              >
                <Save className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>

          {/* CodeMirror 6 Editor Area */}
          <div className="flex-1 min-h-[220px] bg-[#1E293B] relative">
            <CodeMirrorEditor
              value={currentCode}
              language={currentLang}
              onChange={handleCodeChange}
              readOnly={isExamLocked || !!submission}
              height="100%"
            />

            {/* Read-Only / Terminated Overlay */}
            {isExamLocked && (
              <div className="absolute inset-0 bg-black/75 backdrop-blur-xs flex flex-col items-center justify-center p-6 text-center z-20">
                <Lock className="w-10 h-10 text-rose-500 mb-2 animate-bounce" />
                <h3 className="text-base font-bold text-white">Lab Exam Terminated & Locked</h3>
                <p className="text-xs text-rose-300 max-w-sm mt-1">
                  You have exceeded the maximum allowed tab switch violations (3/3). Editor is locked.
                </p>
                <Button
                  size="sm"
                  onClick={handleRequestUnlock}
                  disabled={unlockRequestSent || isRequestingUnlock}
                  className="mt-4 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs"
                >
                  {unlockRequestSent ? "Re-Admission Request Sent" : "Request Instructor Unlock"}
                </Button>
              </div>
            )}
          </div>

          {/* Bottom Execution & Evaluation Tabs */}
          <div className="h-48 border-t border-slate-700 bg-[#0F172A] flex flex-col">
            <div className="flex items-center justify-between px-3 py-1.5 border-b border-slate-800 bg-slate-900">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setActiveBottomTab("testcases")}
                  className={`text-xs font-bold px-2 py-1 rounded-md transition-colors ${
                    activeBottomTab === "testcases"
                      ? "bg-slate-800 text-[#D97706]"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Test Cases Results
                  {testCaseResults[currentQuestion?.id || ""] && (
                    <span className="ml-1.5 px-1.5 py-0.2 rounded text-[9px] bg-slate-700 text-slate-300">
                      {testCaseResults[currentQuestion?.id || ""]?.test_cases_passed}/
                      {testCaseResults[currentQuestion?.id || ""]?.test_cases_total}
                    </span>
                  )}
                </button>

                <button
                  onClick={() => setActiveBottomTab("output")}
                  className={`text-xs font-bold px-2 py-1 rounded-md transition-colors ${
                    activeBottomTab === "output"
                      ? "bg-slate-800 text-[#D97706]"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Execution Output
                </button>

                <button
                  onClick={() => setActiveBottomTab("stdin")}
                  className={`text-xs font-bold px-2 py-1 rounded-md transition-colors ${
                    activeBottomTab === "stdin"
                      ? "bg-slate-800 text-[#D97706]"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Custom STDIN
                </button>
              </div>

              <span className="text-[10px] text-slate-500 font-mono">
                Sandbox Timeout: 5.0s
              </span>
            </div>

            {/* Bottom Content Body */}
            <div className="flex-1 p-3 overflow-y-auto font-mono text-xs text-slate-200">
              {activeBottomTab === "testcases" && (
                <div className="space-y-2">
                  {!testCaseResults[currentQuestion?.id || ""] ? (
                    <div className="text-center py-6 text-slate-500">
                      <Terminal className="w-6 h-6 mx-auto mb-1 opacity-40" />
                      <span>Click 'Run Test Cases' above to evaluate your solution.</span>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs font-sans pb-1 border-b border-slate-800">
                        <span className="font-bold text-slate-300">
                          Score: {testCaseResults[currentQuestion?.id || ""]?.marks_awarded} /{" "}
                          {testCaseResults[currentQuestion?.id || ""]?.marks_total} Marks
                        </span>
                        <Badge
                          variant="outline"
                          className={
                            testCaseResults[currentQuestion?.id || ""]?.passed
                              ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/30"
                              : "bg-rose-500/10 text-rose-400 border-rose-500/30"
                          }
                        >
                          {testCaseResults[currentQuestion?.id || ""]?.passed
                            ? "All Test Cases Passed ✓"
                            : `${testCaseResults[currentQuestion?.id || ""]?.test_cases_passed} of ${testCaseResults[currentQuestion?.id || ""]?.test_cases_total} Passed`}
                        </Badge>
                      </div>

                      <div className="grid grid-cols-1 gap-2">
                        {testCaseResults[currentQuestion?.id || ""]?.results.map((r, rIdx) => (
                          <div
                            key={rIdx}
                            className={`p-2 rounded-lg border text-[11px] ${
                              r.passed
                                ? "bg-emerald-950/20 border-emerald-500/30 text-emerald-300"
                                : "bg-rose-950/20 border-rose-500/30 text-rose-300"
                            }`}
                          >
                            <div className="flex items-center justify-between mb-1">
                              <span className="font-bold flex items-center gap-1">
                                {r.passed ? <Check className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
                                Test Case #{rIdx + 1} {r.is_hidden ? "(Hidden)" : "(Public)"}
                              </span>
                              <span className="text-[10px] text-slate-400">
                                {r.execution_time_ms}ms • {r.passed ? `+${r.marks_awarded}m` : "0m"}
                              </span>
                            </div>

                            {!r.passed && (
                              <div className="space-y-1 text-[10px] font-sans pt-1">
                                {!r.is_hidden && (
                                  <>
                                    <div className="text-slate-400">
                                      Input: <code className="text-slate-200">{r.input || "(empty)"}</code>
                                    </div>
                                    <div className="text-slate-400">
                                      Expected: <code className="text-slate-200">{r.expected_output}</code>
                                    </div>
                                  </>
                                )}
                                <div className="text-rose-400 font-mono">
                                  Actual Output: {r.actual_output || r.error_message || "(empty)"}
                                </div>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {activeBottomTab === "output" && (
                <div>
                  {!customRunResult ? (
                    <div className="text-center py-6 text-slate-500">
                      <span>No custom execution output yet. Click 'Run (Custom STDIN)'.</span>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-[11px] text-slate-400 border-b border-slate-800 pb-1">
                        <span>Status: <strong className="text-white">{customRunResult.status}</strong></span>
                        <span>Time: {customRunResult.execution_time_ms}ms • Exit: {customRunResult.exit_code}</span>
                      </div>
                      {customRunResult.stdout && (
                        <pre className="text-slate-100 whitespace-pre-wrap">{customRunResult.stdout}</pre>
                      )}
                      {customRunResult.stderr && (
                        <pre className="text-rose-400 whitespace-pre-wrap">{customRunResult.stderr}</pre>
                      )}
                    </div>
                  )}
                </div>
              )}

              {activeBottomTab === "stdin" && (
                <div className="h-full flex flex-col">
                  <textarea
                    value={customStdin}
                    onChange={(e) => setCustomStdin(e.target.value)}
                    placeholder="Enter standard input (STDIN) passed to your program here..."
                    className="w-full flex-1 p-2 bg-slate-900 border border-slate-800 rounded-lg text-slate-200 text-xs font-mono resize-none focus:outline-none focus:ring-1 focus:ring-[#D97706]"
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ========================================================= */}
      {/* 3. ANTI-CHEATING WARNING MODALS (Warning 1 and Warning 2) */}
      {/* ========================================================= */}
      {/* Warning 1 Modal */}
      <Dialog open={showTabWarning && tabWarningLevel === 1} onOpenChange={setShowTabWarning}>
        <DialogContent className="sm:max-w-md rounded-3xl p-6 border-2 border-yellow-500/50">
          <DialogHeader>
            <div className="w-12 h-12 rounded-full bg-yellow-100 text-yellow-600 flex items-center justify-center mx-auto mb-2">
              <AlertTriangle className="w-6 h-6 text-yellow-600 animate-bounce" />
            </div>
            <DialogTitle className="text-base font-black text-center text-slate-900">
              ⚠️ Warning 1 of 3: Tab Switching Detected!
            </DialogTitle>
            <DialogDescription className="text-xs text-center text-stone-600 pt-1">
              Focus left this examination window. Your teacher has received an instant notification with your workstation telemetry.
              Please remain on this tab to avoid session termination.
            </DialogDescription>
          </DialogHeader>

          <DialogFooter className="mt-4">
            <Button
              onClick={() => setShowTabWarning(false)}
              className="w-full bg-[#D97706] hover:bg-[#B45309] text-white font-bold text-xs rounded-xl"
            >
              I Understand, Continue Lab Exam
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Warning 2 Modal (Final Warning) */}
      <Dialog open={showTabWarning && tabWarningLevel === 2} onOpenChange={setShowTabWarning}>
        <DialogContent className="sm:max-w-md rounded-3xl p-6 border-2 border-rose-500">
          <DialogHeader>
            <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto mb-2">
              <ShieldAlert className="w-6 h-6 text-rose-600 animate-pulse" />
            </div>
            <DialogTitle className="text-base font-black text-center text-rose-700">
              🚨 FINAL WARNING (2 of 3 Violations)!
            </DialogTitle>
            <DialogDescription className="text-xs text-center text-stone-700 pt-1 font-medium">
              You switched tabs again. <strong>One more tab switch will automatically and irreversibly BLOCK your Lab Exam</strong>, disabling all further coding and submissions.
            </DialogDescription>
          </DialogHeader>

          <DialogFooter className="mt-4">
            <Button
              onClick={() => setShowTabWarning(false)}
              className="w-full bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl shadow-xs"
            >
              Acknowledge Final Warning
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ========================================================= */}
      {/* 4. CONFIRM SUBMISSION MODAL                               */}
      {/* ========================================================= */}
      <Dialog open={submitDialogOpen} onOpenChange={setSubmitDialogOpen}>
        <DialogContent className="sm:max-w-md rounded-3xl p-6">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900">
              Submit Lab Exam?
            </DialogTitle>
            <DialogDescription className="text-xs text-stone-500 pt-1">
              Are you sure you want to finalize and submit your code solutions? Once submitted, your code will be evaluated and your attempt cannot be modified.
            </DialogDescription>
          </DialogHeader>

          <DialogFooter className="gap-2 mt-4">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setSubmitDialogOpen(false)}
              className="text-xs rounded-xl"
            >
              Continue Coding
            </Button>
            <Button
              size="sm"
              onClick={() => handleSubmitExam(false)}
              disabled={isSubmitting}
              className="text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl shadow-xs gap-1.5"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Evaluating & Submitting...
                </>
              ) : (
                <>
                  <Check className="w-3.5 h-3.5" /> Confirm Submission
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ========================================================= */}
      {/* 5. SUBMISSION RESULT REVIEW MODAL                         */}
      {/* ========================================================= */}
      <Dialog open={resultModalOpen} onOpenChange={setResultModalOpen}>
        <DialogContent className="sm:max-w-md rounded-3xl p-6 text-center">
          <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto mb-2 shadow-inner">
            <CheckCircle2 className="w-8 h-8 text-emerald-600" />
          </div>

          <DialogTitle className="text-lg font-black text-slate-900">
            Lab Exam Completed
          </DialogTitle>
          <DialogDescription className="text-xs text-stone-500">
            Your programming assessment solutions have been submitted and evaluated.
          </DialogDescription>

          <div className="my-4 p-4 rounded-2xl bg-stone-50 border border-stone-200 text-xs space-y-2">
            <div className="flex items-center justify-between text-stone-600">
              <span>Total Score:</span>
              <span className="font-mono font-bold text-slate-900 text-sm">
                {submittedData?.total_score ?? submission?.total_score ?? 0} Marks
              </span>
            </div>
            <div className="flex items-center justify-between text-stone-600">
              <span>Status:</span>
              <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 text-[10px]">
                Submitted
              </Badge>
            </div>
            <div className="flex items-center justify-between text-stone-600">
              <span>Tab Violations:</span>
              <span className="font-mono text-stone-700">
                {submittedData?.tab_switch_count ?? tabSwitchCount} / 3
              </span>
            </div>
          </div>

          <DialogFooter className="mt-2">
            <Button
              onClick={onExit}
              className="w-full bg-[#D97706] hover:bg-[#B45309] text-white font-bold text-xs rounded-xl shadow-xs"
            >
              Return to Compiler Practice
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* WebRTC Stream Consent Modal */}
      <StudentScreenShareModal
        incomingRequest={incomingRequest}
        isSharing={isSharing}
        isCameraActive={isCameraActive}
        onAccept={async () => {
          try {
            await acceptScreenShare();
            toast.success("Live screen streaming authorized");
          } catch (err: any) {
            toast.error(err?.message || "Failed to start screen stream");
          }
        }}
        onReject={rejectScreenShare}
        onStop={() => {
          stopScreenShare();
          stopCameraShare();
        }}
        onToggleCamera={() => {
          if (isCameraActive) {
            stopCameraShare();
          } else {
            startCameraStream();
          }
        }}
        isMobile={isMobile}
      />
    </div>
  );
};
