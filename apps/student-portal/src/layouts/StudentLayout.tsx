import React, { useState } from "react";
import { Link, useLocation, useNavigate, Outlet } from "react-router-dom";
import { resolveApiAssetUrl } from "@satark/shared-api";
import { useAuth } from "@/context/AuthContext";
import { useRealtimeSocket } from "@/hooks/useRealtimeSocket";
import {
  Home,
  BookOpen,
  FileText,
  Target,
  History,
  Bell,
  LogOut,
  Menu,
  X,
  Search,
  GraduationCap,
  Terminal,
  BookMarked,
  UserCircle2
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export const StudentLayout: React.FC = () => {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const { isConnected } = useRealtimeSocket({
    channel: "student",
    onMessage: (msg) => {
      window.dispatchEvent(new CustomEvent("satark-student-ws", { detail: msg }));

      if (msg.type === "focus_nudge") {
        toast.info("Study Nudge", {
          description: msg.message || "Stay focused on your exam preparation!",
        });
      } else if (msg.type === "focus_class_started") {
        toast.success(`Focus Class Started: ${msg.title || "Live Class"}`, {
          description: "Your teacher started the Focus Class. Stay focused on this tab!",
          action: {
            label: "Open",
            onClick: () => navigate("/focus"),
          },
        });
      } else if (msg.type === "focus_class_created") {
        toast.info(`Focus Class Lobby Open: ${msg.title || "Live Class"}`, {
          description: `Join code: ${msg.class_code || "Open Focus Class"}`,
          action: {
            label: "Join",
            onClick: () => navigate("/focus"),
          },
        });
      } else if (msg.type === "focus_class_ended") {
        toast.info(`Focus Class Ended: ${msg.title || "Session Complete"}`);
      } else if (msg.type === "teacher_announcement" || msg.type === "exam_announcement") {
        toast.warning("Exam Announcement", {
          description: msg.announcement || msg.message,
        });
      } else if (msg.type === "session_state_change" || msg.type === "exam_state_changed") {
        if (msg.status === "ended" || msg.status === "concluded") {
          toast.warning("Examination Closed", {
            description: msg.message || "The teacher has ended this examination. Your examination session has been closed.",
          });
        } else {
          toast.info(`Assessment State Updated: ${msg.status}`);
        }
      } else if (msg.type === "exam_results_published") {
        toast.success(`Results Published: ${msg.exam_title || "Examination"}`, {
          description: "Your scores and PDF scorecard are now available.",
          action: {
            label: "View",
            onClick: () => navigate(msg.exam_id ? `/exams/${msg.exam_id}` : "/exams"),
          },
        });
      } else if (msg.type === "exam_deleted") {
        toast.info("Examination Removed", {
          description: msg.message || "An examination was deleted by your instructor.",
        });
      } else if (msg.type === "exam_unlocked") {
        toast.success("Exam Unlocked", {
          description: msg.message || "Your proctor granted re-admission.",
        });
      }
    },
  });

  const navItems = [
    { label: "Dashboard", path: "/dashboard", icon: Home },
    { label: "Compiler", path: "/compiler", icon: Terminal },
    { label: "Class Notes", path: "/notes", icon: BookMarked },
    { label: "My Classes", path: "/classrooms", icon: BookOpen },
    { label: "Examinations", path: "/exams", icon: FileText },
    { label: "Focus Class", path: "/focus", icon: Target },
    { label: "Exam History", path: "/history", icon: History },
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

  const firstName = user?.full_name ? user.full_name.split(" ")[0] : "Student";
  const userInitials = user?.full_name
    ? user.full_name
        .split(" ")
        .map((n) => n[0])
        .slice(0, 2)
        .join("")
        .toUpperCase()
    : "ST";

  return (
    <div className="min-h-screen bg-[#F6F5F2] flex flex-col md:flex-row text-slate-800 antialiased font-sans">
      {/* Mobile Top Bar */}
      <div className="md:hidden flex items-center justify-between px-4 py-3 border-b border-stone-200/80 bg-white sticky top-0 z-50">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-[#FFF2E5] text-[#D97706] flex items-center justify-center font-black">
            <GraduationCap className="w-4 h-4 text-[#D97706]" />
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
            {/* Logo Brand Header */}
            <div className="flex items-center gap-3 px-2 mb-8">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#F59E0B] to-[#D97706] text-white flex items-center justify-center shadow-sm shadow-amber-500/20 shrink-0">
                <GraduationCap className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h1 className="font-bold text-slate-900 text-lg tracking-tight leading-tight">SATARK</h1>
                <p className="text-[11px] text-stone-500 font-medium">Candidate Suite</p>
              </div>
            </div>

            {/* Navigation Links */}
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
                        ? "bg-[#FFF2E5] text-[#D97706] shadow-xs"
                        : "text-slate-600 hover:text-slate-900 hover:bg-stone-200/50"
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          {/* Bottom User Status Card */}
          <div className="pt-4 border-t border-stone-200/80 space-y-3">
            <div className="flex items-center justify-between px-1">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold text-stone-500">
                <span className={`w-2 h-2 rounded-full ${isConnected ? "bg-emerald-500 animate-pulse" : "bg-amber-500"}`} />
                {isConnected ? "Realtime Live" : "Local Sync"}
              </span>
              <Badge variant="outline" className="text-[10px] font-bold bg-[#FFF2E5] text-[#D97706] border-amber-200">
                STUDENT
              </Badge>
            </div>
            <div className="px-1">
              <p className="text-xs font-bold text-slate-900 truncate">{user?.full_name || "Student"}</p>
              <p className="text-[11px] text-stone-500 truncate">{user?.student_profile?.usn || user?.email}</p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={handleLogout}
              className="w-full rounded-xl text-xs font-semibold text-slate-600 hover:text-rose-600 hover:border-rose-200 border-stone-200"
            >
              <LogOut className="w-3.5 h-3.5 mr-1.5" /> Sign Out
            </Button>
          </div>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top White Utility Bar */}
        <header className="hidden md:flex items-center justify-between px-8 py-4 bg-white border-b border-stone-200/80 sticky top-0 z-30">
          <div>
            <p className="text-xs font-semibold text-stone-400">
              {getGreeting()}, <span className="text-slate-700 font-bold">{firstName}</span>
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="relative w-48 sm:w-60">
              <input
                type="text"
                placeholder="Search courses, exams..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && searchQuery.trim()) {
                    navigate(`/notes?search=${encodeURIComponent(searchQuery.trim())}`);
                  }
                }}
                className="w-full pl-4 pr-9 py-2 text-xs bg-[#F4F4F2] border-0 rounded-full text-slate-800 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-[#D97706]/40 transition-all"
              />
              <Search className="w-3.5 h-3.5 text-stone-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
            </div>

            <Link
              to="/notifications"
              className="w-9 h-9 rounded-full bg-[#F4F4F2] hover:bg-amber-50 text-slate-600 flex items-center justify-center transition-colors relative"
              title="Notifications"
            >
              <Bell className="w-4 h-4" />
              <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-[#D97706]" />
            </Link>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex items-center gap-2 pl-2 pr-3 py-1.5 rounded-full hover:bg-stone-100 transition-colors outline-none cursor-pointer">
                  <span className="text-xs font-semibold text-slate-800 hidden sm:inline max-w-[120px] truncate">
                    {user?.full_name || "Student"}
                  </span>
                  {resolveApiAssetUrl(user?.student_profile?.avatar_url) ? (
                    <img
                      src={resolveApiAssetUrl(user?.student_profile?.avatar_url)}
                      alt={user?.full_name || "Student"}
                      className="w-8 h-8 rounded-full object-cover shadow-xs border border-amber-200"
                    />
                  ) : (
                    <div className="w-8 h-8 rounded-full bg-[#E58A1F] text-white font-bold text-xs flex items-center justify-center shadow-xs">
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
                  <UserCircle2 className="w-3.5 h-3.5 mr-2 text-[#D97706]" /> My Profile
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => navigate("/dashboard")} className="text-xs rounded-xl cursor-pointer">
                  <Home className="w-3.5 h-3.5 mr-2 text-[#D97706]" /> Dashboard
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => navigate("/compiler")} className="text-xs rounded-xl cursor-pointer">
                  <Terminal className="w-3.5 h-3.5 mr-2 text-[#D97706]" /> Compiler
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => navigate("/notes")} className="text-xs rounded-xl cursor-pointer">
                  <BookMarked className="w-3.5 h-3.5 mr-2 text-[#D97706]" /> Class Notes
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => navigate("/exams")} className="text-xs rounded-xl cursor-pointer">
                  <FileText className="w-3.5 h-3.5 mr-2 text-[#D97706]" /> Examinations
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={handleLogout} className="text-xs rounded-xl text-rose-600 focus:text-rose-600 cursor-pointer">
                  <LogOut className="w-3.5 h-3.5 mr-2" /> Sign Out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-4 md:p-8 min-w-0">
          <Outlet />
        </main>
      </div>
    </div>
  );
};
