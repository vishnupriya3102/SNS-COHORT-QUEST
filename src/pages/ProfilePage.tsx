import { useState } from 'react';
import { CheckCircle2, Mail, ShieldCheck, User as UserIcon } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { updateOwnDisplayName } from '../lib/firestoreService';

export function ProfilePage() {
  const { profile, refreshProfile } = useAuth();
  const [name, setName] = useState(profile?.name || '');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  if (!profile) return null;

  const initials = profile.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    setFeedback(null);
    try {
      await updateOwnDisplayName(name.trim());
      await refreshProfile();
      setFeedback('Profile updated.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-4xl space-y-7 portal-enter">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-indigo-600 mb-2">Your account</p>
        <h1 className="text-3xl font-bold font-display tracking-tight text-slate-950">Profile</h1>
        <p className="text-sm text-slate-500 mt-1.5">
          Keep your personal details up to date.
        </p>
      </div>

      <div className="portal-card overflow-hidden">
        <div className="h-28 bg-gradient-to-r from-[#101d3c] via-[#273b72] to-[#5968c9] relative">
          <div className="absolute inset-0 opacity-20" style={{ backgroundImage: 'radial-gradient(circle at 85% 20%, white 0, transparent 26%), radial-gradient(circle at 72% 115%, #91a7ff 0, transparent 32%)' }} />
        </div>
        <div className="px-5 sm:px-8 pb-7">
          <div className="-mt-11 mb-5 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 relative">
            <div className="w-[88px] h-[88px] rounded-2xl bg-white p-1.5 shadow-lg shadow-slate-900/10">
              <div className="w-full h-full rounded-[14px] bg-gradient-to-br from-indigo-100 to-blue-100 text-indigo-700 flex items-center justify-center text-2xl font-bold font-display">
                {initials || <UserIcon className="w-8 h-8" />}
              </div>
            </div>
            <span className={`inline-flex items-center gap-1.5 self-start sm:self-auto px-3 py-1.5 rounded-full text-xs font-semibold border ${profile.active ? 'bg-emerald-50 text-emerald-700 border-emerald-100' : 'bg-slate-100 text-slate-600 border-slate-200'}`}>
              <ShieldCheck className="w-3.5 h-3.5" /> {profile.active ? 'Active account' : 'Inactive account'}
            </span>
          </div>
          <h2 className="text-2xl font-bold font-display tracking-tight text-slate-950">{profile.name}</h2>
          <p className="text-sm text-slate-500 mt-1">
            {profile.role === 'admin'
              ? 'Lead Admin Mentor profile'
              : profile.role === 'mentor'
                ? 'Mentor profile'
                : 'Student profile'}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-7">
            <div className="rounded-xl bg-slate-50/80 border border-slate-100 p-4">
              <p className="text-[11px] font-bold uppercase tracking-[0.13em] text-slate-400 mb-2">Register number</p>
              <p className="text-sm font-semibold font-mono text-slate-800">{profile.registerNumber || 'Not linked'}</p>
            </div>
            <div className="rounded-xl bg-slate-50/80 border border-slate-100 p-4 min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-[0.13em] text-slate-400 mb-2">Email address</p>
              <p className="inline-flex items-center gap-2 text-sm font-semibold text-slate-800 min-w-0">
                <Mail className="w-4 h-4 text-slate-400 shrink-0" />
                <span className="truncate">{profile.email || 'Not provided'}</span>
              </p>
            </div>
          </div>

          <form onSubmit={handleSaveName} className="mt-8 pt-7 border-t border-slate-100 space-y-4">
            <div>
              <label className="block text-sm font-semibold text-slate-800 mb-2">Studentname</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full max-w-lg px-4 py-3 text-sm bg-white border border-slate-200 rounded-xl shadow-sm focus:outline-none focus:ring-4 focus:ring-indigo-100 focus:border-indigo-400 transition"
              />
              <p className="text-xs text-slate-400 mt-2">This is the name shown on your student account.</p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-md shadow-indigo-200/70 transition-all hover:-translate-y-0.5 disabled:opacity-60 disabled:translate-y-0"
              >
                {saving ? 'Saving...' : 'Save changes'}
              </button>
              {feedback && (
                <span className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700">
                  <CheckCircle2 className="w-4 h-4" />
                  {feedback}
                </span>
              )}
            </div>
          </form>
        </div>
      </div>

    </div>
  );
}
