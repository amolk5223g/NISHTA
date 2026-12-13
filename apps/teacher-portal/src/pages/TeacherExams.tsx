import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { examsApi, ExamSession } from "@/api/exams";
import { classroomsApi, Classroom } from "@/api/classrooms";
import {
  FileCheck,
  Plus,
  Play,
  Pause,
  RotateCcw,
  Square,
  Clock,
  ShieldCheck,
  Loader2,
  AlertCircle,
  Copy,
  Check,
  Eye,
  Terminal,
  Shuffle,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { toast } from "sonner";

export const TeacherExams: React.FC = () => {
  const [exams, setExams] = useState<ExamSession[]>([]);
  const [classrooms, setClassrooms] = useState<Classroom[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [examToDelete, setExamToDelete] = useState<ExamSession | null>(null);
  const [deletingExam, setDeletingExam] = useState(false);

  const [examCategory, setExamCategory] = useState<"lab" | "theory">("theory");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "scheduled" | "ended">("all");

  // Form state
  const [examType, setExamType] = useState<"normal" | "lab">("normal");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [selectedClassroom, setSelectedClassroom] = useState("");
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [examPin, setExamPin] = useState("");
  const [disallowBlur, setDisallowBlur] = useState(true);
  const [disallowMultiDisplay, setDisallowMultiDisplay] = useState(true);
  const [randomQuestionAssignment, setRandomQuestionAssignment] = useState(false);
  const [questionsPerStudent, setQuestionsPerStudent] = useState<number>(1);

  const navigate = useNavigate();

  const loadData = async () => {
    try {
      const [exmData, clsData] = await Promise.all([examsApi.list(), classroomsApi.list()]);
      const validExams = Array.isArray(exmData) ? exmData : [];
      const validClasses = Array.isArray(clsData) ? clsData : [];
      setExams(validExams);
      setClassrooms(validClasses);
      if (validClasses.length > 0) {
        setSelectedClassroom((prev) => prev || validClasses[0].id);
      }
      // Auto-select tab showing exams if theory is empty and lab has exams
      if (validExams.length > 0 && validExams.every((e) => e.exam_type === "lab" || e.policy_config?.exam_type === "lab")) {
        setExamCategory("lab");
      }
    } catch {
      toast.error("Failed to load examinations");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    const handleWs = (ev: Event) => {
      const msg = (ev as CustomEvent).detail;
      if (!msg?.type) return;
      if (msg.type === "exam_deleted" && msg.exam_id) {
        setExams((prev) => prev.filter((item) => item.id !== msg.exam_id));
      } else if (msg.type === "exam_state_changed" || msg.type === "exam_results_published" || msg.type === "student_submission") {
        loadData();
      }
    };
    window.addEventListener("satark-teacher-ws", handleWs);
    return () => window.removeEventListener("satark-teacher-ws", handleWs);
  }, []);

  const handleCopy = (code: string, e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard.writeText(code);
    setCopiedCode(code);
    toast.success(`PIN ${code} copied to clipboard`);
    setTimeout(() => setCopiedCode(null), 2000);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !selectedClassroom) {
      toast.error("Please provide an exam title and select a classroom cohort");
      return;
    }
    setCreating(true);

    try {
      const created = await examsApi.create({
        classroom_id: selectedClassroom,
        title: title.trim(),
        description: description.trim() || undefined,
        duration_minutes: Number(durationMinutes),
        exam_code: examPin.trim() || undefined,
        exam_type: examType,
        policy_config: {
          exam_type: examType,
          disallow_window_blur: disallowBlur,
          disallow_multi_display: disallowMultiDisplay,
          random_question_assignment: randomQuestionAssignment,
          questions_per_student: randomQuestionAssignment ? Number(questionsPerStudent || 1) : 1,
        },
      });

      toast.success(`${examType === "lab" ? "Lab Exam" : "Exam"} created! Entry PIN: ${created.exam_code}`);
      setDialogOpen(false);
      setExamCategory(examType === "lab" ? "lab" : "theory");
      setStatusFilter("all");
      setTitle("");
      setDescription("");
      setExamPin("");
      setExamType("normal");
      setRandomQuestionAssignment(false);
      setQuestionsPerStudent(1);
      loadData();
    } catch (err: any) {
      toast.error(err.message || "Failed to create examination");
    } finally {
      setCreating(false);
    }
  };

  const handleStart = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await examsApi.start(id);
      toast.success("Exam started! Candidates can now sit for the assessment.");
      loadData();
    } catch (err: any) {
      toast.error(err.message || "Failed to start exam");
    }
  };

  const handlePause = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await examsApi.pause(id);
      toast.info("Exam paused.");
      loadData();
    } catch (err: any) {
      toast.error(err.message || "Failed to pause exam");
    }
  };

  const handleResume = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await examsApi.resume(id);
      toast.success("Exam resumed.");
      loadData();
    } catch (err: any) {
      toast.error(err.message || "Failed to resume exam");
    }
  };

  const handleEnd = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!window.confirm("Stop this examination now? All connected students will be disconnected and active sessions closed.")) return;
    try {
      await examsApi.end(id);
      toast.success("Examination stopped and finalized.");
      loadData();
    } catch (err: any) {
      toast.error(err.message || "Failed to stop exam");
    }
  };

  const handleConfirmDeleteExam = async () => {
    if (!examToDelete) return;
    setDeletingExam(true);
    try {
      const res = await examsApi.delete(examToDelete.id);
      setExams((prev) => prev.filter((item) => item.id !== examToDelete.id));
      toast.success(res.message || "Examination removed.");
      setExamToDelete(null);
    } catch (err: any) {
      toast.error(err.message || "Failed to delete examination");
    } finally {
      setDeletingExam(false);
    }
  };

  const getExamStatus = (e: ExamSession): "active" | "scheduled" | "ended" => {
    if (e.status === "ended" || e.actual_end) return "ended";
    if (e.status === "active" || e.status === "paused") return "active";
    return "scheduled";
  };

  const isLabExam = (e: ExamSession) => e.exam_type === "lab" || e.policy_config?.exam_type === "lab";

  const labExams = exams.filter(isLabExam);
  const theoryExams = exams.filter((e) => !isLabExam(e));

  const currentCategoryExams = examCategory === "lab" ? labExams : theoryExams;
  const activeCount = currentCategoryExams.filter((e) => getExamStatus(e) === "active").length;
  const scheduledCount = currentCategoryExams.filter((e) => getExamStatus(e) === "scheduled").length;
  const endedCount = currentCategoryExams.filter((e) => getExamStatus(e) === "ended").length;

  const filteredExams =
    statusFilter === "all"
      ? currentCategoryExams
      : currentCategoryExams.filter((e) => getExamStatus(e) === statusFilter);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-[#16A34A]" />
        <p className="text-xs text-stone-500 font-medium">Loading examination schedules...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">Examinations</h1>
          <p className="text-xs text-stone-500 mt-0.5">
            Create assessment sessions, supervise candidate live streams, and enforce integrity policies.
          </p>
        </div>

        <Dialog
          open={dialogOpen}
          onOpenChange={(open) => {
            setDialogOpen(open);
            if (open) loadData();
          }}
        >
          <DialogTrigger asChild>
            <Button className="bg-[#16A34A] hover:bg-[#15803D] text-white font-bold text-xs rounded-xl h-9 px-4 shadow-xs flex items-center gap-1.5">
              <Plus className="w-4 h-4" /> Create Examination
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-lg rounded-3xl bg-white max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="text-lg font-bold text-slate-900">Configure Examination</DialogTitle>
              <DialogDescription className="text-xs text-stone-500">
                Choose assessment format, target classroom cohort, duration, PIN, and proctoring policies.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleCreate} className="space-y-4 pt-2">
              <div>
                <Label className="block text-xs font-semibold text-slate-700 mb-1.5">Examination Format *</Label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setExamType("normal")}
                    className={`p-2.5 rounded-xl border text-left flex flex-col gap-0.5 transition-all ${
                      examType === "normal"
                        ? "border-[#16A34A] bg-emerald-50/70 ring-1 ring-[#16A34A]"
                        : "border-stone-200 bg-stone-50 hover:bg-stone-100/60"
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-bold text-xs text-slate-800">
                      <FileCheck className="w-3.5 h-3.5 text-[#16A34A]" />
                      <span>Theory Assessment</span>
                    </div>
                    <span className="text-[10px] text-stone-500">MCQs, multi-select, and short answers</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setExamType("lab")}
                    className={`p-2.5 rounded-xl border text-left flex flex-col gap-0.5 transition-all ${
                      examType === "lab"
                        ? "border-purple-600 bg-purple-50/70 ring-1 ring-purple-600"
                        : "border-stone-200 bg-stone-50 hover:bg-stone-100/60"
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-bold text-xs text-purple-800">
                      <Terminal className="w-3.5 h-3.5 text-purple-600" />
                      <span>Lab Exam (Code)</span>
                    </div>
                    <span className="text-[10px] text-stone-500">Coding in compiler with test cases</span>
                  </button>
                </div>
              </div>

              <div>
                <Label htmlFor="classroom" className="block text-xs font-semibold text-slate-700 mb-1">
                  Target Classroom Cohort *
                </Label>
                {classrooms.length === 0 ? (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <AlertCircle className="w-4 h-4 shrink-0 text-amber-600" />
                      <span>No classroom cohorts found. Please create a class first.</span>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setDialogOpen(false);
                        navigate("/classrooms");
                      }}
                      className="text-xs h-7 px-2 border-amber-300 rounded-lg"
                    >
                      Create
                    </Button>
                  </div>
                ) : (
                  <select
                    id="classroom"
                    value={selectedClassroom}
                    onChange={(e) => setSelectedClassroom(e.target.value)}
                    required
                    className="w-full h-9 rounded-xl border border-stone-200 bg-stone-50 px-3 text-xs text-slate-800 outline-none focus:ring-1 focus:ring-[#16A34A]"
                  >
                    <option value="" disabled>
                      Select enrolled classroom
                    </option>
                    {classrooms.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title} ({c.join_code})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div>
                <Label htmlFor="examTitle" className="text-xs font-semibold text-slate-700">
                  Exam Title *
                </Label>
                <Input
                  id="examTitle"
                  placeholder="e.g. Midterm Algorithms Assessment"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                  className="rounded-xl h-9 text-xs mt-1"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="duration" className="text-xs font-semibold text-slate-700">
                    Duration (Minutes)
                  </Label>
                  <Input
                    id="duration"
                    type="number"
                    min={5}
                    max={360}
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value))}
                    required
                    className="rounded-xl h-9 text-xs mt-1"
                  />
                </div>
                <div>
                  <Label htmlFor="pin" className="text-xs font-semibold text-slate-700">
                    Custom PIN (Optional)
                  </Label>
                  <Input
                    id="pin"
                    placeholder="Auto-generated if empty"
                    value={examPin}
                    onChange={(e) => setExamPin(e.target.value)}
                    className="rounded-xl h-9 text-xs mt-1 font-mono uppercase"
                  />
                </div>
              </div>

              <div>
                <Label htmlFor="examDesc" className="text-xs font-semibold text-slate-700">
                  Instructions / Notes
                </Label>
                <Textarea
                  id="examDesc"
                  placeholder="Closed-book guidelines, permitted references..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="rounded-xl text-xs mt-1"
                  rows={2}
                />
              </div>

              <div className="p-3.5 rounded-2xl bg-[#F0FDF4] border border-emerald-200/80 space-y-2">
                <span className="text-xs font-bold text-slate-800 block">Proctoring & Assignment Rules</span>
                <label className="flex items-center gap-2 text-xs text-stone-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={disallowBlur}
                    onChange={(e) => setDisallowBlur(e.target.checked)}
                    className="rounded text-[#16A34A]"
                  />
                  <span>Trigger Alert on Window Switch / Focus Loss</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-stone-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={disallowMultiDisplay}
                    onChange={(e) => setDisallowMultiDisplay(e.target.checked)}
                    className="rounded text-[#16A34A]"
                  />
                  <span>Flag Multi-Monitor / Secondary Display Connections</span>
                </label>

                <div className="pt-2 border-t border-emerald-200/60 space-y-2.5">
                  <label className="flex items-start gap-2 text-xs text-stone-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={randomQuestionAssignment}
                      onChange={(e) => setRandomQuestionAssignment(e.target.checked)}
                      className="rounded text-[#16A34A] mt-0.5"
                    />
                    <div>
                      <span className="font-semibold text-slate-800 flex items-center gap-1.5">
                        <Shuffle className="w-3.5 h-3.5 text-[#16A34A]" />
                        Automatic Random Question Assignment
                      </span>
                      <p className="text-[11px] text-stone-500 mt-0.5 leading-snug">
                        Distribute a random subset of questions per candidate upon joining.
                      </p>
                    </div>
                  </label>

                  {randomQuestionAssignment && (
                    <div className="ml-5 p-2.5 rounded-xl bg-white/90 border border-emerald-300 flex items-center justify-between gap-3">
                      <Label htmlFor="qPerStudent" className="text-xs font-bold text-slate-900">
                        {examType === "lab" ? "Programming Problems / Student" : "Questions / Student"}
                      </Label>
                      <select
                        id="qPerStudent"
                        value={questionsPerStudent}
                        onChange={(e) => setQuestionsPerStudent(Number(e.target.value))}
                        className="h-8 rounded-lg border border-emerald-300 bg-emerald-50/50 px-2.5 text-xs font-bold text-slate-800 outline-none"
                      >
                        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((num) => (
                          <option key={num} value={num}>
                            {num}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              </div>

              <Button
                type="submit"
                disabled={creating}
                className="w-full bg-[#16A34A] hover:bg-[#15803D] text-white font-bold text-xs rounded-xl h-9"
              >
                {creating ? "Scheduling Exam..." : "Create & Launch Assessment"}
              </Button>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {/* Category & Status Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-stone-200/80 pb-4">
        <div className="flex items-center gap-2 p-1.5 rounded-2xl bg-stone-100 border border-stone-200/80 max-w-fit">
          <button
            type="button"
            onClick={() => {
              setExamCategory("lab");
              setStatusFilter("all");
            }}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
              examCategory === "lab"
                ? "bg-white text-purple-700 shadow-xs border border-stone-200"
                : "text-stone-500 hover:text-slate-800"
            }`}
          >
            <span>Lab Examinations</span>
            <Badge className="bg-purple-100 text-purple-700 text-[10px] font-extrabold px-2 py-0 border-0">
              {labExams.length}
            </Badge>
          </button>

          <button
            type="button"
            onClick={() => {
              setExamCategory("theory");
              setStatusFilter("all");
            }}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
              examCategory === "theory"
                ? "bg-white text-[#16A34A] shadow-xs border border-stone-200"
                : "text-stone-500 hover:text-slate-800"
            }`}
          >
            <span>Theory Examinations</span>
            <Badge className="bg-emerald-100 text-[#16A34A] text-[10px] font-extrabold px-2 py-0 border-0">
              {theoryExams.length}
            </Badge>
          </button>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {[
            { key: "all" as const, label: "All", count: currentCategoryExams.length, activeClasses: "bg-slate-900 text-white shadow-xs" },
            { key: "active" as const, label: "Active", count: activeCount, activeClasses: "bg-emerald-600 text-white shadow-xs" },
            { key: "scheduled" as const, label: "Scheduled", count: scheduledCount, activeClasses: "bg-amber-600 text-white shadow-xs" },
            { key: "ended" as const, label: "Ended", count: endedCount, activeClasses: "bg-slate-700 text-white shadow-xs" },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatusFilter(tab.key)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                statusFilter === tab.key
                  ? tab.activeClasses
                  : "bg-white border border-stone-200 text-stone-500 hover:text-slate-800 hover:bg-stone-50"
              }`}
            >
              <span>{tab.label}</span>
              <span className={`text-[10px] px-1.5 rounded-full font-extrabold ${statusFilter === tab.key ? "bg-white/20 text-white" : "bg-stone-100 text-stone-600"}`}>
                {tab.count}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Examinations Cards Grid */}
      {filteredExams.length === 0 ? (
        <div className="rounded-3xl bg-white border border-stone-200/80 p-12 text-center text-stone-400">
          <FileCheck className="w-10 h-10 mx-auto mb-2 opacity-30 text-stone-400" />
          <h3 className="text-sm font-bold text-slate-800">No Examinations Found</h3>
          <p className="text-xs text-stone-400 mt-1 max-w-sm mx-auto">
            Create an examination to distribute security PINs and conduct live proctoring.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredExams.map((ex) => {
            const computedStatus = getExamStatus(ex);
            return (
              <div
                key={ex.id}
                onClick={() => navigate(`/exams/${ex.id}`)}
                className="rounded-2xl bg-white border border-stone-200/80 hover:border-emerald-300 hover:shadow-md cursor-pointer transition-all flex flex-col justify-between p-5 shadow-xs"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <Badge
                        variant="outline"
                        className={`capitalize font-bold text-[10px] flex items-center gap-1 ${
                          computedStatus === "active"
                            ? "bg-emerald-50 text-emerald-700 border-emerald-300"
                            : computedStatus === "scheduled"
                            ? "bg-amber-50 text-amber-800 border-amber-300"
                            : "bg-stone-100 text-stone-600 border-stone-200"
                        }`}
                      >
                        {computedStatus === "active" && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />}
                        {ex.status}
                      </Badge>

                      {isLabExam(ex) ? (
                        <Badge className="bg-purple-100 text-purple-700 hover:bg-purple-100 border border-purple-200 text-[10px] font-bold">
                          Lab Exam
                        </Badge>
                      ) : (
                        <Badge className="bg-blue-100 text-blue-700 hover:bg-blue-100 border border-blue-200 text-[10px] font-bold">
                          Theory
                        </Badge>
                      )}

                      {Boolean(ex.policy_config?.random_question_assignment) && (
                        <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100 border border-emerald-300 text-[10px] font-bold flex items-center gap-1">
                          <Shuffle className="w-2.5 h-2.5" />
                          Random {ex.policy_config?.questions_per_student || 1}
                        </Badge>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={(e) => handleCopy(ex.exam_code, e)}
                        className="flex items-center gap-1 font-mono text-xs font-bold text-[#16A34A] bg-[#F0FDF4] px-2.5 py-0.5 rounded-lg hover:bg-emerald-100 transition-colors"
                        title="Click to copy exam PIN"
                      >
                        <span>PIN: {ex.exam_code}</span>
                        {copiedCode === ex.exam_code ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3 opacity-60" />}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setExamToDelete(ex);
                        }}
                        className="p-1.5 rounded-lg text-stone-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                        title="Delete examination"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <h3 className="text-base font-bold text-slate-900 mt-3 truncate">{ex.title}</h3>
                  {ex.description && <p className="text-xs text-stone-500 line-clamp-2 mt-1">{ex.description}</p>}

                  <div className="flex items-center gap-3 text-xs text-stone-500 border-y border-stone-100 py-2.5 my-3">
                    <span className="flex items-center gap-1 font-medium">
                      <Clock className="w-3.5 h-3.5 text-[#16A34A]" /> {ex.duration_minutes}m duration
                    </span>
                    <span className="flex items-center gap-1 font-medium">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" /> AI Monitored
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  {(ex.status === "draft" || ex.status === "scheduled") && (
                    <Button
                      size="sm"
                      onClick={(e) => handleStart(ex.id, e)}
                      className="w-full font-bold gap-1 text-xs bg-[#16A34A] hover:bg-[#15803D] text-white rounded-xl h-8"
                    >
                      <Play className="w-3 h-3" /> Start Exam
                    </Button>
                  )}

                  {ex.status === "active" && (
                    <>
                      <Button
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(`/exams/${ex.id}/live`);
                        }}
                        className="flex-1 font-bold gap-1 text-xs bg-[#16A34A] hover:bg-[#15803D] text-white rounded-xl h-8"
                      >
                        <Eye className="w-3 h-3" /> Live Grid
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={(e) => handlePause(ex.id, e)}
                        className="font-medium gap-1 text-xs rounded-xl h-8 border-stone-200"
                      >
                        <Pause className="w-3 h-3" /> Pause
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={(e) => handleEnd(ex.id, e)}
                        className="font-semibold gap-1 text-xs rounded-xl h-8 bg-rose-600 hover:bg-rose-700"
                      >
                        <Square className="w-3 h-3" /> Stop Exam
                      </Button>
                    </>
                  )}

                  {ex.status === "paused" && (
                    <>
                      <Button
                        size="sm"
                        onClick={(e) => handleResume(ex.id, e)}
                        className="flex-1 font-bold gap-1 text-xs bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl h-8"
                      >
                        <RotateCcw className="w-3 h-3" /> Resume
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={(e) => handleEnd(ex.id, e)}
                        className="font-semibold gap-1 text-xs rounded-xl h-8 bg-rose-600 hover:bg-rose-700"
                      >
                        <Square className="w-3 h-3" /> Stop Exam
                      </Button>
                    </>
                  )}

                  {ex.status === "ended" && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={(e) => {
                        e.stopPropagation();
                        navigate(`/exams/${ex.id}`);
                      }}
                      className="w-full text-xs font-semibold rounded-xl h-8 border-stone-200 bg-stone-50"
                    >
                      View Audit Dossier & Results
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Delete Exam Confirmation Modal */}
      <Dialog open={!!examToDelete} onOpenChange={(open) => !open && setExamToDelete(null)}>
        <DialogContent className="sm:max-w-md rounded-3xl bg-white">
          <DialogHeader>
            <DialogTitle className="text-base font-extrabold text-rose-700">Delete Examination?</DialogTitle>
            <DialogDescription className="text-xs text-stone-500">
              Remove &quot;{examToDelete?.title}&quot; from active examinations? If candidates already have submissions or results, the exam is safely archived to preserve academic records; otherwise it is permanently deleted.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 pt-2">
            <Button variant="outline" onClick={() => setExamToDelete(null)} disabled={deletingExam} className="rounded-xl text-xs">
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleConfirmDeleteExam}
              disabled={deletingExam}
              className="rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700"
            >
              {deletingExam ? "Removing..." : "Confirm Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
export default TeacherExams;
