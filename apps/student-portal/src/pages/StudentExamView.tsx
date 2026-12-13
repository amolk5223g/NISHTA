import React, { useEffect, useState, useRef, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { examsApi, ExamSession } from "@/api/exams";
import type {
  ExamQuestion,
  ExamSubmission,
  SubmissionReviewResponse,
} from "@satark/shared-types";
import {
  ArrowLeft,
  Clock,
  ShieldAlert,
  AlertTriangle,
  Loader2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Send,
  HelpCircle,
  AlertCircle,
  Download,
  Lock,
  Unlock,
  CheckSquare,
  Square,
  FileText,
  XCircle,
  Camera,
  VideoOff,
  Monitor,
  KeyRound
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { useRealtimeSocket } from "@/hooks/useRealtimeSocket";
import { useWebRTCStream } from "@/hooks/useWebRTCStream";
import { StudentScreenShareModal } from "@/components/webrtc/StudentScreenShareModal";

const parseUtcDateMs = (iso?: string | null): number | null => {
  if (!iso) return null;
  const normalized = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(iso) ? iso : `${iso}Z`;
  const ts = Date.parse(normalized);
  return Number.isNaN(ts) ? null : ts;
};

interface AnswerState {
  selected_option_index?: number | null;
  selected_options?: number[];
  text_answer?: string;
}

export const StudentExamView: React.FC = () => {
  const { id, examId } = useParams<{ id?: string; examId?: string }>();
  const effectiveExamId = examId || id;
  const navigate = useNavigate();

  const [exam, setExam] = useState<ExamSession | null>(null);
  const [questions, setQuestions] = useState<ExamQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, AnswerState>>({});
  const [currentIdx, setCurrentIdx] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [timeLeftSeconds, setTimeLeftSeconds] = useState<number>(3600);

  // Submission & Review State
  const [submission, setSubmission] = useState<ExamSubmission | null>(null);
  const [submissionReview, setSubmissionReview] = useState<SubmissionReviewResponse | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitDialogOpen, setSubmitDialogOpen] = useState(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [requiresAccessCode, setRequiresAccessCode] = useState(false);
  const [accessCodeInput, setAccessCodeInput] = useState("");
  const [verifyingAccessCode, setVerifyingAccessCode] = useState(false);
  const [teacherEndedExam, setTeacherEndedExam] = useState(false);

  // Tab-Switch 3-Strike Monitoring & Lockout State
  const [tabSwitchCount, setTabSwitchCount] = useState<number>(0);
  const [showTabWarning, setShowTabWarning] = useState<boolean>(false);
  const [isExamLocked, setIsExamLocked] = useState<boolean>(false);
  const [unlockRequested, setUnlockRequested] = useState<boolean>(false);
  const [isRequestingUnlock, setIsRequestingUnlock] = useState<boolean>(false);
  const lastTabSwitchTime = useRef<number>(0);

  const storageKey = `satark_exam_draft_${effectiveExamId || "none"}`;

  const loadExamWorkspace = useCallback(async () => {
    if (!effectiveExamId) return;
    try {
      let localDraft: Record<string, AnswerState> = {};
      try {
        const raw = localStorage.getItem(storageKey);
        if (raw) localDraft = JSON.parse(raw);
      } catch {
        // ignore storage parse failure
      }

      const [exmData, subData] = await Promise.all([
        examsApi.get(effectiveExamId),
        examsApi.getSubmissions(effectiveExamId).catch(() => []),
      ]);

      if (exmData.has_joined === false && (!subData || subData.length === 0)) {
        setExam(exmData);
        setRequiresAccessCode(true);
        return;
      }

      setRequiresAccessCode(false);

      // Redirect Lab Exams directly to the dedicated IDE workspace when not yet submitted
      if (exmData.exam_type === "lab" && (!subData || subData.length === 0)) {
        navigate(`/compiler?examId=${effectiveExamId}`, { replace: true });
        return;
      }

      if (exmData.status === "ended" && (!subData || subData.length === 0 || subData[0]?.status === "terminated") && !exmData.is_results_published) {
        setExam(exmData);
        if (subData && subData.length > 0) setSubmission(subData[0]);
        setTeacherEndedExam(true);
        setTimeLeftSeconds(0);
        return;
      }

      const [qData, ansData] = await Promise.all([
        examsApi.getQuestions(effectiveExamId).catch(() => []),
        examsApi.getAnswers(effectiveExamId).catch(() => []),
      ]);

      setExam(exmData);
      setQuestions(qData);
      const startMs = parseUtcDateMs(exmData.actual_start);
      if (startMs !== null && exmData.status === "active") {
        const elapsedSec = Math.max(0, Math.floor((Date.now() - startMs) / 1000));
        const rem = Math.max(1, exmData.duration_minutes * 60 - elapsedSec);
        setTimeLeftSeconds(rem);
      } else {
        setTimeLeftSeconds(exmData.duration_minutes * 60);
      }

      const merged: Record<string, AnswerState> = { ...localDraft };
      ansData.forEach((a) => {
        if (!merged[a.question_id]) {
          merged[a.question_id] = {
            selected_option_index: a.selected_option_index,
            selected_options: a.selected_options || [],
            text_answer: a.text_answer || "",
          };
        }
      });
      setAnswers(merged);

      if (subData && subData.length > 0) {
        const sub = subData[0];
        setSubmission(sub);
        if (exmData.is_results_published) {
          examsApi
            .getSubmissionReview(effectiveExamId, sub.id)
            .then((rev) => setSubmissionReview(rev))
            .catch(() => {});
        }
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to load examination workspace");
      navigate("/exams");
    } finally {
      setLoading(false);
    }
  }, [effectiveExamId, navigate, storageKey]);

  useEffect(() => {
    loadExamWorkspace();
  }, [loadExamWorkspace]);

  const { lastMessage, send } = useRealtimeSocket({
    channel: "student",
    enabled: !teacherEndedExam && !exam?.is_results_published,
    onMessage: (msg) => {
      if (msg.type === "exam_deleted" && msg.exam_id === effectiveExamId) {
        cleanupStreamsRef.current();
        toast.info(msg.message || "This examination has been deleted by the instructor.");
        navigate("/exams", { replace: true });
      } else if (msg.type === "exam_results_published" && msg.exam_id === effectiveExamId) {
        toast.success(`Results Published for ${msg.exam_title || "Examination"}!`);
        loadExamWorkspace();
      } else if (msg.type === "exam_time_granted" && msg.exam_id === effectiveExamId) {
        const addedMins = msg.additional_minutes || 0;
        setTimeLeftSeconds((prev) => prev + addedMins * 60);
        toast.info(`Time Extended: Proctor granted +${addedMins} additional minutes!`);
      } else if (msg.type === "exam_unlocked" && msg.exam_id === effectiveExamId) {
        setIsExamLocked(false);
        setUnlockRequested(false);
        setTabSwitchCount(0);
        setShowTabWarning(false);
        toast.success("Exam Unlocked by Proctor", {
          description: msg.message || "You may resume your assessment.",
        });
      } else if (msg.type === "exam_state_changed" && msg.exam_id === effectiveExamId) {
        if (msg.status === "ended" || msg.status === "concluded") {
          cleanupStreamsRef.current();
          setTimeLeftSeconds(0);
          setTeacherEndedExam(true);
          toast.warning("The teacher has ended this examination. Your examination session has been closed.");
          loadExamWorkspace();
        } else {
          loadExamWorkspace();
        }
      }
    },
  });

  const {
    incomingRequest,
    isSharing,
    isCameraActive,
    cameraStatus,
    cameraError,
    screenError,
    cameraPreviewStream,
    startCameraStream,
    stopCameraShare,
    startScreenShare,
    acceptScreenShare,
    rejectScreenShare,
    stopScreenShare,
    cleanupStreams,
  } = useWebRTCStream({
    role: "student",
    sendMessage: send,
    lastMessage,
    examId: effectiveExamId,
    teacherId: exam?.teacher_id,
  });

  const cleanupStreamsRef = useRef(cleanupStreams);
  cleanupStreamsRef.current = cleanupStreams;
  const [proctoringEntered, setProctoringEntered] = useState(false);
  const hasRequestedMediaRef = useRef(false);

  // Request webcam permission automatically before starting an active exam (never blocks if unavailable)
  useEffect(() => {
    if (
      exam &&
      !requiresAccessCode &&
      exam.status === "active" &&
      !submission &&
      !isExamLocked &&
      !hasRequestedMediaRef.current
    ) {
      hasRequestedMediaRef.current = true;
      startCameraStream(exam.teacher_id, exam.id);
    }
  }, [exam, requiresAccessCode, submission, isExamLocked, startCameraStream]);

  useEffect(() => {
    if (!exam || requiresAccessCode || exam.status !== "active" || submission || isExamLocked || teacherEndedExam) return;
    const timer = setInterval(() => {
      setTimeLeftSeconds((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          toast.warning("Time limit reached. Submitting assessment automatically...");
          cleanupStreamsRef.current();
          if (!isSubmitting) {
            examsApi
              .submitExam(effectiveExamId!, {
                answers: Object.entries(answers).map(([qId, a]) => ({
                  question_id: qId,
                  selected_option_index: a.selected_option_index ?? null,
                  selected_options: a.selected_options || [],
                  text_answer: a.text_answer ?? null,
                })),
              })
              .then((subRes) => {
                localStorage.removeItem(storageKey);
                cleanupStreamsRef.current();
                setSubmission(subRes);
                toast.success("Your examination has been automatically submitted.");
              })
              .catch(() => {});
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [exam, requiresAccessCode, submission, isExamLocked, teacherEndedExam]);

  // Tab-Switch Enforcement (2 warnings, 3rd locks exam)
  useEffect(() => {
    if (!effectiveExamId || !exam || requiresAccessCode || exam.status !== "active" || submission || isExamLocked) return;

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        const now = Date.now();
        if (now - lastTabSwitchTime.current > 3000) {
          lastTabSwitchTime.current = now;
          setTabSwitchCount((prev) => {
            const nextCount = prev + 1;
            const locked = nextCount >= 3;
            const eventId =
              typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
                ? crypto.randomUUID()
                : `tab_evt_${Math.random().toString(36).substring(2, 10)}_${now}`;

            if (locked) {
              setIsExamLocked(true);
              setShowTabWarning(false);
            } else {
              setShowTabWarning(true);
            }

            examsApi
              .sendTabSwitch(effectiveExamId, {
                event_id: eventId,
                occurred_at: new Date().toISOString(),
                details: {
                  reason: "visibility_hidden",
                  tab_switch_number: nextCount,
                  question_viewed: currentIdx + 1,
                  is_locked: locked,
                },
              })
              .catch(() => {});

            return nextCount;
          });
        }
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [effectiveExamId, exam, submission, currentIdx, isExamLocked]);

  const persistAnswer = useCallback(
    (questionId: string, ansState: AnswerState) => {
      setAnswers((prev) => {
        const next = { ...prev, [questionId]: ansState };
        try {
          localStorage.setItem(storageKey, JSON.stringify(next));
        } catch {
          // ignore storage failure
        }
        return next;
      });

      if (effectiveExamId && exam?.status === "active" && !submission) {
        examsApi
          .saveAnswer(effectiveExamId, {
            question_id: questionId,
            selected_option_index: ansState.selected_option_index ?? null,
            selected_options: ansState.selected_options || [],
            text_answer: ansState.text_answer ?? null,
          })
          .catch(() => {});
      }
    },
    [effectiveExamId, exam?.status, submission, storageKey]
  );

  const handleSelectSingle = (questionId: string, optionIdx: number) => {
    if (submission || exam?.status !== "active" || isExamLocked) return;
    persistAnswer(questionId, { selected_option_index: optionIdx });
  };

  const handleToggleMulti = (questionId: string, optionIdx: number) => {
    if (submission || exam?.status !== "active" || isExamLocked) return;
    const currentPicks = answers[questionId]?.selected_options || [];
    const nextPicks = currentPicks.includes(optionIdx)
      ? currentPicks.filter((i) => i !== optionIdx)
      : [...currentPicks, optionIdx].sort((a, b) => a - b);
    persistAnswer(questionId, { selected_options: nextPicks });
  };

  const handleTextAnswerChange = (questionId: string, value: string) => {
    if (submission || exam?.status !== "active" || isExamLocked) return;
    persistAnswer(questionId, { text_answer: value });
  };

  const isQuestionAnswered = (q: ExamQuestion) => {
    const a = answers[q.id];
    if (!a) return false;
    const qt = q.question_type || "mcq";
    if (qt === "multiple_select") return (a.selected_options?.length || 0) > 0;
    if (qt === "short_answer") return Boolean(a.text_answer && a.text_answer.trim().length > 0);
    return a.selected_option_index !== undefined && a.selected_option_index !== null;
  };

  const handleRequestUnlock = async () => {
    if (!effectiveExamId) return;
    setIsRequestingUnlock(true);
    try {
      await examsApi.requestUnlock(effectiveExamId, {
        tab_switch_number: tabSwitchCount || 3,
        reason: "Student requested re-admission after tab-switch lockout.",
      });
      setUnlockRequested(true);
      toast.success("Re-admission request sent to your instructor.");
    } catch (err: any) {
      toast.error(err.message || "Failed to send unlock request");
    } finally {
      setIsRequestingUnlock(false);
    }
  };

  const handleFinalSubmit = async () => {
    if (!effectiveExamId) return;
    setIsSubmitting(true);
    try {
      const payloadAnswers = Object.entries(answers).map(([qId, a]) => ({
        question_id: qId,
        selected_option_index: a.selected_option_index ?? null,
        selected_options: a.selected_options || [],
        text_answer: a.text_answer ?? null,
      }));

      const subRes = await examsApi.submitExam(effectiveExamId, {
        answers: payloadAnswers,
      });

      localStorage.removeItem(storageKey);
      cleanupStreams();
      setSubmission(subRes);
      setSubmitDialogOpen(false);
      toast.success("Examination submitted successfully!");

      if (exam?.is_results_published) {
        const rev = await examsApi.getSubmissionReview(effectiveExamId, subRes.id).catch(() => null);
        if (rev) setSubmissionReview(rev);
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to submit examination");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!effectiveExamId || !submission) return;
    setIsDownloadingPdf(true);
    try {
      await examsApi.downloadPdf(
        effectiveExamId,
        submission.id,
        `SATARK_Result_${exam?.exam_code || effectiveExamId}.pdf`
      );
      toast.success("Official Scorecard PDF downloaded");
    } catch (err: any) {
      toast.error(err.message || "Failed to download PDF");
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const formatTimer = (totalSecs: number) => {
    const mins = Math.floor(totalSecs / 60);
    const secs = totalSecs % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  };

  const handleVerifyAccessCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveExamId || !accessCodeInput.trim()) return;
    setVerifyingAccessCode(true);
    try {
      await examsApi.join(effectiveExamId, accessCodeInput.trim().toUpperCase());
      toast.success("Examination access code verified!");
      setAccessCodeInput("");
      setRequiresAccessCode(false);
      await loadExamWorkspace();
    } catch (err: any) {
      toast.error(err?.message || "Invalid or disabled examination access code.");
    } finally {
      setVerifyingAccessCode(false);
    }
  };

  if (loading || !exam) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-[#D97706]" />
        <p className="text-sm text-stone-500 font-medium">Entering secure examination environment...</p>
      </div>
    );
  }

  if (requiresAccessCode) {
    return (
      <div className="max-w-md mx-auto py-16 px-4">
        <Card className="rounded-3xl border-stone-200 bg-white shadow-xl p-6 md:p-8 space-y-5 text-center">
          <div className="w-14 h-14 rounded-2xl bg-[#FFF2E5] text-[#D97706] flex items-center justify-center mx-auto">
            <KeyRound className="w-7 h-7" />
          </div>
          <div className="space-y-1">
            <Badge variant="outline" className="text-[10px] font-bold bg-[#FFF2E5] text-[#D97706] border-amber-200">
              Access Verification Required
            </Badge>
            <h1 className="text-xl font-extrabold text-slate-900">{exam.title}</h1>
            <p className="text-xs text-stone-500">
              Enter the teacher-provided examination PIN to unlock questions and begin proctoring.
            </p>
          </div>
          <form onSubmit={handleVerifyAccessCode} className="space-y-4">
            <Input
              placeholder="ENTER EXAM PIN"
              value={accessCodeInput}
              onChange={(e) => setAccessCodeInput(e.target.value.toUpperCase())}
              className="text-center font-mono text-lg font-bold tracking-widest uppercase h-11 rounded-xl"
              maxLength={12}
              required
              autoFocus
            />
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => navigate("/exams")}
                className="flex-1 rounded-xl text-xs"
              >
                Back to Exams
              </Button>
              <Button
                type="submit"
                disabled={verifyingAccessCode || !accessCodeInput.trim()}
                className="flex-1 rounded-xl bg-[#D97706] hover:bg-[#B45309] text-white font-bold text-xs"
              >
                {verifyingAccessCode ? <Loader2 className="w-4 h-4 animate-spin" /> : "Verify & Enter"}
              </Button>
            </div>
          </form>
        </Card>
      </div>
    );
  }

  const totalQuestions = questions.length;
  const answeredCount = questions.filter(isQuestionAnswered).length;
  const unansweredCount = totalQuestions - answeredCount;
  const currentQ = questions[currentIdx];

  // TEACHER TERMINATED / CLOSED SESSION SCREEN (cannot bypass via refresh/reopen)
  if ((teacherEndedExam || (exam.status === "ended" && (!submission || submission.status === "terminated"))) && !exam.is_results_published) {
    return (
      <div className="min-h-screen bg-[#F6F5F2] flex items-center justify-center p-4">
        <Card className="max-w-lg w-full rounded-3xl border-rose-200 bg-white shadow-xl text-center p-8 space-y-5 border-t-4 border-t-rose-500">
          <div className="w-16 h-16 rounded-2xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-8 h-8" />
          </div>
          <Badge variant="outline" className="text-[10px] font-bold uppercase bg-rose-50 text-rose-700 border-rose-200">
            Examination Closed
          </Badge>
          <h1 className="text-xl font-extrabold text-slate-900">{exam.title}</h1>
          <p className="text-sm text-stone-600 leading-relaxed">
            The teacher has ended this examination. Your examination session has been closed.
          </p>
          <p className="text-xs text-stone-400">
            Webcam, screen sharing, and answer editing have been disabled. Any saved responses have been preserved for teacher evaluation.
          </p>
          <Button
            onClick={() => {
              cleanupStreams();
              navigate("/exams", { replace: true });
            }}
            className="w-full rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs h-10"
          >
            Return to Examinations
          </Button>
        </Card>
      </div>
    );
  }

  // LOCKOUT OVERLAY
  if (isExamLocked && !submission) {
    return (
      <div className="max-w-lg mx-auto py-16 px-4">
        <Card className="rounded-3xl border-rose-200 bg-white shadow-xl text-center p-8 space-y-5">
          <div className="w-16 h-16 rounded-2xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center mx-auto">
            <Lock className="w-8 h-8" />
          </div>
          <h1 className="text-xl font-extrabold text-slate-900">Examination Session Locked</h1>
          <p className="text-xs text-stone-500 leading-relaxed">
            You exceeded the maximum allowed tab/window switches (3/3). Your answers are preserved, and your instructor has been alerted.
          </p>
          <div className="flex flex-col gap-2.5 pt-2">
            <Button
              onClick={handleRequestUnlock}
              disabled={unlockRequested || isRequestingUnlock}
              className="rounded-xl bg-[#D97706] hover:bg-[#B45309] text-white font-bold gap-2"
            >
              {isRequestingUnlock ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Unlock className="w-4 h-4" />
              )}
              {unlockRequested ? "Awaiting Instructor Approval..." : "Request Re-Admission from Proctor"}
            </Button>
            <Button variant="outline" onClick={() => navigate("/exams")} className="rounded-xl text-xs">
              Return to Examinations
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  // PRE-EXAM WEBCAM & SCREEN PROCTORING SETUP (never blocks if camera is unavailable/denied)
  if (exam.status === "active" && !submission && !proctoringEntered) {
    return (
      <div className="min-h-screen bg-[#F6F5F2] flex items-center justify-center p-4">
        <Card className="w-full max-w-xl rounded-3xl border-stone-200/80 bg-white shadow-xl p-6 md:p-8 space-y-6">
          <div className="text-center space-y-2">
            <div className="w-14 h-14 rounded-2xl bg-[#FFF2E5] text-[#D97706] flex items-center justify-center mx-auto">
              <Camera className="w-7 h-7" />
            </div>
            <Badge variant="outline" className="text-[10px] font-bold bg-[#FFF2E5] text-[#D97706] border-amber-200">
              Live Proctoring Setup
            </Badge>
            <h1 className="text-xl font-extrabold text-slate-900">{exam.title}</h1>
            <p className="text-xs text-stone-500 max-w-md mx-auto">
              Before starting, your browser asks for webcam access for instructor monitoring. If camera permission is denied or unavailable, you may still take the exam.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-4 rounded-2xl border border-stone-200 bg-[#FAF9F6] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-800 flex items-center gap-1.5">
                  {isCameraActive ? <Camera className="w-4 h-4 text-emerald-600" /> : <VideoOff className="w-4 h-4 text-stone-400" />}
                  Webcam Status
                </span>
                <Badge
                  variant="outline"
                  className={
                    isCameraActive
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]"
                      : cameraStatus === "unavailable"
                      ? "bg-amber-50 text-amber-700 border-amber-200 text-[10px]"
                      : "bg-stone-100 text-stone-600 border-stone-200 text-[10px]"
                  }
                >
                  {isCameraActive ? "Enabled" : cameraStatus === "unavailable" ? "Unavailable" : "Disabled"}
                </Badge>
              </div>
              {cameraPreviewStream ? (
                <video
                  ref={(el) => {
                    if (el && el.srcObject !== cameraPreviewStream) {
                      el.srcObject = cameraPreviewStream;
                      el.play().catch(() => {});
                    }
                  }}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-28 rounded-xl object-cover bg-black border border-stone-200"
                />
              ) : (
                <p className="text-[11px] text-stone-500 leading-relaxed min-h-[44px]">
                  {cameraError || "Click below to test and enable your webcam feed."}
                </p>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => (isCameraActive ? stopCameraShare() : startCameraStream(exam.teacher_id, exam.id))}
                className="w-full h-8 text-[11px] rounded-xl"
              >
                {isCameraActive ? "Disable Webcam" : "Enable / Retry Webcam"}
              </Button>
            </div>

            <div className="p-4 rounded-2xl border border-stone-200 bg-[#FAF9F6] space-y-2.5 flex flex-col justify-between">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800 flex items-center gap-1.5">
                    <Monitor className={`w-4 h-4 ${isSharing ? "text-emerald-600" : "text-stone-400"}`} />
                    Screen Share
                  </span>
                  <Badge
                    variant="outline"
                    className={
                      isSharing
                        ? "bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]"
                        : "bg-stone-100 text-stone-600 border-stone-200 text-[10px]"
                    }
                  >
                    {isSharing ? "Sharing" : "Optional"}
                  </Badge>
                </div>
                <p className="text-[11px] text-stone-500 leading-relaxed">
                  {screenError || "Share your screen directly with the instructor dashboard when requested or preemptively."}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={async () => {
                  try {
                    if (isSharing) {
                      await stopScreenShare();
                    } else {
                      await startScreenShare(exam.teacher_id, exam.id);
                      toast.success("Screen sharing active");
                    }
                  } catch (err: any) {
                    toast.error(err?.message || "Failed to share screen");
                  }
                }}
                className="w-full h-8 text-[11px] rounded-xl"
              >
                {isSharing ? "Stop Screen Share" : "Share Screen Now"}
              </Button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-2.5 pt-1">
            <Button
              variant="outline"
              onClick={() => {
                cleanupStreams();
                navigate("/exams");
              }}
              className="w-full sm:w-auto rounded-xl text-xs"
            >
              <ArrowLeft className="w-3.5 h-3.5 mr-1" /> Back to Exams
            </Button>
            <Button
              onClick={() => setProctoringEntered(true)}
              className="w-full flex-1 h-10 rounded-xl bg-[#D97706] hover:bg-[#B45309] text-white font-bold text-xs"
            >
              Enter Examination Room
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  // SUBMITTED WAITING SCREEN OR PUBLISHED RESULTS VIEW
  if (submission) {
    const resultsPublished = Boolean(exam.is_results_published);
    return (
      <div className="max-w-4xl mx-auto space-y-6 py-8 px-4">
        <Card
          className={`rounded-3xl border-stone-200/80 bg-white shadow-sm p-8 border-t-4 ${
            resultsPublished ? "border-t-emerald-500" : "border-t-amber-500"
          } text-center space-y-4`}
        >
          <div
            className={`p-4 w-fit mx-auto rounded-2xl border ${
              resultsPublished
                ? "bg-emerald-50 text-emerald-600 border-emerald-200"
                : "bg-amber-50 text-amber-600 border-amber-200"
            }`}
          >
            {resultsPublished ? <CheckCircle2 className="w-10 h-10" /> : <Clock className="w-10 h-10" />}
          </div>
          <Badge
            variant="outline"
            className={`text-[11px] font-bold px-3 py-0.5 ${
              resultsPublished
                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                : "bg-amber-50 text-amber-800 border-amber-200"
            }`}
          >
            {resultsPublished ? "Results Published" : "Submitted – Results Pending"}
          </Badge>
          <h1 className="text-2xl font-extrabold text-slate-900">
            {resultsPublished ? "Examination Results Published" : "Examination Submitted Successfully"}
          </h1>
          <p className="text-sm text-stone-600 max-w-md mx-auto leading-relaxed">
            {resultsPublished
              ? "Your instructor has published the evaluated results and scorecard for this assessment."
              : "Your examination has been submitted successfully. Please wait while your teacher evaluates and publishes the results."}
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 max-w-2xl mx-auto p-4 rounded-2xl bg-[#FAF9F6] border border-stone-200/80 text-left text-xs">
            <div>
              <span className="text-stone-400 block">Exam</span>
              <span className="font-bold text-slate-900">{exam.title}</span>
            </div>
            <div>
              <span className="text-stone-400 block">Status</span>
              <Badge
                variant="outline"
                className={`text-[10px] font-bold mt-0.5 ${
                  resultsPublished
                    ? "text-emerald-700 bg-emerald-50 border-emerald-200"
                    : "text-amber-800 bg-amber-50 border-amber-200"
                }`}
              >
                {resultsPublished ? "Evaluated" : "Submitted – Results Pending"}
              </Badge>
            </div>
            <div>
              <span className="text-stone-400 block">{resultsPublished ? "Final Score" : "Evaluation"}</span>
              <span className="font-bold text-slate-900">
                {resultsPublished
                  ? `${submissionReview?.score ?? submission.score ?? 0} / ${submissionReview?.total_marks ?? submission.total_marks ?? 0} (${submissionReview?.percentage ?? submission.percentage ?? 0}%)`
                  : "Awaiting Publication"}
              </span>
            </div>
            <div>
              <span className="text-stone-400 block">Submitted At</span>
              <span className="font-semibold text-slate-900">
                {new Date(submission.submitted_at).toLocaleTimeString()}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            {exam.is_results_published && (
              <Button
                onClick={handleDownloadPdf}
                disabled={isDownloadingPdf}
                className="rounded-xl bg-[#D97706] hover:bg-[#B45309] text-white font-bold text-xs gap-2"
              >
                {isDownloadingPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                Download Certified PDF Scorecard
              </Button>
            )}
            <Button variant="outline" onClick={() => navigate("/exams")} className="rounded-xl text-xs font-bold">
              Return to Examinations
            </Button>
          </div>
        </Card>

        {submissionReview && submissionReview.questions.length > 0 && (
          <Card className="rounded-3xl border-stone-200/80 bg-white shadow-sm">
            <CardHeader className="border-b border-stone-100">
              <CardTitle className="text-base font-extrabold flex items-center gap-2 text-slate-900">
                <FileText className="w-4 h-4 text-[#D97706]" />
                Graded Question Breakdown
              </CardTitle>
            </CardHeader>
            <CardContent className="p-6 space-y-4">
              {submissionReview.questions.map((qr, i) => (
                <div key={qr.question_id} className="p-4 rounded-2xl border border-stone-200/80 bg-[#FAF9F6] space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-bold text-slate-900">
                      Q{i + 1}. {qr.question_text}
                    </p>
                    <Badge
                      variant="outline"
                      className={
                        qr.is_correct
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200 shrink-0"
                          : "bg-rose-50 text-rose-700 border-rose-200 shrink-0"
                      }
                    >
                      {qr.is_correct ? <CheckCircle2 className="w-3 h-3 mr-1" /> : <XCircle className="w-3 h-3 mr-1" />}
                      {qr.marks_awarded} / {qr.marks} Marks
                    </Badge>
                  </div>
                  {qr.feedback && (
                    <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                      <strong>Instructor Feedback:</strong> {qr.feedback}
                    </p>
                  )}
                  {qr.explanation && (
                    <p className="text-xs text-stone-500">
                      <strong>Explanation:</strong> {qr.explanation}
                    </p>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F5F2] p-4 md:p-8">
      <div className="space-y-6 max-w-5xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="outline" size="sm" onClick={() => { cleanupStreams(); navigate("/exams"); }} className="rounded-xl bg-white">
            <ArrowLeft className="w-4 h-4 mr-1" /> Exit Exam Room
          </Button>

          <div className="flex items-center gap-2 flex-wrap">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => (isCameraActive ? stopCameraShare() : startCameraStream(exam.teacher_id, exam.id))}
              title={cameraError || "Toggle webcam proctoring"}
              className={`rounded-xl text-xs gap-1.5 bg-white ${
                isCameraActive
                  ? "border-emerald-300 text-emerald-700"
                  : cameraStatus === "unavailable"
                  ? "border-amber-300 text-amber-700"
                  : "border-stone-200 text-stone-600"
              }`}
            >
              {isCameraActive ? <Camera className="w-3.5 h-3.5" /> : <VideoOff className="w-3.5 h-3.5" />}
              {isCameraActive ? "Camera Live" : cameraStatus === "unavailable" ? "Cam Unavailable" : "Enable Camera"}
            </Button>

            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={async () => {
                try {
                  if (isSharing) await stopScreenShare();
                  else await startScreenShare(exam.teacher_id, exam.id);
                } catch (err: any) {
                  toast.error(err?.message || "Failed to share screen");
                }
              }}
              className={`rounded-xl text-xs gap-1.5 bg-white ${
                isSharing ? "border-emerald-300 text-emerald-700" : "border-stone-200 text-stone-600"
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
              {isSharing ? "Screen Live" : "Share Screen"}
            </Button>

            <div className="px-4 py-2 rounded-2xl bg-white border border-stone-200/80 flex items-center gap-2 shadow-xs">
              <Clock className="w-4 h-4 text-[#D97706]" />
              <span className="text-xs text-stone-500 font-medium">Time Remaining:</span>
              <span className="font-mono text-base font-extrabold text-[#D97706] tracking-wider">
                {formatTimer(timeLeftSeconds)}
              </span>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-3xl border border-stone-200/80 p-6 border-l-4 border-l-[#D97706] flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-xs">
          <div>
            <div className="flex items-center gap-2 mb-1.5">
              <Badge variant="outline" className="capitalize font-bold text-xs bg-[#FFF2E5] text-[#D97706] border-amber-200">
                Status: {exam.status}
              </Badge>
              <span className="text-xs text-stone-400 font-mono">Exam Code: {exam.exam_code}</span>
            </div>
            <h1 className="text-xl md:text-2xl font-extrabold text-slate-900">{exam.title}</h1>
            <p className="text-xs text-stone-500 mt-0.5">
              {exam.description || "Official proctored examination"}
            </p>
          </div>

          <Button
            onClick={() => setSubmitDialogOpen(true)}
            className="font-bold bg-[#D97706] hover:bg-[#B45309] text-white flex items-center gap-1.5 rounded-xl self-start md:self-auto"
          >
            <Send className="w-4 h-4" /> Submit Exam
          </Button>
        </div>

        {showTabWarning && (
          <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 flex items-start justify-between gap-3 text-xs text-rose-700">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Tab-Switch Warning ({tabSwitchCount} / 3)</p>
                <p className="text-rose-600 mt-0.5">
                  Switching tabs is recorded in your proctoring ledger. At 3 violations your exam will be locked automatically.
                </p>
              </div>
            </div>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setShowTabWarning(false)}
              className="text-[11px] h-7 px-2 text-rose-700 hover:bg-rose-100 shrink-0"
            >
              Dismiss
            </Button>
          </div>
        )}

        <div className="p-3.5 rounded-2xl bg-[#FFF2E5] border border-amber-200/80 flex items-start gap-2.5 text-xs text-[#B45309]">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold">Integrity Supervision Active:</span> Stay on this tab. All responses auto-save to the server immediately.
          </div>
        </div>

        {questions.length === 0 ? (
          <Card className="rounded-3xl bg-white border-stone-200/80 py-16 text-center">
            <CardContent className="space-y-3">
              <HelpCircle className="w-10 h-10 text-stone-400 mx-auto" />
              <h3 className="text-base font-bold text-slate-900">No Questions Published</h3>
              <p className="text-xs text-stone-500 max-w-sm mx-auto">
                Your instructor has not added questions to this examination yet.
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
            <div className="lg:col-span-3 space-y-4">
              <Card className="rounded-3xl bg-white border-stone-200/80 shadow-xs">
                <CardHeader className="flex flex-row items-center justify-between pb-3 border-b border-stone-100">
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className="font-mono text-xs font-bold text-[#D97706] border-amber-200 bg-[#FFF2E5]">
                      Question {currentIdx + 1} of {totalQuestions}
                    </Badge>
                    <Badge variant="secondary" className="text-xs">
                      {currentQ.marks} {currentQ.marks === 1 ? "Mark" : "Marks"}
                    </Badge>
                    <Badge variant="outline" className="text-[10px] uppercase">
                      {(currentQ.question_type || "mcq").replace("_", " ")}
                    </Badge>
                  </div>
                  <span className="text-xs font-medium">
                    {isQuestionAnswered(currentQ) ? (
                      <span className="text-emerald-600 font-semibold flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Answer Saved
                      </span>
                    ) : (
                      <span className="text-amber-600 font-semibold flex items-center gap-1">
                        <AlertCircle className="w-3.5 h-3.5" /> Not Answered
                      </span>
                    )}
                  </span>
                </CardHeader>

                <CardContent className="pt-6 space-y-6">
                  <h3 className="text-base md:text-lg font-semibold text-slate-900 leading-relaxed whitespace-pre-wrap">
                    {currentQ.question_text}
                  </h3>

                  {(currentQ.question_type === "short_answer") ? (
                    <Textarea
                      value={answers[currentQ.id]?.text_answer || ""}
                      onChange={(e) => handleTextAnswerChange(currentQ.id, e.target.value)}
                      placeholder="Type your concise technical answer here..."
                      className="min-h-[140px] rounded-2xl border-stone-200"
                    />
                  ) : (currentQ.question_type === "multiple_select") ? (
                    <div className="space-y-3">
                      {currentQ.options.map((optText, optIdx) => {
                        const picked = (answers[currentQ.id]?.selected_options || []).includes(optIdx);
                        return (
                          <div
                            key={optIdx}
                            onClick={() => handleToggleMulti(currentQ.id, optIdx)}
                            className={`p-4 rounded-2xl border cursor-pointer transition-all flex items-center gap-3.5 ${
                              picked
                                ? "border-[#D97706] bg-[#FFF2E5]/70 shadow-xs"
                                : "border-stone-200 hover:border-amber-300 hover:bg-stone-50"
                            }`}
                          >
                            {picked ? (
                              <CheckSquare className="w-5 h-5 text-[#D97706] shrink-0" />
                            ) : (
                              <Square className="w-5 h-5 text-stone-400 shrink-0" />
                            )}
                            <span className={`text-sm ${picked ? "font-semibold text-slate-900" : "text-slate-600"}`}>
                              {optText}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {currentQ.options.map((optText, optIdx) => {
                        const isSelected = answers[currentQ.id]?.selected_option_index === optIdx;
                        return (
                          <div
                            key={optIdx}
                            onClick={() => handleSelectSingle(currentQ.id, optIdx)}
                            className={`p-4 rounded-2xl border cursor-pointer transition-all flex items-center gap-3.5 ${
                              isSelected
                                ? "border-[#D97706] bg-[#FFF2E5]/70 shadow-xs"
                                : "border-stone-200 hover:border-amber-300 hover:bg-stone-50"
                            }`}
                          >
                            <div
                              className={`w-6 h-6 rounded-full border flex items-center justify-center font-mono font-bold text-xs shrink-0 transition-all ${
                                isSelected
                                  ? "border-[#D97706] bg-[#D97706] text-white"
                                  : "border-stone-300 text-stone-500 bg-white"
                              }`}
                            >
                              {String.fromCharCode(65 + optIdx)}
                            </div>
                            <span className={`text-sm ${isSelected ? "font-semibold text-slate-900" : "text-slate-600"}`}>
                              {optText}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-4 border-t border-stone-100">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={currentIdx === 0}
                      onClick={() => setCurrentIdx((prev) => Math.max(0, prev - 1))}
                      className="font-semibold text-xs flex items-center gap-1 rounded-xl"
                    >
                      <ChevronLeft className="w-4 h-4" /> Previous
                    </Button>

                    <span className="text-xs text-stone-400 font-mono">
                      {currentIdx + 1} / {totalQuestions}
                    </span>

                    {currentIdx < totalQuestions - 1 ? (
                      <Button
                        size="sm"
                        onClick={() => setCurrentIdx((prev) => Math.min(totalQuestions - 1, prev + 1))}
                        className="font-semibold text-xs flex items-center gap-1 rounded-xl bg-[#D97706] hover:bg-[#B45309] text-white"
                      >
                        Next <ChevronRight className="w-4 h-4" />
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        onClick={() => setSubmitDialogOpen(true)}
                        className="font-bold text-xs flex items-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white"
                      >
                        Finish & Submit <Send className="w-3.5 h-3.5 ml-1" />
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            </div>

            <div className="space-y-4">
              <Card className="rounded-3xl bg-white border-stone-200/80 shadow-xs">
                <CardHeader className="pb-3 border-b border-stone-100">
                  <CardTitle className="text-xs font-bold uppercase tracking-wider text-stone-400">
                    Question Palette
                  </CardTitle>
                </CardHeader>
                <CardContent className="pt-4 space-y-4">
                  <div className="grid grid-cols-2 gap-2 text-center text-xs">
                    <div className="p-2 rounded-xl bg-emerald-50 border border-emerald-200">
                      <span className="font-mono text-base font-bold text-emerald-600 block">{answeredCount}</span>
                      <span className="text-[10px] text-stone-500">Answered</span>
                    </div>
                    <div className="p-2 rounded-xl bg-stone-50 border border-stone-200">
                      <span className="font-mono text-base font-bold text-stone-500 block">{unansweredCount}</span>
                      <span className="text-[10px] text-stone-500">Unanswered</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-5 gap-2 pt-1">
                    {questions.map((q, idx) => {
                      const answered = isQuestionAnswered(q);
                      const isCurrent = idx === currentIdx;
                      return (
                        <button
                          key={q.id}
                          onClick={() => setCurrentIdx(idx)}
                          className={`h-9 rounded-xl font-mono text-xs font-bold transition-all border ${
                            isCurrent ? "ring-2 ring-[#D97706] ring-offset-2" : ""
                          } ${
                            answered
                              ? "bg-emerald-500 text-white border-emerald-600 shadow-xs"
                              : "bg-stone-50 text-stone-500 border-stone-200 hover:bg-stone-100"
                          }`}
                        >
                          {idx + 1}
                        </button>
                      );
                    })}
                  </div>

                  <div className="pt-2">
                    <Button
                      onClick={() => setSubmitDialogOpen(true)}
                      className="w-full text-xs font-bold py-5 rounded-xl bg-[#D97706] hover:bg-[#B45309] text-white"
                    >
                      Submit Examination
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        )}

        <Dialog open={submitDialogOpen} onOpenChange={setSubmitDialogOpen}>
          <DialogContent className="sm:max-w-md rounded-3xl">
            <DialogHeader>
              <DialogTitle>Confirm Final Examination Submission</DialogTitle>
              <DialogDescription className="text-xs pt-1">
                Once submitted, your answers are permanently sealed.
              </DialogDescription>
            </DialogHeader>

            <div className="p-4 rounded-2xl bg-[#FAF9F6] border border-stone-200 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-stone-500">Total Questions:</span>
                <span className="font-bold text-slate-900">{totalQuestions}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500">Answered:</span>
                <span className="font-bold text-emerald-600">{answeredCount}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500">Unanswered:</span>
                <span className="font-bold text-amber-600">{unansweredCount}</span>
              </div>
            </div>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button variant="outline" size="sm" onClick={() => setSubmitDialogOpen(false)} disabled={isSubmitting}>
                Return to Exam
              </Button>
              <Button
                size="sm"
                onClick={handleFinalSubmit}
                disabled={isSubmitting}
                className="font-bold bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                {isSubmitting ? "Sealing Answers..." : "Yes, Submit Exam"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <StudentScreenShareModal
          incomingRequest={incomingRequest}
          isSharing={isSharing}
          onAccept={acceptScreenShare}
          onReject={rejectScreenShare}
          onStop={() => stopScreenShare()}
        />
      </div>
    </div>
  );
};
