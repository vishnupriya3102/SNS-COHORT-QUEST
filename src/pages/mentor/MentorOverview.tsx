import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, BookOpen, CheckCircle2, Clock, UserPlus, Users, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { addMentorAccount } from '../../lib/firestoreService';
import {
  MASCA_META,
  MASCA_TYPES,
  type LeaderboardEntry,
  type StudentRosterEntry,
  type Submission,
  type Worksheet,
} from '../../types';

interface MentorOverviewProps {
  roster: StudentRosterEntry[];
  worksheets: Worksheet[];
  submissions: Submission[];
  leaderboard: LeaderboardEntry[];
  onNavigate: (tab: string) => void;
}

export function MentorOverview({
  roster,
  worksheets,
  submissions,
  leaderboard,
  onNavigate,
}: MentorOverviewProps) {
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const [showAddMentor, setShowAddMentor] = useState(false);
  const [mentorName, setMentorName] = useState('');
  const [mentorEmail, setMentorEmail] = useState('');
  const [mentorPassword, setMentorPassword] = useState('');
  const [addingMentor, setAddingMentor] = useState(false);
  const [mentorMsg, setMentorMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleAddMentor = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddingMentor(true);
    setMentorMsg(null);
    try {
      const created = await addMentorAccount({
        name: mentorName.trim(),
        email: mentorEmail.trim(),
        password: mentorPassword,
      });
      setMentorMsg({ type: 'ok', text: `Added mentor ${created.name} (${created.email}).` });
      setMentorName('');
      setMentorEmail('');
      setMentorPassword('');
    } catch (err) {
      setMentorMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to add mentor.',
      });
    } finally {
      setAddingMentor(false);
    }
  };

  const stats = useMemo(() => {
    const published = worksheets.filter((w) => w.published);
    const totalStudents = roster.length;
    const totalPossible = totalStudents * published.length;
    const completed = submissions.filter(
      (s) => s.status === 'Evaluated' || s.status === 'Completed'
    );
    const inProgress = submissions.filter((s) => s.status === 'In Progress');
    const pending = Math.max(0, totalPossible - completed.length - inProgress.length);
    const completionPct =
      totalPossible > 0 ? Math.round((completed.length / totalPossible) * 100) : 0;
    const avgScore =
      completed.length > 0
        ? Math.round(completed.reduce((sum, s) => sum + (s.accuracy || 0), 0) / completed.length)
        : 0;

    return {
      totalStudents,
      totalWorksheets: worksheets.length,
      publishedCount: published.length,
      completedCount: completed.length,
      inProgressCount: inProgress.length,
      pendingCount: pending,
      completionPct,
      avgScore,
    };
  }, [roster, worksheets, submissions]);

  const mascaChartData = useMemo(() => {
    return MASCA_TYPES.map((type) => ({
      name: type,
      count: roster.filter((s) => s.mascaType === type).length,
      color: MASCA_META[type].chartColor,
    }));
  }, [roster]);

  const worksheetChartData = useMemo(() => {
    return worksheets.slice(0, 6).map((w) => {
      const done = submissions.filter(
        (s) => s.worksheetId === w.worksheetId && (s.status === 'Evaluated' || s.status === 'Completed')
      ).length;
      const inProg = submissions.filter(
        (s) => s.worksheetId === w.worksheetId && s.status === 'In Progress'
      ).length;
      return {
        title: w.title.length > 18 ? `${w.title.slice(0, 18)}…` : w.title,
        Completed: done,
        'In Progress': inProg,
      };
    });
  }, [worksheets, submissions]);

  const topStudents = leaderboard.slice(0, 5);

  return (
    <div className="space-y-8">
      {/* Page Heading */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold font-display text-slate-900">Cohort Overview</h1>
          <p className="text-sm text-slate-600 mt-1">
            Monitor daily adaptive worksheet progress, MASCA balance, and cohort mastery.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                setMentorMsg(null);
                setShowAddMentor(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 rounded-lg transition-colors whitespace-nowrap"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Add Mentor
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('students')}
            className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
          >
            Allocate Students
          </button>
          <button
            type="button"
            onClick={() => onNavigate('studio')}
            className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors whitespace-nowrap"
          >
            Create Worksheet
          </button>
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-slate-500 mb-3">
            <span className="text-xs font-medium">Total Students</span>
            <Users className="w-4 h-4 text-indigo-600" />
          </div>
          <p className="text-3xl font-bold font-mono tabular-nums text-slate-900">
            {stats.totalStudents}
          </p>
          <p className="text-xs text-slate-500 mt-1">Allocated in roster</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-slate-500 mb-3">
            <span className="text-xs font-medium">Worksheets Created</span>
            <BookOpen className="w-4 h-4 text-blue-600" />
          </div>
          <p className="text-3xl font-bold font-mono tabular-nums text-slate-900">
            {stats.totalWorksheets}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {stats.publishedCount} published · {stats.totalWorksheets - stats.publishedCount} drafts
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-slate-500 mb-3">
            <span className="text-xs font-medium">Completion Rate</span>
            <CheckCircle2 className="w-4 h-4 text-teal-600" />
          </div>
          <p className="text-3xl font-bold font-mono tabular-nums text-slate-900">
            {stats.completionPct}%
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            {stats.completedCount} done · {stats.inProgressCount} active · {stats.pendingCount} pending
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-slate-500 mb-3">
            <span className="text-xs font-medium">Avg Cohort Score</span>
            <Clock className="w-4 h-4 text-purple-600" />
          </div>
          <p className="text-3xl font-bold font-mono tabular-nums text-slate-900">
            {stats.avgScore}%
          </p>
          <p className="text-xs text-slate-500 mt-1">Across evaluated submissions</p>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="text-sm font-semibold font-display text-slate-900 mb-1">
            MASCA Learner Distribution
          </h2>
          <p className="text-xs text-slate-500 mb-5">Allocated students across all five tracks</p>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={mascaChartData} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    borderRadius: '8px',
                    border: '1px solid #E2E8F0',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="count" radius={[6, 6, 0, 0]} maxBarSize={42}>
                  {mascaChartData.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="text-sm font-semibold font-display text-slate-900 mb-1">
            Recent Worksheet Activity
          </h2>
          <p className="text-xs text-slate-500 mb-5">Completed vs. in-progress attempts per worksheet</p>
          {worksheetChartData.length === 0 ? (
            <div className="h-60 flex flex-col items-center justify-center text-center border border-dashed border-slate-200 rounded-lg p-6">
              <p className="text-sm font-medium text-slate-700 mb-1">No worksheets created yet</p>
              <p className="text-xs text-slate-500 mb-4">
                Generate your first MASCA adaptive worksheet to begin tracking completion.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('studio')}
                className="text-xs font-semibold text-indigo-600 hover:underline inline-flex items-center gap-1"
              >
                Open Worksheet Studio
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={worksheetChartData} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="title" tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      borderRadius: '8px',
                      border: '1px solid #E2E8F0',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="Completed" fill="#0D9488" radius={[4, 4, 0, 0]} maxBarSize={32} />
                  <Bar dataKey="In Progress" fill="#4F46E5" radius={[4, 4, 0, 0]} maxBarSize={32} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Top Performing Students */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold font-display text-slate-900">
            Top Performing Students
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('leaderboard')}
            className="text-xs font-semibold text-indigo-600 hover:underline"
          >
            View full leaderboard
          </button>
        </div>
        {topStudents.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Student performance rankings will appear once submissions are evaluated.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 text-left">
                  <th className="py-3 px-6 w-16">Rank</th>
                  <th className="py-3 px-4">Student</th>
                  <th className="py-3 px-4">Register No</th>
                  <th className="py-3 px-4">MASCA</th>
                  <th className="py-3 px-4 text-right">Accuracy</th>
                  <th className="py-3 px-6 text-right">Points</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {topStudents.map((s) => (
                  <tr key={s.studentId} className="hover:bg-slate-50">
                    <td className="py-3 px-6 font-mono tabular-nums font-semibold text-slate-700">
                      #{s.currentRank}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900">{s.studentName}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-600">
                      {s.registerNumber}
                    </td>
                    <td className="py-3 px-4 text-slate-700">{s.mascaType}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                      {s.averageAccuracy}%
                    </td>
                    <td className="py-3 px-6 text-right font-mono tabular-nums font-bold text-indigo-700">
                      {s.totalPoints}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showAddMentor && isAdmin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-6">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-lg font-bold font-display text-slate-900">
                Add New Mentor
              </h2>
              <button
                type="button"
                onClick={() => setShowAddMentor(false)}
                className="text-slate-400 hover:text-slate-700"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {mentorMsg && (
              <div
                className={`mb-4 px-3.5 py-2.5 rounded-lg border text-xs ${
                  mentorMsg.type === 'ok'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-800'
                }`}
              >
                {mentorMsg.text}
              </div>
            )}
            <form onSubmit={handleAddMentor} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Mentor Name
                </label>
                <input
                  type="text"
                  required
                  value={mentorName}
                  onChange={(e) => setMentorName(e.target.value)}
                  placeholder="Full name"
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Mentor Email
                </label>
                <input
                  type="email"
                  required
                  value={mentorEmail}
                  onChange={(e) => setMentorEmail(e.target.value)}
                  placeholder="mentor@snsgroups.com"
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Password
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={mentorPassword}
                  onChange={(e) => setMentorPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddMentor(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={addingMentor}
                  className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg disabled:opacity-60"
                >
                  {addingMentor ? 'Adding...' : 'Add Mentor'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
