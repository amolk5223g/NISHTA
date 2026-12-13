import React, { Suspense, lazy } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider, Toaster, Sonner } from "@satark/shared-ui";
import { AuthProvider, ProtectedRoute } from "@satark/shared-auth";
import { Loader2 } from "lucide-react";

import { TeacherLayout } from "./layouts/TeacherLayout";
import { TeacherLogin } from "./pages/TeacherLogin";

const TeacherDashboard = lazy(() =>
  import("./pages/TeacherDashboard").then((m) => ({ default: m.TeacherDashboard }))
);
const TeacherClassrooms = lazy(() =>
  import("./pages/TeacherClassrooms").then((m) => ({ default: m.TeacherClassrooms }))
);
const TeacherClassroomDetail = lazy(() =>
  import("./pages/TeacherClassroomDetail").then((m) => ({ default: m.TeacherClassroomDetail }))
);
const TeacherExams = lazy(() =>
  import("./pages/TeacherExams").then((m) => ({ default: m.TeacherExams }))
);
const TeacherExamDetail = lazy(() =>
  import("./pages/TeacherExamDetail").then((m) => ({ default: m.TeacherExamDetail }))
);
const TeacherDevices = lazy(() =>
  import("./pages/TeacherDevices").then((m) => ({ default: m.TeacherDevices }))
);
const TeacherFocus = lazy(() =>
  import("./pages/TeacherFocus").then((m) => ({ default: m.TeacherFocus }))
);
const TeacherAlerts = lazy(() =>
  import("./pages/TeacherAlerts").then((m) => ({ default: m.TeacherAlerts }))
);
const TeacherNotifications = lazy(() =>
  import("./pages/TeacherNotifications").then((m) => ({ default: m.TeacherNotifications }))
);
const TeacherQuestionBank = lazy(() =>
  import("./pages/TeacherQuestionBank").then((m) => ({ default: m.TeacherQuestionBank }))
);
const TeacherNotes = lazy(() =>
  import("./pages/TeacherNotes").then((m) => ({ default: m.TeacherNotes }))
);
const LiveMonitoring = lazy(() =>
  import("./pages/exams/LiveMonitoring").then((m) => ({ default: m.LiveMonitoring }))
);
const TeacherProfile = lazy(() =>
  import("./pages/TeacherProfile").then((m) => ({ default: m.TeacherProfile }))
);

const PageLoader = () => (
  <div className="flex items-center justify-center min-h-[50vh] text-stone-500">
    <Loader2 className="w-6 h-6 animate-spin text-[#16A34A] mr-2" />
    <span className="text-xs font-semibold">Loading workspace...</span>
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
              <Route path="/login" element={<TeacherLogin />} />
              <Route path="/teacher/login" element={<TeacherLogin />} />

              {/* Protected Teacher Portal */}
              <Route element={<ProtectedRoute allowedRole="teacher" loginPath="/login" />}>
                <Route element={<TeacherLayout />}>
                  <Route path="/" element={<Navigate to="/dashboard" replace />} />
                  <Route path="/teacher" element={<Navigate to="/dashboard" replace />} />
                  <Route path="/teacher/dashboard" element={<Navigate to="/dashboard" replace />} />

                  <Route path="/dashboard" element={<TeacherDashboard />} />
                  <Route path="/classrooms" element={<TeacherClassrooms />} />
                  <Route path="/classrooms/:id" element={<TeacherClassroomDetail />} />
                  <Route path="/teacher/classrooms" element={<Navigate to="/classrooms" replace />} />
                  <Route path="/teacher/classrooms/:id" element={<TeacherClassroomDetail />} />

                  <Route path="/exams" element={<TeacherExams />} />
                  <Route path="/exams/:id" element={<TeacherExamDetail />} />
                  <Route path="/exams/:examId/live" element={<LiveMonitoring />} />
                  <Route path="/teacher/exams" element={<Navigate to="/exams" replace />} />
                  <Route path="/teacher/exams/:id" element={<TeacherExamDetail />} />
                  <Route path="/teacher/exams/:examId/live" element={<LiveMonitoring />} />

                  <Route path="/question-bank" element={<TeacherQuestionBank />} />
                  <Route path="/question-banks" element={<Navigate to="/question-bank" replace />} />
                  <Route path="/teacher/question-bank" element={<Navigate to="/question-bank" replace />} />

                  <Route path="/notes" element={<TeacherNotes />} />
                  <Route path="/study-materials" element={<Navigate to="/notes" replace />} />
                  <Route path="/teacher/notes" element={<Navigate to="/notes" replace />} />

                  <Route path="/devices" element={<TeacherDevices />} />
                  <Route path="/teacher/devices" element={<Navigate to="/devices" replace />} />

                  <Route path="/focus" element={<TeacherFocus />} />
                  <Route path="/teacher/focus" element={<Navigate to="/focus" replace />} />

                  <Route path="/alerts" element={<TeacherAlerts />} />
                  <Route path="/reports" element={<TeacherAlerts />} />
                  <Route path="/teacher/alerts" element={<Navigate to="/alerts" replace />} />
                  <Route path="/teacher/reports" element={<Navigate to="/alerts" replace />} />

                  <Route path="/notifications" element={<TeacherNotifications />} />
                  <Route path="/teacher/notifications" element={<Navigate to="/notifications" replace />} />

                  <Route path="/profile" element={<TeacherProfile />} />
                  <Route path="/teacher/profile" element={<Navigate to="/profile" replace />} />
                </Route>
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
