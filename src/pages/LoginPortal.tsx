import { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Compass,
  GraduationCap,
  Lock,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { MASCA_META, MASCA_TYPES } from '../types';

type Mode = 'select' | 'mentor' | 'student';

export function LoginPortal() {
  const {
    loginWithGoogle,
    loginMentorEmail,
    loginStudentRegNo,
    loadingAction,
    authError,
    clearError,
  } = useAuth();

  const [mode, setMode] = useState<Mode>('select');
  const [mentorEmail, setMentorEmail] = useState('');
  const [mentorPassword, setMentorPassword] = useState('');
  const [regNo, setRegNo] = useState('');
  const [studentPassword, setStudentPassword] = useState('');

  const switchMode = (next: Mode) => {
    clearError();
    setMode(next);
  };

  const handleMentorSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await loginMentorEmail(mentorEmail, mentorPassword);
  };

  const handleStudentLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    await loginStudentRegNo(regNo, studentPassword);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Clean Top Bar */}
      <header className="border-b border-slate-200 bg-white">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              switchMode('select');
            }}
            className="text-lg font-bold font-display tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            SNS Cohort Quest
          </a>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => switchMode('mentor')}
              className="px-4 py-2 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Mentor Portal Login
            </button>
            <button
              type="button"
              onClick={() => switchMode('student')}
              className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 transition-colors whitespace-nowrap shrink-0"
            >
              Student Portal Login
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {mode === 'select' ? (
          <>
            {/* Hero Split Section */}
            <section className="max-w-7xl mx-auto px-6 py-12 lg:py-16">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
                <div className="lg:col-span-6 flex flex-col justify-center">
                  <p className="text-xs font-medium text-indigo-600 tracking-wide mb-3">
                    Adaptive Cohort Learning · System Design & Design Thinking
                  </p>
                  <h1 className="text-4xl lg:text-5xl font-bold font-display text-slate-900 tracking-tight leading-[1.1] text-balance mb-5">
                    One core concept. Five adaptive paths to mastery.
                  </h1>
                  <p className="text-base text-slate-600 leading-relaxed max-w-xl mb-8">
                    Create daily engineering worksheets mapped directly to real-world problem
                    statements, generate tailored MASCA versions for every learner profile, and
                    track cohort progress with automated evaluation and live standings.
                  </p>

                  {/* Two Separate Role Portals */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <button
                      type="button"
                      onClick={() => switchMode('mentor')}
                      className="group text-left bg-white border border-slate-200 hover:border-indigo-400 rounded-xl p-5 transition-all"
                    >
                      <div className="w-10 h-10 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center mb-4">
                        <ShieldCheck className="w-5 h-5" />
                      </div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <h2 className="text-base font-semibold font-display text-slate-900">
                          Mentor Portal
                        </h2>
                        <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-indigo-600 group-hover:translate-x-0.5 transition-all" />
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        Allocate students, map concepts, generate and publish daily worksheets, and review learning analytics.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => switchMode('student')}
                      className="group text-left bg-white border border-slate-200 hover:border-teal-500 rounded-xl p-5 transition-all"
                    >
                      <div className="w-10 h-10 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center mb-4">
                        <GraduationCap className="w-5 h-5" />
                      </div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <h2 className="text-base font-semibold font-display text-slate-900">
                          Student Portal
                        </h2>
                        <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-teal-600 group-hover:translate-x-0.5 transition-all" />
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        Sign in with your Register Number, solve your MASCA worksheet, earn points, and climb the leaderboard.
                      </p>
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-6 relative rounded-2xl overflow-hidden bg-slate-900 border border-slate-200 min-h-[320px]">
                  <img
                    src="/src/assets/images/hero_cohort_quest_1797827012448.jpg"
                    alt="Interconnected adaptive learning system architecture"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover lg:h-full"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).style.display = 'none';
                    }}
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-900/20 to-transparent flex flex-col justify-end p-8">
                    <p className="text-xs font-medium text-teal-300 mb-1.5">
                      Equivalent rigor · Adapted framing
                    </p>
                    <p className="text-lg font-semibold font-display text-white max-w-md leading-snug">
                      Every learner solves the same learning objectives through scenarios tuned to how they think best.
                    </p>
                  </div>
                </div>
              </div>
            </section>
          </>
        ) : (
          /* Dedicated Separate Login Form View */
          <section className="max-w-5xl mx-auto px-6 py-12">
            <button
              type="button"
              onClick={() => switchMode('select')}
              className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900 mb-8 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to portal selection
            </button>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
              {/* Portal Form */}
              <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-8">
                <div className="flex items-center gap-3 mb-6">
                  <div
                    className={`w-11 h-11 rounded-xl flex items-center justify-center ${
                      mode === 'mentor'
                        ? 'bg-indigo-50 text-indigo-600'
                        : 'bg-teal-50 text-teal-700'
                    }`}
                  >
                    {mode === 'mentor' ? (
                      <ShieldCheck className="w-5 h-5" />
                    ) : (
                      <GraduationCap className="w-5 h-5" />
                    )}
                  </div>
                  <div>
                    <h1 className="text-xl font-bold font-display text-slate-900">
                      {mode === 'mentor'
                        ? 'Mentor & Admin Login'
                        : 'Student Portal Login'}
                    </h1>
                    <p className="text-xs text-slate-500">
                      {mode === 'mentor'
                        ? 'Restricted to approved mentors and cohort administrators'
                        : 'Linked to your Register Number and assigned MASCA profile'}
                    </p>
                  </div>
                </div>

                {authError && (
                  <div className="mb-5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 leading-relaxed">
                    {authError}
                  </div>
                )}

                {mode === 'mentor' && <>
                {/* Google Sign-In is reserved for approved mentor/admin accounts. */}
                <button
                  type="button"
                  disabled={loadingAction}
                  onClick={() => loginWithGoogle('mentor')}
                  className="w-full py-2.5 px-4 border border-slate-300 bg-white hover:bg-slate-50 rounded-lg text-sm font-medium text-slate-800 flex items-center justify-center gap-2.5 transition-colors disabled:opacity-60"
                >
                  <Compass className="w-4 h-4 text-indigo-600" />
                  {loadingAction
                    ? 'Connecting...'
                    : 'Continue with Google (Mentor)'}
                </button>

                <div className="relative my-6">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-slate-200" />
                  </div>
                  <div className="relative flex justify-center text-xs">
                    <span className="bg-white px-3 text-slate-500">
                      or sign in with Mentor Email
                    </span>
                  </div>
                </div>
                </>}

                {mode === 'mentor' && (
                  <form onSubmit={handleMentorSubmit} className="space-y-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        Mentor Email / ID
                      </label>
                      <input
                        type="email"
                        required
                        value={mentorEmail}
                        onChange={(e) => setMentorEmail(e.target.value)}
                        placeholder="mentor@snsgroups.com"
                        className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        Temporary or permanent password
                      </label>
                      <input
                        type="password"
                        required
                        value={mentorPassword}
                        onChange={(e) => setMentorPassword(e.target.value)}
                        placeholder="Enter the password issued to you"
                        className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={loadingAction}
                      className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-lg transition-colors disabled:opacity-60 flex items-center justify-center gap-2"
                    >
                      <Lock className="w-4 h-4" />
                      Sign In as Mentor
                    </button>
                  </form>
                )}

                {mode === 'student' && (
                  <form onSubmit={handleStudentLogin} className="space-y-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        Register Number
                      </label>
                      <input
                        type="text"
                        required
                        value={regNo}
                        onChange={(e) => setRegNo(e.target.value)}
                        placeholder="e.g., 101 or 22CS104"
                        className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        Password
                      </label>
                      <input
                        type="password"
                        required
                        value={studentPassword}
                        onChange={(e) => setStudentPassword(e.target.value)}
                        placeholder="Enter your password"
                        className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={loadingAction}
                      className="w-full py-2.5 px-4 bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold rounded-lg transition-colors disabled:opacity-60 flex items-center justify-center gap-2"
                    >
                      <UserCheck className="w-4 h-4" />
                      Sign In to Student Dashboard
                    </button>
                  </form>
                )}
              </div>

              {/* Companion Visual Panel */}
              <div className="lg:col-span-5 bg-slate-900 text-white rounded-2xl border border-slate-800 p-8 flex flex-col justify-between">
                <div>
                  <img
                    src="/src/assets/images/student_quest_emblem_1797827012856.jpg"
                    alt="SNS Cohort Quest emblem"
                    referrerPolicy="no-referrer"
                    className="w-20 h-20 rounded-xl object-cover border border-slate-700 mb-6"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).style.display = 'none';
                    }}
                  />
                  <h2 className="text-lg font-bold font-display mb-3">
                    Role-based access enforced in Firestore
                  </h2>
                  <p className="text-sm text-slate-300 leading-relaxed">
                    {mode === 'mentor'
                      ? 'Mentors can allocate students by register number, map system design concepts, and publish protected adaptive worksheets.'
                      : 'Students sign in with their register number and mentor-issued temporary password. A permanent password is required before dashboard access.'}
                  </p>
                </div>
                <div className="border-t border-slate-800 pt-5 mt-8 text-xs text-slate-400 space-y-2">
                  {mode === 'mentor' && <p>Google Sign-In works immediately out of the box.</p>}
                  <p>
                    For password login, enable Email/Password under Firebase Console → Authentication → Sign-in method.
                  </p>
                </div>
              </div>
            </div>
          </section>
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-7xl mx-auto px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <span>SNS Cohort Quest</span>
          <span>Adaptive Learning Platform · System Design & Design Thinking</span>
        </div>
      </footer>
    </div>
  );
}
