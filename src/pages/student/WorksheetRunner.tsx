import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  Loader2,
  Send,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { evaluateWorksheetSubmission } from '../../lib/api';
import {
  createOrStartSubmission,
  finalizeEvaluatedSubmission,
  saveDraftAnswers,
} from '../../lib/firestoreService';
import type {
  LeaderboardEntry,
  MascaType,
  Submission,
  Worksheet,
  WorksheetVersion,
} from '../../types';

interface WorksheetRunnerProps {
  worksheet: Worksheet;
  version: WorksheetVersion;
  existingSubmission: Submission | null;
  currentLeaderboard: LeaderboardEntry | null;
  onExit: () => void;
  onSubmitted: () => Promise<void>;
}

export function WorksheetRunner({
  worksheet,
  version,
  existingSubmission,
  currentLeaderboard,
  onExit,
  onSubmitted,
}: WorksheetRunnerProps) {
  const { profile } = useAuth();
  const [submission, setSubmission] = useState<Submission | null>(existingSubmission);
  const [answers, setAnswers] = useState<Record<string, string>>(
    existingSubmission?.answers || {}
  );
  const [currentIdx, setCurrentIdx] = useState(0);
  const [reviewMode, setReviewMode] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);

  const saveTimerRef = useRef<number | null>(null);
  const autoSubmittingRef = useRef(false);
  const answersRef = useRef(answers);
  const submissionRef = useRef(submission);
  const isEvaluated = submission?.status === 'Evaluated';

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  useEffect(() => {
    submissionRef.current = submission;
  }, [submission]);

  // Ensure draft submission exists once student starts the worksheet
  useEffect(() => {
    if (!profile || submission) return;
    let cancelled = false;
    (async () => {
      try {
        const subId = `${worksheet.worksheetId}_${profile.uid}`;
        const draft: Submission = {
          submissionId: subId,
          worksheetId: worksheet.worksheetId,
          worksheetTitle: worksheet.title,
          versionId: version.versionId,
          studentId: profile.uid,
          studentName: profile.name,
          registerNumber: profile.registerNumber || '',
          batchId: profile.batchId || '',
          batchName: profile.batchName || '',
          mentorId: worksheet.createdBy || profile.mentorId || '',
          mascaType: (version.mascaType as MascaType) || 'Achiever',
          answers: {},
          score: 0,
          totalMarks: version.questions.reduce((s, q) => s + (q.marks || 10), 0),
          correctCount: 0,
          totalQuestions: version.questions.length,
          pointsEarned: 0,
          accuracy: 0,
          status: 'In Progress',
          startedAt: new Date().toISOString(),
          submittedAt: '',
          evaluatedAt: '',
        };
        await createOrStartSubmission(draft);
        if (!cancelled) setSubmission(draft);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to start worksheet session.');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [profile, submission, worksheet, version]);

  // Simple session timer (only while active)
  useEffect(() => {
    if (isEvaluated) return;
    const t = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [isEvaluated]);

  // Debounced autosave to Firestore (>= 1.2s)
  const scheduleDraftSave = (nextAnswers: Record<string, string>) => {
    if (!submission || isEvaluated) return;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(async () => {
      try {
        setSavingDraft(true);
        await saveDraftAnswers(submission.submissionId, nextAnswers);
      } catch (err) {
        console.error('Draft autosave failed:', err);
      } finally {
        setSavingDraft(false);
      }
    }, 1200);
  };

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, []);

  const handleAnswerChange = (qId: string, val: string) => {
    if (isEvaluated) return;
    setAnswers((prev) => {
      const next = { ...prev, [qId]: val };
      scheduleDraftSave(next);
      return next;
    });
  };

  const questions = version.questions || [];
  const currentQ = questions[currentIdx];
  const answeredCount = useMemo(
    () => questions.filter((q) => (answers[q.id] || '').trim().length > 0).length,
    [questions, answers]
  );
  const progressPct = questions.length > 0 ? Math.round((answeredCount / questions.length) * 100) : 0;

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const handleFinalSubmit = async (autoOptions?: { autoSubmitted?: boolean; reason?: string }) => {
    const activeSubmission = submissionRef.current || submission;
    if (!profile || !activeSubmission || activeSubmission.status === 'Evaluated') return;
    setConfirmOpen(false);
    setSubmitting(true);
    setError(null);
    try {
      const currentAnswers = answersRef.current;
      const submittedAt = new Date().toISOString();
      const evalRes = await evaluateWorksheetSubmission({
        worksheetId: worksheet.worksheetId,
        worksheetTitle: worksheet.title,
        mascaType: version.mascaType,
        sealedEnvelope: version.sealedEnvelope,
        questions,
        answers: currentAnswers,
        deadline: worksheet.deadline,
        startedAt: activeSubmission.startedAt,
        submittedAt,
        currentStreak: currentLeaderboard?.streak || 0,
        autoSubmitted: autoOptions?.autoSubmitted,
        autoSubmittedReason: autoOptions?.reason,
      });

      const finalized: Submission = {
        ...activeSubmission,
        answers: currentAnswers,
        score: evalRes.score,
        totalMarks: evalRes.totalMarks,
        correctCount: evalRes.correctCount,
        totalQuestions: evalRes.totalQuestions,
        pointsEarned: evalRes.pointsEarned,
        bonusBreakdown: evalRes.bonusBreakdown,
        accuracy: evalRes.accuracy,
        questionResults: evalRes.questionResults,
        receiptSignature: evalRes.receiptSignature,
        ...(autoOptions?.autoSubmitted ? { autoSubmitted: true } : {}),
        ...(autoOptions?.reason ? { autoSubmittedReason: autoOptions.reason } : {}),
        status: 'Evaluated',
        submittedAt,
        evaluatedAt: evalRes.evaluatedAt,
      };

      if (!evalRes.persisted) {
        await finalizeEvaluatedSubmission(
          finalized,
          profile,
          currentLeaderboard,
          evalRes.questionResults
        );
      }
      if (document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {});
      }
      setSubmission(finalized);
      setReviewMode(false);
      await onSubmitted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submission evaluation failed.');
    } finally {
      setSubmitting(false);
    }
  };

  // Auto-enter fullscreen and auto-submit if student switches tabs/windows during active test
  useEffect(() => {
    if (isEvaluated) return;

    const enterFullscreen = () => {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => {
          // Some browsers require a user gesture; handled by the click listener below.
        });
      }
    };

    enterFullscreen();
    window.addEventListener('pointerdown', enterFullscreen, { once: true });

    let armed = false;
    const armTimer = window.setTimeout(() => {
      armed = true;
    }, 1000);

    const triggerAutoSubmit = (reason: string) => {
      if (!armed || autoSubmittingRef.current) return;
      const activeSub = submissionRef.current;
      if (!activeSub || activeSub.status === 'Evaluated') return;
      autoSubmittingRef.current = true;
      void handleFinalSubmit({
        autoSubmitted: true,
        reason,
      });
    };

    const handleVisibilityChange = () => {
      if (document.hidden) triggerAutoSubmit('Tab switch detected');
    };

    const handleBlur = () => {
      triggerAutoSubmit('Window/tab switch detected');
    };

    const handleFullscreenChange = () => {
      if (!document.fullscreenElement) {
        triggerAutoSubmit('Exited fullscreen');
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === 'PrintScreen' ||
        ((e.metaKey || e.ctrlKey) && e.shiftKey && ['s', 'S', '3', '4', '5'].includes(e.key))
      ) {
        e.preventDefault();
        triggerAutoSubmit('Screenshot attempt detected');
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleBlur);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    window.addEventListener('keydown', handleKeyDown, true);

    return () => {
      window.clearTimeout(armTimer);
      window.removeEventListener('pointerdown', enterFullscreen);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEvaluated]);

  // ---- Post-Submission Evaluated Results View ----
  if (isEvaluated && submission) {
    return (
      <div className="max-w-4xl mx-auto space-y-6 portal-enter">
        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Student Dashboard
        </button>

        <div className="portal-card p-5 sm:p-8">
          {submission.autoSubmitted && (
            <div className="mb-5 px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
              Remark: This test was auto-submitted — {submission.autoSubmittedReason || 'Tab switch detected'}.
            </div>
          )}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-6 mb-6">
            <div>
              <p className="text-xs font-medium text-teal-700 mb-1">Evaluation complete</p>
              <h1 className="text-2xl font-bold font-display text-slate-900">{worksheet.title}</h1>
            </div>
            <div className="flex items-center gap-3 text-indigo-700">
              <Award className="w-7 h-7" />
              <div>
                <p className="text-xs text-slate-500">Points Earned</p>
                <p className="text-2xl font-bold font-mono tabular-nums">
                  +{submission.pointsEarned}
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4 mb-6">
            <div className="bg-slate-50/80 border border-slate-100 rounded-xl p-4">
              <p className="text-xs text-slate-500">Score</p>
              <p className="text-xl font-bold font-mono tabular-nums text-slate-900">
                {submission.score}/{submission.totalMarks}
              </p>
            </div>
            <div className="bg-slate-50/80 border border-slate-100 rounded-xl p-4">
              <p className="text-xs text-slate-500">Accuracy</p>
              <p className="text-xl font-bold font-mono tabular-nums text-teal-700">
                {submission.accuracy}%
              </p>
            </div>
            <div className="bg-slate-50/80 border border-slate-100 rounded-xl p-4">
              <p className="text-xs text-slate-500">Correct</p>
              <p className="text-xl font-bold font-mono tabular-nums text-slate-900">
                {submission.correctCount}/{submission.totalQuestions}
              </p>
            </div>
            <div className="bg-slate-50/80 border border-slate-100 rounded-xl p-4">
              <p className="text-xs text-slate-500">Submitted</p>
              <p className="text-xs font-mono text-slate-700 mt-1">
                {submission.submittedAt ? new Date(submission.submittedAt).toLocaleString() : '—'}
              </p>
            </div>
          </div>

          {submission.bonusBreakdown && (
            <div className="text-xs text-slate-600 border-t border-slate-100 pt-4 flex flex-wrap gap-x-5 gap-y-1.5">
              <span className="font-semibold text-slate-800">Bonus Breakdown:</span>
              <span>Submission +{submission.bonusBreakdown.submission}</span>
              <span>Correct Answers +{submission.bonusBreakdown.correctAnswers}</span>
              <span>Full Score +{submission.bonusBreakdown.fullScore}</span>
              <span>On-Time +{submission.bonusBreakdown.onTime}</span>
              <span>Streak +{submission.bonusBreakdown.streak}</span>
            </div>
          )}
        </div>

        {/* Question-by-Question Review & Explanations */}
        <div className="space-y-4">
          <h2 className="text-base font-semibold font-display text-slate-900">
            Answer Review & Concept Explanations
          </h2>
          {(submission.questionResults || []).map((qr, idx) => (
            <div
              key={qr.questionId}
              className="portal-card p-5 sm:p-6 space-y-4"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs text-slate-500 mb-1">
                    Question {idx + 1} · {qr.conceptTag}
                  </p>
                  <p className="text-sm font-medium text-slate-900">{qr.prompt}</p>
                </div>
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
              <div className="text-xs space-y-1.5 bg-slate-50/80 border border-slate-100 rounded-xl p-4">
                <p className="text-slate-700">
                  <span className="font-semibold">Your answer:</span>{' '}
                  {qr.studentAnswer || '(Not answered)'}
                </p>
                <p className="text-teal-800">
                  <span className="font-semibold">Correct answer:</span> {qr.correctAnswer}
                </p>
                {qr.feedback && (
                  <p className="text-indigo-800">
                    <span className="font-semibold">Evaluator feedback:</span> {qr.feedback}
                  </p>
                )}
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                <span className="font-semibold text-slate-800">Concept explanation:</span>{' '}
                {qr.explanation}
              </p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // ---- Active Worksheet Solving View ----
  return (
    <div className="max-w-5xl mx-auto space-y-6 portal-enter">
      {/* Runner Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="w-4 h-4" />
          Exit to Dashboard
        </button>

        <div className="flex items-center gap-3 text-xs text-slate-500">
          <span className="inline-flex items-center gap-1.5"><span className={`w-1.5 h-1.5 rounded-full ${savingDraft ? 'bg-amber-400 animate-pulse' : 'bg-emerald-500'}`} />{savingDraft ? 'Saving draft...' : 'Draft saved'}</span>
          <span className="inline-flex items-center gap-1 font-mono tabular-nums text-slate-800 font-medium">
            <Clock className="w-3.5 h-3.5" />
            {formatTimer(elapsedSec)}
          </span>
        </div>
      </div>

      {/* Progress Bar Card */}
      <div className="portal-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-indigo-600 mb-1">{worksheet.difficulty} worksheet</p>
            <h1 className="text-xl font-bold font-display tracking-tight text-slate-950">{worksheet.title}</h1>
            <p className="text-xs text-slate-500 mt-1">
              {worksheet.topic}
            </p>
          </div>
          <span className="px-3 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-semibold font-mono tabular-nums">
            Question {currentIdx + 1} of {questions.length}
          </span>
        </div>
        <div className="flex items-center justify-between text-[10px] font-semibold text-slate-400 mb-2">
          <span>{answeredCount} answered</span><span>{progressPct}% complete</span>
        </div>
        <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-indigo-600 to-blue-500 rounded-full transition-all duration-500"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
          {error}
        </div>
      )}

      {reviewMode ? (
        /* Review Answers Screen */
        <div className="portal-card p-5 sm:p-7 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-200 pb-4">
            <div>
              <h2 className="text-lg font-bold font-display text-slate-900">Review Your Answers</h2>
              <p className="text-xs text-slate-500">
                Confirm all answers before final submission. You cannot edit after submitting.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setReviewMode(false)}
              className="text-xs font-semibold text-indigo-600 hover:underline"
            >
              Return to questions
            </button>
          </div>

          <div className="divide-y divide-slate-100">
            {questions.map((q, idx) => {
              const ans = (answers[q.id] || '').trim();
              return (
                <div key={q.id} className="py-3.5 flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-xs text-slate-500">
                      Q{idx + 1} · {q.conceptTag}
                    </p>
                    <p className="text-sm font-medium text-slate-900 mb-1">{q.prompt}</p>
                    <p className={`text-xs ${ans ? 'text-teal-700' : 'text-amber-700'}`}>
                      {ans || 'Not answered yet'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setCurrentIdx(idx);
                      setReviewMode(false);
                    }}
                    className="text-xs font-medium text-indigo-600 hover:underline shrink-0"
                  >
                    Edit
                  </button>
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setReviewMode(false)}
              className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              Keep Editing
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => setConfirmOpen(true)}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-lg disabled:opacity-60"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              Submit Worksheet
            </button>
          </div>
        </div>
      ) : (
        /* Single-Question Workspace + Navigator */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Active Question */}
          <div className="lg:col-span-8 portal-card p-5 sm:p-8 flex flex-col justify-between min-h-[440px]">
            {currentQ && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 font-semibold">
                    Question {currentQ.index} of {questions.length}
                  </span>
                  <span>
                    {currentQ.type} · {currentQ.conceptTag} · {currentQ.marks} marks
                  </span>
                </div>

                {currentQ.scenario && (
                  <div className="bg-indigo-50/50 border border-indigo-100 rounded-xl p-4 sm:p-5 text-sm text-slate-700 leading-relaxed">
                    <p className="text-xs font-semibold text-slate-500 mb-1.5">Scenario</p>
                    {currentQ.scenario}
                  </div>
                )}

                <h2 className="text-base sm:text-lg font-semibold font-display text-slate-900 leading-snug">
                  {currentQ.prompt}
                </h2>

                {currentQ.options && currentQ.options.length > 0 ? (
                  <div className="space-y-2.5 pt-1">
                    {currentQ.options.map((opt, idx) => {
                      const selected = answers[currentQ.id] === opt;
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => handleAnswerChange(currentQ.id, opt)}
                          className={`group w-full text-left px-4 py-4 rounded-xl border text-sm transition-all duration-200 flex items-start gap-3 hover:-translate-y-0.5 ${
                            selected
                              ? 'bg-indigo-50 border-indigo-400 text-indigo-950 font-semibold shadow-sm shadow-indigo-100'
                              : 'bg-white border-slate-200 text-slate-700 hover:border-indigo-200 hover:bg-slate-50/80'
                          }`}
                        >
                          <span
                            className={`w-7 h-7 rounded-lg text-xs font-mono font-bold flex items-center justify-center shrink-0 transition-colors ${
                              selected
                                ? 'bg-indigo-600 text-white'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {String.fromCharCode(65 + idx)}
                          </span>
                          <span className="pt-0.5">{opt}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="pt-1">
                    <label className="block text-xs font-medium text-slate-500 mb-1.5">
                      Your Response
                    </label>
                    <textarea
                      rows={5}
                      value={answers[currentQ.id] || ''}
                      onChange={(e) => handleAnswerChange(currentQ.id, e.target.value)}
                      placeholder="Write a clear, structured engineering response covering the core concepts and trade-offs..."
                      className="w-full px-4 py-3.5 text-sm border border-slate-200 rounded-xl bg-slate-50/50 focus:bg-white focus:outline-none focus:ring-4 focus:ring-indigo-100 focus:border-indigo-400 transition"
                    />
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-between gap-3 pt-6 mt-6 border-t border-slate-100">
              <button
                type="button"
                disabled={currentIdx === 0}
                onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-slate-600 border border-slate-200 rounded-xl hover:bg-slate-50 hover:text-slate-900 transition-colors disabled:opacity-40"
              >
                <ArrowLeft className="w-4 h-4" />
                Previous
              </button>

              {currentIdx < questions.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-md shadow-indigo-200/70 transition-all hover:-translate-y-0.5"
                >
                  Next
                  <ArrowRight className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setReviewMode(true)}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-md shadow-indigo-200/70 transition-all hover:-translate-y-0.5"
                >
                  Review & Submit
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* Question Navigator Panel */}
          <div className="lg:col-span-4 portal-card p-5 sm:p-6 self-start space-y-5">
            <div>
              <h3 className="text-sm font-semibold font-display text-slate-900">
                Question Navigator
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Jump directly to any question
              </p>
            </div>

            <div className="grid grid-cols-5 gap-2">
              {questions.map((q, idx) => {
                const isDone = (answers[q.id] || '').trim().length > 0;
                const isCurr = idx === currentIdx;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setCurrentIdx(idx)}
                    className={`h-10 rounded-xl text-xs font-mono font-semibold border transition-all hover:scale-[1.03] ${
                      isCurr
                        ? 'border-indigo-600 bg-indigo-600 text-white'
                        : isDone
                          ? 'border-teal-300 bg-teal-50 text-teal-800'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>

            <div className="text-xs text-slate-500 space-y-1.5 pt-2 border-t border-slate-100">
              <p>Answered: {answeredCount}</p>
              <p>Remaining: {questions.length - answeredCount}</p>
              {currentQ?.timeLimitSeconds && (
                <p className="text-indigo-700 font-medium">
                  Target pace: {currentQ.timeLimitSeconds}s for Q{currentQ.index}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => setReviewMode(true)}
              className="w-full py-3 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition-all hover:-translate-y-0.5"
            >
              Review Before Submit
            </button>
          </div>
        </div>
      )}

      {/* Confirm Submission Modal */}
      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-sm p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 sm:p-7 space-y-4 shadow-2xl shadow-slate-950/20 portal-enter">
            <h3 className="text-lg font-bold font-display text-slate-900">
              Submit Worksheet?
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              You have answered <span className="font-semibold">{answeredCount}</span> of{' '}
              <span className="font-semibold">{questions.length}</span> questions. Final
              submission cannot be undone and triggers automatic evaluation.
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="px-4 py-2.5 text-xs font-semibold text-slate-700 border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleFinalSubmit()}
                className="px-5 py-2.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-md shadow-indigo-200/70 transition-all hover:-translate-y-0.5 disabled:opacity-60 disabled:translate-y-0"
              >
                {submitting ? 'Evaluating...' : 'Confirm & Submit'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
