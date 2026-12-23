import { useState } from 'react';
import {
  CheckCircle2,
  Eye,
  Loader2,
  Network,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  Wand2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  generateMascaWorksheets,
  mapProblemConcepts,
  sealWorksheetKey,
} from '../../lib/api';
import {
  deleteWorksheetDoc,
  getWorksheetKey,
  getWorksheetVersion,
  saveWorksheetWithVersions,
  updateWorksheetPublishState,
  type MentorOption,
} from '../../lib/firestoreService';
import {
  MASCA_META,
  MASCA_TYPES,
  QUESTION_TYPES,
  sanitizeId,
  SYSTEM_DESIGN_CONCEPTS,
  WORKSHEET_SUBJECTS,
  type ConceptMappingRow,
  type DifficultyLevel,
  type GeneratedVersionPayload,
  type MascaType,
  type Worksheet,
} from '../../types';

interface WorksheetStudioProps {
  worksheets: Worksheet[];
  mentors?: MentorOption[];
  onRefresh: () => Promise<void>;
}

export function WorksheetStudio({ worksheets, mentors = [], onRefresh }: WorksheetStudioProps) {
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const [subTab, setSubTab] = useState<'create' | 'library'>('create');
  const [targetMentorId, setTargetMentorId] = useState('');

  // Form inputs
  const [worksheetId, setWorksheetId] = useState('');
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [subject, setSubject] = useState<string>(WORKSHEET_SUBJECTS[0]);
  const [topic, setTopic] = useState('');
  const [learningObjectives, setLearningObjectives] = useState('');
  const [playbook, setPlaybook] = useState('');
  const [problemStatement, setProblemStatement] = useState('');
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('Intermediate');
  const [questionCount, setQuestionCount] = useState(5);
  const [questionTypes, setQuestionTypes] = useState<string[]>([
    'MCQ',
    'Scenario-Based Questions',
  ]);
  const [assignedBatchIds, setAssignedBatchIds] = useState<string[]>([]);
  const [deadline, setDeadline] = useState(() => {
    const d = new Date(Date.now() + 86400000);
    return d.toISOString().slice(0, 16);
  });

  // Concept Mapping Table
  const [mappedConcepts, setMappedConcepts] = useState<ConceptMappingRow[]>([]);
  const [mappingLoading, setMappingLoading] = useState(false);

  // Generated 5 MASCA versions
  const [versions, setVersions] = useState<GeneratedVersionPayload[]>([]);
  const [activeMasca, setActiveMasca] = useState<MascaType>('Maverick');
  const [generating, setGenerating] = useState(false);
  const [regeneratingMasca, setRegeneratingMasca] = useState<MascaType | null>(null);
  const [saving, setSaving] = useState(false);

  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const toggleQuestionType = (qt: string) => {
    setQuestionTypes((prev) =>
      prev.includes(qt)
        ? prev.length > 1
          ? prev.filter((x) => x !== qt)
          : prev
        : [...prev, qt]
    );
  };

  const handleMapConcepts = async () => {
    if (problemStatement.trim().length < 10) {
      setStatusMsg({
        type: 'err',
        text: 'Enter a real-world problem statement (at least 10 characters) before mapping concepts.',
      });
      return;
    }
    setMappingLoading(true);
    setStatusMsg(null);
    try {
      const rows = await mapProblemConcepts({
        problemStatement: problemStatement.trim(),
        subject,
        topic: topic.trim(),
      });
      setMappedConcepts(rows);
      setStatusMsg({
        type: 'ok',
        text: `Mapped ${rows.length} relevant System Design concepts. Review or edit before generating worksheets.`,
      });
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Concept mapping failed.',
      });
    } finally {
      setMappingLoading(false);
    }
  };

  const updateMappingRow = (idx: number, field: keyof ConceptMappingRow, value: string) => {
    setMappedConcepts((prev) => prev.map((row, i) => (i === idx ? { ...row, [field]: value } : row)));
  };

  const addMappingRow = () => {
    setMappedConcepts((prev) => [
      ...prev,
      {
        problemStatement: problemStatement.slice(0, 80) || 'Core System',
        concept: SYSTEM_DESIGN_CONCEPTS[0],
        whyRequired: '',
        realWorldApplication: '',
      },
    ]);
  };

  const removeMappingRow = (idx: number) => {
    setMappedConcepts((prev) => prev.filter((_, i) => i !== idx));
  };

  const ensureWorksheetId = () => {
    if (worksheetId) return worksheetId;
    const id = sanitizeId(`ws-${topic || title || 'daily'}-${Date.now().toString(36)}`);
    setWorksheetId(id);
    return id;
  };

  const handleGenerateAll = async () => {
    if (!title.trim() || !topic.trim()) {
      setStatusMsg({ type: 'err', text: 'Worksheet Title and Topic are required.' });
      return;
    }
    const clampedCount = Math.max(1, Math.min(20, Number(questionCount) || 5));
    setGenerating(true);
    setStatusMsg(null);
    try {
      const id = ensureWorksheetId();
      const generated = await generateMascaWorksheets({
        worksheetId: id,
        title: title.trim(),
        subject,
        topic: topic.trim(),
        learningObjectives: learningObjectives.trim(),
        playbook: playbook.trim(),
        problemStatement: problemStatement.trim(),
        mappedConcepts,
        difficulty,
        questionCount: clampedCount,
        questionTypes,
      });
      setVersions(generated);
      setActiveMasca('Maverick');
      setStatusMsg({
        type: 'ok',
        text: 'Generated all 5 adaptive MASCA worksheet versions. Preview, edit, or publish when ready.',
      });
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Worksheet generation failed.',
      });
    } finally {
      setGenerating(false);
    }
  };

  const handleRegenerateSingle = async (target: MascaType) => {
    setRegeneratingMasca(target);
    setStatusMsg(null);
    try {
      const id = ensureWorksheetId();
      const [single] = await generateMascaWorksheets({
        worksheetId: id,
        title: title.trim(),
        subject,
        topic: topic.trim(),
        learningObjectives: learningObjectives.trim(),
        playbook: playbook.trim(),
        problemStatement: problemStatement.trim(),
        mappedConcepts,
        difficulty,
        questionCount: Math.max(1, Math.min(20, Number(questionCount) || 5)),
        questionTypes,
        targetMasca: target,
      });
      if (single) {
        setVersions((prev) => prev.map((v) => (v.mascaType === target ? single : v)));
        setStatusMsg({ type: 'ok', text: `Regenerated ${target} worksheet version.` });
      }
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : `Failed to regenerate ${target}.`,
      });
    } finally {
      setRegeneratingMasca(null);
    }
  };

  const updateQuestionField = (
    masca: MascaType,
    qId: string,
    field: 'prompt' | 'scenario' | 'correctAnswer' | 'explanation',
    value: string
  ) => {
    setVersions((prev) =>
      prev.map((v) => {
        if (v.mascaType !== masca) return v;
        if (field === 'correctAnswer') {
          return { ...v, answerKey: { ...v.answerKey, [qId]: value } };
        }
        if (field === 'explanation') {
          return { ...v, explanations: { ...v.explanations, [qId]: value } };
        }
        return {
          ...v,
          questions: v.questions.map((q) => (q.id === qId ? { ...q, [field]: value } : q)),
        };
      })
    );
  };

  const handleSaveOrPublish = async (publish: boolean) => {
    if (!profile) return;
    if (!title.trim() || !topic.trim() || versions.length === 0) {
      setStatusMsg({
        type: 'err',
        text: 'Generate the MASCA worksheet versions before saving or publishing.',
      });
      return;
    }
    setSaving(true);
    setStatusMsg(null);
    try {
      const id = ensureWorksheetId();
      // Re-seal every version's answer key so any mentor edits stay synchronized with evaluation
      const resealed = await Promise.all(
        versions.map(async (v) => {
          const sealedEnvelope = await sealWorksheetKey({
            worksheetId: id,
            mascaType: v.mascaType,
            answerKey: v.answerKey,
            explanations: v.explanations,
            rubrics: v.rubrics,
          });
          return { ...v, sealedEnvelope };
        })
      );

      const selectedMentor = isAdmin && targetMentorId
        ? mentors.find((m) => m.uid === targetMentorId)
        : undefined;

      const ws: Worksheet = {
        worksheetId: id,
        title: title.trim(),
        date,
        subject,
        topic: topic.trim(),
        learningObjectives: learningObjectives.trim(),
        playbook: playbook.trim(),
        problemStatement: problemStatement.trim(),
        systemDesignConcepts: mappedConcepts.map((c) => c.concept),
        mappedConcepts,
        questionCount: resealed[0]?.questions.length || questionCount,
        questionTypes,
        difficulty,
        assignedBatchIds,
        assignedStudentIds: [],
        published: publish,
        deadline,
        createdBy: selectedMentor?.uid || profile.uid,
        createdByName: selectedMentor?.name || profile.name,
        createdAt: new Date().toISOString(),
      };

      await saveWorksheetWithVersions(ws, resealed);
      setVersions(resealed);
      await onRefresh();
      setStatusMsg({
        type: 'ok',
        text: publish
          ? 'Worksheet published! Assigned students can now see and solve their MASCA version.'
          : 'Worksheet saved as draft.',
      });
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save worksheet.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleLoadForEdit = async (ws: Worksheet) => {
    setStatusMsg(null);
    setWorksheetId(ws.worksheetId);
    setTitle(ws.title);
    setDate(ws.date);
    setSubject(ws.subject);
    setTopic(ws.topic);
    setLearningObjectives(ws.learningObjectives || '');
    setPlaybook(ws.playbook || '');
    setProblemStatement(ws.problemStatement || '');
    setDifficulty(ws.difficulty);
    setQuestionCount(ws.questionCount);
    setQuestionTypes(ws.questionTypes?.length ? ws.questionTypes : ['MCQ']);
    setAssignedBatchIds(ws.assignedBatchIds || []);
    setTargetMentorId(ws.createdBy || '');
    setDeadline(ws.deadline || '');
    setMappedConcepts(ws.mappedConcepts || []);

    try {
      const loaded: GeneratedVersionPayload[] = [];
      for (const m of MASCA_TYPES) {
        const [ver, key] = await Promise.all([
          getWorksheetVersion(ws.worksheetId, m),
          getWorksheetKey(ws.worksheetId, m),
        ]);
        if (ver && key) {
          loaded.push({
            mascaType: m,
            questions: ver.questions,
            answerKey: key.answerKey,
            explanations: key.explanations,
            rubrics: key.rubrics || {},
            sealedEnvelope: ver.sealedEnvelope,
          });
        }
      }
      setVersions(loaded);
      setSubTab('create');
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to load worksheet versions.',
      });
    }
  };

  const handleTogglePublish = async (ws: Worksheet) => {
    try {
      await updateWorksheetPublishState(ws.worksheetId, !ws.published);
      await onRefresh();
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to update publish state.',
      });
    }
  };

  const handleDeleteWorksheet = async (ws: Worksheet) => {
    try {
      await deleteWorksheetDoc(ws.worksheetId);
      await onRefresh();
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to delete worksheet.',
      });
    }
  };

  const activeVersion = versions.find((v) => v.mascaType === activeMasca);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold font-display text-slate-900">
            Adaptive Worksheet Studio
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Map problem statements to System Design pillars and generate 5 MASCA worksheet tracks.
          </p>
        </div>
        <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setSubTab('create')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
              subTab === 'create' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Create & Edit
          </button>
          <button
            type="button"
            onClick={() => setSubTab('library')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
              subTab === 'library' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Library ({worksheets.length})
          </button>
        </div>
      </div>

      {statusMsg && (
        <div
          className={`px-4 py-3 rounded-lg border text-xs flex items-center gap-2 ${
            statusMsg.type === 'ok'
              ? 'bg-teal-50 border-teal-200 text-teal-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {statusMsg.type === 'ok' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
          <span>{statusMsg.text}</span>
        </div>
      )}

      {subTab === 'library' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {worksheets.length === 0 ? (
            <div className="p-12 text-center">
              <p className="text-base font-semibold font-display text-slate-900 mb-1">
                No worksheets created yet
              </p>
              <p className="text-sm text-slate-500 mb-4">
                Use the Create & Edit tab to generate your first adaptive daily worksheet.
              </p>
              <button
                type="button"
                onClick={() => setSubTab('create')}
                className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-lg"
              >
                Create Worksheet
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 text-left">
                    <th className="py-3 px-4">Title</th>
                    <th className="py-3 px-4">Subject / Topic</th>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Difficulty</th>
                    <th className="py-3 px-4 text-right">Questions</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {worksheets.map((w) => (
                    <tr key={w.worksheetId} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-medium text-slate-900">{w.title}</td>
                      <td className="py-3 px-4 text-slate-600 text-xs">
                        {w.subject} · {w.topic}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-600">
                        {w.date}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700">{w.difficulty}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                        {w.questionCount}
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold">
                        <span className={w.published ? 'text-teal-700' : 'text-amber-700'}>
                          {w.published ? 'Published' : 'Draft'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleLoadForEdit(w)}
                            className="text-xs font-medium text-indigo-600 hover:underline inline-flex items-center gap-1"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleTogglePublish(w)}
                            className="text-xs font-medium text-slate-700 hover:text-teal-700"
                          >
                            {w.published ? 'Unpublish' : 'Publish'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteWorksheet(w)}
                            className="text-slate-400 hover:text-red-600"
                            aria-label={`Delete ${w.title}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          {/* Step 1: Worksheet Specification */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <h2 className="text-base font-semibold font-display text-slate-900">
              1. Worksheet Specification
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Worksheet Title
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Day 12: Scaling Traffic with Load Balancers"
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Subject</label>
                <select
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-500"
                >
                  {WORKSHEET_SUBJECTS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Topic</label>
                <input
                  type="text"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="e.g., Load Balancing"
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Submission Deadline
                </label>
                <input
                  type="datetime-local"
                  value={deadline}
                  onChange={(e) => setDeadline(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-500"
                />
              </div>
              {isAdmin && mentors.length > 0 && (
                <div className="md:col-span-3">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Assign to Mentor (that mentor&apos;s students will see this worksheet)
                  </label>
                  <select
                    value={targetMentorId}
                    onChange={(e) => setTargetMentorId(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-500"
                  >
                    <option value="">Myself ({profile?.name})</option>
                    {mentors.map((m) => (
                      <option key={m.uid} value={m.uid}>
                        {m.name} ({m.email})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Learning Objective
                </label>
                <textarea
                  rows={2}
                  value={learningObjectives}
                  onChange={(e) => setLearningObjectives(e.target.value)}
                  placeholder="Students will compare L4 vs L7 load balancing, health checks, and failover strategies."
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Design Thinking Playbook Context
                </label>
                <textarea
                  rows={2}
                  value={playbook}
                  onChange={(e) => setPlaybook(e.target.value)}
                  placeholder="Frame user latency pain points, ideate failover flows, validate against peak demand."
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Real-World Problem Statement
              </label>
              <textarea
                rows={3}
                value={problemStatement}
                onChange={(e) => setProblemStatement(e.target.value)}
                placeholder="Describe a realistic production problem statement (e.g., A campus ticketing portal crashes every Monday at 9 AM when 15,000 students book seats simultaneously...)"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Difficulty Level
                </label>
                <select
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value as DifficultyLevel)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-500"
                >
                  <option value="Beginner">Beginner</option>
                  <option value="Intermediate">Intermediate</option>
                  <option value="Advanced">Advanced</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Questions per MASCA Version (max 20)
                </label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={questionCount}
                  onChange={(e) =>
                    setQuestionCount(Math.max(1, Math.min(20, Number(e.target.value) || 1)))
                  }
                  className="w-full px-3.5 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-2">
                Question Types
              </label>
              <div className="flex flex-wrap gap-2">
                {QUESTION_TYPES.map((qt) => {
                  const selected = questionTypes.includes(qt);
                  return (
                    <button
                      key={qt}
                      type="button"
                      onClick={() => toggleQuestionType(qt)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                        selected
                          ? 'bg-blue-50 text-blue-800 border-blue-300'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {qt}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Step 2: System Design Concept Mapping Module */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold font-display text-slate-900">
                  2. System Design Concept Mapping
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  AI selects only relevant concepts from the 20 core System Design pillars. Edit rows before generation.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={addMappingRow}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Row
                </button>
                <button
                  type="button"
                  disabled={mappingLoading}
                  onClick={handleMapConcepts}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-60"
                >
                  {mappingLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Network className="w-3.5 h-3.5" />
                  )}
                  {mappingLoading ? 'Mapping...' : 'Analyze Problem Statement'}
                </button>
              </div>
            </div>

            {mappedConcepts.length > 0 && (
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-left font-semibold text-slate-600">
                      <th className="py-2.5 px-3">Problem Statement</th>
                      <th className="py-2.5 px-3 w-48">System Design Concept</th>
                      <th className="py-2.5 px-3">Why It Is Required</th>
                      <th className="py-2.5 px-3">Real-World Application</th>
                      <th className="py-2.5 px-2 w-10" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {mappedConcepts.map((row, idx) => (
                      <tr key={idx}>
                        <td className="p-2">
                          <input
                            type="text"
                            value={row.problemStatement}
                            onChange={(e) =>
                              updateMappingRow(idx, 'problemStatement', e.target.value)
                            }
                            className="w-full px-2 py-1.5 border border-slate-200 rounded focus:outline-none focus:border-blue-500"
                          />
                        </td>
                        <td className="p-2">
                          <select
                            value={row.concept}
                            onChange={(e) => updateMappingRow(idx, 'concept', e.target.value)}
                            className="w-full px-2 py-1.5 border border-slate-200 rounded focus:outline-none focus:border-blue-500"
                          >
                            {SYSTEM_DESIGN_CONCEPTS.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="p-2">
                          <input
                            type="text"
                            value={row.whyRequired}
                            onChange={(e) => updateMappingRow(idx, 'whyRequired', e.target.value)}
                            className="w-full px-2 py-1.5 border border-slate-200 rounded focus:outline-none focus:border-blue-500"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="text"
                            value={row.realWorldApplication}
                            onChange={(e) =>
                              updateMappingRow(idx, 'realWorldApplication', e.target.value)
                            }
                            className="w-full px-2 py-1.5 border border-slate-200 rounded focus:outline-none focus:border-blue-500"
                          />
                        </td>
                        <td className="p-2 text-center">
                          <button
                            type="button"
                            onClick={() => removeMappingRow(idx)}
                            className="text-slate-400 hover:text-red-600"
                            aria-label="Remove concept row"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Step 3: Generate & Preview 5 MASCA Versions */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold font-display text-slate-900">
                  3. MASCA Adaptive Versions (5 Tracks)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Generates Maverick, Achiever, Socializer, Competitor, and Adventurer tracks covering identical objectives.
                </p>
              </div>
              <button
                type="button"
                disabled={generating}
                onClick={handleGenerateAll}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors disabled:opacity-60 whitespace-nowrap"
              >
                {generating ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Wand2 className="w-4 h-4" />
                )}
                {generating ? 'Generating 5 Versions...' : 'Generate 5 MASCA Worksheets'}
              </button>
            </div>

            {versions.length > 0 && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
                  <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                    {MASCA_TYPES.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setActiveMasca(m)}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                          activeMasca === m
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {MASCA_META[m].letter} · {m}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    disabled={regeneratingMasca === activeMasca}
                    onClick={() => handleRegenerateSingle(activeMasca)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${
                        regeneratingMasca === activeMasca ? 'animate-spin' : ''
                      }`}
                    />
                    Regenerate {activeMasca}
                  </button>
                </div>

                {activeVersion && (
                  <div className="space-y-4">
                    {activeVersion.questions.map((q) => (
                      <div
                        key={q.id}
                        className="border border-slate-200 rounded-xl p-5 bg-slate-50/40 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                          <span className="font-semibold text-slate-800">
                            Question {q.index} · {q.type}
                          </span>
                          <span>
                            {q.conceptTag} · {q.marks} marks
                            {q.timeLimitSeconds ? ` · ${q.timeLimitSeconds}s target` : ''}
                          </span>
                        </div>

                        {q.scenario !== undefined && (
                          <div>
                            <label className="block text-[11px] font-medium text-slate-500 mb-1">
                              Scenario Context
                            </label>
                            <textarea
                              rows={2}
                              value={q.scenario || ''}
                              onChange={(e) =>
                                updateQuestionField(activeMasca, q.id, 'scenario', e.target.value)
                              }
                              className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-500"
                            />
                          </div>
                        )}

                        <div>
                          <label className="block text-[11px] font-medium text-slate-500 mb-1">
                            Prompt
                          </label>
                          <textarea
                            rows={2}
                            value={q.prompt}
                            onChange={(e) =>
                              updateQuestionField(activeMasca, q.id, 'prompt', e.target.value)
                            }
                            className="w-full px-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-500"
                          />
                        </div>

                        {q.options && q.options.length > 0 && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {q.options.map((opt, idx) => (
                              <div
                                key={idx}
                                className={`px-3 py-2 text-xs rounded-lg border ${
                                  activeVersion.answerKey[q.id] === opt
                                    ? 'bg-teal-50 border-teal-300 text-teal-900 font-medium'
                                    : 'bg-white border-slate-200 text-slate-700'
                                }`}
                              >
                                {String.fromCharCode(65 + idx)}. {opt}
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                          <div>
                            <label className="block text-[11px] font-medium text-slate-500 mb-1">
                              Correct Answer (Mentor-only until submission)
                            </label>
                            <input
                              type="text"
                              value={activeVersion.answerKey[q.id] || ''}
                              onChange={(e) =>
                                updateQuestionField(
                                  activeMasca,
                                  q.id,
                                  'correctAnswer',
                                  e.target.value
                                )
                              }
                              className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-500 mb-1">
                              Concept Explanation
                            </label>
                            <input
                              type="text"
                              value={activeVersion.explanations[q.id] || ''}
                              onChange={(e) =>
                                updateQuestionField(
                                  activeMasca,
                                  q.id,
                                  'explanation',
                                  e.target.value
                                )
                              }
                              className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-500"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-3 pt-4 border-t border-slate-200">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSaveOrPublish(false)}
                    className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg disabled:opacity-60"
                  >
                    Save as Draft
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSaveOrPublish(true)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-lg disabled:opacity-60"
                  >
                    {saving ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                    Publish to Students
                  </button>
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
