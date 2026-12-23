export type UserRole = 'admin' | 'mentor' | 'student';

export type MascaType = 'Maverick' | 'Achiever' | 'Socializer' | 'Competitor' | 'Adventurer';

export type MascaOrUnassigned = MascaType | 'Unassigned';

export type DifficultyLevel = 'Beginner' | 'Intermediate' | 'Advanced';

export type SubmissionStatus = 'Not Started' | 'In Progress' | 'Completed' | 'Evaluated';

export type MasteryLevel = 'Emerging' | 'Developing' | 'Proficient' | 'Mastered';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'nuya4807@gmail.com';

export const MASCA_TYPES: MascaType[] = [
  'Maverick',
  'Achiever',
  'Socializer',
  'Competitor',
  'Adventurer',
];

export const MASCA_META: Record<
  MascaType,
  {
    letter: string;
    tagline: string;
    focus: string;
    accentText: string;
    accentBg: string;
    accentBorder: string;
    chartColor: string;
  }
> = {
  Maverick: {
    letter: 'M',
    tagline: 'Creative & Independent',
    focus: 'Unconventional architecture design, first-principles challenges, and open-ended problem solving.',
    accentText: 'text-purple-700',
    accentBg: 'bg-purple-50',
    accentBorder: 'border-purple-200',
    chartColor: '#7C3AED',
  },
  Achiever: {
    letter: 'A',
    tagline: 'Goal-Oriented & Mastery',
    focus: 'Progressive milestones, clear success criteria, concept mastery, and practical application.',
    accentText: 'text-blue-700',
    accentBg: 'bg-blue-50',
    accentBorder: 'border-blue-200',
    chartColor: '#2563EB',
  },
  Socializer: {
    letter: 'S',
    tagline: 'Collaborative & Systems',
    focus: 'Team-based discussions, architectural trade-off debates, and stakeholder communication.',
    accentText: 'text-teal-700',
    accentBg: 'bg-teal-50',
    accentBorder: 'border-teal-200',
    chartColor: '#0D9488',
  },
  Competitor: {
    letter: 'C',
    tagline: 'Timed & Precision-Driven',
    focus: 'High-pressure incidents, speed and accuracy challenges, and complex architectural MCQs.',
    accentText: 'text-indigo-700',
    accentBg: 'bg-indigo-50',
    accentBorder: 'border-indigo-200',
    chartColor: '#4F46E5',
  },
  Adventurer: {
    letter: 'A',
    tagline: 'Exploratory & Investigative',
    focus: 'Mystery failure scenarios, system behavior discovery, and controlled experimentation.',
    accentText: 'text-cyan-700',
    accentBg: 'bg-cyan-50',
    accentBorder: 'border-cyan-200',
    chartColor: '#0891B2',
  },
};

export const WORKSHEET_SUBJECTS = [
  'System Design',
  'Design Thinking',
  'Design Thinking Playbook',
  'Problem Statement Analysis',
  'System Design Concept Mapping',
] as const;

export const QUESTION_TYPES = [
  'MCQ',
  'Scenario-Based Questions',
  'Concept Identification',
  'Match the Concepts',
  'Problem Solving',
  'Architecture Selection',
  'Debugging Scenarios',
  'Short Answer',
  'Real-World Decision Making',
] as const;

export const SYSTEM_DESIGN_CONCEPTS = [
  'Functional Requirements',
  'Non-Functional Requirements',
  'Client-Server Architecture',
  'API',
  'Authentication',
  'Authorization',
  'Networking',
  'Load Balancing',
  'Caching',
  'Database',
  'SQL and NoSQL',
  'Indexing',
  'Rate Limiting',
  'Scalability',
  'Fault Tolerance',
  'Microservices',
  'Message Queues',
  'CDN',
  'Latency',
  'Reliability',
] as const;

export interface PointsConfig {
  submissionBonus: number;
  perCorrectAnswer: number;
  fullScoreBonus: number;
  onTimeBonus: number;
  streakBonusPerDay: number;
}

export const DEFAULT_POINTS_CONFIG: PointsConfig = {
  submissionBonus: 50,
  perCorrectAnswer: 10,
  fullScoreBonus: 50,
  onTimeBonus: 20,
  streakBonusPerDay: 5,
};

export interface UserProfile {
  uid: string;
  name: string;
  email: string;
  registerNumber: string;
  role: UserRole;
  batchId: string;
  batchName?: string;
  mentorId: string;
  mentorName?: string;
  mascaType: MascaOrUnassigned;
  active: boolean;
  createdAt: string;
  passwordChangeRequired?: boolean;
}

