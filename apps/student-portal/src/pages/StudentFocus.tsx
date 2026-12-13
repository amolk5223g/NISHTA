import React, { useState, useEffect, useRef, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { focusApi, FocusSession, FocusClass } from "@/api/focus";
import { classroomsApi, Classroom } from "@/api/classrooms";
import {
  Brain,
  Play,
  Pause,
  Square,
  Sparkles,
  Camera,
  CheckCircle,
  AlertTriangle,
  History,
  Target,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  Loader2,
  Users,
  ShieldAlert,
  Radio,
  KeyRound,
  RefreshCw,
  LogOut,
  Eye,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Progress } from "@/components/ui/progress";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import FocusDetection, {
  FocusDistractionEventPayload,
  FocusPresenceChangePayload,
  VisionPresenceStatus,
} from "@/components/FocusDetection";

export const StudentFocus: React.FC = () => {
  const navigate = useNavigate();

  // Tabs & Loading
  const [activeTab, setActiveTab] = useState<"class" | "solo">("class");
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState("");
  const [joiningByCode, setJoiningByCode] = useState(false);

  // Focus Class Data
  const [focusClasses, setFocusClasses] = useState<FocusClass[]>([]);
  const [waitingClass, setWaitingClass] = useState<FocusClass | null>(null);
  const [activeClass, setActiveClass] = useState<FocusClass | null>(null);

  // Active Focus Session State (shared for Focus Class or Solo Practice)
  const [activeSession, setActiveSession] = useState<FocusSession | null>(null);
  const [startingSolo, setStartingSolo] = useState(false);
  const [stopping, setStopping] = useState(false);

  // Solo setup states
  const [goalTitle, setGoalTitle] = useState("");
  const [durationMinutes, setDurationMinutes] = useState(25);
  const [selectedClassroomId, setSelectedClassroomId] = useState<string>("none");
  const [classrooms, setClassrooms] = useState<Classroom[]>([]);
  const [enableCamera, setEnableCamera] = useState(true);
  const [audioFeedback, setAudioFeedback] = useState(true);

  // Timer & Distraction Metrics
  const [timeRemainingSeconds, setTimeRemainingSeconds] = useState(25 * 60);
  const [elapsedFocusSeconds, setElapsedFocusSeconds] = useState(0);
  const [elapsedBreakSeconds, setElapsedBreakSeconds] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [distractionCount, setDistractionCount] = useState(0);
  const [tabSwitchCount, setTabSwitchCount] = useState(0);
  const [awayFromDeskCount, setAwayFromDeskCount] = useState(0);
  const [focusScore, setFocusScore] = useState(100);
  const [visionStatus, setVisionStatus] = useState<VisionPresenceStatus>("focused");

  // Alerts Banner for Student during Focus Class
  const [recentWarning, setRecentWarning] = useState<string | null>(null);

  // Completion Modal
  const [showSummaryModal, setShowSummaryModal] = useState(false);
  const [completedSummary, setCompletedSummary] = useState<{
    goal: string;
    focusMinutes: number;
    score: number;
    tabSwitches: number;
    awayCount: number;
  } | null>(null);

  // Fullscreen state
  const [isFullscreen, setIsFullscreen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Refs for accurate intervals & tab-switch debouncing (prevents listener/interval churn)
  const lastTabSwitchMsRef = useRef<number>(0);
  const activeSessionRef = useRef<FocusSession | null>(null);
  const activeClassRef = useRef<FocusClass | null>(null);
  const waitingClassRef = useRef<FocusClass | null>(null);
  const elapsedFocusRef = useRef<number>(0);
  const elapsedBreakRef = useRef<number>(0);
  const focusScoreRef = useRef<number>(100);
  const visionStatusRef = useRef<VisionPresenceStatus>("focused");
  const isPausedRef = useRef<boolean>(false);
  const tabSwitchCountRef = useRef<number>(0);
  const awayFromDeskCountRef = useRef<number>(0);

  useEffect(() => {
    activeSessionRef.current = activeSession;
  }, [activeSession]);
  useEffect(() => {
    activeClassRef.current = activeClass;
  }, [activeClass]);
  useEffect(() => {
    waitingClassRef.current = waitingClass;
  }, [waitingClass]);
  useEffect(() => {
    elapsedFocusRef.current = elapsedFocusSeconds;
  }, [elapsedFocusSeconds]);
  useEffect(() => {
    elapsedBreakRef.current = elapsedBreakSeconds;
  }, [elapsedBreakSeconds]);
  useEffect(() => {
    focusScoreRef.current = focusScore;
  }, [focusScore]);
  useEffect(() => {
    visionStatusRef.current = visionStatus;
  }, [visionStatus]);
  useEffect(() => {
    isPausedRef.current = isPaused;
  }, [isPaused]);
  useEffect(() => {
    tabSwitchCountRef.current = tabSwitchCount;
  }, [tabSwitchCount]);
  useEffect(() => {
    awayFromDeskCountRef.current = awayFromDeskCount;
  }, [awayFromDeskCount]);

  const activateSessionState = useCallback((sess: FocusSession, fc?: FocusClass | null) => {
    setActiveSession(sess);
    setActiveClass(fc || null);
    setWaitingClass(null);
    setIsPaused(sess.status === "paused");
    const totalPlanned = (sess.planned_duration_minutes || fc?.duration_minutes || 25) * 60;
    const elapsed = sess.actual_focus_seconds || 0;
    setTimeRemainingSeconds(Math.max(0, totalPlanned - elapsed));
    setElapsedFocusSeconds(elapsed);
    setElapsedBreakSeconds(sess.actual_break_seconds || 0);
    setDistractionCount(sess.distraction_count || 0);
    setTabSwitchCount(sess.tab_switch_count || 0);
    setAwayFromDeskCount(sess.away_from_desk_count || 0);
    setFocusScore(sess.focus_score ?? 100);
    setGoalTitle(sess.goal_title);
    if (fc?.require_camera) {
      setEnableCamera(true);
    }
  }, []);

  const loadData = useCallback(async () => {
    try {
      const [crList, sessions, classes] = await Promise.all([
        (classroomsApi.listEnrolled || classroomsApi.list)().catch(() => []),
        focusApi.list().catch(() => []),
        focusApi.listClasses().catch(() => []),
      ]);
      setClassrooms(crList);
      setFocusClasses(classes);

      // Resume active Focus Class session if running
      const currentSess = sessions.find((s) => s.status === "active" || s.status === "paused");
      if (currentSess) {
        const linkedClass = currentSess.focus_class_id
          ? classes.find((c) => c.id === currentSess.focus_class_id) || null
          : null;
        if (!linkedClass || linkedClass.status !== "ended") {
          activateSessionState(currentSess, linkedClass);
          return;
        }
      }

      // Or keep waiting lobby if already joined a waiting Focus Class
      const joinedWaiting = classes.find(
        (c) => c.status === "waiting" && c.my_participant_status === "joined"
      );
      if (joinedWaiting) {
        setWaitingClass(joinedWaiting);
      }
    } catch (err) {
      console.error("Focus Class init error:", err);
    } finally {
      setLoadingInitial(false);
    }
  }, [activateSessionState]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Listen for Teacher WebSocket Focus Class lifecycle pushes (uses refs -> no churn)
  useEffect(() => {
    const handleWsEvent = async (ev: Event) => {
      const msg = (ev as CustomEvent).detail;
      if (!msg) return;

      if (msg.type === "focus_class_created" || msg.type === "focus_class_started") {
        try {
          const classes = await focusApi.listClasses();
          setFocusClasses(classes);

          const currentWait = waitingClassRef.current;
          if (msg.type === "focus_class_started") {
            const startedTarget = classes.find(
              (c) => c.id === msg.focus_class_id && (c.my_participant_status === "active" || (currentWait && currentWait.id === c.id))
            );
            if (startedTarget) {
              const joined = await focusApi.joinClass(startedTarget.id);
              const sessions = await focusApi.list();
              const sess = sessions.find((s) => s.id === joined.my_session_id) || sessions.find((s) => s.focus_class_id === joined.id && s.status === "active");
              if (sess) {
                activateSessionState(sess, joined);
              }
            }
          }
        } catch {
          // ignore
        }
      } else if (msg.type === "focus_class_ended") {
        const curClass = activeClassRef.current;
        if (curClass && curClass.id === msg.focus_class_id && activeSessionRef.current) {
          setCompletedSummary({
            goal: activeSessionRef.current.goal_title,
            focusMinutes: Math.max(1, Math.round(elapsedFocusRef.current / 60)),
            score: focusScoreRef.current,
            tabSwitches: tabSwitchCountRef.current,
            awayCount: awayFromDeskCountRef.current,
          });
          setShowSummaryModal(true);
          setActiveSession(null);
          setActiveClass(null);
          setWaitingClass(null);
        }
        loadData();
      }
    };

    window.addEventListener("satark-student-ws", handleWsEvent);
    return () => window.removeEventListener("satark-student-ws", handleWsEvent);
  }, [activateSessionState, loadData]);

  // Poll Focus Classes while in Lobby / Setup so status changes apply reliably
  const waitingClassId = waitingClass?.id;
  const activeClassId = activeClass?.id;
  const activeSessionId = activeSession?.id;
  useEffect(() => {
    if (activeSessionId && !activeClassId) return;

    const poll = setInterval(async () => {
      try {
        const classes = await focusApi.listClasses();
        setFocusClasses(classes);

        if (waitingClassId) {
          const updated = classes.find((c) => c.id === waitingClassId);
          if (updated && updated.status === "active") {
            const joined = await focusApi.joinClass(updated.id);
            const sessions = await focusApi.list();
            const sess =
              sessions.find((s) => s.id === joined.my_session_id) ||
              sessions.find((s) => s.focus_class_id === joined.id && s.status === "active");
            if (sess) {
              toast.success(`Focus Class Started: ${joined.title}!`);
              activateSessionState(sess, joined);
            }
          } else if (updated && updated.status === "ended") {
            setWaitingClass(null);
            toast.info("The Focus Class was ended by your teacher.");
          }
        }

        if (activeClassId && activeSessionRef.current) {
          const updated = classes.find((c) => c.id === activeClassId);
          if (updated && updated.status === "ended") {
            setCompletedSummary({
              goal: activeSessionRef.current.goal_title,
              focusMinutes: Math.max(1, Math.round(elapsedFocusRef.current / 60)),
              score: focusScoreRef.current,
              tabSwitches: tabSwitchCountRef.current,
              awayCount: awayFromDeskCountRef.current,
            });
            setShowSummaryModal(true);
            setActiveSession(null);
            setActiveClass(null);
            toast.info("Focus Class has been ended by the teacher.");
          }
        }
      } catch {
        // ignore transient poll errors
      }
    }, waitingClassId ? 3000 : 8000);

    return () => clearInterval(poll);
  }, [waitingClassId, activeClassId, activeSessionId, activateSessionState]);

  // Report distraction cleanly to backend (notifies Teacher immediately via WS + Notification + FocusClassAlert)
  const reportDistractionToServer = useCallback(
    async (
      eventType: "tab_switch" | "window_blur" | "moved_from_desk" | "looking_away",
      description: string,
      details: Record<string, any> = {}
    ) => {
      const sess = activeSessionRef.current;
      if (!sess) return;
      try {
        const res = await focusApi.reportDistraction(sess.id, {
          event_type: eventType,
          description,
          details,
        });
        setDistractionCount(res.distraction_count);
        setTabSwitchCount(res.tab_switch_count);
        setAwayFromDeskCount(res.away_from_desk_count);
        setFocusScore(res.focus_score);
      } catch {
        // Fallback local counter update if request fails briefly
        setDistractionCount((prev) => prev + 1);
      }
    },
    []
  );

  // Live Tab-Switch & Window-Blur Guard during Focus Session (especially Focus Class!)
  useEffect(() => {
    if (!activeSession || isPaused) return;
    if (activeClass && activeClass.allow_tab_switch) return;

    const triggerTabSwitchAlert = (source: "visibility_hidden" | "window_blur") => {
      if (!activeSessionRef.current || isPausedRef.current) return;
      const now = Date.now();
      if (now - lastTabSwitchMsRef.current < 3500) return; // 3.5s debounce
      lastTabSwitchMsRef.current = now;

      const label =
        source === "visibility_hidden"
          ? "Switched to another browser tab or minimized Focus Class."
          : "Clicked outside the Focus Class browser window.";

      setRecentWarning(`Tab / Window Distraction Detected — ${label} Your teacher has been notified.`);
      toast.error("Tab Switch / Distraction Alert!", {
        description: "Opening other tabs during Focus Class notifies your teacher immediately.",
        duration: 6000,
      });

      reportDistractionToServer("tab_switch", label, { trigger: source, timestamp: new Date().toISOString() });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        triggerTabSwitchAlert("visibility_hidden");
      }
    };

    const handleWindowBlur = () => {
      // Wait briefly to confirm blur isn't from internal fullscreen toggle or iframe
      setTimeout(() => {
        if (document.visibilityState === "hidden" || !document.hasFocus()) {
          triggerTabSwitchAlert("window_blur");
        }
      }, 150);
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("blur", handleWindowBlur);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("blur", handleWindowBlur);
    };
  }, [activeSession, activeClass, isPaused, reportDistractionToServer]);

  const handleCompleteSessionRef = useRef<() => Promise<void>>(async () => {});

  // Countdown Timer Loop
  useEffect(() => {
    if (!activeSessionId) return;

    const timer = setInterval(() => {
      if (!isPausedRef.current) {
        setTimeRemainingSeconds((prev) => {
          if (prev <= 1) {
            handleCompleteSessionRef.current();
            return 0;
          }
          return prev - 1;
        });
        setElapsedFocusSeconds((prev) => prev + 1);
      } else {
        setElapsedBreakSeconds((prev) => prev + 1);
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [activeSessionId]);

  // Periodic Presence Heartbeat to Backend -> Teacher Live Focus Roster
  useEffect(() => {
    if (!activeSession) return;

    const syncPresence = () => {
      const sess = activeSessionRef.current;
      if (!sess) return;
      focusApi
        .updatePresence(sess.id, {
          presence_status: isPausedRef.current ? "paused" : visionStatusRef.current,
          actual_focus_seconds: elapsedFocusRef.current,
          actual_break_seconds: elapsedBreakRef.current,
          focus_score: focusScoreRef.current,
        })
        .catch(() => {});
    };

    const interval = setInterval(syncPresence, 6000);
    return () => clearInterval(interval);
  }, [activeSession]);

  // Handlers
  const handleJoinClass = async (fc: FocusClass) => {
    setJoiningId(fc.id);
    try {
      const updated = await focusApi.joinClass(fc.id);
      if (updated.status === "waiting") {
        setWaitingClass(updated);
        toast.success(`Joined Focus Class Lobby: ${updated.title}`, {
          description: "Waiting for your teacher to start the Focus Class.",
        });
      } else if (updated.status === "active") {
        const sessions = await focusApi.list();
        const sess =
          sessions.find((s) => s.id === updated.my_session_id) ||
          sessions.find((s) => s.focus_class_id === updated.id && s.status === "active");
        if (sess) {
          activateSessionState(sess, updated);
          toast.success(`Joined Live Focus Class: ${updated.title}`);
        } else {
          await loadData();
        }
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to join Focus Class");
    } finally {
      setJoiningId(null);
    }
  };

  const handleJoinByCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = joinCodeInput.trim().toUpperCase();
    if (!code) return;
    setJoiningByCode(true);
    try {
      const updated = await focusApi.joinClassByCode(code);
      setJoinCodeInput("");
      if (updated.status === "waiting") {
        setWaitingClass(updated);
        toast.success(`Joined Focus Class Lobby: ${updated.title}`);
      } else {
        const sessions = await focusApi.list();
        const sess =
          sessions.find((s) => s.id === updated.my_session_id) ||
          sessions.find((s) => s.focus_class_id === updated.id && s.status === "active");
        if (sess) {
          activateSessionState(sess, updated);
          toast.success(`Joined Live Focus Class: ${updated.title}`);
        }
      }
      await loadData();
    } catch (err: any) {
      toast.error(err.message || "Invalid or expired Focus Class code");
    } finally {
      setJoiningByCode(false);
    }
  };

  const handleStartSolo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goalTitle.trim()) {
      toast.error("Please enter a focus goal or topic");
      return;
    }

    setStartingSolo(true);
    try {
      const session = await focusApi.start({
        goal_title: goalTitle.trim(),
        planned_duration_minutes: durationMinutes,
        classroom_id: selectedClassroomId === "none" ? undefined : selectedClassroomId,
      });

      activateSessionState(session, null);
      toast.success("Solo Focus Session activated!");
    } catch (err: any) {
      toast.error(err.message || "Failed to start focus session");
    } finally {
      setStartingSolo(false);
    }
  };

  const handlePause = async () => {
    if (!activeSession) return;
    try {
      await focusApi.pause(activeSession.id, 0);
      setIsPaused(true);
      toast.info("Session paused. Take a short break.");
    } catch (err: any) {
      toast.error(err.message || "Failed to pause session");
    }
  };

  const handleResume = async () => {
    if (!activeSession) return;
    try {
      await focusApi.resume(activeSession.id, 0);
      setIsPaused(false);
      toast.success("Resuming focus. Eyes forward!");
    } catch (err: any) {
      toast.error(err.message || "Failed to resume session");
    }
  };

  const handleCompleteSession = async () => {
    const sess = activeSessionRef.current;
    if (!sess || stopping) return;
    setStopping(true);

    try {
      const elapsedSec = elapsedFocusRef.current;
      const breakSec = elapsedBreakRef.current;
      const scoreVal = focusScoreRef.current;
      const tabVal = tabSwitchCountRef.current;
      const awayVal = awayFromDeskCountRef.current;
      const focusMins = Math.round(elapsedSec / 60);

      await focusApi.complete(
        sess.id,
        elapsedSec,
        breakSec,
        `Completed: Score ${scoreVal}% | Tab Switches: ${tabVal} | Away from Desk: ${awayVal}`
      );

      setCompletedSummary({
        goal: sess.goal_title,
        focusMinutes: focusMins || 1,
        score: scoreVal,
        tabSwitches: tabVal,
        awayCount: awayVal,
      });
      setShowSummaryModal(true);
      setActiveSession(null);
      setActiveClass(null);
      setWaitingClass(null);
      toast.success("Focus session completed and synced.");
      loadData();
    } catch (err: any) {
      toast.error(err.message || "Failed to complete focus session");
    } finally {
      setStopping(false);
    }
  };
  handleCompleteSessionRef.current = handleCompleteSession;

  const handleDisableCamera = useCallback(() => {
    setEnableCamera(false);
  }, []);

  const handleVisionDistractionEvent = useCallback(
    (payload: FocusDistractionEventPayload) => {
      if (payload.eventType === "moved_from_desk") {
        setRecentWarning(`Desk Absence Alert — ${payload.reason} Teacher has been notified.`);
        toast.error("Moved Away From Desk!", {
          description: "Your teacher received a desk-absence alert. Please return to your seat.",
          duration: 6000,
        });
      } else {
        setRecentWarning(`Attention Alert — ${payload.reason} Teacher has been notified.`);
        toast.warning("Distraction Detected!", {
          description: "Please keep your eyes focused on the Focus Class screen.",
          duration: 5000,
        });
      }

      reportDistractionToServer(payload.eventType, payload.reason, {
        away_seconds: payload.awaySeconds,
      });
    },
    [reportDistractionToServer]
  );

  const handleVisionPresenceChange = useCallback((state: FocusPresenceChangePayload) => {
    setVisionStatus(state.presenceStatus);
    if (state.presenceStatus === "focused") {
      setRecentWarning((prev) => (prev?.includes("Desk Absence") || prev?.includes("Attention") ? null : prev));
    }
    const sess = activeSessionRef.current;
    if (sess && !isPausedRef.current) {
      focusApi
        .updatePresence(sess.id, {
          presence_status: state.presenceStatus,
          actual_focus_seconds: elapsedFocusRef.current,
          actual_break_seconds: elapsedBreakRef.current,
          focus_score: focusScoreRef.current,
        })
        .catch(() => {});
    }
  }, []);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      containerRef.current?.requestFullscreen().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen().catch(() => {});
      setIsFullscreen(false);
    }
  };

  const formatTime = (totalSeconds: number) => {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  };

  const quickDurations = [15, 25, 45, 60];

  if (loadingInitial) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-amber-600" />
        <p className="text-sm text-slate-500 font-medium">Loading Focus Class...</p>
      </div>
    );
  }

  // -------------------------------------------------------------
  // VIEW 1: Active Focus Class / Solo Session Workstation
  // -------------------------------------------------------------
  if (activeSession) {
    const totalPlanned = (activeSession.planned_duration_minutes || 25) * 60;
    const progressPct = Math.min(100, Math.round(((totalPlanned - timeRemainingSeconds) / totalPlanned) * 100));

    return (
      <div ref={containerRef} className="space-y-5 max-w-6xl mx-auto py-1">
        {/* Top Control Bar */}
        <div className="flex items-center justify-between flex-wrap gap-4 p-4 rounded-2xl bg-white border border-stone-200/80 shadow-sm">
          <div className="flex items-center gap-3">
            <div className={`p-2.5 rounded-xl ${isPaused ? "bg-amber-50 text-amber-600" : "bg-[#FFF2E5] text-[#D97706]"}`}>
              <Brain className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs uppercase tracking-wider font-bold text-slate-500">
                  {activeClass ? `Focus Class • ${activeClass.class_code}` : "Solo Focus Session"}
                </span>
                <Badge className={isPaused ? "bg-amber-100 text-amber-800 border-amber-200" : "bg-emerald-100 text-emerald-800 border-emerald-200"}>
                  {isPaused ? "Paused" : "Live Monitoring"}
                </Badge>
              </div>
              <h2 className="text-xl font-bold text-slate-900 mt-0.5">{activeSession.goal_title}</h2>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <Button
              variant="outline"
              size="sm"
              onClick={toggleFullscreen}
              className="gap-1.5 text-xs"
            >
              {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              {isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
            </Button>

            {isPaused ? (
              <Button size="sm" onClick={handleResume} className="gap-1.5 font-bold bg-emerald-600 hover:bg-emerald-700 text-white">
                <Play className="w-4 h-4" />
                Resume
              </Button>
            ) : (
              <Button size="sm" variant="outline" onClick={handlePause} className="gap-1.5 font-semibold text-amber-700 border-amber-300">
                <Pause className="w-4 h-4" />
                Take Break
              </Button>
            )}

            <Button
              size="sm"
              variant="destructive"
              onClick={handleCompleteSession}
              disabled={stopping}
              className="gap-1.5 font-bold"
            >
              {stopping ? <Loader2 className="w-4 h-4 animate-spin" /> : <Square className="w-4 h-4" />}
              {activeClass ? "Leave Session" : "End Session"}
            </Button>
          </div>
        </div>

        {/* Integrity Notice & Warning Banner */}
        <div className="flex flex-col gap-2">
          {activeClass && !activeClass.allow_tab_switch && (
            <div className="px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center gap-2.5">
              <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                <strong>Focus Class Guard Active:</strong> Opening another browser tab, leaving this window, or moving away from your desk automatically alerts <strong>{activeClass.teacher_name || "your Teacher"}</strong>.
              </span>
            </div>
          )}

          {recentWarning && (
            <div className="px-4 py-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-800 text-xs flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span className="font-semibold">{recentWarning}</span>
              </div>
              <Button variant="ghost" size="sm" className="h-6 text-[11px] text-rose-700" onClick={() => setRecentWarning(null)}>
                Dismiss
              </Button>
            </div>
          )}
        </div>

        {/* Main Focus Workspace + AI Face & Eye Monitor */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Card className="lg:col-span-2 bg-white border-stone-200/80 shadow-sm flex flex-col justify-between p-8 text-center relative overflow-hidden">
            <div className="absolute top-0 left-0 w-full h-1.5 bg-gradient-to-r from-amber-500 via-orange-500 to-emerald-500" />

            <div className="space-y-3">
              <Badge variant="secondary" className="px-3 py-1 font-mono text-xs uppercase tracking-wider bg-stone-100 text-slate-700">
                {isPaused ? "Break Time Elapsed" : "Focus Time Remaining"}
              </Badge>
              <div className="text-7xl sm:text-8xl font-black font-mono tracking-tight text-slate-900 py-5">
                {isPaused ? formatTime(elapsedBreakSeconds) : formatTime(timeRemainingSeconds)}
              </div>
              <Progress value={progressPct} className="h-3 rounded-full" />
              <div className="flex justify-between text-xs text-slate-500 font-mono pt-1">
                <span>Elapsed: {formatTime(elapsedFocusSeconds)}</span>
                <span>{progressPct}% Completed</span>
                <span>Goal: {activeSession.planned_duration_minutes}m</span>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-7 mt-6 border-t border-stone-200/80">
              <div className="space-y-0.5">
                <p className="text-[11px] text-slate-500 uppercase tracking-wider font-semibold">Tab Switches</p>
                <p className={`text-2xl font-bold font-mono ${tabSwitchCount > 0 ? "text-rose-600" : "text-emerald-600"}`}>
                  {tabSwitchCount}
                </p>
              </div>
              <div className="space-y-0.5">
                <p className="text-[11px] text-slate-500 uppercase tracking-wider font-semibold">Desk Absences</p>
                <p className={`text-2xl font-bold font-mono ${awayFromDeskCount > 0 ? "text-rose-600" : "text-emerald-600"}`}>
                  {awayFromDeskCount}
                </p>
              </div>
              <div className="space-y-0.5">
                <p className="text-[11px] text-slate-500 uppercase tracking-wider font-semibold">Focus Score</p>
                <p className="text-2xl font-bold font-mono text-amber-600">{focusScore}%</p>
              </div>
              <div className="space-y-0.5">
                <p className="text-[11px] text-slate-500 uppercase tracking-wider font-semibold">Break Time</p>
                <p className="text-2xl font-bold font-mono text-slate-600">{formatTime(elapsedBreakSeconds)}</p>
              </div>
            </div>
          </Card>

          {/* AI Face & Eye Monitor Card */}
          <Card className="bg-white border-stone-200/80 shadow-sm flex flex-col">
            <CardHeader className="p-4 pb-2">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-bold flex items-center gap-2 text-slate-900">
                  <Camera className="w-4 h-4 text-amber-600" />
                  Face & Eye Focus AI
                </CardTitle>
                <div className="flex items-center gap-2">
                  {!(activeClass?.require_camera) && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-[11px] h-6 px-2 text-slate-500 hover:text-slate-900"
                      onClick={() => setEnableCamera((prev) => !prev)}
                    >
                      {enableCamera ? "Disable" : "Enable"}
                    </Button>
                  )}
                  <Badge
                    variant="outline"
                    className={`text-[10px] ${
                      enableCamera ? "text-emerald-700 border-emerald-300 bg-emerald-50" : "text-slate-500"
                    }`}
                  >
                    {enableCamera ? "Active" : "Disabled"}
                  </Badge>
                </div>
              </div>
              <CardDescription className="text-xs text-slate-500">
                Tracks face, eyes, gaze & desk presence locally.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-4 pt-1 flex-1 flex flex-col justify-center">
              {enableCamera ? (
                <FocusDetection
                  paused={isPaused}
                  audioAlertsEnabled={audioFeedback}
                  onDistractionEvent={handleVisionDistractionEvent}
                  onPresenceChange={handleVisionPresenceChange}
                  onDisableCamera={activeClass?.require_camera ? undefined : handleDisableCamera}
                />
              ) : (
                <div className="flex flex-col items-center justify-center p-8 text-center text-slate-500 space-y-3">
                  <Camera className="w-8 h-8 opacity-40" />
                  <p className="text-xs">Webcam monitor disabled for this solo session.</p>
                  <Button variant="outline" size="sm" className="text-xs h-7" onClick={() => setEnableCamera(true)}>
                    Re-enable Camera
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------
  // VIEW 2: Focus Class Waiting Lobby
  // -------------------------------------------------------------
  if (waitingClass) {
    return (
      <div className="space-y-6 max-w-4xl mx-auto py-2">
        <Card className="bg-white border-amber-300 shadow-sm overflow-hidden">
          <div className="h-1.5 bg-gradient-to-r from-amber-500 to-orange-500" />
          <CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <Badge className="bg-amber-100 text-amber-800 border-amber-200 animate-pulse">
                  <Radio className="w-3 h-3 mr-1" /> Waiting for Teacher to Start
                </Badge>
                <Badge variant="outline" className="font-mono text-xs">
                  Code: {waitingClass.class_code}
                </Badge>
              </div>
              <CardTitle className="text-2xl font-bold text-slate-900">{waitingClass.title}</CardTitle>
              <CardDescription className="text-sm text-slate-500 mt-0.5">
                {waitingClass.classroom_title} • Instructor: {waitingClass.teacher_name || "Teacher"} •{" "}
                {waitingClass.duration_minutes} minutes
              </CardDescription>
            </div>
            <Button variant="outline" size="sm" onClick={() => setWaitingClass(null)} className="gap-1.5">
              <LogOut className="w-4 h-4" /> Back to List
            </Button>
          </CardHeader>
          <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-amber-50/80 border border-amber-200 space-y-2">
                <h3 className="font-bold text-sm text-amber-900 flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-amber-600" />
                  Focus Class will auto-start shortly
                </h3>
                <p className="text-xs text-amber-800/80 leading-relaxed">
                  You have joined the classroom lobby. Once your teacher clicks{" "}
                  <strong>Start Focus Class</strong>, your timer, tab-switch guard, and AI vision tracking
                  will begin automatically.
                </p>
              </div>

              <div className="p-4 rounded-xl bg-stone-50 border border-stone-200 space-y-2 text-xs text-slate-700">
                <p className="font-bold text-slate-900 uppercase tracking-wider text-[11px]">Focus Class Rules</p>
                <p className="flex items-center gap-2">
                  <Eye className="w-3.5 h-3.5 text-amber-600" /> Keep your face & eyes centered at your desk.
                </p>
                <p className="flex items-center gap-2">
                  <ShieldAlert className="w-3.5 h-3.5 text-amber-600" /> Switching browser tabs or leaving the desk notifies your teacher.
                </p>
              </div>
            </div>

            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                Pre-Class Camera & Eye Tracking Check
              </p>
              <FocusDetection audioAlertsEnabled={false} />
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  // -------------------------------------------------------------
  // VIEW 3: Focus Class Hub & Solo Setup
  // -------------------------------------------------------------
  const liveOrWaiting = focusClasses.filter((fc) => fc.status !== "ended");
  const pastClasses = focusClasses.filter((fc) => fc.status === "ended");

  return (
    <div className="space-y-6 max-w-5xl mx-auto py-1">
      {/* Header & Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#FFF2E5] text-[#D97706] text-xs font-bold mb-1">
            <Users className="w-3.5 h-3.5" /> Focus Class
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
            Focus Class Workstation
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Join your teacher’s live Focus Class or run an independent deep-work study block with Face & Eye AI.
          </p>
        </div>

        <div className="flex items-center gap-2 bg-white p-1 rounded-xl border border-stone-200 shadow-sm">
          <Button
            variant={activeTab === "class" ? "default" : "ghost"}
            size="sm"
            onClick={() => setActiveTab("class")}
            className="text-xs font-bold gap-1.5"
          >
            <Radio className="w-3.5 h-3.5" /> Teacher Focus Classes
          </Button>
          <Button
            variant={activeTab === "solo" ? "default" : "ghost"}
            size="sm"
            onClick={() => setActiveTab("solo")}
            className="text-xs font-bold gap-1.5"
          >
            <Sparkles className="w-3.5 h-3.5" /> Solo Study Practice
          </Button>
        </div>
      </div>

      {activeTab === "class" ? (
        <div className="space-y-6">
          {/* Join by Code Bar */}
          <Card className="bg-white border-stone-200/80 shadow-sm">
            <CardContent className="p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-[#FFF2E5] text-[#D97706]">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-sm font-bold text-slate-900">Join Focus Class with Code</p>
                  <p className="text-xs text-slate-500">Enter the 6-character code shared by your teacher.</p>
                </div>
              </div>
              <form onSubmit={handleJoinByCode} className="flex items-center gap-2">
                <Input
                  placeholder="e.g. A4K9P2"
                  value={joinCodeInput}
                  onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                  maxLength={10}
                  className="w-40 font-mono font-bold uppercase tracking-wider"
                />
                <Button type="submit" disabled={joiningByCode || !joinCodeInput.trim()} className="font-bold">
                  {joiningByCode ? <Loader2 className="w-4 h-4 animate-spin" /> : "Join Class"}
                </Button>
                <Button type="button" variant="outline" size="icon" onClick={loadData} title="Refresh Focus Classes">
                  <RefreshCw className="w-4 h-4" />
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* Active & Lobby Focus Classes */}
          {liveOrWaiting.length === 0 ? (
            <Card className="bg-white border-stone-200/80 shadow-sm text-center py-12">
              <CardContent className="flex flex-col items-center gap-3">
                <Target className="w-10 h-10 text-amber-500/60" />
                <h3 className="text-lg font-bold text-slate-900">No Active Focus Classes Right Now</h3>
                <p className="text-sm text-slate-500 max-w-md">
                  When a teacher starts or opens a Focus Class for any of your enrolled courses, it will appear here automatically.
                </p>
                <div className="flex items-center gap-2 pt-2">
                  <Button variant="outline" size="sm" onClick={loadData} className="gap-1.5 text-xs">
                    <RefreshCw className="w-3.5 h-3.5" /> Refresh List
                  </Button>
                  <Button size="sm" onClick={() => setActiveTab("solo")} className="gap-1.5 text-xs font-bold">
                    <Sparkles className="w-3.5 h-3.5" /> Start Solo Practice
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {liveOrWaiting.map((fc) => {
                const isLive = fc.status === "active";
                const isJoined = fc.my_participant_status === "joined" || fc.my_participant_status === "active";

                return (
                  <Card key={fc.id} className="bg-white border-stone-200/80 shadow-sm hover:border-amber-300 transition-colors">
                    <CardHeader className="pb-3 flex flex-row items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Badge
                            className={
                              isLive
                                ? "bg-emerald-100 text-emerald-800 border-emerald-200"
                                : "bg-amber-100 text-amber-800 border-amber-200"
                            }
                          >
                            {isLive ? "Live Class Active" : "Lobby Open"}
                          </Badge>
                          <Badge variant="outline" className="font-mono text-[11px]">
                            {fc.class_code}
                          </Badge>
                        </div>
                        <CardTitle className="text-lg font-bold text-slate-900">{fc.title}</CardTitle>
                        <CardDescription className="text-xs text-slate-500">
                          {fc.classroom_title} • Instructor: {fc.teacher_name || "Teacher"}
                        </CardDescription>
                      </div>
                    </CardHeader>

                    <CardContent className="space-y-4">
                      {fc.description && <p className="text-xs text-slate-600">{fc.description}</p>}

                      <div className="grid grid-cols-3 gap-2 p-2.5 rounded-xl bg-stone-50 border border-stone-200/60 text-center text-xs">
                        <div>
                          <span className="text-[10px] text-slate-500 block">Duration</span>
                          <span className="font-bold text-slate-900">{fc.duration_minutes}m</span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-500 block">Participants</span>
                          <span className="font-bold text-slate-900">{fc.participant_count}</span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-500 block">Tab Policy</span>
                          <span className="font-bold text-amber-700">
                            {fc.allow_tab_switch ? "Open" : "Monitored"}
                          </span>
                        </div>
                      </div>

                      <Button
                        onClick={() => handleJoinClass(fc)}
                        disabled={joiningId === fc.id}
                        className="w-full font-bold gap-2"
                      >
                        {joiningId === fc.id ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Play className="w-4 h-4 fill-current" />
                        )}
                        {isLive
                          ? isJoined
                            ? "Enter Active Focus Class"
                            : "Join & Start Focus Class"
                          : isJoined
                          ? "Open Waiting Lobby"
                          : "Join Focus Class Lobby"}
                      </Button>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}

          {pastClasses.length > 0 && (
            <div className="space-y-3 pt-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Recent Completed Classes</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {pastClasses.slice(0, 6).map((fc) => (
                  <Card key={fc.id} className="bg-white/70 border-stone-200/70">
                    <CardContent className="p-4 flex items-center justify-between gap-2">
                      <div>
                        <p className="font-bold text-sm text-slate-800">{fc.title}</p>
                        <p className="text-[11px] text-slate-500">
                          {fc.classroom_title} • {fc.duration_minutes}m
                        </p>
                      </div>
                      <Badge variant="secondary" className="text-[10px]">
                        Ended
                      </Badge>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Solo Study Practice Form */
        <Card className="bg-white border-stone-200/80 shadow-sm overflow-hidden">
          <div className="h-1 bg-gradient-to-r from-amber-500 to-orange-500" />
          <CardContent className="p-6 sm:p-8 space-y-6">
            <form onSubmit={handleStartSolo} className="space-y-6">
              <div className="space-y-2">
                <Label htmlFor="goal" className="text-sm font-semibold flex items-center gap-2">
                  <Target className="w-4 h-4 text-amber-600" />
                  What is your focus goal for this practice block?
                </Label>
                <Input
                  id="goal"
                  placeholder="e.g. Revise Computer Networks Routing Protocols"
                  value={goalTitle}
                  onChange={(e) => setGoalTitle(e.target.value)}
                  className="text-base py-5"
                  required
                />
              </div>

              <div className="space-y-3">
                <Label className="text-sm font-semibold">Planned Duration</Label>
                <div className="grid grid-cols-4 gap-3">
                  {quickDurations.map((mins) => (
                    <Button
                      key={mins}
                      type="button"
                      variant={durationMinutes === mins ? "default" : "outline"}
                      onClick={() => setDurationMinutes(mins)}
                      className="h-14 font-bold flex flex-col gap-0.5 text-center"
                    >
                      <span className="text-lg">{mins}m</span>
                      <span className="text-[10px] font-normal opacity-75">
                        {mins === 25 ? "Pomodoro" : mins === 45 ? "Deep Work" : mins === 60 ? "Hour Block" : "Sprint"}
                      </span>
                    </Button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="classroom" className="text-sm font-semibold">
                  Link to Course (Optional)
                </Label>
                <Select value={selectedClassroomId} onValueChange={setSelectedClassroomId}>
                  <SelectTrigger id="classroom">
                    <SelectValue placeholder="Select course..." />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Independent Study</SelectItem>
                    {classrooms.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.title || c.name} ({c.join_code || c.code})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="p-4 rounded-xl border border-stone-200 bg-stone-50/70 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <Label htmlFor="camera-toggle" className="text-sm font-semibold flex items-center gap-2 cursor-pointer">
                      <Camera className="w-4 h-4 text-amber-600" />
                      Face & Eye Detection Guard
                    </Label>
                    <p className="text-xs text-slate-500">
                      Uses local MediaPipe & OpenCV vision to verify face/eye focus and desk presence.
                    </p>
                  </div>
                  <Switch id="camera-toggle" checked={enableCamera} onCheckedChange={setEnableCamera} />
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-stone-200">
                  <div className="space-y-0.5">
                    <Label htmlFor="audio-toggle" className="text-sm font-semibold flex items-center gap-2 cursor-pointer">
                      {audioFeedback ? <Volume2 className="w-4 h-4 text-amber-600" /> : <VolumeX className="w-4 h-4 text-slate-400" />}
                      Audio Refocus Nudge
                    </Label>
                    <p className="text-xs text-slate-500">
                      Gentle chime if you leave the desk or look away for too long.
                    </p>
                  </div>
                  <Switch id="audio-toggle" checked={audioFeedback} onCheckedChange={setAudioFeedback} />
                </div>
              </div>

              <div className="pt-2 flex flex-col sm:flex-row items-center gap-4">
                <Button type="submit" size="lg" disabled={startingSolo || !goalTitle.trim()} className="w-full sm:flex-1 h-12 text-base font-bold gap-2">
                  {startingSolo ? <Loader2 className="w-5 h-5 animate-spin" /> : <Play className="w-5 h-5 fill-current" />}
                  Begin {durationMinutes}-Minute Focus Practice
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  onClick={() => navigate("/history")}
                  className="w-full sm:w-auto h-12 gap-2 text-sm font-semibold"
                >
                  <History className="w-4 h-4" />
                  History
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Session Completion Modal */}
      <Dialog open={showSummaryModal} onOpenChange={setShowSummaryModal}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader className="text-center sm:text-left">
            <div className="mx-auto sm:mx-0 w-12 h-12 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mb-2">
              <CheckCircle className="w-6 h-6" />
            </div>
            <DialogTitle className="text-xl font-bold">Focus Session Summary</DialogTitle>
            <DialogDescription>
              Your Focus Class session metrics have been saved.
            </DialogDescription>
          </DialogHeader>

          {completedSummary && (
            <div className="p-4 rounded-xl bg-stone-50 border border-stone-200 space-y-2.5 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500">Class / Topic:</span>
                <span className="font-semibold text-slate-900 text-right">{completedSummary.goal}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Focus Duration:</span>
                <span className="font-bold font-mono text-slate-900">{completedSummary.focusMinutes}m</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Tab Switches:</span>
                <span className="font-bold font-mono text-slate-900">{completedSummary.tabSwitches}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Desk Absences:</span>
                <span className="font-bold font-mono text-slate-900">{completedSummary.awayCount}</span>
              </div>
              <div className="flex justify-between pt-1 border-t border-stone-200">
                <span className="text-slate-500 font-semibold">Final Focus Score:</span>
                <span className="font-bold font-mono text-amber-700">{completedSummary.score}%</span>
              </div>
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => { setShowSummaryModal(false); navigate("/history"); }}>
              View History
            </Button>
            <Button onClick={() => setShowSummaryModal(false)} className="font-bold">
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
