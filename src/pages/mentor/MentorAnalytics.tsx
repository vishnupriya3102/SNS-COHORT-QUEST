import { useMemo } from 'react';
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
import {
  MASCA_META,
  MASCA_TYPES,
  type ConceptProgress,
  type Submission,
} from '../../types';

interface MentorAnalyticsProps {
  submissions: Submission[];
  conceptProgress: ConceptProgress[];
}

export function MentorAnalytics({
  submissions,
  conceptProgress,
}: MentorAnalyticsProps) {
  const evaluated = useMemo(
    () => submissions.filter((s) => s.status === 'Evaluated'),
    [submissions]
  );

  const mascaAccuracy = useMemo(() => {
    return MASCA_TYPES.map((type) => {
      const subs = evaluated.filter((s) => s.mascaType === type);
      const avg =
        subs.length > 0
          ? Math.round(subs.reduce((sum, s) => sum + s.accuracy, 0) / subs.length)
          : 0;
      return { name: type, accuracy: avg, count: subs.length, color: MASCA_META[type].chartColor };
    });
  }, [evaluated]);

  const conceptMastery = useMemo(() => {
    const agg = new Map<string, { attempts: number; correct: number }>();
    conceptProgress.forEach((cp) => {
      const curr = agg.get(cp.conceptId) || { attempts: 0, correct: 0 };
      curr.attempts += cp.attempts;
      curr.correct += cp.correctAnswers;
      agg.set(cp.conceptId, curr);
    });
    return Array.from(agg.entries())
      .map(([concept, v]) => ({
        concept,
        accuracy: v.attempts > 0 ? Math.round((v.correct / v.attempts) * 100) : 0,
        attempts: v.attempts,
      }))
      .sort((a, b) => b.accuracy - a.accuracy)
      .slice(0, 12);
  }, [conceptProgress]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold font-display text-slate-900">Learning Analytics</h1>
        <p className="text-sm text-slate-600 mt-1">
          Evaluate concept mastery across System Design pillars and MASCA tracks.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6">
        {/* MASCA Accuracy Comparison */}
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="text-sm font-semibold font-display text-slate-900 mb-1">
            Average Accuracy by MASCA Track
          </h2>
          <p className="text-xs text-slate-500 mb-5">
            Verifies equivalent difficulty and rigor across all 5 adapted tracks
          </p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={mascaAccuracy} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ borderRadius: '8px', border: '1px solid #E2E8F0', fontSize: '12px' }} />
                <Bar dataKey="accuracy" name="Avg Accuracy %" radius={[6, 6, 0, 0]} maxBarSize={42}>
                  {mascaAccuracy.map((e) => (
                    <Cell key={e.name} fill={e.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

      </div>

      {/* System Design Concept Mastery */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <h2 className="text-sm font-semibold font-display text-slate-900 mb-1">
          System Design Concept Mastery
        </h2>
        <p className="text-xs text-slate-500 mb-6">
          Aggregated student accuracy per concept from evaluated worksheet responses
        </p>
        {conceptMastery.length === 0 ? (
          <p className="text-sm text-slate-500 py-8 text-center">
            No evaluated concept attempts recorded yet.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-4">
            {conceptMastery.map((item) => (
              <div key={item.concept} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-800">{item.concept}</span>
                  <span className="font-mono tabular-nums text-slate-600">
                    {item.accuracy}% ({item.attempts} attempts)
                  </span>
                </div>
                <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      item.accuracy >= 75
                        ? 'bg-teal-600'
                        : item.accuracy >= 50
                          ? 'bg-indigo-600'
                          : 'bg-amber-500'
                    }`}
                    style={{ width: `${item.accuracy}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