export interface StudentRosterEntry {
  registerNumber: string;
  studentName: string;
  email: string;
  batchId: string;
  batchName: string;
  mascaType: MascaType;
  mentorId: string;
  mentorName: string;
  linkedUid: string;
  active: boolean;
  createdAt: string;
}

export interface Batch {
  batchId: string;
  batchName: string;
  mentorId: string;
  mentorName: string;
  studentCount: number;
  createdAt: string;
}

export interface ConceptMappingRow {
  problemStatement: string;
  concept: string;
  whyRequired: string;
  realWorldApplication: string;
}

export interface MatchPair {
  left: string;
  right: string;
}

export interface WorksheetQuestion {
  id: string;
  index: number;
  type: string;
  prompt: string;
  scenario?: string;
  options?: string[];
  matchPairs?: MatchPair[];
  conceptTag: string;
  marks: number;
  timeLimitSeconds?: number;
}

export interface WorksheetAnswerKeyItem {
  questionId: string;
  correctAnswer: string;
  acceptableKeywords?: string[];
  explanation: string;
}

export interface Worksheet {
  worksheetId: string;
  title: string;
  date: string;
  subject: string;
  topic: string;
  learningObjectives: string;
  playbook: string;
  problemStatement: string;
  systemDesignConcepts: string[];
  mappedConcepts: ConceptMappingRow[];
  questionCount: number;
  questionTypes: string[];
  difficulty: DifficultyLevel;
  assignedBatchIds: string[];
  assignedStudentIds: string[];
  published: boolean;
  deadline: string;
  createdBy: string;
  createdByName?: string;
  createdAt: string;
}

export interface WorksheetVersion {
  versionId: string;
  worksheetId: string;
  mascaType: MascaType;
  createdBy: string;
  questions: WorksheetQuestion[];
  sealedEnvelope: string;
  createdAt: string;
}

export interface WorksheetKey {
  versionId: string;
  worksheetId: string;
  mascaType: MascaType;
  createdBy: string;
  answerKey: Record<string, string>;
  explanations: Record<string, string>;
  rubrics?: Record<string, string[]>;
  createdAt: string;
}

export interface GeneratedVersionPayload {
  mascaType: MascaType;
  questions: WorksheetQuestion[];
  answerKey: Record<string, string>;
  explanations: Record<string, string>;
  rubrics: Record<string, string[]>;
  sealedEnvelope: string;
}

export interface QuestionEvaluationResult {
  questionId: string;
  conceptTag: string;
  prompt: string;
  type: string;
  studentAnswer: string;
  correctAnswer: string;
  isCorrect: boolean;
  marksAwarded: number;
  maxMarks: number;
  explanation: string;
  feedback?: string;
}

export interface Submission {
  submissionId: string;
  worksheetId: string;
  worksheetTitle: string;
  versionId: string;
  studentId: string;
  studentName: string;
  registerNumber: string;
  batchId: string;
  batchName?: string;
  mentorId: string;
  mascaType: MascaType;
  answers: Record<string, string>;
  score: number;
  totalMarks: number;
  correctCount: number;
  totalQuestions: number;
  pointsEarned: number;
  bonusBreakdown?: {
    submission: number;
    correctAnswers: number;
    fullScore: number;
    onTime: number;
    streak: number;
  };
  accuracy: number;
  questionResults?: QuestionEvaluationResult[];
  receiptSignature?: string;
  autoSubmitted?: boolean;
  autoSubmittedReason?: string;
  status: SubmissionStatus;
  startedAt: string;
  submittedAt: string;
  evaluatedAt: string;
}

export interface LeaderboardEntry {
  studentId: string;
  studentName: string;
  registerNumber: string;
  batchId: string;
  batchName: string;
  mentorId: string;
  mascaType: MascaOrUnassigned;
  totalPoints: number;
  dailyPoints: number;
  weeklyPoints: number;
  worksheetsCompleted: number;
  averageAccuracy: number;
  currentRank: number;
  streak: number;
  lastSubmittedAt: string;
}

export interface ConceptProgress {
  progressId: string;
  studentId: string;
  conceptId: string;
  attempts: number;
  correctAnswers: number;
  accuracy: number;
  masteryLevel: MasteryLevel;
}

export function sanitizeId(input: string): string {
  const cleaned = input.trim().replace(/[^a-zA-Z0-9_-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  return cleaned.slice(0, 120) || 'id';
}

export function computeMastery(accuracy: number): MasteryLevel {
  if (accuracy >= 85) return 'Mastered';
  if (accuracy >= 65) return 'Proficient';
  if (accuracy >= 40) return 'Developing';
  return 'Emerging';
}
