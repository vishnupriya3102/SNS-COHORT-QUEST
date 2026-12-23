import { useMemo, useState } from 'react';
import { CheckCircle2, Download, Eye, X, XCircle } from 'lucide-react';
import { downloadCsv } from '../../lib/csv';
import {
  MASCA_TYPES,
  type StudentRosterEntry,
  type Submission,
  type SubmissionStatus,
  type Worksheet,
} from '../../types';

interface CompletionTrackingProps {
  roster: StudentRosterEntry[];
  worksheets: Worksheet[];
  submissions: Submission[];
}

interface TrackingRow {
  key: string;
  registerNumber: string;
  studentName: string;
  mascaType: string;
  worksheetId: string;
  worksheetTitle: string;
  worksheetDate: string;
  startedAt: string;
  submittedAt: string;
  scoreLabel: string;
  accuracy: number | null;
  status: SubmissionStatus;
  submission?: Submission;
}

export function CompletionTracking({
  roster,
  worksheets,
  submissions,
}: CompletionTrackingProps) {
  const [mascaFilter, setMascaFilter] = useState('all');
  const [worksheetFilter, setWorksheetFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('');
  const [selectedSubmission, setSelectedSubmission] = useState<Submission | null>(null);

  const rows: TrackingRow[] = useMemo(() => {
    const out: TrackingRow[] = [];
    const targetWorksheets =
      worksheetFilter === 'all'
        ? worksheets
        : worksheets.filter((w) => w.worksheetId === worksheetFilter);

    targetWorksheets.forEach((ws) => {
      roster.forEach((student) => {
        if (
          ws.assignedBatchIds &&
          ws.assignedBatchIds.length > 0 &&
          !ws.assignedBatchIds.includes(student.batchId)
        ) {
          return;
        }
        const sub = submissions.find(
          (s) =>
            s.worksheetId === ws.worksheetId &&
            (s.registerNumber === student.registerNumber ||
              (student.linkedUid && s.studentId === student.linkedUid))
        );
        out.push({
          key: `${ws.worksheetId}_${student.registerNumber}`,
          registerNumber: student.registerNumber,
          studentName: student.studentName,
          mascaType: student.mascaType,
          worksheetId: ws.worksheetId,
          worksheetTitle: ws.title,
          worksheetDate: ws.date,
          startedAt: sub?.startedAt ? new Date(sub.startedAt).toLocaleString() : '—',
          submittedAt: sub?.submittedAt ? new Date(sub.submittedAt).toLocaleString() : '—',
          scoreLabel: sub && sub.status === 'Evaluated' ? `${sub.score}/${sub.totalMarks}` : '—',
          accuracy: sub && sub.status === 'Evaluated' ? sub.accuracy : null,
          status: sub?.status || 'Not Started',
          submission: sub,
        });
      });
    });

    return out.filter((r) => {
      if (mascaFilter !== 'all' && r.mascaType !== mascaFilter) return false;
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (dateFilter && r.worksheetDate !== dateFilter) return false;
      return true;
    });
  }, [roster, worksheets, submissions, mascaFilter, worksheetFilter, statusFilter, dateFilter]);

  const summary = useMemo(() => {
    const total = rows.length;
    const completed = rows.filter((r) => r.status === 'Evaluated' || r.status === 'Completed').length;
    const inProgress = rows.filter((r) => r.status === 'In Progress').length;
    const notStarted = rows.filter((r) => r.status === 'Not Started').length;
    const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
    return { total, completed, inProgress, notStarted, pct };
  }, [rows]);

  const handleExport = () => {
    downloadCsv(
      'sns-cohort-completion-report.csv',
      ['Register Number', 'Student Name', 'MASCA', 'Worksheet', 'Started At', 'Submitted At', 'Score', 'Status'],
      rows.map((r) => [
        r.registerNumber,
        r.studentName,
        r.mascaType,
        r.worksheetTitle,
        r.startedAt,
        r.submittedAt,
        r.scoreLabel,
        r.status,
      ])
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold font-display text-slate-900">
            Completion Tracking
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Audit per-student worksheet progress, timestamps, scores, and individual answer breakdowns.
          </p>
        </div>
        <button
          type="button"
          onClick={handleExport}
          disabled={rows.length === 0}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg disabled:opacity-50 whitespace-nowrap"
        >
          <Download className="w-4 h-4" />
          Export Report CSV
        </button>
      </div>

      {/* Completion Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500 mb-1">Total Expected</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">{summary.total}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500 mb-1">Completed</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-teal-700">{summary.completed}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500 mb-1">In Progress</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-indigo-700">{summary.inProgress}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500 mb-1">Not Started</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-600">{summary.notStarted}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500 mb-1">Completion %</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">{summary.pct}%</p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3">
        <select
          value={worksheetFilter}
          onChange={(e) => setWorksheetFilter(e.target.value)}
          className="px-3.5 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-500"
        >
          <option value="all">All Worksheets</option>
          {worksheets.map((w) => (
            <option key={w.worksheetId} value={w.worksheetId}>
              {w.title}
            </option>
          ))}
        </select>
        <select
          value={mascaFilter}
          onChange={(e) => setMascaFilter(e.target.value)}
          className="px-3.5 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-500"
        >
          <option value="all">All MASCA</option>
          {MASCA_TYPES.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3.5 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-500"
        >
          <option value="all">All Status</option>
          <option value="Evaluated">Evaluated</option>
          <option value="In Progress">In Progress</option>
          <option value="Not Started">Not Started</option>
        </select>
        <input
          type="date"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          className="px-3.5 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-500"
        />
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {rows.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500">
            No matching tracking records. Allocate students and create worksheets to begin tracking.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 text-left">
                  <th className="py-3 px-4">Register No</th>
                  <th className="py-3 px-4">Student Name</th>
                  <th className="py-3 px-4">MASCA</th>
                  <th className="py-3 px-4">Worksheet</th>
                  <th className="py-3 px-4">Started At</th>
                  <th className="py-3 px-4">Submitted At</th>
                  <th className="py-3 px-4 text-right">Score</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.key} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-700">
                      {r.registerNumber}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900">
                      {r.studentName}
                      {r.submission?.autoSubmitted && (
                        <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded-full bg-rose-50 border border-rose-200 text-rose-700 text-[10px] font-semibold">
                          Tab Switch Auto-Submit
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-700">{r.mascaType}</td>
                    <td className="py-3 px-4 text-slate-700 max-w-[200px] truncate">
                      {r.worksheetTitle}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-500">
                      {r.startedAt}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-500">
                      {r.submittedAt}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-800">
                      {r.scoreLabel}
                    </td>
                    <td className="py-3 px-4 text-xs font-semibold">
                      <span
                        className={
                          r.status === 'Evaluated'
                            ? 'text-teal-700'
                            : r.status === 'In Progress'
                              ? 'text-indigo-700'
                              : 'text-slate-500'
                        }
                      >
                        {r.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {r.submission && r.submission.status === 'Evaluated' ? (
                        <button
                          type="button"
                          onClick={() => setSelectedSubmission(r.submission!)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          View
                        </button>
                      ) : (
                        <span className="text-xs text-slate-300">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Individual Submission Breakdown Modal */}
      {selectedSubmission && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold font-display text-slate-900">
                  {selectedSubmission.studentName} · {selectedSubmission.worksheetTitle}
                </h2>
                <p className="text-xs text-slate-500">
                  {selectedSubmission.registerNumber} · {selectedSubmission.mascaType} · Score{' '}
                  {selectedSubmission.score}/{selectedSubmission.totalMarks} ({selectedSubmission.accuracy}%)
                  {selectedSubmission.autoSubmitted && (
                    <span className="ml-2 font-semibold text-rose-700">
                      · Auto-Submitted ({selectedSubmission.autoSubmittedReason || 'Tab switch detected'})
                    </span>
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedSubmission(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-4">
              {(selectedSubmission.questionResults || []).map((qr, idx) => (
                <div key={qr.questionId} className="border border-slate-200 rounded-xl p-4 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-sm font-medium text-slate-900">
                      Q{idx + 1}. {qr.prompt}
                    </p>
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-semibold shrink-0 ${
                        qr.isCorrect ? 'text-teal-700' : 'text-red-700'
                      }`}
                    >
                      {qr.isCorrect ? (
                        <CheckCircle2 className="w-4 h-4" />
                      ) : (
                        <XCircle className="w-4 h-4" />
                      )}
                      {qr.marksAwarded}/{qr.maxMarks}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600">
                    <span className="font-semibold">Student Answer:</span>{' '}
                    {qr.studentAnswer || '(No answer)'}
                  </p>
                  <p className="text-xs text-teal-800">
                    <span className="font-semibold">Reference Answer:</span> {qr.correctAnswer}
                  </p>
                  <p className="text-xs text-slate-500 leading-relaxed">{qr.explanation}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
