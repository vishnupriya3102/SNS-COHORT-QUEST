/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Loader2 } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AccessDeniedPage } from './pages/AccessDeniedPage';
import { LoginPortal } from './pages/LoginPortal';
import { StudentPasswordSetupPage } from './pages/StudentPasswordSetupPage';
import { MentorWorkspace } from './pages/mentor/MentorWorkspace';
import { StudentWorkspace } from './pages/student/StudentWorkspace';

function AppRouter() {
  const { authReady, firebaseUser, profile, studentAccessDenied, studentPasswordChangeRequired } = useAuth();

  if (!authReady) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 gap-3 text-slate-600">
        <Loader2 className="w-6 h-6 animate-spin text-indigo-600" />
        <p className="text-sm font-medium">Loading SNS Cohort Quest...</p>
      </div>
    );
  }

  if (studentAccessDenied) {
    return <AccessDeniedPage />;
  }

  if (studentPasswordChangeRequired) {
    return <StudentPasswordSetupPage />;
  }

  if (!firebaseUser || !profile) {
    return <LoginPortal />;
  }

  if (profile.role === 'mentor' || profile.role === 'admin') {
    return <MentorWorkspace />;
  }

  return <StudentWorkspace />;
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <AppRouter />
      </AuthProvider>
    </ErrorBoundary>
  );
}
