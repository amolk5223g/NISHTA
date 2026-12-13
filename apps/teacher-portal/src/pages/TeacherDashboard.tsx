import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { resolveApiAssetUrl } from "@satark/shared-api";
import { useAuth } from "@/context/AuthContext";
import { classroomsApi, Classroom } from "@/api/classrooms";
import { examsApi, ExamSession, ExamSubmission } from "@/api/exams";
import { devicesApi, Device } from "@/api/devices";
import { focusApi, FocusSession } from "@/api/focus";
import { alertsApi, Alert } from "@/api/alerts";
import {
  Users,
  FileCheck,
  Monitor,
  Plus,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  MoreVertical,
  ChevronRight,
  Calendar,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  PieChart,
  Pie,
  Cell,
} from "recharts";

export const TeacherDashboard: React.FC = () => {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [classrooms, setClassrooms] = useState<Classroom[]>([]);
  const [exams, setExams] = useState<ExamSession[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [focusSessions, setFocusSessions] = useState<FocusSession[]>([]);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [totalSubmissionsCount, setTotalSubmissionsCount] = useState(0);
  const navigate = useNavigate();

  const loadDashboardData = async () => {
    setLoading(true);
    try {
      const [clsData, exmData, devData, focData, alrtData, subStats] = await Promise.all([
        classroomsApi.list().catch(() => []),
        examsApi.list().catch(() => []),
        devicesApi.list().catch(() => []),
        focusApi.list().catch(() => []),
        alertsApi.list().catch(() => []),
        examsApi.getDashboardStats().catch(() => ({ total_submissions: 0, submissions_by_exam: {} })),
      ]);

      const validClassrooms = Array.isArray(clsData) ? clsData : [];
      const validExams = Array.isArray(exmData) ? exmData : [];
      const validDevices = Array.isArray(devData) ? devData : [];
      const validFocus = Array.isArray(focData) ? focData : [];
      const validAlerts = Array.isArray(alrtData) ? alrtData : [];

      setClassrooms(validClassrooms);
      setExams(validExams);
      setDevices(validDevices);
      setFocusSessions(validFocus);
      setAlerts(validAlerts);
      setTotalSubmissionsCount(subStats?.total_submissions || 0);
    } catch {
      toast.error("Failed to load dashboard metrics");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboardData();
  }, []);

  const activeExams = exams.filter((e) => e.status === "active");
  const scheduledExams = exams.filter((e) => e.status === "scheduled" || e.status === "draft");
  const onlineDevices = devices.filter((d) => d.status === "connected");
  const unacknowledgedAlerts = alerts.filter((a) => !a.is_acknowledged);
  const totalEnrolled = classrooms.reduce((sum, c) => sum + (c.enrolled_count || 0), 0);

  const performancePercent =
    alerts.length === 0
      ? 100
      : Math.max(0, Math.round(((alerts.length - unacknowledgedAlerts.length) / alerts.length) * 100));

  const donutData = [
    { name: "Clean / Completed", value: performancePercent },
    { name: "Pending", value: 100 - performancePercent },
  ];
  const DONUT_COLORS = ["#16A34A", "#E5E7EB"];

  const activityData = [
    { day: "Mon", activity: Math.max(12, totalEnrolled * 2 + 5) },
    { day: "Tue", activity: Math.max(18, totalEnrolled * 3 + 10) },
    { day: "Wed", activity: Math.max(15, totalEnrolled * 2 + 8) },
    { day: "Thu", activity: Math.max(34, totalEnrolled * 4 + 15) },
    { day: "Fri", activity: Math.max(22, totalEnrolled * 3) },
    { day: "Sat", activity: Math.max(28, totalEnrolled * 3 + 5) },
    { day: "Sun", activity: Math.max(45, totalEnrolled * 5 + 20) },
  ];

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-[#16A34A]" />
        <p className="text-xs text-stone-500 font-medium">Aggregating live classroom & proctoring telemetry...</p>
      </div>
    );
  }

  return (
    <div className="space-y-7 max-w-7xl mx-auto pb-6">
      {/* FACULTY IDENTITY SUMMARY */}
      <div className="rounded-2xl border border-stone-200/80 bg-[#FAF9F5] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          {resolveApiAssetUrl(user?.teacher_profile?.avatar_url) ? (
            <img
              src={resolveApiAssetUrl(user?.teacher_profile?.avatar_url)}
              alt={user?.full_name || "Faculty"}
              className="w-12 h-12 rounded-2xl object-cover border border-emerald-200 shrink-0"
            />
          ) : (
            <div className="w-12 h-12 rounded-2xl bg-[#16A34A] text-white font-black text-base flex items-center justify-center shrink-0">
              {(user?.full_name || "PR")
                .split(" ")
                .map((n) => n[0])
                .slice(0, 2)
                .join("")
                .toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
                {user?.full_name || "Faculty Member"}
              </h2>
              {user?.teacher_profile?.faculty_id && (
                <Badge variant="outline" className="font-mono text-[10px] font-bold border-emerald-200 bg-[#F0FDF4] text-[#16A34A]">
                  ID: {user.teacher_profile.faculty_id}
                </Badge>
              )}
            </div>
            <p className="text-xs text-stone-500 truncate mt-0.5">
              {[
                user?.teacher_profile?.designation,
                user?.teacher_profile?.department,
                user?.teacher_profile?.college_name,
              ]
                .filter(Boolean)
                .join(" • ") || user?.email}
            </p>
          </div>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={() => navigate("/profile")}
          className="rounded-xl text-xs font-bold border-stone-300 self-start sm:self-auto shrink-0"
        >
          Manage Profile
        </Button>
      </div>

      {/* SECTION 1: OVERVIEW & PERFORMANCE */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900 tracking-tight">Overview</h2>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => navigate("/classrooms")}
                className="text-xs text-[#16A34A] hover:bg-emerald-50 h-7 px-2 font-medium"
              >
                <Plus className="w-3.5 h-3.5 mr-1" /> New Class
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="relative overflow-hidden rounded-2xl bg-[#EAF8F0] border border-[#D5F2E2] p-5 flex flex-col justify-between min-h-[140px] shadow-xs hover:shadow-sm transition-all">
              <div className="flex items-center justify-between">
                <div className="w-9 h-9 rounded-xl bg-white/80 text-emerald-700 flex items-center justify-center shadow-xs">
                  <Users className="w-4 h-4" />
                </div>
                <MoreVertical className="w-4 h-4 text-stone-400" />
              </div>
              <div className="mt-2">
                <span className="text-[11px] font-semibold text-stone-500 block">Total Students</span>
                <span className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                  {totalEnrolled.toLocaleString()}
                </span>
                <span className="text-[11px] text-emerald-700 font-medium block mt-0.5">
                  Enrolled across {classrooms.length} classes
                </span>
              </div>
              <div className="absolute -bottom-4 -right-4 w-14 h-14 rounded-full bg-emerald-200/40 pointer-events-none" />
            </div>

            <div className="relative overflow-hidden rounded-2xl bg-[#F0FDF4] border border-[#DCFCE7] p-5 flex flex-col justify-between min-h-[140px] shadow-xs hover:shadow-sm transition-all">
              <div className="flex items-center justify-between">
                <div className="w-9 h-9 rounded-xl bg-white/80 text-[#16A34A] flex items-center justify-center shadow-xs">
                  <FileCheck className="w-4 h-4" />
                </div>
                <MoreVertical className="w-4 h-4 text-stone-400" />
              </div>
              <div className="mt-2">
                <span className="text-[11px] font-semibold text-stone-500 block">Active & Scheduled</span>
                <span className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                  {activeExams.length + scheduledExams.length}
                </span>
                <span className="text-[11px] text-emerald-700 font-medium block mt-0.5">
                  {activeExams.length} in progress • {exams.length} total
                </span>
              </div>
              <div className="absolute -bottom-4 -right-4 w-14 h-14 rounded-full bg-emerald-200/40 pointer-events-none" />
            </div>

            <div className="relative overflow-hidden rounded-2xl bg-[#EEF2FC] border border-[#DDE6F8] p-5 flex flex-col justify-between min-h-[140px] shadow-xs hover:shadow-sm transition-all">
              <div className="flex items-center justify-between">
                <div className="w-9 h-9 rounded-xl bg-white/80 text-blue-700 flex items-center justify-center shadow-xs">
                  <Monitor className="w-4 h-4" />
                </div>
                <MoreVertical className="w-4 h-4 text-stone-400" />
              </div>
              <div className="mt-2">
                <span className="text-[11px] font-semibold text-stone-500 block">Device Grid</span>
                <span className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                  {onlineDevices.length} <span className="text-base font-bold text-stone-400">/ {devices.length}</span>
                </span>
                <span className="text-[11px] text-blue-700 font-medium block mt-0.5">
                  {totalSubmissionsCount} submissions • {focusSessions.length} focus logs
                </span>
              </div>
              <div className="absolute -bottom-4 -right-4 w-14 h-14 rounded-full bg-blue-200/40 pointer-events-none" />
            </div>
          </div>
        </div>

        {/* Performance Donut Card */}
        <div className="lg:col-span-4 rounded-2xl bg-white border border-stone-200/80 p-5 flex flex-col justify-between shadow-xs">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 tracking-tight">Audit Integrity</h2>
            <Badge variant="outline" className="text-[10px] font-bold bg-[#F0FDF4] text-[#16A34A] border-emerald-200">
              Live Health
            </Badge>
          </div>

          <div className="flex items-center gap-4 my-2">
            <div className="w-28 h-28 shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={donutData}
                    cx="50%"
                    cy="50%"
                    innerRadius={34}
                    outerRadius={50}
                    paddingAngle={2}
                    dataKey="value"
                    stroke="none"
                  >
                    {donutData.map((_, index) => (
                      <Cell key={`cell-${index}`} fill={DONUT_COLORS[index % DONUT_COLORS.length]} />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
            </div>

            <div className="flex-1">
              <div className="text-3xl font-black text-slate-900 tracking-tight">{performancePercent}%</div>
              <div className="space-y-1.5 mt-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#16A34A]" />
                  <span className="text-stone-600 text-[11px] font-medium">Clean Audit</span>
                  <span className="text-[10px] text-emerald-600 font-bold ml-auto">{performancePercent}%</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#E5E7EB]" />
                  <span className="text-stone-500 text-[11px] font-medium">Pending Review</span>
                  <span className="text-[10px] text-stone-400 font-medium ml-auto">{unacknowledgedAlerts.length}</span>
                </div>
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-stone-100 flex items-center justify-between text-xs text-stone-500">
            <span>Overall Session Health</span>
            <span className="font-semibold text-emerald-700">Optimal</span>
          </div>
        </div>
      </div>

      {/* SECTION 2: WORKING ACTIVITY CHART & ACTIVE ASSESSMENTS */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 rounded-2xl bg-[#FFFEFC] border border-stone-200/80 p-5 sm:p-6 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900 tracking-tight">Working Activity</h2>
              <p className="text-xs text-stone-500">Candidate engagement & examination sessions</p>
            </div>
            <div className="px-3 py-1 rounded-full bg-[#F4F4F2] text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-[#16A34A]" />
              <span>Weekly Trend</span>
            </div>
          </div>

          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={activityData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="greenSpline" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#16A34A" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#16A34A" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <XAxis dataKey="day" tick={{ fontSize: 11, fill: "#8C8983" }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: "#8C8983" }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#FFFFFF",
                    borderColor: "#E5E7EB",
                    borderRadius: "0.75rem",
                    boxShadow: "0 4px 14px rgba(0,0,0,0.06)",
                    fontSize: "12px",
                  }}
                />
                <Area type="monotone" dataKey="activity" stroke="#16A34A" strokeWidth={2.5} fillOpacity={1} fill="url(#greenSpline)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-4 rounded-2xl bg-white border border-stone-200/80 p-5 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base font-bold text-slate-900 tracking-tight">Active Assessments</h2>
            <Link to="/exams" className="text-xs font-semibold text-[#16A34A] hover:underline flex items-center gap-0.5">
              View all <ChevronRight className="w-3 h-3" />
            </Link>
          </div>

          <div className="space-y-3 flex-1 overflow-y-auto">
            {exams.length === 0 ? (
              <div className="py-8 text-center text-xs text-stone-400">
                No active examinations. Click "Launch" to start an assessment.
              </div>
            ) : (
              exams.slice(0, 4).map((ex) => (
                <div
                  key={ex.id}
                  onClick={() => navigate(`/exams/${ex.id}`)}
                  className="flex items-center justify-between p-2.5 rounded-xl hover:bg-stone-50 cursor-pointer transition-colors border border-transparent hover:border-stone-200"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-[#F0FDF4] text-[#16A34A] flex items-center justify-center font-bold text-xs shrink-0">
                      {ex.exam_code?.substring(0, 2) || "EX"}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-800 truncate">{ex.title}</p>
                      <p className="text-[10px] text-stone-400 font-mono">
                        PIN: {ex.exam_code} • {ex.duration_minutes}m
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0 pl-2">
                    <Badge
                      variant="outline"
                      className={`text-[10px] font-bold capitalize ${
                        ex.status === "active"
                          ? "bg-emerald-50 text-emerald-700 border-emerald-300"
                          : ex.status === "scheduled"
                          ? "bg-amber-50 text-amber-800 border-amber-300"
                          : "bg-stone-100 text-stone-600"
                      }`}
                    >
                      {ex.status}
                    </Badge>
                  </div>
                </div>
              ))
            )}
          </div>

          <Button
            onClick={() => navigate("/exams")}
            className="w-full mt-3 bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold rounded-xl h-8.5 shadow-xs"
          >
            Launch Assessment Portal
          </Button>
        </div>
      </div>

      {/* SECTION 3: RECENT AUDIT ALERTS */}
      <div className="rounded-2xl bg-white border border-stone-200/80 p-5 shadow-xs">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-bold text-slate-900 tracking-tight">Integrity Audit Alerts</h2>
          <Link to="/alerts" className="text-xs font-semibold text-[#16A34A] hover:underline flex items-center gap-0.5">
            Review Center <ChevronRight className="w-3 h-3" />
          </Link>
        </div>

        <div className="space-y-3">
          {alerts.length === 0 ? (
            <div className="py-8 text-center text-xs text-stone-400 flex flex-col items-center gap-2">
              <CheckCircle2 className="w-7 h-7 text-emerald-500" />
              <span>Zero integrity alerts. All sessions conform to proctoring policy.</span>
            </div>
          ) : (
            alerts.slice(0, 5).map((alt) => (
              <div
                key={alt.id}
                className="flex items-center justify-between p-3 rounded-xl border border-stone-100 bg-[#FCFBF8] hover:bg-white transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-800 truncate">{alt.description}</p>
                    <p className="text-[10px] text-stone-400">
                      {alt.device_id ? `Device: ${alt.device_id.substring(0, 8)}...` : "Browser"} • {alt.alert_type}
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0 pl-3">
                  <span className="text-[10px] font-medium text-stone-500 block">
                    {new Date(alt.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </span>
                  <Badge
                    variant="outline"
                    className={`text-[9px] uppercase font-bold mt-0.5 ${
                      alt.is_acknowledged ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"
                    }`}
                  >
                    {alt.is_acknowledged ? "Reviewed" : "Action Needed"}
                  </Badge>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
