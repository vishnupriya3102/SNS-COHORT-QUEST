import { useState } from 'react';
import { KeyRound, LogOut, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function StudentPasswordSetupPage() {
  const { completeStudentPasswordSetup, logout, authError, clearError, loadingAction } = useAuth();
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setLocalError(null);
    clearError();
    if (password.length < 8) {
      setLocalError('Your permanent password must contain at least 8 characters.');
      return;
    }
    if (password !== confirmation) {
      setLocalError('The passwords do not match.');
      return;
    }
    await completeStudentPasswordSetup(password);
    setPassword('');
    setConfirmation('');
  };

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10 flex items-center justify-center">
      <section className="w-full max-w-md bg-white border border-slate-200 rounded-3xl shadow-xl shadow-slate-900/5 overflow-hidden">
        <div className="h-2 bg-gradient-to-r from-indigo-600 via-blue-600 to-indigo-500" />
        <div className="p-7 sm:p-9">
          <div className="w-14 h-14 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mb-5">
            <KeyRound className="w-7 h-7" />
          </div>
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-indigo-600 mb-2">One-time setup</p>
          <h1 className="text-2xl font-bold font-display tracking-tight text-slate-950">Create your permanent password</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-500">
            For your account security, replace the temporary password provided by your mentor before continuing to the student portal.
          </p>

          <form onSubmit={handleSubmit} className="mt-7 space-y-4">
            {(localError || authError) && (
              <div role="alert" className="rounded-xl bg-rose-50 border border-rose-100 px-4 py-3 text-xs text-rose-700">
                {localError || authError}
              </div>
            )}
            <div>
              <label htmlFor="new-student-password" className="block text-xs font-semibold text-slate-700 mb-1.5">New password</label>
              <input
                id="new-student-password"
                type="password"
                autoComplete="new-password"
                minLength={8}
                maxLength={128}
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="w-full px-3.5 py-3 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-4 focus:ring-indigo-100 focus:border-indigo-400"
              />
              <p className="mt-1.5 text-[11px] text-slate-400">Use at least 8 characters.</p>
            </div>
            <div>
              <label htmlFor="confirm-student-password" className="block text-xs font-semibold text-slate-700 mb-1.5">Confirm new password</label>
              <input
                id="confirm-student-password"
                type="password"
                autoComplete="new-password"
                minLength={8}
                maxLength={128}
                required
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                className="w-full px-3.5 py-3 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-4 focus:ring-indigo-100 focus:border-indigo-400"
              />
            </div>
            <button
              type="submit"
              disabled={loadingAction}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-md shadow-indigo-200/70 transition-colors disabled:opacity-60"
            >
              <ShieldCheck className="w-4 h-4" />
              {loadingAction ? 'Securing your account...' : 'Save password and continue'}
            </button>
          </form>

          <button
            type="button"
            onClick={logout}
            className="w-full mt-4 inline-flex items-center justify-center gap-2 text-xs font-semibold text-slate-500 hover:text-slate-800 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign out
          </button>
        </div>
      </section>
    </main>
  );
}