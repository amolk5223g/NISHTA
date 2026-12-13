import React, { useEffect, useState, useCallback } from "react";
import {
  focusApi,
  FocusClass,
  FocusClassParticipant,
  FocusClassAlert,
  FocusSession,
} from "@/api/focus";
import { classroomsApi, Classroom } from "@/api/classrooms";
import {
  Target,
  Clock,
  CheckCircle2,
  Pause,
  Play,
  Loader2,
  Plus,
  Users,
  ShieldAlert,
  AlertTriangle,
  Copy,
  Check,
  Radio,
  Square,
  Eye,
  UserX,
  AppWindow,
  RefreshCw,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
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

export const TeacherFocus: React.FC = () => {
  const [classes, setClasses] = useState<FocusClass[]>([]);
  const [selectedClassId, setSelectedClassId] = useState<string | null>(null);
  const [participants, setParticipants] = useState<FocusClassParticipant[]>([]);
  const [alerts, setAlerts] = useState<FocusClassAlert[]>([]);
  const [soloSessions, setSoloSessions] = useState<FocusSession[]>([]);
  const [classrooms, setClassrooms] = useState<Classroom[]>([]);
  const [loading, setLoading] = useState(true);

  // Create Focus Class Dialog state
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [classroomId, setClassroomId] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [requireCamera, setRequireCamera] = useState(true);
  const [prohibitTabSwitch, setProhibitTabSwitch] = useState(true);
  const [startImmediately, setStartImmediately] = useState(false);

  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [showPendingAlertsOnly, setShowPendingAlertsOnly] = useState(true);

  const classroomsLoadedRef = React.useRef(false);

  const loadAll = useCallback(async (forceClassrooms = false) => {
    try {
      const [clsList, soloList] = await Promise.all([
        focusApi.listClasses(),
        focusApi.list().catch(() => []),
      ]);
      setClasses(clsList);
      setSoloSessions(soloList.filter((s) => !s.focus_class_id));

      if (!classroomsLoadedRef.current || forceClassrooms) {
        const crList = await classroomsApi.list().catch(() => []);
        classroomsLoadedRef.current = true;
        setClassrooms(crList);
        if (!classroomId && crList.length > 0) {
          setClassroomId(crList[0].id);
        }
      }

      setSelectedClassId((prev) => {
        if (prev && clsList.some((c) => c.id === prev)) return prev;
        const activeOrWait = clsList.find((c) => c.status !== "ended") || clsList[0];
        return activeOrWait ? activeOrWait.id : null;
      });
    } catch {
      toast.error("Failed to load Focus Classes");
    } finally {
      setLoading(false);
    }
  }, [classroomId]);

  const loadSelectedDetails = useCallback(async () => {
    if (!selectedClassId) {
      setParticipants([]);
      setAlerts([]);
      return;
    }
    try {
      const [partData, alertData] = await Promise.all([
        focusApi.getClassParticipants(selectedClassId),
        focusApi.getClassAlerts(selectedClassId),
      ]);
      setParticipants(partData);
      setAlerts(alertData);
    } catch {
      // ignore transient error
    }
  }, [selectedClassId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    loadSelectedDetails();
  }, [loadSelectedDetails]);

  // Real-time refresh polling + WebSocket event handler
  useEffect(() => {
    const interval = setInterval(() => {
      loadAll();
      loadSelectedDetails();
    }, 5000);
    return () => clearInterval(interval);
  }, [loadAll, loadSelectedDetails]);

  useEffect(() => {
    const onWs = (ev: Event) => {
      const msg = (ev as CustomEvent).detail;
      if (!msg) return;
      if (
        msg.type === "focus_student_joined" ||
        msg.type === "focus_presence_update" ||
        msg.type === "focus_class_alert"
      ) {
        loadAll();
        loadSelectedDetails();
      }
    };
    window.addEventListener("satark-teacher-ws", onWs);
    return () => window.removeEventListener("satark-teacher-ws", onWs);
  }, [loadAll, loadSelectedDetails]);

  const handleCreateClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!classroomId) {
      toast.error("Select a classroom first");
      return;
    }
    if (!title.trim()) {
      toast.error("Enter a Focus Class title");
      return;
    }

    setCreating(true);
    try {
      const created = await focusApi.createClass({
        classroom_id: classroomId,
        title: title.trim(),
        description: description.trim() || undefined,
        duration_minutes: durationMinutes,
        require_camera: requireCamera,
        allow_tab_switch: !prohibitTabSwitch,
        start_immediately: startImmediately,
      });
      setCreateOpen(false);
      setTitle("");
      setDescription("");
      setSelectedClassId(created.id);
      toast.success(
        startImmediately
          ? `Focus Class "${created.title}" is now LIVE!`
          : `Lobby opened for "${created.title}" (Code: ${created.class_code})`,
        {
          description: startImmediately
            ? "Students can join immediately."
            : "Students can join the lobby now; click Start Class when ready.",
        }
      );
      await loadAll();
    } catch (err: any) {
      toast.error(err.message || "Failed to create Focus Class");
    } finally {
      setCreating(false);
    }
  };

  const handleStartClass = async (classId: string) => {
    setActionBusy(classId);
    try {
      await focusApi.startClass(classId);
      toast.success("Focus Class started for all joined students!");
      await loadAll();
      await loadSelectedDetails();
    } catch (err: any) {
      toast.error(err.message || "Failed to start Focus Class");
    } finally {
      setActionBusy(null);
    }
  };

  const handleEndClass = async (classId: string) => {
    setActionBusy(classId);
    try {
      await focusApi.endClass(classId);
      toast.info("Focus Class ended and student sessions saved.");
      await loadAll();
      await loadSelectedDetails();
    } catch (err: any) {
      toast.error(err.message || "Failed to end Focus Class");
    } finally {
      setActionBusy(null);
    }
  };

  const handleAcknowledgeAlert = async (alertId: string) => {
    try {
      await focusApi.acknowledgeAlert(alertId);
      setAlerts((prev) => prev.map((a) => (a.id === alertId ? { ...a, is_acknowledged: true } : a)));
      toast.success("Alert acknowledged");
    } catch (err: any) {
      toast.error(err.message || "Failed to acknowledge alert");
    }
  };

  const copyCode = (code: string) => {
    navigator.clipboard.writeText(code).catch(() => {});
    setCopiedCode(code);
    toast.success(`Focus Class code ${code} copied`);
    setTimeout(() => setCopiedCode(null), 2000);
  };

  const selectedClass = classes.find((c) => c.id === selectedClassId) || null;
  const visibleAlerts = showPendingAlertsOnly ? alerts.filter((a) => !a.is_acknowledged) : alerts;

  const getPresenceBadge = (status: string) => {
    switch (status) {
      case "focused":
        return (
          <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 gap-1 text-[11px]">
            <Eye className="w-3 h-3" /> Focused (Face & Eyes)
          </Badge>
        );
      case "moved_from_desk":
        return (
          <Badge className="bg-rose-100 text-rose-800 border-rose-200 gap-1 text-[11px]">
            <UserX className="w-3 h-3" /> Moved From Desk
          </Badge>
        );
      case "tab_switched":
        return (
          <Badge className="bg-rose-100 text-rose-800 border-rose-200 gap-1 text-[11px]">
            <AppWindow className="w-3 h-3" /> Tab Switched
          </Badge>
        );
      case "looking_away":
        return (
          <Badge className="bg-amber-100 text-amber-800 border-amber-200 gap-1 text-[11px]">
            <AlertTriangle className="w-3 h-3" /> Looking Away
          </Badge>
        );
      case "waiting":
        return (
          <Badge className="bg-sky-100 text-sky-800 border-sky-200 gap-1 text-[11px]">
            <Clock className="w-3 h-3" /> Joined Lobby
          </Badge>
        );
      case "paused":
        return (
          <Badge variant="secondary" className="gap-1 text-[11px]">
            <Pause className="w-3 h-3" /> Break
          </Badge>
        );
      default:
        return (
          <Badge variant="outline" className="text-[11px] capitalize">
            {status.replace(/_/g, " ")}
          </Badge>
        );
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-[#16A34A]" />
        <p className="text-sm text-slate-500 font-medium">Loading Focus Class Monitor...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Focus Class</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Start a Focus Class, let students join, monitor AI face/eye presence, and receive instant tab-switch & desk-absence alerts.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              loadAll();
              loadSelectedDetails();
            }}
            className="gap-1.5 text-xs"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </Button>
          <Button onClick={() => setCreateOpen(true)} className="gap-2 font-bold bg-[#16A34A] hover:bg-[#15803D] text-white">
            <Plus className="w-4 h-4" /> Start New Focus Class
          </Button>
        </div>
      </div>

      {/* Focus Class Selector Row */}
      {classes.length === 0 ? (
        <Card className="bg-white border-stone-200/80 shadow-sm text-center py-14">
          <CardContent className="flex flex-col items-center gap-3">
            <div className="p-3 rounded-2xl bg-[#F0FDF4] text-[#16A34A]">
              <Target className="w-8 h-8" />
            </div>
            <h3 className="text-lg font-bold text-slate-900">No Focus Classes Created Yet</h3>
            <p className="text-sm text-slate-500 max-w-md">
              Launch a Focus Class for your classroom so students can join in real time and you receive instant notifications if anyone switches tabs or moves away from their desk.
            </p>
            <Button onClick={() => setCreateOpen(true)} className="mt-2 gap-2 font-bold bg-[#16A34A] hover:bg-[#15803D] text-white">
              <Plus className="w-4 h-4" /> Start Your First Focus Class
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Class Sessions List */}
          <div className="lg:col-span-4 space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 px-1">
              Your Focus Classes ({classes.length})
            </h2>
            <div className="space-y-2.5 max-h-[640px] overflow-y-auto pr-1">
              {classes.map((fc) => {
                const isSelected = fc.id === selectedClassId;
                return (
                  <Card
                    key={fc.id}
                    onClick={() => setSelectedClassId(fc.id)}
                    className={`cursor-pointer transition-all bg-white ${
                      isSelected
                        ? "border-[#16A34A] ring-2 ring-[#16A34A]/20 shadow-sm"
                        : "border-stone-200/80 hover:border-stone-300"
                    }`}
                  >
                    <CardContent className="p-4 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="font-bold text-sm text-slate-900 truncate">{fc.title}</h3>
                          <p className="text-xs text-slate-500 truncate">{fc.classroom_title}</p>
                        </div>
                        <Badge
                          className={`text-[10px] shrink-0 ${
                            fc.status === "active"
                              ? "bg-emerald-100 text-emerald-800 border-emerald-200"
                              : fc.status === "waiting"
                              ? "bg-amber-100 text-amber-800 border-amber-200"
                              : "bg-stone-100 text-slate-600 border-stone-200"
                          }`}
                        >
                          {fc.status === "active" ? "LIVE" : fc.status === "waiting" ? "LOBBY" : "ENDED"}
                        </Badge>
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-stone-100">
                        <span className="font-mono font-bold text-slate-700">Code: {fc.class_code}</span>
                        <span className="flex items-center gap-3">
                          <span className="flex items-center gap-1">
                            <Users className="w-3 h-3" /> {fc.participant_count}
                          </span>
                          {fc.unacknowledged_alert_count > 0 && (
                            <span className="flex items-center gap-1 text-rose-600 font-bold">
                              <ShieldAlert className="w-3 h-3" /> {fc.unacknowledged_alert_count}
                            </span>
                          )}
                        </span>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>

          {/* Right Column: Live Selected Focus Class Monitor + Alerts */}
          <div className="lg:col-span-8 space-y-6">
            {selectedClass && (
              <>
                {/* Class Header Control Card */}
                <Card className="bg-white border-stone-200/80 shadow-sm">
                  <CardContent className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge
                          className={
                            selectedClass.status === "active"
                              ? "bg-emerald-100 text-emerald-800 border-emerald-200"
                              : selectedClass.status === "waiting"
                              ? "bg-amber-100 text-amber-800 border-amber-200"
                              : "bg-stone-100 text-slate-600"
                          }
                        >
                          <Radio className="w-3 h-3 mr-1" />
                          {selectedClass.status === "active"
                            ? "Live Class Active"
                            : selectedClass.status === "waiting"
                            ? "Waiting Lobby Open"
                            : "Ended"}
                        </Badge>

                        <button
                          type="button"
                          onClick={() => copyCode(selectedClass.class_code)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-stone-100 hover:bg-stone-200 text-xs font-mono font-bold text-slate-800"
                        >
                          PIN: {selectedClass.class_code}
                          {copiedCode === selectedClass.class_code ? (
                            <Check className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <Copy className="w-3 h-3 text-slate-500" />
                          )}
                        </button>
                      </div>
                      <h2 className="text-xl font-bold text-slate-900">{selectedClass.title}</h2>
                      <p className="text-xs text-slate-500">
                        {selectedClass.classroom_title} • {selectedClass.duration_minutes} mins •{" "}
                        {participants.length} Joined Student{participants.length === 1 ? "" : "s"}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      {selectedClass.status === "waiting" && (
                        <Button
                          onClick={() => handleStartClass(selectedClass.id)}
                          disabled={actionBusy === selectedClass.id}
                          className="gap-1.5 font-bold bg-[#16A34A] hover:bg-[#15803D] text-white"
                        >
                          {actionBusy === selectedClass.id ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Play className="w-4 h-4 fill-current" />
                          )}
                          Start Class Now ({participants.length})
                        </Button>
                      )}

                      {selectedClass.status !== "ended" && (
                        <Button
                          variant="destructive"
                          size="sm"
                          onClick={() => handleEndClass(selectedClass.id)}
                          disabled={actionBusy === selectedClass.id}
                          className="gap-1.5 font-bold"
                        >
                          <Square className="w-3.5 h-3.5" /> End Class
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>

                {/* Live Student Roster */}
                <Card className="bg-white border-stone-200/80 shadow-sm">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base font-bold flex items-center gap-2 text-slate-900">
                      <Users className="w-4 h-4 text-[#16A34A]" />
                      Joined Students & Live Vision Status ({participants.length})
                    </CardTitle>
                    <CardDescription className="text-xs text-slate-500">
                      Real-time face/eye focus status, browser tab-switch counts, and desk absences.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    {participants.length === 0 ? (
                      <div className="text-center py-8 border border-dashed border-stone-200 rounded-xl bg-stone-50/50">
                        <p className="text-sm font-medium text-slate-700">Waiting for students to join...</p>
                        <p className="text-xs text-slate-500 mt-1">
                          Students see this class in their Focus Class tab or can join with code{" "}
                          <span className="font-mono font-bold text-slate-900">{selectedClass.class_code}</span>.
                        </p>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {participants.map((p) => {
                          const hasAlertState =
                            p.presence_status === "moved_from_desk" ||
                            p.presence_status === "tab_switched" ||
                            p.presence_status === "looking_away";

                          return (
                            <div
                              key={p.id}
                              className={`p-3.5 rounded-xl border transition-all space-y-2.5 ${
                                hasAlertState
                                  ? "border-rose-300 bg-rose-50/40"
                                  : "border-stone-200 bg-stone-50/40"
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="font-bold text-sm text-slate-900 truncate">{p.student_name}</p>
                                  <p className="text-[11px] text-slate-500 truncate">{p.student_email}</p>
                                </div>
                                {getPresenceBadge(p.presence_status)}
                              </div>

                              <div className="grid grid-cols-4 gap-1.5 text-center text-[11px] pt-1 border-t border-stone-200/70">
                                <div>
                                  <span className="text-[10px] text-slate-400 block">Tabs</span>
                                  <span className={`font-bold font-mono ${p.tab_switch_count > 0 ? "text-rose-600" : "text-slate-700"}`}>
                                    {p.tab_switch_count}
                                  </span>
                                </div>
                                <div>
                                  <span className="text-[10px] text-slate-400 block">Desk Away</span>
                                  <span className={`font-bold font-mono ${p.away_from_desk_count > 0 ? "text-rose-600" : "text-slate-700"}`}>
                                    {p.away_from_desk_count}
                                  </span>
                                </div>
                                <div>
                                  <span className="text-[10px] text-slate-400 block">Score</span>
                                  <span className="font-bold font-mono text-[#16A34A]">{p.focus_score}%</span>
                                </div>
                                <div>
                                  <span className="text-[10px] text-slate-400 block">Focus</span>
                                  <span className="font-bold font-mono text-slate-700">
                                    {Math.floor(p.actual_focus_seconds / 60)}m
                                  </span>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </CardContent>
                </Card>

                {/* Live Alerts Feed */}
                <Card className="bg-white border-stone-200/80 shadow-sm">
                  <CardHeader className="pb-3 flex flex-row items-center justify-between gap-2">
                    <div>
                      <CardTitle className="text-base font-bold flex items-center gap-2 text-slate-900">
                        <ShieldAlert className="w-4 h-4 text-rose-600" />
                        Live Focus Class Alerts ({visibleAlerts.length})
                      </CardTitle>
                      <CardDescription className="text-xs text-slate-500">
                        Tab-switch events, away-from-desk detections, and gaze drift alerts.
                      </CardDescription>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setShowPendingAlertsOnly((p) => !p)}
                      className="text-xs h-8"
                    >
                      {showPendingAlertsOnly ? "Pending Only" : "Showing All"}
                    </Button>
                  </CardHeader>
                  <CardContent>
                    {visibleAlerts.length === 0 ? (
                      <div className="flex flex-col items-center justify-center py-8 text-center">
                        <CheckCircle2 className="w-8 h-8 text-emerald-500/70 mb-2" />
                        <p className="text-sm font-medium text-slate-700">No Pending Focus Alerts</p>
                        <p className="text-xs text-slate-500">
                          All students are staying on the Focus Class screen at their desks.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
                        {visibleAlerts.map((a) => (
                          <div
                            key={a.id}
                            className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                              a.is_acknowledged
                                ? "border-stone-200 bg-stone-50/60 opacity-65"
                                : a.alert_type === "moved_from_desk"
                                ? "border-rose-300 bg-rose-50"
                                : "border-amber-300 bg-amber-50/70"
                            }`}
                          >
                            <div className="flex items-start gap-3">
                              <div
                                className={`p-2 rounded-lg shrink-0 ${
                                  a.alert_type === "moved_from_desk"
                                    ? "bg-rose-100 text-rose-700"
                                    : "bg-amber-100 text-amber-700"
                                }`}
                              >
                                {a.alert_type === "moved_from_desk" ? (
                                  <UserX className="w-4 h-4" />
                                ) : (
                                  <AppWindow className="w-4 h-4" />
                                )}
                              </div>
                              <div>
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-bold text-xs text-slate-900">{a.student_name}</span>
                                  <Badge variant="outline" className="text-[10px] uppercase font-mono">
                                    {a.alert_type.replace(/_/g, " ")}
                                  </Badge>
                                  <span className="text-[10px] text-slate-400">
                                    {new Date(a.created_at).toLocaleTimeString()}
                                  </span>
                                </div>
                                <p className="text-xs text-slate-700 mt-0.5">{a.description}</p>
                              </div>
                            </div>

                            {!a.is_acknowledged && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleAcknowledgeAlert(a.id)}
                                className="text-xs h-7 shrink-0 bg-white"
                              >
                                <Check className="w-3 h-3 mr-1" /> Acknowledge
                              </Button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </>
            )}
          </div>
        </div>
      )}

      {/* Optional Solo Student Sessions Section */}
      {soloSessions.length > 0 && (
        <div className="space-y-3 pt-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Independent Solo Practice Sessions ({soloSessions.length})
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {soloSessions.map((fs) => (
              <Card key={fs.id} className="bg-white border-stone-200/80 shadow-sm">
                <CardContent className="p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sm text-slate-900 truncate">{fs.goal_title}</span>
                    <Badge variant="secondary" className="text-[10px] capitalize">
                      {fs.status}
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-500">
                    {fs.student_name || fs.student_id.slice(0, 8)} • {Math.floor(fs.actual_focus_seconds / 60)}m /{" "}
                    {fs.planned_duration_minutes}m
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* Create Focus Class Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold text-slate-900">Start New Focus Class</DialogTitle>
            <DialogDescription>
              Create a classroom Focus Class session with live tab-switch and AI desk/eye monitoring.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateClass} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Classroom</Label>
              <Select value={classroomId} onValueChange={setClassroomId}>
                <SelectTrigger>
                  <SelectValue placeholder="Choose classroom..." />
                </SelectTrigger>
                <SelectContent>
                  {classrooms.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.title || c.name} ({c.join_code || c.code})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="fc-title">Focus Class Title</Label>
              <Input
                id="fc-title"
                placeholder="e.g. Computer Networks Unit 3 Deep Study"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="fc-desc">Instructions (Optional)</Label>
              <Input
                id="fc-desc"
                placeholder="Stay on this portal and complete Unit 3 notes"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label>Duration (Minutes)</Label>
              <div className="grid grid-cols-4 gap-2">
                {[15, 25, 45, 60].map((m) => (
                  <Button
                    key={m}
                    type="button"
                    variant={durationMinutes === m ? "default" : "outline"}
                    onClick={() => setDurationMinutes(m)}
                    className={durationMinutes === m ? "bg-[#16A34A] hover:bg-[#15803D] text-white" : ""}
                  >
                    {m}m
                  </Button>
                ))}
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold text-slate-900">Require Camera & AI Vision</p>
                  <p className="text-[11px] text-slate-500">Alert teacher if student looks away or moves from desk</p>
                </div>
                <Switch checked={requireCamera} onCheckedChange={setRequireCamera} />
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-stone-200">
                <div>
                  <p className="text-xs font-bold text-slate-900">Block Tab Switching & Notify Teacher</p>
                  <p className="text-[11px] text-slate-500">Notify immediately if student opens another tab</p>
                </div>
                <Switch checked={prohibitTabSwitch} onCheckedChange={setProhibitTabSwitch} />
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-stone-200">
                <div>
                  <p className="text-xs font-bold text-slate-900">Start Immediately (Skip Waiting Lobby)</p>
                  <p className="text-[11px] text-slate-500">Off = students join lobby first, then you click Start</p>
                </div>
                <Switch checked={startImmediately} onCheckedChange={setStartImmediately} />
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={creating || !classroomId || !title.trim()}
                className="font-bold bg-[#16A34A] hover:bg-[#15803D] text-white"
              >
                {creating ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : null}
                {startImmediately ? "Start Focus Class Now" : "Open Focus Class Lobby"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};
