import React, { useState, useEffect } from "react";
import { Link, useLocation, useNavigate, Outlet } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { useRealtimeSocket } from "@/hooks/useRealtimeSocket";
import { resolveApiAssetUrl } from "@satark/shared-api";
import { notificationsApi } from "@/api/notifications";
import {
  LayoutDashboard,
  Users,
  FileCheck,
  Database,
  Clock,
  Monitor,
  ShieldAlert,
  Bell,
  LogOut,
  Menu,
  X,
  Search,
  Shield,
  Radio,
  UserCircle2,
  BookMarked,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export const TeacherLayout: React.FC = () => {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [unreadNotifications, setUnreadNotifications] = useState<number>(0);

  const loadUnreadCount = async () => {
    try {
      const data = await notificationsApi.list(false);
      setUnreadNotifications(Array.isArray(data) ? data.length : 0);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadUnreadCount();
  }, []);

  const { isConnected } = useRealtimeSocket({
    channel: "teacher",
    onMessage: (msg) => {
      window.dispatchEvent(new CustomEvent("satark-teacher-ws", { detail: msg }));

      if (msg.type === "new_notification") {
        setUnreadNotifications((prev) => prev + 1);
        const notif = msg.notification;
        if (notif?.notification_type === "student_terminated") {
          toast.error(notif.title, {
            description: notif.message,
            duration: 8000,
            action: {
              label: "View",
              onClick: () => navigate("/notifications"),
            },
          });
        } else if (notif?.notification_type === "focus_moved_from_desk") {
          toast.error(notif.title, {
            description: notif.message,
            duration: 9000,
            action: {
              label: "Focus Class",
              onClick: () => navigate("/focus"),
            },
          });
        } else if (notif?.notification_type === "focus_tab_switch" || notif?.notification_type === "focus_looking_away") {
          toast.warning(notif.title, {
            description: notif.message,
            duration: 7000,
            action: {
              label: "Focus Class",
              onClick: () => navigate("/focus"),
            },
          });
        } else if (notif?.notification_type === "tab_switch") {
          toast.warning(notif.title, {
            description: notif.message,
            duration: 6000,
            action: {
              label: "Notifications",
              onClick: () => navigate("/notifications"),
            },
          });
        } else if (notif) {
          toast.info(notif.title, {
            description: notif.message,
          });
        }
      } else if (msg.type === "focus_student_joined") {
        toast.info(`Joined Focus Class: ${msg.student_name}`, {
          description: `${msg.class_title || "Focus Class"} (${msg.status})`,
        });
      } else if (msg.type === "student_locked") {
        setUnreadNotifications((prev) => prev + 1);
        toast.error(`Student Blocked: ${msg.student_name}`, {
          description: `Exam session terminated due to excessive tab switching (${msg.tab_switch_number}/3).`,
          duration: 9000,
        });
      } else if (msg.type === "student_unlock_requested") {
        setUnreadNotifications((prev) => prev + 1);
        toast.warning(`Re-Admission Requested: ${msg.student_name}`, {
          description: `${msg.exam_title}: ${msg.reason}`,
          duration: 9000,
          action: {
            label: "Open Exam",
            onClick: () => navigate(`/exams/${msg.exam_id}`),
          },
        });
      } else if (msg.type === "tab_switch_alert" && !msg.is_locked) {
        toast.warning(`Tab Switch: ${msg.student_name}`, {
          description: `Student left exam window (Warning ${msg.tab_switch_number}/3).`,
          duration: 5000,
        });
      } else if (msg.type === "integrity_alert") {
        toast.error(`Exam Alert: ${msg.alert?.alert_type || "Integrity"}`, {
          description: msg.alert?.description,
          action: {
            label: "Review",
            onClick: () => navigate("/alerts"),
          },
        });
      } else if (msg.type === "device_status_update") {
        toast.info(`Device ${msg.device?.hardware_uuid?.substring(0, 8)}: ${msg.device?.status}`);
      }
    },
  });

  const navItems = [
    { label: "Dashboard", path: "/dashboard", icon: LayoutDashboard },
    { label: "Course / Classrooms", path: "/classrooms", icon: Users },
    { label: "Study Materials", path: "/notes", icon: BookMarked },
    { label: "Examinations", path: "/exams", icon: FileCheck },
    { label: "Question Bank", path: "/question-bank", icon: Database },
    { label: "Focus Class", path: "/focus", icon: Clock },
    { label: "Device Grid", path: "/devices", icon: Monitor },
    { label: "Integrity Alerts", path: "/alerts", icon: ShieldAlert },
    { label: "Notifications", path: "/notifications", icon: Bell },
    { label: "My Profile", path: "/profile", icon: UserCircle2 },
  ];

  const handleLogout = () => {
    logout();
    navigate("/login");
    toast.info("Logged out successfully");
  };

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return "Good morning";
    if (hour < 17) return "Good afternoon";
    return "Good evening";
  };

  const firstName = user?.full_name ? user.full_name.split(" ")[0] : "Professor";
  const userInitials = user?.full_name
    ? user.full_name
        .split(" ")
        .map((n) => n[0])
        .slice(0, 2)
        .join("")
        .toUpperCase()
    : "PR";

  return (
    <div className="min-h-screen bg-[#F6F5F2] flex flex-col md:flex-row text-slate-800 antialiased font-sans">
      {/* Mobile Top Bar */}
      <div className="md:hidden flex items-center justify-between px-4 py-3 border-b border-stone-200/80 bg-white sticky top-0 z-50">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-[#F0FDF4] text-[#16A34A] flex items-center justify-center font-black">
            <Shield className="w-4 h-4 text-[#16A34A]" />
          </div>
          <span className="font-bold text-slate-900 tracking-tight text-sm">SATARK</span>
        </div>
        <button
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          className="p-2 rounded-xl border border-stone-200 hover:bg-stone-100 text-slate-700 transition-colors"
          aria-label="Toggle Navigation"
        >
          {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {/* Left Vertical Sidebar */}
      <aside
        className={`fixed md:sticky top-0 left-0 z-40 w-64 h-screen bg-[#FAF9F5] border-r border-stone-200/80 flex flex-col justify-between transition-all duration-200 ${
          mobileMenuOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"
        }`}
      >
        <div className="flex flex-col h-full overflow-y-auto px-4 py-6 justify-between">
          <div>
            <div className="flex items-center gap-3 px-2 mb-8">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#22C55E] to-[#16A34A] text-white flex items-center justify-center shadow-sm shadow-green-500/20 shrink-0">
                <Shield className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h1 className="font-bold text-slate-900 text-lg tracking-tight leading-tight">SATARK</h1>
                <p className="text-[11px] text-stone-500 font-medium">Instructor Suite</p>
              </div>
            </div>

            <nav className="space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive =
                  location.pathname === item.path ||
                  (item.path !== "/dashboard" && location.pathname.startsWith(item.path));
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all duration-150 ${
                      isActive
                        ? "bg-[#F0FDF4] text-[#16A34A] shadow-xs"
                        : "text-slate-600 hover:text-slate-900 hover:bg-stone-200/50"
                    }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${isActive ? "text-[#16A34A]" : "text-slate-500"}`} />
                    <span className="truncate flex-1">{item.label}</span>
                    {item.path === "/notifications" && unreadNotifications > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-extrabold">
                        {unreadNotifications > 99 ? "99+" : unreadNotifications}
                      </span>
                    )}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="mt-6 pt-4">
            <div className="rounded-2xl bg-[#F0FDF4] border border-[#DCFCE7] p-4 text-center space-y-2.5">
              <div className="w-10 h-10 rounded-full bg-white mx-auto flex items-center justify-center text-[#16A34A] shadow-xs">
                <Radio className="w-5 h-5 text-[#16A34A] animate-pulse" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-slate-900">SATARK Proctoring</h4>
                <p className="text-[11px] text-stone-600 mt-0.5 leading-tight">
                  {isConnected ? "Live telemetry synced across devices" : "Connecting to exam socket..."}
                </p>
              </div>
              <Button
                size="sm"
                onClick={() => navigate("/exams")}
                className="w-full bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold rounded-xl h-8 shadow-xs"
              >
                Monitor Live
              </Button>
            </div>

            <div className="mt-3 flex items-center justify-between px-2 pt-2 border-t border-stone-200/60">
              <div className="flex items-center gap-2 min-w-0">
                {resolveApiAssetUrl(user?.teacher_profile?.avatar_url) ? (
                  <img
                    src={resolveApiAssetUrl(user?.teacher_profile?.avatar_url)}
                    alt={user?.full_name || "Faculty"}
                    className="w-7 h-7 rounded-full object-cover shrink-0 border border-emerald-200"
                  />
                ) : (
                  <div className="w-7 h-7 rounded-full bg-[#F0FDF4] text-[#16A34A] font-bold text-xs flex items-center justify-center shrink-0">
                    {userInitials}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-800 truncate">{user?.full_name || "Faculty"}</p>
                  {user?.teacher_profile?.faculty_id && (
                    <p className="text-[10px] font-mono text-stone-500 truncate">{user.teacher_profile.faculty_id}</p>
                  )}
                </div>
              </div>
              <button
                onClick={handleLogout}
                className="p-1.5 text-stone-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                title="Sign Out"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Container Area */}
      <div className="flex-1 flex flex-col min-w-0 p-3 sm:p-5 lg:p-7">
        <div className="flex-1 bg-white rounded-3xl border border-stone-200/80 shadow-[0_4px_24px_rgba(0,0,0,0.03)] flex flex-col min-w-0 overflow-hidden">
          <header className="px-6 lg:px-8 py-5 border-b border-stone-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                {getGreeting()}, {firstName}
              </h1>
              <p className="text-xs text-stone-500 mt-0.5">
                Glad to see you again • SATARK AI Proctoring Platform
              </p>
            </div>

            <div className="flex items-center gap-3 self-end sm:self-auto">
              <div className="relative w-48 sm:w-60">
                <input
                  type="text"
                  placeholder="Search exams..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && searchQuery.trim()) {
                      navigate("/exams");
                    }
                  }}
                  className="w-full pl-4 pr-9 py-2 text-xs bg-[#F4F4F2] border-0 rounded-full text-slate-800 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-[#16A34A]/40 transition-all"
                />
                <Search className="w-3.5 h-3.5 text-stone-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
              </div>

              <Link
                to="/notifications"
                className="w-9 h-9 rounded-full bg-[#F4F4F2] hover:bg-emerald-50 text-slate-600 flex items-center justify-center transition-colors relative"
                title="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadNotifications > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-extrabold flex items-center justify-center shadow-xs">
                    {unreadNotifications > 99 ? "99+" : unreadNotifications}
                  </span>
                )}
              </Link>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="flex items-center gap-2 pl-2 pr-3 py-1.5 rounded-full hover:bg-stone-100 transition-colors outline-none cursor-pointer">
                    <span className="text-xs font-semibold text-slate-800 hidden sm:inline max-w-[120px] truncate">
                      {user?.full_name || "Faculty"}
                    </span>
                    {resolveApiAssetUrl(user?.teacher_profile?.avatar_url) ? (
                      <img
                        src={resolveApiAssetUrl(user?.teacher_profile?.avatar_url)}
                        alt={user?.full_name || "Faculty"}
                        className="w-8 h-8 rounded-full object-cover shadow-xs border border-emerald-200"
                      />
                    ) : (
                      <div className="w-8 h-8 rounded-full bg-[#16A34A] text-white font-bold text-xs flex items-center justify-center shadow-xs">
                        {userInitials}
                      </div>
                    )}
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52 p-1.5 rounded-2xl shadow-lg border-stone-200">
                  <DropdownMenuLabel className="text-xs font-bold px-2 py-1.5">
                    <div>{user?.full_name}</div>
                    <div className="text-[11px] font-normal text-stone-500 truncate">{user?.email}</div>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => navigate("/profile")} className="text-xs rounded-xl cursor-pointer">
                    <UserCircle2 className="w-3.5 h-3.5 mr-2 text-[#16A34A]" /> My Profile
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => navigate("/dashboard")} className="text-xs rounded-xl cursor-pointer">
                    <LayoutDashboard className="w-3.5 h-3.5 mr-2 text-[#16A34A]" /> Dashboard
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => navigate("/exams")} className="text-xs rounded-xl cursor-pointer">
                    <FileCheck className="w-3.5 h-3.5 mr-2 text-[#16A34A]" /> Examinations
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => navigate("/question-bank")} className="text-xs rounded-xl cursor-pointer">
                    <Database className="w-3.5 h-3.5 mr-2 text-[#16A34A]" /> Question Bank
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={handleLogout} className="text-xs rounded-xl text-rose-600 focus:text-rose-600 cursor-pointer">
                    <LogOut className="w-3.5 h-3.5 mr-2" /> Sign Out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </header>

          <main className="flex-1 overflow-y-auto p-6 lg:p-8">
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  );
};
