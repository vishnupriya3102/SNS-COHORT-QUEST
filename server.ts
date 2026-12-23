import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import Groq from 'groq-sdk';
import { initializeApp as initializeAdminApp, cert, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { z } from 'zod';


const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

// Load Firebase web config for Identity Toolkit ID token verification
interface FirebaseWebConfig {
  projectId: string;
  apiKey: string;
  firestoreDatabaseId?: string;
}

let firebaseConfig: FirebaseWebConfig = { projectId: '', apiKey: '' };
const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
if (fs.existsSync(configPath)) {
  try {
    firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as FirebaseWebConfig;
  } catch (err) {
    console.error('Failed to parse firebase-applet-config.json:', err);
  }
}
const serviceAccountPath = path.resolve(__dirname, 'serviceAccountKey.json');
const serviceAccount = process.env.FIREBASE_SERVICE_ACCOUNT
  ? JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)
  : JSON.parse(fs.readFileSync(serviceAccountPath, 'utf-8'));

const adminApp = getApps().length
  ? getApps()[0]
  : initializeAdminApp({
      credential: cert(serviceAccount),
    });

const adminAuth = getAuth(adminApp);
const adminDb = getFirestore(
  adminApp,
  'ai-studio-82ad1565-2f0e-4d87-927f-94e9021549e6'
);
// AES-256-GCM secret for sealing answer keys so students cannot read answers prior to submission.
// Uses EVALUATION_SECRET from environment or an ephemeral runtime fallback key.
const rawSecret = process.env.EVALUATION_SECRET?.trim();
const SEALING_KEY: Buffer = rawSecret
  ? crypto.createHash('sha256').update(rawSecret).digest()
  : crypto.randomBytes(32);

if (!rawSecret) {
  console.warn(
    'EVALUATION_SECRET is not set; using an in-memory session key for sealed worksheet envelopes.'
  );
}

const ai = new Groq({
  apiKey: process.env.GROQ_API_KEY,
});

const MODEL_NAME = 'openai/gpt-oss-20b';

const MASCA_TYPES = ['Maverick', 'Achiever', 'Socializer', 'Competitor', 'Adventurer'] as const;
type MascaType = (typeof MASCA_TYPES)[number];

const SYSTEM_DESIGN_CONCEPTS = [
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

const MASCA_GUIDELINES: Record<MascaType, string> = {
  Maverick:
    'Creative problem solving, independent thinking, unconventional solutions, design-your-own architecture, and open-ended system trade-offs.',
  Achiever:
    'Goal-oriented learning, structured concept mastery, progressive difficulty, explicit success criteria, and practical application.',
  Socializer:
    'Team-based engineering scenarios, collaborative decision making, peer review discussions, and stakeholder communication challenges.',
  Competitor:
    'Timed high-pressure incident challenges, score-based problem solving, precision trade-offs, complex MCQs, and speed-and-accuracy tasks.',
  Adventurer:
    'Exploration-based mystery scenarios, discovering hidden system behavior, unexpected production failures, experimentation, and investigation.',
};

// ---- Encryption Helpers ----
interface SealedPayload {
  worksheetId: string;
  mascaType: MascaType;
  answerKey: Record<string, string>;
  explanations: Record<string, string>;
  rubrics: Record<string, string[]>;
}

function sealAnswerEnvelope(payload: SealedPayload): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', SEALING_KEY, iv);
  const aad = Buffer.from(`${payload.worksheetId}:${payload.mascaType}`);
  cipher.setAAD(aad);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf-8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return [iv.toString('base64url'), authTag.toString('base64url'), encrypted.toString('base64url')].join('.');
}

function openAnswerEnvelope(envelope: string, worksheetId: string, mascaType: MascaType): SealedPayload {
  const parts = envelope.split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid worksheet evaluation envelope format.');
  }
  const [ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, 'base64url');
  const authTag = Buffer.from(tagB64, 'base64url');
  const encrypted = Buffer.from(dataB64, 'base64url');
  const decipher = crypto.createDecipheriv('aes-256-gcm', SEALING_KEY, iv);
  decipher.setAAD(Buffer.from(`${worksheetId}:${mascaType}`));
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf-8');
  return JSON.parse(decrypted) as SealedPayload;
}

function signEvaluationReceipt(data: {
  studentId: string;
  worksheetId: string;
  score: number;
  pointsEarned: number;
  submittedAt: string;
}): string {
  return crypto
    .createHmac('sha256', SEALING_KEY)
    .update(`${data.studentId}|${data.worksheetId}|${data.score}|${data.pointsEarned}|${data.submittedAt}`)
    .digest('hex');
}

// ---- Auth Middleware ----
interface AuthedRequest extends Request {
  idToken?: string;
  authUser?: {
    uid: string;
    email: string;
    emailVerified: boolean;
  };
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const header = req.headers.authorization || '';
    const match = header.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      res.status(401).json({ error: 'Authentication required. Missing Bearer token.' });
      return;
    }
    const idToken = match[1].trim();
    if (!firebaseConfig.apiKey) {
      res.status(500).json({ error: 'Firebase configuration missing on server.' });
      return;
    }

    const verifyRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );

    if (!verifyRes.ok) {
      res.status(401).json({ error: 'Invalid or expired authentication token.' });
      return;
    }

    const data = (await verifyRes.json()) as {
      users?: Array<{ localId: string; email?: string; emailVerified?: boolean }>;
    };
    const user = data.users?.[0];
    if (!user?.localId) {
      res.status(401).json({ error: 'Unable to verify authenticated user.' });
      return;
    }

    req.authUser = {
      uid: user.localId,
      email: user.email || '',
      emailVerified: Boolean(user.emailVerified),
    };
    req.idToken = idToken;
    next();
  } catch (err) {
    console.error('Auth verification error:', err);
    res.status(500).json({ error: 'Authentication verification failed.' });
  }
}

