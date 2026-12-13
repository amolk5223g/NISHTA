import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { examsApi, ExamSession } from "@/api/exams";
import {
  FileText,
  KeyRound,
  Clock,
  ShieldCheck,
  Loader2,
  ArrowRight,
  Code2,
  Calendar,
  AlertCircle,
  Shuffle,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";

export const StudentExams: React.FC = () => {
  const [exams, setExams] = useState<ExamSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedExam, setSelectedExam] = useState<ExamSession | null>(null);
  const [pin, setPin] = useState("");
  const [joining, setJoining] = useState(false);
  const [directCode, setDirectCode] = useState("");
  const [joiningByCode, setJoiningByCode] = useState(false);

  // Categorized Examination Navigation (No generic 'All Exams')
  const [examCategory, setExamCategory] = useState<"lab" | "theory">("lab");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "scheduled" | "ended">("all");

  const navigate = useNavigate();

  const loadExams = async () => {
    try {
      const data = await examsApi.list();
      const valid = Array.isArray(data) ? data : [];
      setExams(valid);
      if (valid.length > 0) {
        const hasLab = valid.some((e) => e.exam_type === "lab" || e.policy_config?.exam_type === "lab");
        const hasTheory = valid.some((e) => !(e.exam_type === "lab" || e.policy_config?.exam_type === "lab"));
        if (!hasLab && hasTheory) {
          setExamCategory("theory");
        }
      }
    } catch {
      toast.error("Failed to load examinations");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadExams();
    const handleWsEvent = (ev: Event) => {
      const msg = (ev as CustomEvent).detail;
      if (!msg?.type) return;
      if (msg.type === "exam_deleted" && msg.exam_id) {
        setExams((prev) => prev.filter((item) => item.id !== msg.exam_id));
      } else if (
        msg.type === "exam_results_published" ||
        msg.type === "exam_state_changed" ||
        msg.type === "exam_time_granted"
      ) {
        loadExams();
      }
    };
    window.addEventListener("satark-student-ws", handleWsEvent);
    return () => window.removeEventListener("satark-student-ws", handleWsEvent);
  }, []);

  // Mutually Exclusive Examination Status Evaluator (authoritative backend status)
  const getExamStatus = (e: ExamSession): "active" | "scheduled" | "ended" => {
    if (e.status === "ended" || e.actual_end) return "ended";
    if (e.status === "active" || e.status === "paused") return "active";
    return "scheduled";
  };

  const isLabExam = (e: ExamSession) => e.exam_type === "lab" || e.policy_config?.exam_type === "lab";

  // Category Buckets
  const labExams = exams.filter(isLabExam);
  const theoryExams = exams.filter((e) => !isLabExam(e));

  // Current Category Active/Scheduled/Ended Counts
  const currentCategoryExams = examCategory === "lab" ? labExams : theoryExams;
  const activeCount = currentCategoryExams.filter((e) => getExamStatus(e) === "active").length;
  const scheduledCount = currentCategoryExams.filter((e) => getExamStatus(e) === "scheduled").length;
  const endedCount = currentCategoryExams.filter((e) => getExamStatus(e) === "ended").length;

  // Filtered view matching selected category and status
  const filteredExams = statusFilter === "all"
    ? currentCategoryExams
    : currentCategoryExams.filter((e) => getExamStatus(e) === statusFilter);

  const handleJoinExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedExam || !pin.trim()) return;
    setJoining(true);

    try {
      await examsApi.join(selectedExam.id, pin.trim().toUpperCase());
      toast.success("Exam PIN verified! Entering assessment environment...");
      const targetExam = selectedExam;
      setSelectedExam(null);
      const destination =
        targetExam.exam_type === "lab" || targetExam.policy_config?.exam_type === "lab"
          ? `/compiler?examId=${targetExam.id}`
          : `/exams/${targetExam.id}`;
      navigate(destination);
    } catch (err: any) {
      toast.error(err.message || "Invalid exam PIN. Please verify with your proctor.");
    } finally {
      setJoining(false);
    }
  };

  const handleJoinExamByCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!directCode.trim()) return;
    setJoiningByCode(true);
    try {
      const joinedExam = await examsApi.joinByCode(directCode.trim().toUpperCase());
      toast.success(`Access verified for "${joinedExam.title}"!`);
      setDirectCode("");
      const destination =
        joinedExam.exam_type === "lab" || joinedExam.policy_config?.exam_type === "lab"
          ? `/compiler?examId=${joinedExam.id}`
          : `/exams/${joinedExam.id}`;
      navigate(destination);
    } catch (err: any) {
      toast.error(err.message || "Invalid or disabled examination access code.");
    } finally {
      setJoiningByCode(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-[#D97706]" />
        <p className="text-xs text-stone-500 font-medium">Loading assigned examinations...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-8 antialiased font-sans">
      {/* Header Banner + Direct Access Code Entry */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
            Examinations Portal
          </h1>
          <p className="text-xs text-stone-500 mt-0.5">
            Access your scheduled Lab and Theory assessments. Enter your instructor&apos;s PIN to sit for active examinations.
          </p>
        </div>

        <form
          onSubmit={handleJoinExamByCode}
          className="flex items-center gap-2 bg-white p-2 rounded-2xl border border-stone-200/80 shadow-xs w-full lg:w-auto"
        >
          <KeyRound className="w-4 h-4 text-[#D97706] ml-2 shrink-0" />
          <Input
            placeholder="Enter Exam Access Code..."
            value={directCode}
            onChange={(e) => setDirectCode(e.target.value.toUpperCase())}
            className="h-9 border-0 bg-transparent font-mono uppercase text-xs tracking-wider focus-visible:ring-0 w-full sm:w-48"
            maxLength={12}
          />
          <Button
            type="submit"
            disabled={joiningByCode || !directCode.trim()}
            className="h-9 px-4 rounded-xl bg-[#D97706] hover:bg-[#B45309] text-white font-bold text-xs shrink-0"
          >
            {joiningByCode ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Enter Exam"}
          </Button>
        </form>
      </div>

      {/* Top-Level Category Selector: Lab Examinations vs Theory Examinations (Generic 'All Exams' Removed) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-stone-200/80 pb-4">
        {/* Category Toggle Tabs */}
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
            <span>💻 Lab Examinations</span>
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
                ? "bg-white text-[#D97706] shadow-xs border border-stone-200"
                : "text-stone-500 hover:text-slate-800"
            }`}
          >
            <span>📝 Theory Examinations</span>
            <Badge className="bg-amber-100 text-[#D97706] text-[10px] font-extrabold px-2 py-0 border-0">
              {theoryExams.length}
            </Badge>
          </button>
        </div>

        {/* Status Sub-Filters (Active, Scheduled, Ended, All) */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {[
            {
              key: "all" as const,
              label: examCategory === "lab" ? "All Lab Exams" : "All Theory Exams",
              count: currentCategoryExams.length,
              activeClasses: "bg-slate-900 text-white shadow-xs",
            },
            {
              key: "active" as const,
              label: examCategory === "lab" ? "Active Lab Exams" : "Active Theory Exams",
              count: activeCount,
              activeClasses: "bg-emerald-600 text-white shadow-xs",
            },
            {
              key: "scheduled" as const,
              label: examCategory === "lab" ? "Scheduled Lab Exams" : "Scheduled Theory Exams",
              count: scheduledCount,
              activeClasses: "bg-amber-600 text-white shadow-xs",
            },
            {
              key: "ended" as const,
              label: examCategory === "lab" ? "Ended Lab Exams" : "Ended Theory Exams",
              count: endedCount,
              activeClasses: "bg-slate-700 text-white shadow-xs",
            },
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
              <span
                className={`text-[10px] px-1.5 py-0.2 rounded-full font-extrabold ${
                  statusFilter === tab.key ? "bg-white/20 text-white" : "bg-stone-100 text-stone-600"
                }`}
              >
                {tab.count}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Active Status Section Title */}
      <div className="flex items-center justify-between pt-1">
        <div className="flex items-center gap-2">
          <span className={`w-2.5 h-2.5 rounded-full ${
            statusFilter === "active" ? "bg-emerald-500 animate-pulse" :
            statusFilter === "scheduled" ? "bg-amber-500" :
            statusFilter === "ended" ? "bg-slate-400" :
            "bg-[#D97706]"
          }`} />
          <h2 className="text-sm font-bold text-slate-800 tracking-tight">
            {statusFilter === "all" && (examCategory === "lab" ? "All Lab Examinations" : "All Theory Examinations")}
            {statusFilter === "active" && (examCategory === "lab" ? "Active Lab Exams (Ready to Join)" : "Active Theory Exams (Ready to Join)")}
            {statusFilter === "scheduled" && (examCategory === "lab" ? "Scheduled Lab Exams (Upcoming)" : "Scheduled Theory Exams (Upcoming)")}
            {statusFilter === "ended" && (examCategory === "lab" ? "Ended Lab Exams (Concluded)" : "Ended Theory Exams (Concluded)")}
          </h2>
          <Badge variant="outline" className="text-[10px] font-bold text-stone-600 bg-stone-50">
            {filteredExams.length} {filteredExams.length === 1 ? "Session" : "Sessions"}
          </Badge>
        </div>
      </div>

      {/* Examinations Cards Grid */}
      {filteredExams.length === 0 ? (
        <div className="rounded-3xl bg-white border border-stone-200/80 p-12 text-center text-stone-400">
          <FileText className="w-10 h-10 mx-auto mb-2 opacity-30 text-stone-400" />
          <h3 className="text-sm font-bold text-slate-800">
            No {statusFilter.charAt(0).toUpperCase() + statusFilter.slice(1)}{" "}
            {examCategory === "lab" ? "Lab" : "Theory"} Examinations
          </h3>
          <p className="text-xs text-stone-400 mt-1 max-w-sm mx-auto">
            When instructors publish or activate {examCategory === "lab" ? "programming" : "theory"} assessments with
            status '{statusFilter}', they will appear here.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredExams.map((ex) => {
            const computedStatus = getExamStatus(ex);
            const isLab = isLabExam(ex);

            return (
              <div
                key={ex.id}
                className={`rounded-2xl bg-white border transition-all flex flex-col justify-between p-5 shadow-xs ${
                  computedStatus === "active"
                    ? "border-emerald-300 ring-1 ring-emerald-300/40 hover:shadow-md"
                    : computedStatus === "scheduled"
                    ? "border-amber-200 hover:border-amber-300"
                    : "border-stone-200/80 hover:border-stone-300"
                }`}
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
                            : "bg-stone-100 text-stone-500 border-stone-200"
                        }`}
                      >
                        {computedStatus === "active" && (
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                        )}
                        {computedStatus}
                      </Badge>

                      {isLab ? (
                        <Badge className="bg-purple-100 text-purple-700 border border-purple-200 text-[10px] font-bold">
                          💻 Lab Exam
                        </Badge>
                      ) : (
                        <Badge className="bg-blue-100 text-blue-700 border border-blue-200 text-[10px] font-bold">
                          📝 Theory
                        </Badge>
                      )}

                      {Boolean(ex.policy_config?.random_question_assignment) && (
                        <Badge className="bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] font-bold flex items-center gap-1">
                          <Shuffle className="w-2.5 h-2.5" />
                          Individual Questions
                        </Badge>
                      )}
                    </div>

                    <span className="text-xs text-stone-500 flex items-center gap-1 font-medium">
                      <Clock className="w-3.5 h-3.5 text-[#D97706]" /> {ex.duration_minutes}m
                    </span>
                  </div>

                  <h3 className="text-base font-bold text-slate-900 mt-3 truncate">{ex.title}</h3>
                  {ex.description && (
                    <p className="text-xs text-stone-500 line-clamp-2 mt-1">{ex.description}</p>
                  )}
                </div>

                <div className="space-y-3 pt-4">
                  <div className="p-2.5 rounded-xl bg-stone-50 border border-stone-200 text-xs text-stone-700 flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span className="text-[11px]">Proctored assessment: active tab supervision enabled.</span>
                  </div>

                  {ex.is_results_published ? (
                    <Button
                      onClick={() => navigate(`/exams/${ex.id}`)}
                      className="w-full font-bold text-xs gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl h-9 shadow-xs"
                    >
                      <FileText className="w-3.5 h-3.5" /> View Results & Grade
                    </Button>
                  ) : computedStatus === "ended" ? (
                    <Button
                      onClick={() => navigate(`/exams/${ex.id}`)}
                      variant="outline"
                      className="w-full font-bold text-xs gap-1.5 text-stone-600 hover:text-slate-900 border-stone-200 rounded-xl h-9"
                    >
                      View Submission (Results Pending)
                    </Button>
                  ) : computedStatus === "active" ? (
                    ex.has_joined ? (
                      <Button
                        onClick={() =>
                          navigate(isLab ? `/compiler?examId=${ex.id}` : `/exams/${ex.id}`)
                        }
                        className="w-full font-bold text-xs gap-1.5 rounded-xl h-9 shadow-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                      >
                        <ArrowRight className="w-3.5 h-3.5" /> Resume Exam Workspace
                      </Button>
                    ) : (
                      <Button
                        onClick={() => {
                          setSelectedExam(ex);
                          setPin("");
                        }}
                        className="w-full font-bold text-xs gap-1.5 rounded-xl h-9 shadow-xs bg-[#D97706] hover:bg-[#B45309] text-white"
                      >
                        <KeyRound className="w-3.5 h-3.5" /> Enter Exam PIN & Start
                      </Button>
                    )
                  ) : (
                    <Button
                      disabled
                      variant="outline"
                      className="w-full text-xs font-semibold text-stone-400 border-stone-200 rounded-xl h-9"
                    >
                      Scheduled for {new Date(ex.scheduled_start).toLocaleDateString()}
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Enter Exam PIN Dialog */}
      <Dialog
        open={!!selectedExam}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedExam(null);
            setPin("");
          }
        }}
      >
        <DialogContent className="sm:max-w-md rounded-3xl bg-white p-6 antialiased">
          <DialogHeader className="text-center pb-2">
            <div className="mx-auto w-12 h-12 rounded-2xl bg-[#FFF2E5] text-[#D97706] flex items-center justify-center mb-2">
              <KeyRound className="w-6 h-6" />
            </div>
            <DialogTitle className="text-lg font-bold text-slate-900">
              Enter Examination Security PIN
            </DialogTitle>
            <DialogDescription className="text-xs text-stone-500 mt-1">
              Please enter the 4 to 8-character verification PIN provided by your proctor for{" "}
              <span className="font-bold text-slate-800">"{selectedExam?.title}"</span>.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleJoinExam} className="space-y-4 pt-2">
            <div>
              <Label htmlFor="examPin" className="text-xs font-semibold text-slate-700">
                Examination PIN *
              </Label>
              <Input
                id="examPin"
                type="text"
                placeholder="e.g. 78B2"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                className="text-center text-lg font-mono font-bold tracking-widest rounded-xl h-11 uppercase"
                maxLength={10}
                required
                autoFocus
              />
            </div>

            <Button
              type="submit"
              disabled={joining || !pin.trim()}
              className="w-full bg-[#D97706] hover:bg-[#B45309] text-white font-bold text-xs rounded-xl h-10 shadow-xs flex items-center justify-center gap-1.5"
            >
              {joining ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4" />}
              <span>Verify PIN & Begin Exam</span>
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};
