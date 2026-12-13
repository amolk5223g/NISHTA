import React, { Suspense, lazy } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider, Toaster, Sonner } from "@satark/shared-ui";
import { AuthProvider, ProtectedRoute } from "@satark/shared-auth";
import { Loader2 } from "lucide-react";

import { StudentLayout } from "./layouts/StudentLayout";
import { StudentLogin } from "./pages/StudentLogin";

const StudentDashboard = lazy(() =>
  import("./pages/StudentDashboard").then((m) => ({ default: m.StudentDashboard }))
);
const StudentClassrooms = lazy(() =>
  import("./pages/StudentClassrooms").then((m) => ({ default: m.StudentClassrooms }))
);
const StudentExams = lazy(() =>
  import("./pages/StudentExams").then((m) => ({ default: m.StudentExams }))
);
const StudentExamView = lazy(() =>
  import("./pages/StudentExamView").then((m) => ({ default: m.StudentExamView }))
);
const StudentFocus = lazy(() =>
  import("./pages/StudentFocus").then((m) => ({ default: m.StudentFocus }))
);
const StudentHistory = lazy(() =>
  import("./pages/StudentHistory").then((m) => ({ default: m.StudentHistory }))
);
const StudentNotifications = lazy(() =>
  import("./pages/StudentNotifications").then((m) => ({ default: m.StudentNotifications }))
);
const StudentCompiler = lazy(() =>
  import("./pages/StudentCompiler").then((m) => ({ default: m.StudentCompiler }))
);
const StudentNotes = lazy(() =>
  import("./pages/StudentNotes").then((m) => ({ default: m.StudentNotes }))
);
const StudentProfile = lazy(() =>
  import("./pages/StudentProfile").then((m) => ({ default: m.StudentProfile }))
);

const PageLoader = () => (
  <div className="flex items-center justify-center min-h-[50vh] text-stone-500">
    <Loader2 className="w-6 h-6 animate-spin text-[#D97706] mr-2" />
    <span className="text-xs font-semibold">Loading view...</span>
  </div>
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

const App: React.FC = () => (
  <QueryClientProvider client={queryClient}>
    <AuthProvider>
      <TooltipProvider>
        <Toaster />
        <Sonner richColors position="top-right" />
        <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <Suspense fallback={<PageLoader />}>
            <Routes>
              {/* Public Auth Routes */}
              <Route path="/login" element={<StudentLogin />} />
              <Route path="/student/login" element={<StudentLogin />} />

              {/* Protected Student Portal */}
              <Route element={<ProtectedRoute allowedRole="student" loginPath="/login" />}>
                <Route element={<StudentLayout />}>
                  <Route path="/" element={<Navigate to="/dashboard" replace />} />
                  <Route path="/student" element={<Navigate to="/dashboard" replace />} />
                  <Route path="/student/dashboard" element={<Navigate to="/dashboard" replace />} />

                  <Route path="/dashboard" element={<StudentDashboard />} />
                  <Route path="/compiler" element={<StudentCompiler />} />
                  <Route path="/student/compiler" element={<Navigate to="/compiler" replace />} />

                  <Route path="/notes" element={<StudentNotes />} />
                  <Route path="/notes/:classroomId" element={<StudentNotes />} />
                  <Route path="/student/notes" element={<Navigate to="/notes" replace />} />
                  <Route path="/student/notes/:classroomId" element={<StudentNotes />} />

                  <Route path="/classrooms" element={<StudentClassrooms />} />
                  <Route path="/student/classrooms" element={<Navigate to="/classrooms" replace />} />

                  <Route path="/exams" element={<StudentExams />} />
                  <Route path="/student/exams" element={<Navigate to="/exams" replace />} />

                  <Route path="/focus" element={<StudentFocus />} />
                  <Route path="/student/focus" element={<Navigate to="/focus" replace />} />

                  <Route path="/history" element={<StudentHistory />} />
                  <Route path="/student/history" element={<Navigate to="/history" replace />} />

                  <Route path="/notifications" element={<StudentNotifications />} />
                  <Route path="/student/notifications" element={<Navigate to="/notifications" replace />} />

                  <Route path="/profile" element={<StudentProfile />} />
                  <Route path="/student/profile" element={<Navigate to="/profile" replace />} />
                </Route>

                <Route path="/exams/:id" element={<StudentExamView />} />
                <Route path="/student/exams/:id" element={<StudentExamView />} />
              </Route>

              <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </TooltipProvider>
    </AuthProvider>
  </QueryClientProvider>
);

export default App;