async function hasAuthorizedStudentRoster(req: AuthedRequest): Promise<boolean> {
  const uid = req.authUser?.uid;
  const idToken = req.idToken;
  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
  if (!uid || !idToken || !firebaseConfig.projectId) return false;

  const getDocument = async (documentPath: string) => {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(databaseId)}/documents/${documentPath}`;
    const response = await fetch(url, { headers: { Authorization: `Bearer ${idToken}` } });
    if (!response.ok) return null;
    return await response.json() as { fields?: Record<string, { stringValue?: string; booleanValue?: boolean }> };
  };

  try {
    const profile = await getDocument(`users/${encodeURIComponent(uid)}`);
    const fields = profile?.fields;
    if (!fields || fields.role?.stringValue !== 'student' || fields.active?.booleanValue !== true ||
        fields.passwordChangeRequired?.booleanValue === true) return false;

    const registerNumber = fields.registerNumber?.stringValue;
    const studentName = fields.name?.stringValue;
    if (!registerNumber || !studentName || !/^[a-zA-Z0-9_-]{1,40}$/.test(registerNumber)) return false;

    const roster = await getDocument(`studentRoster/${encodeURIComponent(registerNumber)}`);
    const rosterFields = roster?.fields;
    return Boolean(
      rosterFields?.active?.booleanValue === true &&
      rosterFields.linkedUid?.stringValue === uid &&
      rosterFields.registerNumber?.stringValue === registerNumber &&
      rosterFields.studentName?.stringValue === studentName
    );
  } catch (error) {
    console.error('Student roster authorization check failed.');
    return false;
  }
}

// ---- Zod Schemas ----
const ConceptMapRequestSchema = z.object({
  problemStatement: z.string().min(10).max(4000),
  subject: z.string().max(120).optional(),
  topic: z.string().max(200).optional(),
});

const GenerateWorksheetSchema = z.object({
  worksheetId: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  title: z.string().min(2).max(160),
  subject: z.string().min(2).max(100),
  topic: z.string().min(2).max(160),
  learningObjectives: z.string().max(2000).default(''),
  playbook: z.string().max(2000).default(''),
  problemStatement: z.string().max(4000).default(''),
  mappedConcepts: z
    .array(
      z.object({
        problemStatement: z.string().max(1000).default(''),
        concept: z.string().max(120),
        whyRequired: z.string().max(1000).default(''),
        realWorldApplication: z.string().max(1000).default(''),
      })
    )
    .max(20)
    .default([]),
  difficulty: z.enum(['Beginner', 'Intermediate', 'Advanced']),
  questionCount: z.number().int().min(1).max(20),
  questionTypes: z.array(z.string().max(80)).min(1).max(9),
  targetMasca: z.enum(MASCA_TYPES).optional(),
});

const SealRequestSchema = z.object({
  worksheetId: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  mascaType: z.enum(MASCA_TYPES),
  answerKey: z.record(z.string(), z.string()),
  explanations: z.record(z.string(), z.string()),
  rubrics: z.record(z.string(), z.array(z.string())).default({}),
});

const EvaluateRequestSchema = z.object({
  worksheetId: z.string().min(1).max(128),
  mascaType: z.enum(MASCA_TYPES),
  sealedEnvelope: z.string().min(10).max(128000),
  questions: z
    .array(
      z.object({
        id: z.string(),
        type: z.string(),
        prompt: z.string(),
        conceptTag: z.string(),
        marks: z.number().min(1).max(100),
        options: z.array(z.string()).optional(),
      })
    )
    .min(1)
    .max(20),
  answers: z.record(z.string(), z.string()),
  deadline: z.string().optional(),
  submittedAt: z.string(),
  currentStreak: z.number().int().min(0).max(365).default(0),
  pointsConfig: z
    .object({
      submissionBonus: z.number().min(0).max(500).default(50),
      perCorrectAnswer: z.number().min(0).max(100).default(10),
      fullScoreBonus: z.number().min(0).max(500).default(50),
      onTimeBonus: z.number().min(0).max(200).default(20),
      streakBonusPerDay: z.number().min(0).max(50).default(5),
    })
    .optional(),
});

// Helper to run structured JSON Gemini interaction with retry for transient errors

async function callGeminiJson<T>(
  systemInstruction: string,
  input: string,
  schema: Record<string, unknown>
): Promise<T> {
  if (!process.env.GROQ_API_KEY) {
    throw new Error('GROQ_API_KEY is not configured on the server.');
  }

  let lastError: unknown;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const completion = await ai.chat.completions.create({
        model: MODEL_NAME,
        messages: [
          {
            role: 'system',
            content: `${systemInstruction}\n\nReturn valid JSON matching this schema:\n${JSON.stringify(schema)}`,
          },
          {
            role: 'user',
            content: input,
          },
        ],
        response_format: {
  type: 'json_object',
},
reasoning_format: 'hidden',
reasoning_effort: 'low',
temperature: 0.2,
      });

      const text = completion.choices[0]?.message?.content?.trim();

      if (!text) {
        throw new Error('Groq returned an empty response.');
      }

      return JSON.parse(text) as T;
    } catch (err) {
      lastError = err;

      const status = (err as { status?: number })?.status;

      if (status && status < 500 && status !== 429) {
        throw err;
      }

      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 600));
      }
    }
  }

  throw lastError;
}

const app = express();
app.use(express.json({ limit: '2mb' }));
const BOOTSTRAPPED_ADMIN_EMAIL = 'nuya4807@gmail.com';
const SNS_MENTOR_DOMAIN = '@snsgroups.com';

function isSnsGroupsEmail(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  const parts = normalized.split('@');
  return parts.length === 2 && parts[0].length > 0 && normalized.endsWith(SNS_MENTOR_DOMAIN);
}

interface RosterDocData {
  registerNumber?: string;
  studentName?: string;
  email?: string;
  batchId?: string;
  batchName?: string;
  mascaType?: string;
  mentorId?: string;
  mentorName?: string;
  linkedUid?: string;
  active?: boolean;
  createdAt?: string;
}

async function findStudentRosterByEmail(
  email: string
): Promise<{ id: string; data: RosterDocData } | null> {
  const target = email.trim().toLowerCase();
  if (!target) return null;

  const exactSnap = await adminDb
    .collection('studentRoster')
    .where('email', '==', target)
    .limit(10)
    .get();

  const pickBest = (docs: FirebaseFirestore.QueryDocumentSnapshot[]) => {
    const activeMatch = docs.find((d) => d.data()?.active === true);
    const chosen = activeMatch || docs[0];
    return chosen ? { id: chosen.id, data: chosen.data() as RosterDocData } : null;
  };

  if (!exactSnap.empty) {
    return pickBest(exactSnap.docs);
  }

  // Fallback for legacy roster records whose email may have mixed casing
  const allSnap = await adminDb.collection('studentRoster').get();
  const matching = allSnap.docs.filter(
    (d) => String(d.data()?.email || '').trim().toLowerCase() === target
  );
  return pickBest(matching);
}

async function verifyBearerToken(req: Request): Promise<import('firebase-admin/auth').DecodedIdToken | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) return null;
  const idToken = authHeader.substring(7).trim();
  if (!idToken) return null;
  return adminAuth.verifyIdToken(idToken);
}

// Verify or auto-provision SNS Groups mentors (strictly role: 'mentor', never 'admin').
// Emails listed in studentRoster are strictly blocked from the Mentor Portal.
app.post('/api/auth/verify-mentor', async (req: Request, res: Response) => {
  try {
    const decoded = await verifyBearerToken(req);
    if (!decoded) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const uid = decoded.uid;
    const email = (decoded.email || '').trim().toLowerCase();
    const emailVerified = decoded.email_verified === true;
    const isBootstrapAdmin = emailVerified && email === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
    const profileRef = adminDb.collection('users').doc(uid);
    const profileSnap = await profileRef.get();

    if (isBootstrapAdmin) {
      const authUser = await adminAuth.getUser(uid);
      const existingData = profileSnap.exists ? profileSnap.data() : null;
      const adminProfile = {
        uid,
        name: existingData?.name || authUser.displayName || decoded.name || 'Cohort Lead Mentor',
        email,
        registerNumber: '',
        role: 'admin',
        batchId: existingData?.batchId || '',
        mentorId: uid,
        mascaType: 'Unassigned',
        active: true,
        createdAt: existingData?.createdAt || new Date().toISOString(),
      };
      await profileRef.set(adminProfile, { merge: true });
      res.json({ profile: adminProfile });
      return;
    }

    if (profileSnap.exists) {
      const existing = profileSnap.data();
      if (existing?.role === 'student') {
        res.status(403).json({
          error: 'This email is registered as a student. Please sign in through the Student Portal.',
        });
        return;
      }
      if (existing?.active !== true || !['mentor', 'admin'].includes(existing?.role)) {
        res.status(403).json({
          error: 'Access denied. This account does not have active Mentor privileges.',
        });
        return;
      }
      // Only BOOTSTRAPPED_ADMIN_EMAIL (nuya4807@gmail.com) holds the Lead Admin role
      if (existing.role === 'admin' && email !== BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) {
        const demoted = { ...existing, role: 'mentor' };
        await profileRef.update({ role: 'mentor' });
        res.json({ profile: demoted });
        return;
      }
      res.json({ profile: existing });
      return;
    }

    if (!emailVerified || !email) {
      res.status(403).json({
        error: 'A verified email address is required for Mentor Portal access.',
      });
      return;
    }

    // Ensure student roster emails can ONLY enter the Student Portal
    const rosterMatch = await findStudentRosterByEmail(email);
    if (rosterMatch) {
      res.status(403).json({
        error: 'This email is registered in the student roster. Please sign in through the Student Portal.',
      });
      return;
    }

    if (!isSnsGroupsEmail(email)) {
      res.status(403).json({
        error:
          'This Google account is not registered as a Mentor. Please use an SNS Groups mentor email or contact your Cohort Administrator.',
      });
      return;
    }

    const authUser = await adminAuth.getUser(uid);
    const newProfile = {
      uid,
      name: authUser.displayName || decoded.name || email.split('@')[0],
      email,
      registerNumber: '',
      role: 'mentor',
      batchId: '',
      mentorId: uid,
      mascaType: 'Unassigned',
      active: true,
      createdAt: new Date().toISOString(),
    };

    await profileRef.set(newProfile);
    res.json({ profile: newProfile });
  } catch (error) {
    console.error('Mentor verification failed:', error);
    res.status(500).json({ error: 'Unable to verify mentor access.' });
  }
});

// Verify student Google Sign-In strictly against active studentRoster records by verified email.
// Preserves passwordChangeRequired so students still complete permanent password setup on first login.
app.post('/api/auth/verify-student', async (req: Request, res: Response) => {
  try {
    const decoded = await verifyBearerToken(req);
    if (!decoded) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const uid = decoded.uid;
    const email = (decoded.email || '').trim().toLowerCase();
    const emailVerified = decoded.email_verified === true;

    if (!emailVerified || !email) {
      res.status(403).json({
        error: 'Access Denied. A verified Google email address is required.',
      });
      return;
    }

    const profileRef = adminDb.collection('users').doc(uid);
    const profileSnap = await profileRef.get();
    if (profileSnap.exists && profileSnap.data()?.role !== 'student') {
      res.status(403).json({
        error: 'This account is not a student account. Please sign in through the Mentor Portal.',
      });
      return;
    }

    const rosterMatch = await findStudentRosterByEmail(email);
    if (!rosterMatch || rosterMatch.data.active !== true) {
      res.status(403).json({
        error:
          'Access Denied. Your email is not present in the authorized student roster. Please contact your mentor.',
      });
      return;
    }

    const roster = rosterMatch.data;
    const registerNumber = roster.registerNumber || rosterMatch.id;
    if (!/^[a-zA-Z0-9_-]{1,40}$/.test(registerNumber)) {
      res.status(403).json({
        error: 'Access Denied. Invalid student roster record. Please contact your mentor.',
      });
      return;
    }

    if (roster.linkedUid && roster.linkedUid !== uid) {
      res.status(403).json({
        error:
          'This student email is already linked to another authentication account. Please sign in with your Register Number and password or contact your mentor.',
      });
      return;
    }

    const authUser = await adminAuth.getUser(uid);
    const existingClaims = authUser.customClaims || {};
    const existingProfile = profileSnap.exists ? profileSnap.data() : null;
    const studentName = roster.studentName || existingProfile?.name || authUser.displayName || 'Student';
    const rawMasca = String(roster.mascaType || existingProfile?.mascaType || 'Achiever').trim();
    const mascaType =
      MASCA_TYPES.find((type) => type.toLowerCase() === rawMasca.toLowerCase()) || 'Achiever';
    const batchId = roster.batchId || existingProfile?.batchId || 'batch-1';
    const batchName = roster.batchName || existingProfile?.batchName || 'Batch 1';
    const mentorId = roster.mentorId || existingProfile?.mentorId || '';
    const mentorName = roster.mentorName || existingProfile?.mentorName || '';

    const needsPasswordChange = existingProfile
      ? existingProfile.passwordChangeRequired === true || existingClaims.passwordChangeRequired === true
      : true;

    const studentProfile = existingProfile
      ? {
          ...existingProfile,
          uid,
          name: studentName,
          email: roster.email || email,
          registerNumber,
          role: 'student',
          batchId,
          batchName,
          mentorId,
          mentorName,
          mascaType,
          active: true,
          passwordChangeRequired: needsPasswordChange,
        }
      : {
          uid,
          name: studentName,
          email: roster.email || email,
          registerNumber,
          role: 'student',
          batchId,
          batchName,
          mentorId,
          mentorName,
          mascaType,
          active: true,
          passwordChangeRequired: true,
          createdAt: new Date().toISOString(),
        };

    await adminDb.runTransaction(async (tx) => {
      const latestRosterSnap = await tx.get(adminDb.collection('studentRoster').doc(rosterMatch.id));
      const latestRoster = latestRosterSnap.data();
      if (!latestRosterSnap.exists || latestRoster?.active !== true) {
        throw new Error('ROSTER_INACTIVE');
      }
      if (latestRoster.linkedUid && latestRoster.linkedUid !== uid) {
        throw new Error('ROSTER_LINKED_OTHER');
      }
      if (!latestRoster.linkedUid) {
        tx.set(
          adminDb.collection('studentRoster').doc(rosterMatch.id),
          { linkedUid: uid },
          { merge: true }
        );
      }
      tx.set(profileRef, studentProfile, { merge: true });
    });

    const nextClaims = {
      ...existingClaims,
      role: 'student',
      registerNumber,
      studentRegisterNumber: registerNumber,
      passwordChangeRequired: needsPasswordChange,
    };
    const claimsChanged =
      existingClaims.role !== nextClaims.role ||
      existingClaims.registerNumber !== nextClaims.registerNumber ||
      existingClaims.studentRegisterNumber !== nextClaims.studentRegisterNumber ||
      existingClaims.passwordChangeRequired !== nextClaims.passwordChangeRequired;
    if (claimsChanged) {
      await adminAuth.setCustomUserClaims(uid, nextClaims);
    }

    res.json({
      authorized: true,
      passwordChangeRequired: needsPasswordChange,
      claimsUpdated: claimsChanged,
      profile: studentProfile,
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'ROSTER_INACTIVE') {
      res.status(403).json({
        error: 'Access Denied. Your student roster record is inactive. Please contact your mentor.',
      });
      return;
    }
    if (error instanceof Error && error.message === 'ROSTER_LINKED_OTHER') {
      res.status(403).json({
        error:
          'This student email is already linked to another authentication account. Please contact your mentor.',
      });
      return;
    }
    console.error('Student verification failed:', error);
    res.status(500).json({ error: 'Unable to verify student access.' });
  }
});

// Student login using ONLY Register Number + password provisioned by admin/mentor.
// Uses the named Firestore database (adminDb) and Identity Toolkit signInWithPassword.
app.post('/api/auth/student-login', async (req: Request, res: Response) => {
  try {
    const { registerNumber, password } = req.body as {
      registerNumber?: unknown;
      password?: unknown;
    };

    if (typeof registerNumber !== 'string' || typeof password !== 'string') {
      res.status(400).json({ error: 'Enter your register number and password.' });
      return;
    }

    const normalizedRegisterNumber = registerNumber.trim();
    if (
      !/^[a-zA-Z0-9_-]{1,40}$/.test(normalizedRegisterNumber) ||
      password.length < 1 ||
      password.length > 128
    ) {
      res.status(401).json({
        error: 'Access Denied. Your Register Number is not present in the authorized student roster. Please contact your mentor.',
      });
      return;
    }

    if (!firebaseConfig.apiKey) {
      res.status(500).json({ error: 'Firebase configuration missing on server.' });
      return;
    }

    const rosterSnap = await adminDb
      .collection('studentRoster')
      .doc(normalizedRegisterNumber)
      .get();
    const roster = rosterSnap.data();

    if (
      !rosterSnap.exists ||
      roster?.active !== true ||
      roster.registerNumber !== normalizedRegisterNumber ||
      typeof roster.linkedUid !== 'string' ||
      !roster.linkedUid ||
      typeof roster.email !== 'string' ||
      !roster.email
    ) {
      res.status(401).json({
        error: 'Access Denied. Your Register Number is not present in the authorized student roster. Please contact your mentor.',
      });
      return;
    }

    const uid = roster.linkedUid;
    const [profileSnap, authUser] = await Promise.all([
      adminDb.collection('users').doc(uid).get(),
      adminAuth.getUser(uid),
    ]);
    const profile = profileSnap.data();

    if (
      !profileSnap.exists ||
      profile?.role !== 'student' ||
      profile.active !== true ||
      profile.registerNumber !== normalizedRegisterNumber ||
      profile.email?.toLowerCase() !== roster.email.toLowerCase() ||
      authUser.email?.toLowerCase() !== roster.email.toLowerCase()
    ) {
      res.status(401).json({
        error: 'Student account is not synchronized to its authorized roster record. Please contact your mentor.',
      });
      return;
    }

    const authRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: roster.email, password, returnSecureToken: true }),
      }
    );
    const authResult = (await authRes.json().catch(() => ({}))) as { localId?: string };

    if (!authRes.ok || authResult.localId !== uid) {
      res.status(401).json({
        error: 'Invalid register number or password. Please use the credentials provided by your mentor.',
      });
      return;
    }

    const customToken = await adminAuth.createCustomToken(uid);
    res.json({ customToken });
  } catch (error) {
    console.error('Student login failed:', error);
    res.status(500).json({ error: 'Unable to sign in right now. Please try again.' });
  }
});

// Allow any signed-in student, mentor, or admin to update their own preferred display name.
// Keeps users/{uid}, Firebase Auth displayName, studentRoster, and leaderboard in sync.
app.post('/api/profile/update-name', async (req: Request, res: Response) => {
  try {
    const decoded = await verifyBearerToken(req);
    if (!decoded) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const rawName = (req.body as { name?: unknown }).name;
    const cleanName = typeof rawName === 'string' ? rawName.trim() : '';
    if (cleanName.length < 1 || cleanName.length > 120) {
      res.status(400).json({ error: 'Enter a valid name (1 to 120 characters).' });
      return;
    }

    const uid = decoded.uid;
    const userRef = adminDb.collection('users').doc(uid);
    const userSnap = await userRef.get();
    if (!userSnap.exists) {
      res.status(404).json({ error: 'User profile not found.' });
      return;
    }

    const userData = userSnap.data() || {};
    await userRef.update({ name: cleanName });
    await adminAuth.updateUser(uid, { displayName: cleanName }).catch(() => {});

    if (userData.role === 'student' && typeof userData.registerNumber === 'string' && userData.registerNumber) {
      const rosterRef = adminDb.collection('studentRoster').doc(userData.registerNumber);
      const rosterSnap = await rosterRef.get();
      if (rosterSnap.exists) {
        await rosterRef.update({ studentName: cleanName });
      }
      const lbRef = adminDb.collection('leaderboard').doc(uid);
      const lbSnap = await lbRef.get();
      if (lbSnap.exists) {
        await lbRef.update({ studentName: cleanName });
      }
    }

    res.json({ success: true, name: cleanName });
  } catch (error) {
    console.error('Update display name failed:', error);
    res.status(500).json({ error: 'Unable to update name. Please try again.' });
  }
});

// Complete first-login permanent password setup for students (uses named Firestore DB).
app.post('/api/auth/student-complete-password', async (req: Request, res: Response) => {
  try {
    const decoded = await verifyBearerToken(req);
    if (!decoded) {
      res.status(401).json({ error: 'Sign in before changing your temporary password.' });
      return;
    }

    const uid = decoded.uid;
    const { newPassword } = req.body as { newPassword?: unknown };
    if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 128) {
      res.status(400).json({ error: 'Choose a password with at least 8 characters.' });
      return;
    }

    const [userRecord, profileSnap] = await Promise.all([
      adminAuth.getUser(uid),
      adminDb.collection('users').doc(uid).get(),
    ]);
    const profile = profileSnap.data();
    const registerNumber = String(
      profile?.registerNumber ||
        userRecord.customClaims?.studentRegisterNumber ||
        userRecord.customClaims?.registerNumber ||
        ''
    );

    if (
      !profileSnap.exists ||
      profile?.role !== 'student' ||
      profile.active !== true ||
      !registerNumber
    ) {
      res.status(403).json({ error: 'This account is not an authorized student account.' });
      return;
    }

    const rosterSnap = await adminDb.collection('studentRoster').doc(registerNumber).get();
    const roster = rosterSnap.data();
    if (
      !rosterSnap.exists ||
      roster?.active !== true ||
      roster.linkedUid !== uid ||
      roster.registerNumber !== registerNumber
    ) {
      res.status(403).json({
        error: 'This student account is no longer authorized. Contact your mentor.',
      });
      return;
    }

    await adminAuth.updateUser(uid, { password: newPassword });
    await adminDb.collection('users').doc(uid).update({
      passwordChangeRequired: false,
      passwordUpdatedAt: new Date().toISOString(),
    });
    await adminAuth.setCustomUserClaims(uid, {
      ...(userRecord.customClaims || {}),
      role: 'student',
      registerNumber,
      studentRegisterNumber: registerNumber,
      passwordChangeRequired: false,
    });

    res.json({ completed: true });
  } catch (error) {
    console.error('Student password setup failed:', error);
    res.status(500).json({ error: 'Unable to save your new password. Please try again.' });
  }
});

async function verifyLeadAdminCaller(
  req: Request
): Promise<{ uid: string; name: string; email: string } | null> {
  const decoded = await verifyBearerToken(req);
  if (!decoded) return null;

  const callerEmail = (decoded.email || '').trim().toLowerCase();
  const callerSnap = await adminDb.collection('users').doc(decoded.uid).get();
  const callerProfile = callerSnap.data();
  const isLeadAdmin =
    (decoded.email_verified === true && callerEmail === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) ||
    (callerProfile?.active === true && callerProfile?.role === 'admin');

  if (!isLeadAdmin) return null;
  return {
    uid: decoded.uid,
    name: String(callerProfile?.name || decoded.name || 'Cohort Lead Mentor'),
    email: callerEmail,
  };
}

// Admin-only: list available mentors for student assignment dropdowns.
app.get('/api/admin/mentors', async (req: Request, res: Response) => {
  try {
    const admin = await verifyLeadAdminCaller(req);
    if (!admin) {
      res.status(403).json({ error: 'Only the Lead Admin Mentor can list mentors.' });
      return;
    }

    const snap = await adminDb.collection('users').get();
    const mentors = snap.docs
      .map((d) => d.data())
      .filter((u) => u?.active === true && (u.role === 'mentor' || u.role === 'admin'))
      .map((u) => ({
        uid: String(u.uid || ''),
        name: String(u.name || u.email || 'Mentor'),
        email: String(u.email || ''),
        role: String(u.role || 'mentor'),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));

    res.json({ mentors });
  } catch (error) {
    console.error('List mentors failed:', error);
    res.status(500).json({ error: 'Unable to load mentors.' });
  }
});

// Admin-only: load full cohort data via Admin SDK so Lead Admin sees all students/worksheets immediately.
app.get('/api/admin/dashboard-data', async (req: Request, res: Response) => {
  try {
    const admin = await verifyLeadAdminCaller(req);
    if (!admin) {
      res.status(403).json({ error: 'Only the Lead Admin Mentor can access full cohort data.' });
      return;
    }

    const [rosterSnap, batchesSnap, worksheetsSnap, submissionsSnap, lbSnap, cpSnap] =
      await Promise.all([
        adminDb.collection('studentRoster').limit(500).get(),
        adminDb.collection('batches').limit(100).get(),
        adminDb.collection('worksheets').limit(200).get(),
        adminDb.collection('submissions').limit(500).get(),
        adminDb.collection('leaderboard').limit(500).get(),
        adminDb.collection('conceptProgress').limit(500).get(),
      ]);

    const roster = rosterSnap.docs
      .map((d) => d.data())
      .sort((a, b) =>
        String(a.registerNumber || '').localeCompare(String(b.registerNumber || ''), undefined, {
          numeric: true,
        })
      );
    const batches = batchesSnap.docs
      .map((d) => d.data())
      .sort((a, b) => String(a.batchName || '').localeCompare(String(b.batchName || '')));
    const worksheets = worksheetsSnap.docs
      .map((d) => d.data())
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    const submissions = submissionsSnap.docs.map((d) => d.data());
    const leaderboard = lbSnap.docs
      .map((d) => d.data())
      .sort((a, b) => {
        const diff = Number(b.totalPoints || 0) - Number(a.totalPoints || 0);
        if (diff !== 0) return diff;
        if (Number(b.averageAccuracy || 0) !== Number(a.averageAccuracy || 0)) {
          return Number(b.averageAccuracy || 0) - Number(a.averageAccuracy || 0);
        }
        return String(a.lastSubmittedAt || '').localeCompare(String(b.lastSubmittedAt || ''));
      })
      .map((entry, idx) => ({ ...entry, currentRank: idx + 1 }));
    const conceptProgress = cpSnap.docs.map((d) => d.data());

    res.json({ roster, batches, worksheets, submissions, leaderboard, conceptProgress });
  } catch (error) {
    console.error('Admin dashboard data failed:', error);
    res.status(500).json({ error: 'Unable to load admin cohort data.' });
  }
});

// Admin-only: add a new mentor account under available mentors.
app.post('/api/admin/add-mentor', async (req: Request, res: Response) => {
  try {
    const admin = await verifyLeadAdminCaller(req);
    if (!admin) {
      res.status(403).json({ error: 'Only the Lead Admin Mentor can add new mentors.' });
      return;
    }

    const { name, email, password } = req.body as {
      name?: unknown;
      email?: unknown;
      password?: unknown;
    };

    const cleanName = typeof name === 'string' ? name.trim() : '';
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const cleanPassword = typeof password === 'string' ? password : '';

    if (!cleanName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanPassword.length < 6) {
      res.status(400).json({
        error: 'Provide a valid mentor name, email address, and password (at least 6 characters).',
      });
      return;
    }

    const rosterMatch = await findStudentRosterByEmail(cleanEmail);
    if (rosterMatch) {
      res.status(400).json({
        error: 'This email is already registered in the student roster and cannot be added as a mentor.',
      });
      return;
    }

    let createdUid: string | null = null;
    try {
      const mentorUser = await adminAuth.createUser({
        email: cleanEmail,
        password: cleanPassword,
        displayName: cleanName,
      });
      createdUid = mentorUser.uid;
      await adminAuth.setCustomUserClaims(createdUid, { role: 'mentor' });

      const mentorProfile = {
        uid: createdUid,
        name: cleanName,
        email: cleanEmail,
        registerNumber: '',
        role: 'mentor',
        batchId: '',
        mentorId: createdUid,
        mascaType: 'Unassigned',
        active: true,
        createdAt: new Date().toISOString(),
      };
      await adminDb.collection('users').doc(createdUid).set(mentorProfile);
      res.json({ success: true, mentor: mentorProfile });
    } catch (err) {
      if (createdUid) {
        await adminAuth.deleteUser(createdUid).catch(() => {});
      }
      const code = (err as { code?: string })?.code;
      if (code === 'auth/email-already-exists') {
        res.status(409).json({ error: 'A Firebase account already exists for this email.' });
        return;
      }
      throw err;
    }
  } catch (error) {
    console.error('Add mentor failed:', error);
    res.status(500).json({ error: 'Unable to create mentor account.' });
  }
});

app.post('/api/mentor/provision-students', async (req, res) => {
  try {
    // 1. Verify Firebase login token
    const decodedToken = await verifyBearerToken(req);
    if (!decodedToken) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    // 2. Check mentor/admin profile in Firestore
    const profileRef = adminDb.collection('users').doc(decodedToken.uid);
    const profileSnap = await profileRef.get();

    if (!profileSnap.exists) {
      res.status(403).json({ error: 'User profile not found.' });
      return;
    }

    const profile = profileSnap.data();

    if (
      profile?.active !== true ||
      !['admin', 'mentor'].includes(profile?.role)
    ) {
      res.status(403).json({ error: 'Mentor or admin access required.' });
      return;
    }

    const callerIsAdmin =
      (decodedToken.email_verified === true &&
        (decodedToken.email || '').trim().toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) ||
      profile?.role === 'admin';
    const mentorName = String(profile?.name || 'Mentor');
    const defaultMentorId =
      callerIsAdmin && typeof req.body.defaultMentorId === 'string'
        ? req.body.defaultMentorId.trim()
        : '';

    // Preload mentors map so admin can assign students by mentorId, email, or name
    const mentorsById = new Map<string, { uid: string; name: string; email: string }>();
    const mentorsByEmail = new Map<string, { uid: string; name: string; email: string }>();
    const mentorsByName = new Map<string, { uid: string; name: string; email: string }>();
    if (callerIsAdmin) {
      const usersSnap = await adminDb.collection('users').get();
      usersSnap.docs.forEach((d) => {
        const u = d.data();
        if (u?.active === true && (u.role === 'mentor' || u.role === 'admin')) {
          const item = {
            uid: String(u.uid || d.id),
            name: String(u.name || u.email || 'Mentor'),
            email: String(u.email || '').trim().toLowerCase(),
          };
          mentorsById.set(item.uid, item);
          if (item.email) mentorsByEmail.set(item.email, item);
          mentorsByName.set(item.name.trim().toLowerCase(), item);
        }
      });
    }

    const resolveAssignedMentor = (row: Record<string, unknown>) => {
      if (!callerIsAdmin) {
        return { uid: decodedToken.uid, name: mentorName };
      }
      const rowMentorId = String(row.mentorId || '').trim();
      const rowMentorEmail = String(row.mentorEmail || '').trim().toLowerCase();
      const rowMentorName = String(row.mentorName || '').trim().toLowerCase();

      const found =
        (rowMentorId && mentorsById.get(rowMentorId)) ||
        (rowMentorEmail && mentorsByEmail.get(rowMentorEmail)) ||
        (rowMentorName && mentorsByName.get(rowMentorName)) ||
        (defaultMentorId && mentorsById.get(defaultMentorId)) ||
        null;

      return found ? { uid: found.uid, name: found.name } : { uid: decodedToken.uid, name: mentorName };
    };

    // 3. Validate uploaded rows
    const rows = req.body.rows;

    if (!Array.isArray(rows) || rows.length === 0 || rows.length > 500) {
      res.status(400).json({
        error: 'Upload between 1 and 500 student records.',
      });
      return;
    }

    const results: Array<{
      registerNumber: string;
      studentName?: string;
      success: boolean;
      message: string;
    }> = [];

    // 4. Create student accounts
    for (const row of rows) {
      let createdUid: string | undefined;

      try {
        const registerNumber = String(row.registerNumber || '').trim();
        const studentName = String(row.studentName || '').trim();
        const email = String(row.email || '').trim().toLowerCase();
        const temporaryPassword = String(row.temporaryPassword || '');
        const rawMasca = String(row.mascaType || 'Achiever').trim();
        const mascaType =
          MASCA_TYPES.find((type) => type.toLowerCase() === rawMasca.toLowerCase()) || 'Achiever';
        const batchId = String(row.batchId || '').trim() || 'batch-1';
        const batchName = String(row.batchName || '').trim() || 'Batch 1';

        const validationErrors: string[] = [];
        if (!registerNumber) validationErrors.push('missing register number');
        if (!studentName) validationErrors.push('missing student name');
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) validationErrors.push('invalid or missing email');
        if (temporaryPassword.length < 6) validationErrors.push('temporary password must be at least 6 characters');

        if (validationErrors.length > 0) {
          results.push({
            registerNumber,
            studentName,
            success: false,
            message: `Invalid row: ${validationErrors.join(', ')}.`,
          });
          continue;
        }

        if (!/^[a-zA-Z0-9_-]{1,40}$/.test(registerNumber)) {
          results.push({
            registerNumber,
            studentName,
            success: false,
            message: 'Invalid register number format.',
          });
          continue;
        }

        // Check if register number already exists
        const rosterRef = adminDb
          .collection('studentRoster')
          .doc(registerNumber);

        const existingRoster = await rosterRef.get();

        if (existingRoster.exists) {
          results.push({
            registerNumber,
            studentName,
            success: false,
            message: 'Register number already exists.',
          });
          continue;
        }

        // Check if email is already used in Firebase Auth
        let emailExists = false;
        try {
          await adminAuth.getUserByEmail(email);
          emailExists = true;
        } catch (lookupErr) {
          if ((lookupErr as { code?: string }).code !== 'auth/user-not-found') {
            throw lookupErr;
          }
        }
        if (emailExists) {
          results.push({
            registerNumber,
            studentName,
            success: false,
            message: 'This email is already registered in Firebase Authentication.',
          });
          continue;
        }

        // Create Firebase Auth student
        const studentUser = await adminAuth.createUser({
          email,
          password: temporaryPassword,
          displayName: studentName,
        });

        createdUid = studentUser.uid;

        // Require password change at first login; set both registerNumber and studentRegisterNumber
        // to stay aligned with firestore.rules and Cloud Functions
        await adminAuth.setCustomUserClaims(createdUid, {
          role: 'student',
          registerNumber,
          studentRegisterNumber: registerNumber,
          passwordChangeRequired: true,
        });

        const assignedMentor = resolveAssignedMentor(row);

        // Save Firestore student profile
        await adminDb.collection('users').doc(createdUid).set({
          uid: createdUid,
          name: studentName,
          email,
          role: 'student',
          active: true,
          registerNumber,
          batchId,
          batchName,
          mascaType,
          mentorId: assignedMentor.uid,
          mentorName: assignedMentor.name,
          passwordChangeRequired: true,
          createdAt: new Date().toISOString(),
        });

        // Save roster record
        await rosterRef.set({
          registerNumber,
          studentName,
          email,
          linkedUid: createdUid,
          active: true,
          batchId,
          batchName,
          mascaType,
          mentorId: assignedMentor.uid,
          mentorName: assignedMentor.name,
          createdAt: new Date().toISOString(),
        });

        results.push({
          registerNumber,
          studentName,
          success: true,
          message: 'Student account created.',
        });
      } catch (rowError) {
        // Clean up Auth account if Firestore saving failed
        if (createdUid) {
          try {
            await adminAuth.deleteUser(createdUid);
          } catch {
            console.error('Student account cleanup failed.');
          }
        }

        console.error('Student provisioning failed for a roster row.');

        results.push({
          registerNumber: row.registerNumber || '',
          studentName: row.studentName || '',
          success: false,
          message: 'Account creation failed. Check duplicate email or data.',
        });
      }
    }

    res.json({
      success: true,
      results,
    });

} catch (error) {
  console.error('Student roster provisioning API failed:', error);

  res.status(500).json({
    error: error instanceof Error
      ? error.message
      : 'Unknown server error',
  });
}
});


// Health check
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    service: 'sns-cohort-quest',
    groqConfigured: Boolean(process.env.GROQ_API_KEY),
    firebaseProjectId: firebaseConfig.projectId || null,
  });
});

// 1. System Design Concept Mapping endpoint
app.post('/api/concepts/map', requireAuth, async (req: AuthedRequest, res: Response) => {
  const parsed = ConceptMapRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid concept mapping input.', details: parsed.error.flatten() });
    return;
  }

  const { problemStatement, subject, topic } = parsed.data;

  try {
    const schema = {
      type: 'object',
      properties: {
        mappings: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              problemStatement: { type: 'string' },
              concept: { type: 'string' },
              whyRequired: { type: 'string' },
              realWorldApplication: { type: 'string' },
            },
            required: ['problemStatement', 'concept', 'whyRequired', 'realWorldApplication'],
          },
        },
      },
      required: ['mappings'],
    };

    const result = await callGeminiJson<{
      mappings: Array<{
        problemStatement: string;
        concept: string;
        whyRequired: string;
        realWorldApplication: string;
      }>;
    }>(
      `You are a Principal Systems Architect and educator for SNS Cohort Quest.
Analyze the mentor's real-world problem statement and select ONLY the truly relevant concepts from this exact canonical list:
${SYSTEM_DESIGN_CONCEPTS.join(', ')}.
Rules:
- Never invent facts about the mentor's supplied problem statement.
- Select between 4 and 12 strictly relevant concepts.
- Use exact concept names from the list above.
- Keep explanations crisp, practical, and grounded in production engineering.`,
      `Subject: ${subject || 'System Design'}\nTopic: ${topic || 'Problem Statement Analysis'}\nProblem Statement:\n${problemStatement}`,
      schema
    );

    const allowedSet = new Set<string>(SYSTEM_DESIGN_CONCEPTS);
    const cleaned = (result.mappings || [])
      .filter((m) => allowedSet.has(m.concept))
      .slice(0, 20);

    res.json({ mappings: cleaned });
  } catch (err: unknown) {
    console.error('Concept mapping failed:', err);
    const message = err instanceof Error ? err.message : 'Failed to map system design concepts.';
    res.status(502).json({ error: message });
  }
});

// Helper to generate a single MASCA version via Gemini
async function generateMascaVersion(
  params: z.infer<typeof GenerateWorksheetSchema>,
  mascaType: MascaType
) {
  const conceptsList =
    params.mappedConcepts.length > 0
      ? params.mappedConcepts.map((c) => `- ${c.concept}: ${c.whyRequired}`).join('\n')
      : params.topic;

  const isTimed = mascaType === 'Competitor';

  const schema = {
    type: 'object',
    properties: {
      questions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            index: { type: 'integer' },
            type: { type: 'string' },
            prompt: { type: 'string' },
            scenario: { type: 'string' },
            options: { type: 'array', items: { type: 'string' } },
            conceptTag: { type: 'string' },
            marks: { type: 'integer' },
            timeLimitSeconds: { type: 'integer' },
            correctAnswer: { type: 'string' },
            acceptableKeywords: { type: 'array', items: { type: 'string' } },
            explanation: { type: 'string' },
          },
          required: ['id', 'index', 'type', 'prompt', 'conceptTag', 'marks', 'correctAnswer', 'explanation'],
        },
      },
    },
    required: ['questions'],
  };

  const systemInstruction = `You are an expert curriculum designer for SNS Cohort Quest creating an adaptive daily worksheet for the "${mascaType}" MASCA learner type.

Learning approach for ${mascaType}:
${MASCA_GUIDELINES[mascaType]}

STRICT PEDAGOGICAL RULES:
1. Generate EXACTLY ${params.questionCount} questions (never exceed 20).
2. Cover the SAME core learning objectives and equivalent difficulty (${params.difficulty}) as every other MASCA version.
3. Adapt the framing/approach to match ${mascaType}, NOT the underlying core concept. Do not stereotype or reduce rigor.
4. Distribute question types from: ${params.questionTypes.join(', ')}.
5. For every "MCQ", "Concept Identification", or "Architecture Selection" question, provide EXACTLY 4 distinct options in the "options" array, and "correctAnswer" MUST match one of those 4 option strings verbatim.
6. For open-ended types ("Short Answer", "Scenario-Based Questions", "Problem Solving", "Debugging Scenarios", "Real-World Decision Making", "Match the Concepts"), provide an authoritative concise "correctAnswer", 3-6 "acceptableKeywords" for rubric grading, and leave "options" empty ([]).
7. Every question must include a realistic production/industry "scenario" when appropriate and a clear concept-based "explanation" explaining WHY the correct answer is right.
8. Do NOT invent unstated facts about the mentor's problem statement.
9. Set "marks" to 10 for every question so scoring is equivalent across all 5 MASCA versions.
10. Set "id" sequentially as "q1", "q2", ..., "q${params.questionCount}".
11. Write EVERY question in SIMPLE, clear everyday English as a practical real-world application scenario — for example: "On a heavy rain day, 1000 office users book an Ola cab at the same time and suddenly the app crashes. What would you do?" Avoid heavy jargon or confusing wording.
${isTimed ? '12. Because this is the Competitor version, include a realistic "timeLimitSeconds" (e.g. 60-150) on each question.' : ''}`;

  const prompt = `Worksheet Title: ${params.title}
Subject: ${params.subject}
Topic: ${params.topic}
Difficulty: ${params.difficulty}
Learning Objectives: ${params.learningObjectives || 'Master core system design concepts and practical trade-offs.'}
Design Thinking Playbook Context: ${params.playbook || 'Apply empathy, problem framing, ideation, and validation.'}
Mentor Problem Statement: ${params.problemStatement || 'Use realistic software engineering scenarios aligned with the topic.'}
Mapped System Design Concepts:
${conceptsList}`;

  const raw = await callGeminiJson<{
    questions: Array<{
      id: string;
      index: number;
      type: string;
      prompt: string;
      scenario?: string;
      options?: string[];
      conceptTag: string;
      marks: number;
      timeLimitSeconds?: number;
      correctAnswer: string;
      acceptableKeywords?: string[];
      explanation: string;
    }>;
  }>(systemInstruction, prompt, schema);

  const items = (raw.questions || []).slice(0, params.questionCount);
  const questions = items.map((q, idx) => ({
    id: `q${idx + 1}`,
    index: idx + 1,
    type: q.type,
    prompt: q.prompt,
    scenario: q.scenario || '',
    options: Array.isArray(q.options) && q.options.length > 0 ? q.options.slice(0, 4) : undefined,
    conceptTag: q.conceptTag || params.topic,
    marks: 10,
    ...(q.timeLimitSeconds ? { timeLimitSeconds: q.timeLimitSeconds } : {}),
  }));

  const answerKey: Record<string, string> = {};
  const explanations: Record<string, string> = {};
  const rubrics: Record<string, string[]> = {};

  items.forEach((q, idx) => {
    const qId = `q${idx + 1}`;
    answerKey[qId] = q.correctAnswer;
    explanations[qId] = q.explanation;
    rubrics[qId] = Array.isArray(q.acceptableKeywords) ? q.acceptableKeywords : [];
  });

  const sealedEnvelope = sealAnswerEnvelope({
    worksheetId: params.worksheetId,
    mascaType,
    answerKey,
    explanations,
    rubrics,
  });

  return {
    mascaType,
    questions,
    answerKey,
    explanations,
    rubrics,
    sealedEnvelope,
  };
}

// 2. Generate all 5 MASCA versions (or a single targeted MASCA version for regeneration)
app.post('/api/worksheets/generate', requireAuth, async (req: AuthedRequest, res: Response) => {
  const parsed = GenerateWorksheetSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid worksheet generation request.', details: parsed.error.flatten() });
    return;
  }

  const params = parsed.data;
  const targets: MascaType[] = params.targetMasca ? [params.targetMasca] : [...MASCA_TYPES];

  try {
    // Generate in parallel for speed across all 5 MASCA types
    const versions = await Promise.all(targets.map((m) => generateMascaVersion(params, m)));
    res.json({ versions });
  } catch (err: unknown) {
    console.error('Worksheet generation failed:', err);
    const message = err instanceof Error ? err.message : 'Failed to generate adaptive worksheets.';
    res.status(502).json({ error: message });
  }
});

// 3. Re-seal edited answer keys and explanations when a mentor updates a worksheet version
app.post('/api/worksheets/seal', requireAuth, (req: AuthedRequest, res: Response) => {
  const parsed = SealRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid seal payload.', details: parsed.error.flatten() });
    return;
  }
  const { worksheetId, mascaType, answerKey, explanations, rubrics } = parsed.data;
  const sealedEnvelope = sealAnswerEnvelope({
    worksheetId,
    mascaType,
    answerKey,
    explanations,
    rubrics,
  });
  res.json({ sealedEnvelope });
});

// 4. Secure automated evaluation endpoint
app.post('/api/worksheets/evaluate', requireAuth, async (req: AuthedRequest, res: Response) => {
  if (!(await hasAuthorizedStudentRoster(req))) {
    res.status(403).json({ error: 'Student roster authorization is required before worksheet evaluation.' });
    return;
  }

  const parsed = EvaluateRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid evaluation payload.', details: parsed.error.flatten() });
    return;
  }

  const { worksheetId, mascaType, sealedEnvelope, questions, answers, deadline, submittedAt, currentStreak } =
    parsed.data;
  const pointsConfig = parsed.data.pointsConfig ?? {
    submissionBonus: 50,
    perCorrectAnswer: 10,
    fullScoreBonus: 50,
    onTimeBonus: 20,
    streakBonusPerDay: 5,
  };

  let payload: SealedPayload;
  try {
    payload = openAnswerEnvelope(sealedEnvelope, worksheetId, mascaType);
  } catch (err) {
    console.warn('Sealed envelope verification failed; falling back to Firestore worksheetKeys:', err);
    try {
      const keyDoc = await adminDb
        .collection('worksheetKeys')
        .doc(`${worksheetId}_${mascaType}`)
        .get();
      if (!keyDoc.exists) {
        throw new Error('Worksheet key document not found.');
      }
      const keyData = keyDoc.data() as {
        answerKey?: Record<string, string>;
        explanations?: Record<string, string>;
        rubrics?: Record<string, string[]>;
      };
      payload = {
        worksheetId,
        mascaType,
        answerKey: keyData.answerKey || {},
        explanations: keyData.explanations || {},
        rubrics: keyData.rubrics || {},
      };
    } catch (fallbackErr) {
      console.error('Fallback worksheetKeys lookup failed:', fallbackErr);
      res.status(400).json({
        error:
          'This worksheet answer envelope could not be verified. Please ask your mentor to re-save the worksheet.',
      });
      return;
    }
  }

  const results: Array<{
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
  }> = [];

  const openEndedToGrade: Array<{
    idx: number;
    questionId: string;
    prompt: string;
    expectedAnswer: string;
    keywords: string[];
    studentAnswer: string;
    maxMarks: number;
  }> = [];

  questions.forEach((q, idx) => {
    const studentAnswer = (answers[q.id] || '').trim();
    const correctAnswer = (payload.answerKey[q.id] || '').trim();
    const explanation = payload.explanations[q.id] || '';
    const isObjective = Array.isArray(q.options) && q.options.length > 0;

    if (isObjective) {
      const isCorrect =
        studentAnswer.length > 0 && studentAnswer.toLowerCase() === correctAnswer.toLowerCase();
      results.push({
        questionId: q.id,
        conceptTag: q.conceptTag,
        prompt: q.prompt,
        type: q.type,
        studentAnswer,
        correctAnswer,
        isCorrect,
        marksAwarded: isCorrect ? q.marks : 0,
        maxMarks: q.marks,
        explanation,
      });
    } else {
      // Queue open-ended response for Gemini rubric evaluation
      results.push({
        questionId: q.id,
        conceptTag: q.conceptTag,
        prompt: q.prompt,
        type: q.type,
        studentAnswer,
        correctAnswer,
        isCorrect: false,
        marksAwarded: 0,
        maxMarks: q.marks,
        explanation,
      });
      if (studentAnswer.length > 0) {
        openEndedToGrade.push({
          idx,
          questionId: q.id,
          prompt: q.prompt,
          expectedAnswer: correctAnswer,
          keywords: payload.rubrics?.[q.id] || [],
          studentAnswer,
          maxMarks: q.marks,
        });
      }
    }
  });

  // Grade open-ended responses with Gemini (fallback to keyword matching only if API fails)
  if (openEndedToGrade.length > 0) {
    try {
      const gradeSchema = {
        type: 'object',
        properties: {
          evaluations: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                questionId: { type: 'string' },
                isCorrect: { type: 'boolean' },
                marksAwarded: { type: 'number' },
                feedback: { type: 'string' },
              },
              required: ['questionId', 'isCorrect', 'marksAwarded', 'feedback'],
            },
          },
        },
        required: ['evaluations'],
      };

      const graded = await callGeminiJson<{
        evaluations: Array<{
          questionId: string;
          isCorrect: boolean;
          marksAwarded: number;
          feedback: string;
        }>;
      }>(
        `You are a fair, rigorous technical evaluator grading open-ended engineering answers for SNS Cohort Quest.
Award marks from 0 to maxMarks based on conceptual accuracy, practical reasoning, and alignment with the expected answer and key concepts.
Mark isCorrect = true if the student earns at least 60% of maxMarks. Provide 1-2 sentences of constructive feedback.`,
        JSON.stringify(openEndedToGrade),
        gradeSchema
      );

      const evalMap = new Map(graded.evaluations.map((e) => [e.questionId, e]));
      openEndedToGrade.forEach((item) => {
        const ev = evalMap.get(item.questionId);
        if (ev) {
          const clampedMarks = Math.max(0, Math.min(item.maxMarks, Math.round(ev.marksAwarded)));
          results[item.idx].marksAwarded = clampedMarks;
          results[item.idx].isCorrect = Boolean(ev.isCorrect || clampedMarks >= item.maxMarks * 0.6);
          results[item.idx].feedback = ev.feedback;
        }
      });
    } catch (err) {
      console.error('Groq open-ended grading error, using rubric keyword evaluation:', err);
      openEndedToGrade.forEach((item) => {
        const lowerAns = item.studentAnswer.toLowerCase();
        const hits = item.keywords.filter((k) => lowerAns.includes(k.toLowerCase())).length;
        const ratio = item.keywords.length > 0 ? hits / item.keywords.length : lowerAns.length > 25 ? 0.6 : 0.2;
        const awarded = Math.round(Math.min(1, ratio) * item.maxMarks);
        results[item.idx].marksAwarded = awarded;
        results[item.idx].isCorrect = awarded >= item.maxMarks * 0.6;
        results[item.idx].feedback =
          awarded >= item.maxMarks * 0.6
            ? 'Core concepts identified.'
            : 'Review the reference explanation to strengthen key technical details.';
      });
    }
  }

  const totalMarks = results.reduce((sum, r) => sum + r.maxMarks, 0);
  const score = results.reduce((sum, r) => sum + r.marksAwarded, 0);
  const correctCount = results.filter((r) => r.isCorrect).length;
  const accuracy = totalMarks > 0 ? Math.round((score / totalMarks) * 100) : 0;

  const isOnTime = !deadline || new Date(submittedAt).getTime() <= new Date(deadline).getTime();
  const isFullScore = totalMarks > 0 && score === totalMarks;

  const bonusBreakdown = {
    submission: pointsConfig.submissionBonus,
    correctAnswers: correctCount * pointsConfig.perCorrectAnswer,
    fullScore: isFullScore ? pointsConfig.fullScoreBonus : 0,
    onTime: isOnTime ? pointsConfig.onTimeBonus : 0,
    streak: Math.min(currentStreak, 14) * pointsConfig.streakBonusPerDay,
  };

  const pointsEarned =
    bonusBreakdown.submission +
    bonusBreakdown.correctAnswers +
    bonusBreakdown.fullScore +
    bonusBreakdown.onTime +
    bonusBreakdown.streak;

  const studentId = req.authUser?.uid || 'unknown';
  const receiptSignature = signEvaluationReceipt({
    studentId,
    worksheetId,
    score,
    pointsEarned,
    submittedAt,
  });

  // Persist evaluated submission, leaderboard, and concept progress via Admin SDK
  // so client Firestore permission issues can never block normal submit or tab-switch auto-submit.
  const evaluatedAt = new Date().toISOString();
  const autoSubmitted = req.body.autoSubmitted === true;
  const autoSubmittedReason =
    typeof req.body.autoSubmittedReason === 'string'
      ? req.body.autoSubmittedReason.slice(0, 160)
      : '';
  try {
    const [profileSnap, wsSnap, lbSnap] = await Promise.all([
      adminDb.collection('users').doc(studentId).get(),
      adminDb.collection('worksheets').doc(worksheetId).get(),
      adminDb.collection('leaderboard').doc(studentId).get(),
    ]);
    const stuProfile = profileSnap.data() || {};
    const wsData = wsSnap.data() || {};
    const existingLb = lbSnap.exists ? (lbSnap.data() as Record<string, unknown>) : null;
    const submissionId = `${worksheetId}_${studentId}`;

    await adminDb
      .collection('submissions')
      .doc(submissionId)
      .set(
        {
          submissionId,
          worksheetId,
          worksheetTitle: String(wsData.title || req.body.worksheetTitle || ''),
          versionId: `${worksheetId}_${mascaType}`,
          studentId,
          studentName: String(stuProfile.name || ''),
          registerNumber: String(stuProfile.registerNumber || ''),
          batchId: String(stuProfile.batchId || ''),
          batchName: String(stuProfile.batchName || ''),
          mentorId: String(wsData.createdBy || stuProfile.mentorId || ''),
          mascaType,
          answers,
          score,
          totalMarks,
          correctCount,
          totalQuestions: results.length,
          pointsEarned,
          bonusBreakdown,
          accuracy,
          questionResults: results,
          receiptSignature,
          ...(autoSubmitted ? { autoSubmitted: true } : {}),
          ...(autoSubmittedReason ? { autoSubmittedReason } : {}),
          status: 'Evaluated',
          startedAt:
            typeof req.body.startedAt === 'string' && req.body.startedAt
              ? req.body.startedAt
              : submittedAt,
          submittedAt,
          evaluatedAt,
        },
        { merge: true }
      );

    // Update leaderboard entry
    const nowDate = new Date(submittedAt);
    const prevLast = typeof existingLb?.lastSubmittedAt === 'string' ? existingLb.lastSubmittedAt : '';
    const prevDate = prevLast ? new Date(prevLast) : null;
    let streak = 1;
    let sameDay = false;
    let sameWeek = false;
    if (prevDate && !Number.isNaN(prevDate.getTime())) {
      const diffDays = Math.floor(
        (Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), nowDate.getUTCDate()) -
          Date.UTC(prevDate.getUTCFullYear(), prevDate.getUTCMonth(), prevDate.getUTCDate())) /
          86400000
      );
      if (diffDays === 0) {
        streak = Math.max(1, Number(existingLb?.streak || 1));
        sameDay = true;
        sameWeek = true;
      } else if (diffDays === 1) {
        streak = Number(existingLb?.streak || 0) + 1;
        sameWeek = true;
      } else {
        streak = 1;
        sameWeek = diffDays < 7;
      }
    }
    const prevCompleted = Number(existingLb?.worksheetsCompleted || 0);
    const prevAvg = Number(existingLb?.averageAccuracy || 0);
    const nextCompleted = prevCompleted + 1;
    const nextAvg = Math.round((prevAvg * prevCompleted + accuracy) / nextCompleted);

    await adminDb
      .collection('leaderboard')
      .doc(studentId)
      .set(
        {
          studentId,
          studentName: String(stuProfile.name || ''),
          registerNumber: String(stuProfile.registerNumber || ''),
          batchId: String(stuProfile.batchId || ''),
          batchName: String(stuProfile.batchName || 'Unassigned'),
          mentorId: String(stuProfile.mentorId || wsData.createdBy || ''),
          mascaType: String(stuProfile.mascaType || mascaType),
          totalPoints: Number(existingLb?.totalPoints || 0) + pointsEarned,
          dailyPoints: (sameDay ? Number(existingLb?.dailyPoints || 0) : 0) + pointsEarned,
          weeklyPoints: (sameWeek ? Number(existingLb?.weeklyPoints || 0) : 0) + pointsEarned,
          worksheetsCompleted: nextCompleted,
          averageAccuracy: nextAvg,
          currentRank: Number(existingLb?.currentRank || 1),
          streak,
          lastSubmittedAt: submittedAt,
        },
        { merge: true }
      );

    // Update concept-level progress
    const byConcept = new Map<string, { attempts: number; correct: number }>();
    results.forEach((qr) => {
      const key = qr.conceptTag || 'General';
      const curr = byConcept.get(key) || { attempts: 0, correct: 0 };
      curr.attempts += 1;
      if (qr.isCorrect) curr.correct += 1;
      byConcept.set(key, curr);
    });
    for (const [conceptId, delta] of byConcept.entries()) {
      const progressId = `${studentId}_${conceptId}`
        .trim()
        .replace(/[^a-zA-Z0-9_-]/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 120);
      const pRef = adminDb.collection('conceptProgress').doc(progressId);
      const pSnap = await pRef.get();
      const prev = pSnap.exists ? pSnap.data() : null;
      const attempts = Number(prev?.attempts || 0) + delta.attempts;
      const correctAnswers = Number(prev?.correctAnswers || 0) + delta.correct;
      const cpAccuracy = attempts > 0 ? Math.round((correctAnswers / attempts) * 100) : 0;
      const masteryLevel =
        cpAccuracy >= 85
          ? 'Mastered'
          : cpAccuracy >= 65
            ? 'Proficient'
            : cpAccuracy >= 40
              ? 'Developing'
              : 'Emerging';
      await pRef.set(
        {
          progressId,
          studentId,
          conceptId,
          attempts,
          correctAnswers,
          accuracy: cpAccuracy,
          masteryLevel,
        },
        { merge: true }
      );
    }
  } catch (persistErr) {
    console.error('Server-side submission persistence failed:', persistErr);
    res.status(500).json({ error: 'Unable to save evaluated submission. Please try again.' });
    return;
  }

  res.json({
    score,
    totalMarks,
    correctCount,
    totalQuestions: results.length,
    accuracy,
    pointsEarned,
    bonusBreakdown,
    questionResults: results,
    receiptSignature,
    persisted: true,
    evaluatedAt,
  });
});

// ---- Vite Dev Middleware or Static Production Build ----
async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SNS Cohort Quest server listening on http://localhost:${PORT}`);
  });
}

export { app };

if (!process.env.VERCEL) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
