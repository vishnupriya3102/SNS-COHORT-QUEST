import { useEffect, useMemo, useState } from 'react';
import { Award, Flame, Search, Trophy } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  getLeaderboardEntry,
  listLeaderboard,
  sortAndRankLeaderboard,
} from '../lib/firestoreService';
import {
  MASCA_TYPES,
  type LeaderboardEntry,
  type Submission,
} from '../types';

type Timeframe = 'overall' | 'weekly' | 'daily';

interface LeaderboardPageProps {
  submissions?: Submission[];
}

function toLocalDateKey(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function LeaderboardPage({ submissions = [] }: LeaderboardPageProps) {
  const { profile } = useAuth();
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [timeframe, setTimeframe] = useState<Timeframe>('overall');
  const [mascaFilter, setMascaFilter] = useState('all');
  const [selectedDate, setSelectedDate] = useState('');
  const [search, setSearch] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        setLoading(true);
        const isAdmin = profile?.role === 'admin';
        const lbData = profile?.role === 'student'
          ? await getLeaderboardEntry(profile.uid).then((entry) => (entry ? [entry] : []))
          : await listLeaderboard(profile?.uid, isAdmin);
        if (!active) return;
        setEntries(lbData);
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load leaderboard.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [profile?.role, profile?.uid]);

  const isStudent = profile?.role === 'student';

  const ranked = useMemo(() => {
    const sourceEntries: LeaderboardEntry[] = selectedDate
      ? (() => {
          const streakByStudent = new Map(entries.map((e) => [e.studentId, e.streak || 0]));
          const byStudent = new Map<
            string,
            {
              entry: LeaderboardEntry;
              accSum: number;
              count: number;
            }
          >();
          submissions
            .filter(
              (s) =>
                (s.status === 'Evaluated' || s.status === 'Completed') &&
                toLocalDateKey(s.submittedAt) === selectedDate
            )
            .forEach((s) => {
              const existing = byStudent.get(s.studentId);
              if (existing) {
                existing.entry.totalPoints += s.pointsEarned || 0;
                existing.entry.dailyPoints += s.pointsEarned || 0;
                existing.entry.weeklyPoints += s.pointsEarned || 0;
                existing.count += 1;
                existing.entry.worksheetsCompleted = existing.count;
                existing.accSum += s.accuracy || 0;
                existing.entry.averageAccuracy = Math.round(existing.accSum / existing.count);
                if (
                  s.submittedAt &&
                  (!existing.entry.lastSubmittedAt ||
                    s.submittedAt < existing.entry.lastSubmittedAt)
                ) {
                  existing.entry.lastSubmittedAt = s.submittedAt;
                }
              } else {
                const pts = s.pointsEarned || 0;
                byStudent.set(s.studentId, {
                  entry: {
                    studentId: s.studentId,
                    studentName: s.studentName,
                    registerNumber: s.registerNumber,
                    batchId: s.batchId,
                    batchName: s.batchName || '',
                    mentorId: s.mentorId,
                    mascaType: s.mascaType,
                    totalPoints: pts,
                    dailyPoints: pts,
                    weeklyPoints: pts,
                    worksheetsCompleted: 1,
                    averageAccuracy: s.accuracy || 0,
                    currentRank: 1,
                    streak: streakByStudent.get(s.studentId) || 0,
                    lastSubmittedAt: s.submittedAt,
                  },
                  accSum: s.accuracy || 0,
                  count: 1,
                });
              }
            });
          return Array.from(byStudent.values()).map((v) => v.entry);
        })()
      : entries;

    const filtered = sourceEntries.filter((e) => {
      if (mascaFilter !== 'all' && e.mascaType !== mascaFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          e.studentName.toLowerCase().includes(q) ||
          e.registerNumber.toLowerCase().includes(q)
        );
      }
      return true;
    });
    return sortAndRankLeaderboard(filtered, selectedDate ? 'overall' : timeframe);
  }, [entries, submissions, selectedDate, timeframe, mascaFilter, search]);

  const topThree = ranked.slice(0, 3);
  const personalEntry = entries.find((entry) => entry.studentId === profile?.uid) || null;
  const remarksByStudent = useMemo(() => {
    const map = new Map<string, string[]>();
    submissions
      .filter((s) => s.autoSubmitted && (!selectedDate || toLocalDateKey(s.submittedAt) === selectedDate))
      .forEach((s) => {
        const label = s.autoSubmittedReason || 'Tab switch detected';
        const curr = map.get(s.studentId) || [];
        if (!curr.includes(label)) curr.push(label);
        map.set(s.studentId, curr);
      });
    return map;
  }, [submissions, selectedDate]);

  return (
    <div className="space-y-6">
      {/* Header & Timeframe Tabs */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold font-display text-slate-900">
            {isStudent ? 'Your Progress' : 'Cohort Leaderboard'}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {isStudent
              ? 'Your personal completed worksheets and evaluated accuracy.'
              : 'Rankings resolved by average accuracy, then completed worksheets, then earliest completion time.'}
          </p>
        </div>

        {!isStudent && <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start">
          {(['overall', 'weekly', 'daily'] as Timeframe[]).map((tf) => (
            <button
              key={tf}
              type="button"
              onClick={() => setTimeframe(tf)}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md capitalize transition-colors whitespace-nowrap ${
                timeframe === tf
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tf}
            </button>
          ))}
        </div>}
      </div>

      {/* Cohort filters are mentor/admin-only; students receive their own entry only. */}
      {!isStudent && <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name or register number..."
            className="w-full pl-9 pr-3.5 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-500"
          />
        </div>
        <select
          value={mascaFilter}
          onChange={(e) => setMascaFilter(e.target.value)}
          className="px-3.5 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-500"
        >
          <option value="all">All MASCA Types</option>
          {MASCA_TYPES.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <div className="flex items-center gap-2">
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            aria-label="Filter leaderboard by date"
            className="px-3.5 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-500"
          />
          {selectedDate && (
            <button
              type="button"
              onClick={() => setSelectedDate('')}
              className="px-3 py-2 text-xs font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
            >
              Clear
            </button>
          )}
        </div>
      </div>}

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        isStudent ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4" aria-label="Loading personal progress">
            {[1, 2, 3, 4].map((item) => <div key={item} className="portal-card h-32 animate-pulse bg-slate-100" />)}
          </div>
        ) : (
          <div className="portal-card p-8 text-sm text-slate-500 animate-pulse">Loading standings...</div>
        )
      ) : isStudent ? (
        personalEntry ? (
          <div className="space-y-5 portal-enter">
            <section className="portal-card overflow-hidden">
              <div className="bg-gradient-to-r from-[#101d3c] via-[#223a75] to-[#5365b8] px-6 py-7 sm:px-8 sm:py-9 text-white relative">
                <div className="absolute -right-10 -top-20 w-64 h-64 rounded-full border border-white/10" />
                <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-5">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-indigo-200">Personal overview</p>
                    <h2 className="mt-2 text-2xl sm:text-3xl font-bold font-display tracking-tight">Your progress, at a glance</h2>
                    <p className="mt-2 text-sm text-indigo-100/80">A snapshot of your completed and evaluated work.</p>
                  </div>
                  <div className="inline-flex items-center gap-3 rounded-xl border border-white/15 bg-white/10 px-4 py-3 self-start sm:self-auto backdrop-blur">
                    <Award className="w-5 h-5 text-amber-200" />
                    <div><p className="text-[10px] uppercase tracking-wider text-indigo-200 font-semibold">Average accuracy</p><p className="text-xl font-bold font-mono tabular-nums">{personalEntry.averageAccuracy}%</p></div>
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-1 min-[480px]:grid-cols-3 divide-y min-[480px]:divide-y-0 min-[480px]:divide-x divide-slate-100">
                <div className="p-5 sm:p-6"><p className="text-xs font-semibold text-slate-500">Worksheets completed</p><p className="mt-2 text-3xl font-bold font-display text-slate-950">{personalEntry.worksheetsCompleted}</p><p className="mt-1 text-[11px] text-slate-400">Evaluated submissions</p></div>
                <div className="p-5 sm:p-6"><p className="text-xs font-semibold text-slate-500">Average accuracy</p><p className="mt-2 text-3xl font-bold font-display text-indigo-700">{personalEntry.averageAccuracy}%</p><div className="mt-3 h-1.5 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full bg-indigo-500 transition-all" style={{ width: `${personalEntry.averageAccuracy}%` }} /></div></div>
                <div className="p-5 sm:p-6"><p className="text-xs font-semibold text-slate-500">Learning streak</p><p className="mt-2 inline-flex items-center gap-2 text-3xl font-bold font-display text-slate-950"><Flame className="w-6 h-6 text-amber-500" />{personalEntry.streak}<span className="text-sm font-semibold text-slate-400">days</span></p><p className="mt-1 text-[11px] text-slate-400">Keep your momentum going</p></div>
              </div>
            </section>
            <div className="flex items-start gap-3 rounded-xl border border-indigo-100 bg-indigo-50/70 px-4 py-3.5 text-xs text-indigo-800">
              <Trophy className="w-4 h-4 mt-0.5 shrink-0 text-indigo-600" />
              <p>Your performance details are private to your account. Scores and progress shown here belong only to you.</p>
            </div>
          </div>
        ) : (
          <div className="portal-card p-9 sm:p-14 text-center">
            <div className="w-14 h-14 rounded-2xl bg-indigo-50 text-indigo-600 mx-auto mb-4 flex items-center justify-center"><Trophy className="w-7 h-7" /></div>
            <h3 className="text-base font-semibold font-display text-slate-900 mb-1">Your progress will appear here</h3>
            <p className="text-sm text-slate-500 max-w-md mx-auto">Complete and submit a worksheet to see your personal points and evaluated results.</p>
          </div>
        )
      ) : ranked.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
          <Trophy className="w-8 h-8 text-slate-300 mx-auto mb-3" />
          <h3 className="text-base font-semibold font-display text-slate-900 mb-1">
            No leaderboard entries yet
          </h3>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            Standings populate automatically once students complete and submit their assigned daily worksheets.
          </p>
        </div>
      ) : (
        <>
          {/* Top 3 Highlight Strip */}
          {!isStudent && topThree.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {topThree.map((entry, idx) => (
                <div
                  key={entry.studentId}
                  className={`rounded-xl border p-5 ${
                    idx === 0
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white text-slate-900 border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between mb-3">
                    <span
                      className={`text-xs font-semibold tabular-nums ${
                        idx === 0 ? 'text-indigo-100' : 'text-slate-500'
                      }`}
                    >
                      Rank #{entry.currentRank}
                    </span>
                    <Award className={`w-4 h-4 ${idx === 0 ? 'text-teal-300' : 'text-indigo-600'}`} />
                  </div>
                  <p className="text-base font-bold font-display truncate">{entry.studentName}</p>
                  <p
                    className={`text-xs mb-4 ${
                      idx === 0 ? 'text-indigo-100' : 'text-slate-500'
                    }`}
                  >
                    {entry.registerNumber}
                  </p>
                  <div className="flex items-baseline justify-between">
                    <span className="text-2xl font-bold font-mono tabular-nums">
                      {entry.averageAccuracy}%
                      <span className="text-xs font-sans font-normal ml-1 opacity-80">accuracy</span>
                    </span>
                    <span className="text-xs font-mono tabular-nums opacity-85">
                      {entry.worksheetsCompleted} done
                    </span>
                  </div>
                  {(remarksByStudent.get(entry.studentId) || []).length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {(remarksByStudent.get(entry.studentId) || []).map((remark) => (
                        <span
                          key={remark}
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            idx === 0
                              ? 'bg-white/20 text-white'
                              : 'bg-rose-50 border border-rose-200 text-rose-700'
                          }`}
                        >
                          {remark}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Full Standings Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 text-left">
                    {!isStudent && <th className="py-3 px-4 w-16">Rank</th>}
                    <th className="py-3 px-4">Student</th>
                    <th className="py-3 px-4">Register No</th>
                    {!isStudent && <th className="py-3 px-4">MASCA</th>}
                    <th className="py-3 px-4 text-right">Completed</th>
                    <th className="py-3 px-4 text-right">Streak</th>
                    <th className="py-3 px-4 text-right">Accuracy</th>
                    {!isStudent && <th className="py-3 px-4">Remark</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ranked.map((entry) => {
                    const isMe = profile?.uid === entry.studentId;
                    const remarks = remarksByStudent.get(entry.studentId) || [];
                    return (
                      <tr
                        key={entry.studentId}
                        className={`transition-colors ${
                          isMe ? 'bg-teal-50/60' : 'hover:bg-slate-50'
                        }`}
                      >
                        {!isStudent && (
                          <td className="py-3 px-4 font-mono tabular-nums font-semibold text-slate-700">
                            #{entry.currentRank}
                          </td>
                        )}
                        <td className="py-3 px-4 font-medium text-slate-900">
                          {entry.studentName}
                          {isMe && (
                            <span className="ml-2 text-xs text-teal-700 font-semibold">(You)</span>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-600">
                          {entry.registerNumber}
                        </td>
                        {!isStudent && <td className="py-3 px-4 text-slate-700">{entry.mascaType}</td>}
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                          {entry.worksheetsCompleted}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                          <span className="inline-flex items-center gap-1 justify-end">
                            <Flame className="w-3.5 h-3.5 text-amber-600" />
                            {entry.streak}d
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-indigo-700">
                          {entry.averageAccuracy}%
                        </td>
                        {!isStudent && (
                          <td className="py-3 px-4">
                            {remarks.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {remarks.map((r) => (
                                  <span
                                    key={r}
                                    className="inline-flex items-center px-2 py-0.5 rounded-full bg-rose-50 border border-rose-200 text-rose-700 text-[10px] font-semibold whitespace-nowrap"
                                  >
                                    {r}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400">—</span>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
