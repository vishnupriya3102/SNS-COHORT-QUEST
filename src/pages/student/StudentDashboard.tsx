import { useMemo } from 'react';
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Clock3,
  Flame,
  ClipboardList,
  Mail,
  Target,
  Trophy,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  type ConceptProgress,
  type LeaderboardEntry,
  type Submission,
  type Worksheet,
} from '../../types';

interface StudentDashboardProps {
  worksheets: Worksheet[];
  submissions: Submission[];
  leaderboardEntry: LeaderboardEntry | null;
  conceptProgress: ConceptProgress[];
  onStartWorksheet: (ws: Worksheet, sub: Submission | null) => void;
}

export function StudentDashboard({
  worksheets,
  submissions,
  leaderboardEntry,
  conceptProgress,
  onStartWorksheet,
}: StudentDashboardProps) {
  const { profile } = useAuth();

  const stats = useMemo(() => {
    const now = Date.now();
    const evaluated = submissions.filter((s) => s.status === 'Evaluated');
    const evaluatedIds = new Set(evaluated.map((s) => s.worksheetId));
    const completedCount = evaluated.length;
    let pendingCount = 0;
    let expiredCount = 0;
    worksheets.forEach((ws) => {
      if (evaluatedIds.has(ws.worksheetId)) return;
      const isPastDue = Boolean(ws.deadline && new Date(ws.deadline).getTime() < now);
      if (isPastDue) {
        expiredCount += 1;
      } else {
        pendingCount += 1;
      }
    });
    const completionPct =
      worksheets.length > 0 ? Math.round((completedCount / worksheets.length) * 100) : 0;
    const avgScore =
      evaluated.length > 0
        ? Math.round(evaluated.reduce((sum, s) => sum + s.accuracy, 0) / evaluated.length)
        : 0;

    return {
      totalPoints: leaderboardEntry?.totalPoints || 0,
      streak: leaderboardEntry?.streak || 0,
      completedCount,
      pendingCount,
      expiredCount,
      completionPct,
      avgScore,
    };
  }, [worksheets, submissions, leaderboardEntry]);

  // Derived real achievements (no fake hardcoded badges)
  const badges = useMemo(() => {
    const list: Array<{ title: string; detail: string; unlocked: boolean }> = [
      {
        title: 'First Quest',
        detail: 'Complete 1 evaluated worksheet',
        unlocked: stats.completedCount >= 1,
      },
      {
        title: 'Consistent Builder',
        detail: 'Reach a 3-day learning streak',
        unlocked: stats.streak >= 3,
      },
      {
        title: 'Precision Thinker',
        detail: 'Maintain 80%+ average accuracy',
        unlocked: stats.completedCount >= 1 && stats.avgScore >= 80,
      },
      {
        title: 'Points milestone',
        detail: 'Earn 500+ personal points',
        unlocked: stats.totalPoints >= 500,
      },
    ];
    return list;
  }, [stats]);

  return (
    <div className="space-y-8 sm:space-y-10 portal-enter">
      {/* Identity Header Banner */}
      <div className="relative overflow-hidden rounded-[1.5rem] bg-gradient-to-br from-[#101d3c] via-[#1d3265] to-[#394f9c] p-6 sm:p-9 text-white shadow-xl shadow-indigo-950/10">
        <div className="absolute -right-12 -top-24 w-80 h-80 rounded-full border border-white/10" />
        <div className="absolute -right-4 -top-16 w-64 h-64 rounded-full border border-white/10" />
        <div className="absolute right-16 -bottom-28 w-64 h-64 rounded-full bg-indigo-400/10 blur-2xl" />
        <div className="relative flex flex-col xl:flex-row xl:items-center justify-between gap-7">
          <div className="space-y-3 max-w-2xl">
            <p className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-indigo-200">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-300 shadow-[0_0_10px_#6ee7b7]" />
              Your learning space
            </p>
            <h1 className="text-3xl sm:text-4xl font-bold font-display tracking-tight leading-tight">
              Welcome back, {profile?.name?.split(/\s+/)[0] || 'Learner'}
            </h1>
            <p className="text-sm sm:text-base text-indigo-100/85 leading-relaxed max-w-xl">
              Pick up where you left off and keep building your skills, one worksheet at a time.
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 text-xs text-indigo-100/80">
              <span className="inline-flex items-center gap-1.5">
                <ClipboardList className="w-4 h-4 text-indigo-200" />
                {profile?.registerNumber ? `Register No. ${profile.registerNumber}` : 'Student account'}
              </span>
              {profile?.email && (
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <Mail className="w-4 h-4 text-indigo-200" />
                  <span className="truncate max-w-[220px]">{profile.email}</span>
                </span>
              )}
              <span className="hidden sm:inline text-white/30">•</span>
              <span className="inline-flex items-center gap-1.5">
                <Flame className="w-4 h-4 text-amber-300" />
                {stats.streak} day learning streak
              </span>
            </div>
          </div>
          <div className="flex items-center gap-4 self-start xl:self-auto rounded-2xl border border-white/15 bg-white/[0.08] px-5 py-4 backdrop-blur-md min-w-[205px]">
            <div className="w-11 h-11 rounded-xl bg-white/10 flex items-center justify-center">
              <Trophy className="w-5 h-5 text-amber-200" />
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.13em] text-indigo-200">Points earned</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-white mt-0.5">{stats.totalPoints}</p>
            </div>
          </div>
        </div>
      </div>

      {/* KPI Metrics Row */}
      <div className="grid grid-cols-1 min-[480px]:grid-cols-2 xl:grid-cols-4 gap-4">
        {[
          { label: 'Worksheets assigned', value: worksheets.length, detail: 'Ready to explore', icon: ClipboardList, color: 'text-indigo-600', iconBg: 'bg-indigo-50' },
          { label: 'Completed', value: stats.completedCount, detail: `${stats.completionPct}% of your work`, icon: CheckCircle2, color: 'text-emerald-600', iconBg: 'bg-emerald-50' },
          { label: 'Pending', value: stats.pendingCount, detail: stats.expiredCount > 0 ? `${stats.expiredCount} expired` : 'Your next opportunity', icon: Clock3, color: 'text-amber-600', iconBg: 'bg-amber-50' },
          { label: 'Average score', value: `${stats.avgScore}%`, detail: 'Across evaluated work', icon: Target, color: 'text-blue-600', iconBg: 'bg-blue-50' },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.label} className="portal-card group p-5 sm:p-5.5 hover:-translate-y-0.5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs sm:text-[13px] font-semibold text-slate-500">{item.label}</p>
                  <p className="mt-3 text-3xl font-bold font-display tracking-tight text-slate-950">{item.value}</p>
                </div>
                <span className={`w-11 h-11 rounded-xl ${item.iconBg} ${item.color} flex items-center justify-center transition-transform group-hover:scale-105`}>
                  <Icon className="w-5 h-5" />
                </span>
              </div>
              <p className="mt-3 text-[11px] font-medium text-slate-400">{item.detail}</p>
            </div>
          );
        })}
      </div>

      {/* Daily Worksheets Section */}
      <section className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.15em] text-indigo-600 mb-1.5">Keep learning</p>
            <h2 className="text-xl sm:text-2xl font-bold font-display tracking-tight text-slate-950">Recent worksheets</h2>
          </div>
          <span className="text-xs font-semibold text-slate-500">{worksheets.length} {worksheets.length === 1 ? 'assignment' : 'assignments'}</span>
        </div>

        {worksheets.length === 0 ? (
          <div className="portal-card p-9 sm:p-14 text-center">
            <div className="w-14 h-14 rounded-2xl bg-indigo-50 text-indigo-600 mx-auto mb-4 flex items-center justify-center">
              <BookOpen className="w-7 h-7" />
            </div>
            <h3 className="text-base font-semibold font-display text-slate-900 mb-1">
              No worksheets published yet
            </h3>
            <p className="text-sm text-slate-500 max-w-md mx-auto">
              New worksheets will appear here as soon as they are available for you.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-4">
            {worksheets.map((ws) => {
              const sub = submissions.find((s) => s.worksheetId === ws.worksheetId) || null;
              const rawStatus = sub?.status || 'Not Started';
              const isPastDue = Boolean(
                ws.deadline && new Date(ws.deadline).getTime() < Date.now()
              );
              const isExpired = rawStatus !== 'Evaluated' && isPastDue;
              const status = isExpired ? 'Expired' : rawStatus;
              const answered = sub
                ? Object.values(sub.answers || {}).filter((answer) => answer.trim().length > 0).length
                : 0;
              const worksheetProgress = rawStatus === 'Evaluated'
                ? 100
                : ws.questionCount > 0
                  ? Math.round((answered / ws.questionCount) * 100)
                  : 0;
              return (
                <div
                  key={ws.worksheetId}
                  className="portal-card group p-5 sm:p-6 flex flex-col justify-between gap-5 hover:-translate-y-0.5"
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                      <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 text-[10px] font-bold uppercase tracking-wide">{ws.difficulty}</span>
                      <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold ${
                        status === 'Evaluated'
                          ? 'bg-emerald-50 text-emerald-700'
                          : status === 'Expired'
                            ? 'bg-rose-50 text-rose-700'
                            : status === 'In Progress'
                              ? 'bg-indigo-50 text-indigo-700'
                              : 'bg-amber-50 text-amber-700'
                      }`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${
                          status === 'Evaluated'
                            ? 'bg-emerald-500'
                            : status === 'Expired'
                              ? 'bg-rose-500'
                              : status === 'In Progress'
                                ? 'bg-indigo-500'
                                : 'bg-amber-500'
                        }`} />
                        {status}
                      </span>
                    </div>
                    <h3 className="text-lg font-bold font-display text-slate-950 mb-1.5 leading-snug group-hover:text-indigo-700 transition-colors">
                      {ws.title}
                    </h3>
                    <p className="text-sm text-slate-500 mb-5">{ws.topic}</p>
                    {sub?.autoSubmitted && (
                      <div className="mb-4 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-semibold">
                        Auto-Submitted: {sub.autoSubmittedReason || 'Tab switch detected'}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] font-medium text-slate-400">
                      <span className="inline-flex items-center gap-1.5"><BookOpen className="w-3.5 h-3.5" />{ws.questionCount} questions</span>
                      <span className="inline-flex items-center gap-1.5"><CalendarDays className="w-3.5 h-3.5" />Due {ws.deadline ? new Date(ws.deadline).toLocaleDateString() : ws.date}</span>
                    </div>
                    <div className="mt-5">
                      <div className="flex items-center justify-between text-[10px] font-semibold text-slate-400 mb-2">
                        <span>Progress</span><span>{worksheetProgress}%</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                        <div className={`h-full rounded-full transition-all duration-500 ${status === 'Evaluated' ? 'bg-emerald-500' : 'bg-indigo-500'}`} style={{ width: `${worksheetProgress}%` }} />
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100">
                    {sub?.status === 'Evaluated' ? (
                      <span className="text-xs font-mono tabular-nums font-bold text-emerald-700">
                        Score: {sub.score}/{sub.totalMarks} ({sub.accuracy}%)
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400">
                        {status === 'In Progress' ? `${answered} of ${ws.questionCount} answered` : 'Ready when you are'}
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={isExpired}
                      onClick={() => {
                        if (!isExpired) onStartWorksheet(ws, sub);
                      }}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors ${
                        status === 'Evaluated'
                          ? 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100'
                          : isExpired
                            ? 'text-rose-600 bg-rose-50 border border-rose-200 cursor-not-allowed opacity-80'
                            : 'text-white bg-indigo-600 hover:bg-indigo-700 shadow-md shadow-indigo-200/70 hover:-translate-y-0.5'
                      }`}
                    >
                      {status === 'Evaluated'
                        ? 'Review Results'
                        : isExpired
                          ? 'Expired'
                          : status === 'In Progress'
                            ? 'Resume'
                            : 'Start Worksheet'}
                      {!isExpired && <ArrowRight className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Concept Mastery & Badges */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 portal-card p-5 sm:p-7">
          <h2 className="text-sm font-semibold font-display text-slate-900 mb-4">
            System Design Concept Mastery
          </h2>
          {conceptProgress.length === 0 ? (
            <p className="text-xs text-slate-500 py-6">
              Complete a worksheet to start building your concept mastery profile.
            </p>
          ) : (
            <div className="space-y-3.5">
              {conceptProgress.slice(0, 8).map((cp) => (
                <div key={cp.progressId} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800">{cp.conceptId}</span>
                    <span className="font-mono tabular-nums text-slate-500">
                      {cp.accuracy}% · {cp.masteryLevel}
                    </span>
                  </div>
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-teal-600 rounded-full"
                      style={{ width: `${cp.accuracy}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 portal-card p-5 sm:p-7">
          <h2 className="text-sm font-semibold font-display text-slate-900 mb-4">
            Achievement Milestones
          </h2>
          <div className="space-y-3">
            {badges.map((b) => (
              <div
                key={b.title}
                className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 ${
                  b.unlocked
                    ? 'bg-teal-50/60 border-teal-200'
                    : 'bg-slate-50 border-slate-200 opacity-70'
                }`}
              >
                <div>
                  <p className="text-xs font-semibold text-slate-900">{b.title}</p>
                  <p className="text-[11px] text-slate-600">{b.detail}</p>
                </div>
                <span
                  className={`text-[11px] font-semibold shrink-0 ${
                    b.unlocked ? 'text-teal-700' : 'text-slate-400'
                  }`}
                >
                  {b.unlocked ? 'Earned' : 'Locked'}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
