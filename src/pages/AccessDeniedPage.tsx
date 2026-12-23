import { LogOut, ShieldAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function AccessDeniedPage() {
  const { logout } = useAuth();

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10 flex items-center justify-center">
      <section className="w-full max-w-lg bg-white border border-slate-200 rounded-3xl shadow-xl shadow-slate-900/5 overflow-hidden">
        <div className="h-2 bg-gradient-to-r from-indigo-600 via-blue-600 to-indigo-500" />
        <div className="p-8 sm:p-10 text-center">
          <div className="w-16 h-16 mx-auto mb-5 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center">
            <ShieldAlert className="w-8 h-8" />
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold font-display tracking-tight text-slate-950">Access Denied</h1>
          <p className="mt-3 text-sm text-slate-600 leading-relaxed">
            Your Register Number is not present in the authorized student roster. Please contact your mentor.
          </p>
          <button
            type="button"
            onClick={logout}
            className="mt-7 inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-md shadow-indigo-200/70 transition-colors"
          >
            <LogOut className="w-4 h-4" /> Return to sign in
          </button>
        </div>
      </section>
    </main>
  );
}
