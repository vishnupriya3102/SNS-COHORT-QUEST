import { auth } from './firebase';
import type {
  ConceptMappingRow,
  DifficultyLevel,
  GeneratedVersionPayload,
  MascaType,
  PointsConfig,
  QuestionEvaluationResult,
  WorksheetQuestion,
} from '../types';

async function authedFetch<T>(url: string, body: unknown): Promise<T> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('You must be signed in to perform this action.');
  }
  const token = await user.getIdToken();
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export async function mapProblemConcepts(params: {
  problemStatement: string;
  subject?: string;
  topic?: string;
}): Promise<ConceptMappingRow[]> {
  const res = await authedFetch<{ mappings: ConceptMappingRow[] }>('/api/concepts/map', params);
  return res.mappings || [];
}

export async function generateMascaWorksheets(params: {
  worksheetId: string;
  title: string;
  subject: string;
  topic: string;
  learningObjectives: string;
  playbook: string;
  problemStatement: string;
  mappedConcepts: ConceptMappingRow[];
  difficulty: DifficultyLevel;
  questionCount: number;
  questionTypes: string[];
  targetMasca?: MascaType;
}): Promise<GeneratedVersionPayload[]> {
  const res = await authedFetch<{ versions: GeneratedVersionPayload[] }>(
    '/api/worksheets/generate',
    params
  );
  return res.versions || [];
}

export async function sealWorksheetKey(params: {
  worksheetId: string;
  mascaType: MascaType;
  answerKey: Record<string, string>;
  explanations: Record<string, string>;
  rubrics?: Record<string, string[]>;
}): Promise<string> {
  const res = await authedFetch<{ sealedEnvelope: string }>('/api/worksheets/seal', {
    ...params,
    rubrics: params.rubrics || {},
  });
  return res.sealedEnvelope;
}

export interface EvaluationResponse {
  score: number;
  totalMarks: number;
  correctCount: number;
  totalQuestions: number;
  accuracy: number;
  pointsEarned: number;
  bonusBreakdown: {
    submission: number;
    correctAnswers: number;
    fullScore: number;
    onTime: number;
    streak: number;
  };
  questionResults: QuestionEvaluationResult[];
  receiptSignature: string;
  persisted?: boolean;
  evaluatedAt: string;
}

export async function evaluateWorksheetSubmission(params: {
  worksheetId: string;
  worksheetTitle?: string;
  mascaType: MascaType;
  sealedEnvelope: string;
  questions: WorksheetQuestion[];
  answers: Record<string, string>;
  deadline?: string;
  startedAt?: string;
  submittedAt: string;
  currentStreak: number;
  autoSubmitted?: boolean;
  autoSubmittedReason?: string;
  pointsConfig?: PointsConfig;
}): Promise<EvaluationResponse> {
  return authedFetch<EvaluationResponse>('/api/worksheets/evaluate', params);
}
