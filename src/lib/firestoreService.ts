import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { auth, db, functions, handleFirestoreError, OperationType } from './firebase';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  computeMastery,
  sanitizeId,
  type Batch,
  type ConceptProgress,
  type GeneratedVersionPayload,
  type LeaderboardEntry,
  type MascaType,
  type QuestionEvaluationResult,
  type StudentRosterEntry,
  type Submission,
  type UserProfile,
  type Worksheet,
  type WorksheetKey,
  type WorksheetVersion,
} from '../types';

// ---- Users ----
export async function getUserProfile(uid: string): Promise<UserProfile | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDocFromServer(doc(db, 'users', uid));
    return snap.exists() ? (snap.data() as UserProfile) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function createOrSyncUserProfile(profile: UserProfile): Promise<void> {
  const path = `users/${profile.uid}`;
  try {
    await setDoc(doc(db, 'users', profile.uid), profile, { merge: false });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateOwnDisplayName(name: string): Promise<string> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Authentication required.');
  }
  const idToken = await currentUser.getIdToken(true);
  const response = await fetch('/api/profile/update-name', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ name }),
  });
  const payload = (await response.json().catch(() => ({}))) as {
    name?: string;
    error?: string;
  };
  if (!response.ok || !payload.name) {
    throw new Error(payload.error || 'Unable to update name.');
  }
  return payload.name;
}

export async function updateUserProfile(
  uid: string,
  updates: Partial<Pick<UserProfile, 'name' | 'registerNumber' | 'batchId' | 'mentorId' | 'mascaType' | 'active'>>
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), updates);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export function isBootstrappedAdmin(email?: string | null, emailVerified?: boolean): boolean {
  return Boolean(emailVerified && email && email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase());
}

// ---- Batches ----
export async function listBatchesForMentor(mentorId: string, isAdmin: boolean): Promise<Batch[]> {
  const path = 'batches';
  try {
    const q = isAdmin
      ? query(collection(db, path), limit(100))
      : query(collection(db, path), where('mentorId', '==', mentorId), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Batch).sort((a, b) => a.batchName.localeCompare(b.batchName));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listAllBatches(): Promise<Batch[]> {
  const path = 'batches';
  try {
    const q = query(collection(db, path), where('mentorId', '!=', ''), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Batch).sort((a, b) => a.batchName.localeCompare(b.batchName));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveBatch(batch: Batch): Promise<void> {
  const path = `batches/${batch.batchId}`;
  try {
    await setDoc(doc(db, 'batches', batch.batchId), batch, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteBatchDoc(batchId: string): Promise<void> {
  const path = `batches/${batchId}`;
  try {
    await deleteDoc(doc(db, 'batches', batchId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ---- Role Verification (Admin SDK backed) ----
export async function verifyMentorAccess(): Promise<UserProfile> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Authentication required.');
  }
  const idToken = await currentUser.getIdToken(true);
  const response = await fetch('/api/auth/verify-mentor', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
  });
  const payload = (await response.json().catch(() => ({}))) as {
    profile?: UserProfile;
    error?: string;
  };
  if (!response.ok || !payload.profile) {
    throw new Error(payload.error || 'Access denied. Mentor privileges are required.');
  }
  return payload.profile;
}

export interface StudentGoogleVerificationResult {
  authorized: boolean;
  passwordChangeRequired: boolean;
  claimsUpdated: boolean;
  profile: UserProfile;
}

export async function verifyStudentGoogleAccess(): Promise<StudentGoogleVerificationResult> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Authentication required.');
  }
  const idToken = await currentUser.getIdToken(true);
  const response = await fetch('/api/auth/verify-student', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
  });
  const payload = (await response.json().catch(() => ({}))) as Partial<StudentGoogleVerificationResult> & {
    error?: string;
  };
  if (!response.ok || !payload.authorized || !payload.profile) {
    throw new Error(
      payload.error ||
        'Access Denied. Your email is not present in the authorized student roster. Please contact your mentor.'
    );
  }
  return {
    authorized: true,
    passwordChangeRequired: Boolean(payload.passwordChangeRequired),
    claimsUpdated: Boolean(payload.claimsUpdated),
    profile: payload.profile,
  };
}

export interface MentorOption {
  uid: string;
  name: string;
  email: string;
  role: string;
}

export async function listAvailableMentors(): Promise<MentorOption[]> {
  const currentUser = auth.currentUser;
  if (!currentUser) return [];
  const idToken = await currentUser.getIdToken();
  const response = await fetch('/api/admin/mentors', {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  const payload = (await response.json().catch(() => ({}))) as {
    mentors?: MentorOption[];
    error?: string;
  };
  if (!response.ok) {
    throw new Error(payload.error || 'Unable to load mentors.');
  }
  return payload.mentors || [];
}

export interface AdminDashboardData {
  roster: StudentRosterEntry[];
  batches: Batch[];
  worksheets: Worksheet[];
  submissions: Submission[];
  leaderboard: LeaderboardEntry[];
  conceptProgress: ConceptProgress[];
}

export async function fetchAdminDashboardData(): Promise<AdminDashboardData> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Authentication required.');
  }
  const idToken = await currentUser.getIdToken();
  const response = await fetch('/api/admin/dashboard-data', {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  const payload = (await response.json().catch(() => ({}))) as Partial<AdminDashboardData> & {
    error?: string;
  };
  if (!response.ok) {
    throw new Error(payload.error || 'Unable to load admin cohort data.');
  }
  return {
    roster: payload.roster || [],
    batches: payload.batches || [],
    worksheets: payload.worksheets || [],
    submissions: payload.submissions || [],
    leaderboard: payload.leaderboard || [],
    conceptProgress: payload.conceptProgress || [],
  };
}

// ---- Student Roster (Admin SDK account provisioning) ----
export interface StudentProvisioningRow {
  registerNumber: string;
  studentName: string;
  email: string;
  temporaryPassword: string;
  mascaType?: string;
  batchId?: string;
  batchName?: string;
  mentorId?: string;
  mentorEmail?: string;
  mentorName?: string;
}

export interface StudentProvisioningResult {
  success: boolean;
  results: Array<{
    registerNumber: string;
    studentName?: string;
    success: boolean;
    message: string;
  }>;
}

export async function provisionStudentRoster(
  rows: StudentProvisioningRow[],
  defaultMentorId?: string
): Promise<StudentProvisioningResult> {
  const currentUser = auth.currentUser;

  if (!currentUser) {
    throw new Error('Please login as mentor first.');
  }

  const idToken = await currentUser.getIdToken();

  const response = await fetch('/api/mentor/provision-students', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ rows, defaultMentorId }),
  });

  const result = await response.json();

  if (!response.ok) {
    throw new Error(result.error || 'Student provisioning failed.');
  }

  return result as StudentProvisioningResult;
}



export async function completeStudentPasswordSetup(newPassword: string): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Sign in before changing your temporary password.');
  }
  const idToken = await currentUser.getIdToken(true);
  const response = await fetch('/api/auth/student-complete-password', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ newPassword }),
  });
  const payload = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) {
    throw new Error(payload.error || 'Unable to save your new password.');
  }
}

export async function addMentorAccount(params: {
  name: string;
  email: string;
  password: string;
}): Promise<UserProfile> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Lead Admin authentication required.');
  }
  const idToken = await currentUser.getIdToken(true);
  const response = await fetch('/api/admin/add-mentor', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(params),
  });
  const payload = (await response.json().catch(() => ({}))) as {
    mentor?: UserProfile;
    error?: string;
  };
  if (!response.ok || !payload.mentor) {
    throw new Error(payload.error || 'Unable to create mentor account.');
  }
  return payload.mentor;
}

export async function signInStudentByRegister(
  registerNumber: string,
  password: string,
  _firebaseApiKey: string
): Promise<string> {
  const response = await fetch('/api/auth/student-login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ registerNumber, password }),
  });
  const payload = (await response.json().catch(() => ({}))) as {
    customToken?: string;
    error?: string;
  };
  if (!response.ok || !payload.customToken) {
    throw new Error(
      payload.error ||
        'Access Denied. Your Register Number is not present in the authorized student roster. Please contact your mentor.'
    );
  }
  return payload.customToken;
}

export async function listRosterForMentor(
  mentorId: string,
  isAdmin: boolean
): Promise<StudentRosterEntry[]> {
  const path = 'studentRoster';
  try {
    const q = isAdmin
      ? query(collection(db, path), limit(500))
      : query(collection(db, path), where('mentorId', '==', mentorId), limit(500));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as StudentRosterEntry)
      .sort((a, b) => a.registerNumber.localeCompare(b.registerNumber, undefined, { numeric: true }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveRosterEntry(entry: StudentRosterEntry): Promise<void> {
  const safeReg = sanitizeId(entry.registerNumber);
  const clean: StudentRosterEntry = { ...entry, registerNumber: safeReg };
  const path = `studentRoster/${safeReg}`;
  try {
    await setDoc(doc(db, 'studentRoster', safeReg), clean, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function bulkSaveRosterEntries(entries: StudentRosterEntry[]): Promise<void> {
  const path = 'studentRoster';
  try {
    const chunkSize = 400;
    for (let i = 0; i < entries.length; i += chunkSize) {
      const batch = writeBatch(db);
      entries.slice(i, i + chunkSize).forEach((entry) => {
        const safeReg = sanitizeId(entry.registerNumber);
        batch.set(doc(db, 'studentRoster', safeReg), { ...entry, registerNumber: safeReg }, { merge: true });
      });
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteRosterEntry(registerNumber: string): Promise<void> {
  const safeReg = sanitizeId(registerNumber);
  const path = `studentRoster/${safeReg}`;
  try {
    await deleteDoc(doc(db, 'studentRoster', safeReg));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ---- Worksheets & MASCA Versions ----
export async function listWorksheetsForMentor(
  mentorId: string,
  isAdmin: boolean
): Promise<Worksheet[]> {
  const path = 'worksheets';
  try {
    const q = isAdmin
      ? query(collection(db, path), limit(200))
      : query(collection(db, path), where('createdBy', '==', mentorId), limit(200));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as Worksheet)
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listPublishedWorksheetsForStudent(
  batchId: string,
  studentUid: string,
  registerNumber: string,
  mentorId?: string
): Promise<Worksheet[]> {
  const path = 'worksheets';
  try {
    const q = query(collection(db, path), where('published', '==', true), limit(200));
    const snap = await getDocs(q);
    const all = snap.docs.map((d) => d.data() as Worksheet);
    return all
      .filter((w) => {
        if (mentorId && w.createdBy && w.createdBy !== mentorId) return false;
        const noRestrictions =
          (!w.assignedBatchIds || w.assignedBatchIds.length === 0) &&
          (!w.assignedStudentIds || w.assignedStudentIds.length === 0);
        if (noRestrictions) return true;
        if (batchId && w.assignedBatchIds?.includes(batchId)) return true;
        if (w.assignedStudentIds?.includes(studentUid)) return true;
        if (registerNumber && w.assignedStudentIds?.includes(registerNumber)) return true;
        return false;
      })
      .sort((a, b) => (b.date || b.createdAt).localeCompare(a.date || a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveWorksheetWithVersions(
  worksheet: Worksheet,
  generatedVersions: GeneratedVersionPayload[]
): Promise<void> {
  const path = `worksheets/${worksheet.worksheetId}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'worksheets', worksheet.worksheetId), worksheet, { merge: true });
    const now = new Date().toISOString();

    for (const v of generatedVersions) {
      const versionId = `${worksheet.worksheetId}_${v.mascaType}`;
      const versionDoc: WorksheetVersion = {
        versionId,
        worksheetId: worksheet.worksheetId,
        mascaType: v.mascaType,
        createdBy: worksheet.createdBy,
        questions: v.questions,
        sealedEnvelope: v.sealedEnvelope,
        createdAt: now,
      };
      const keyDoc: WorksheetKey = {
        versionId,
        worksheetId: worksheet.worksheetId,
        mascaType: v.mascaType,
        createdBy: worksheet.createdBy,
        answerKey: v.answerKey,
        explanations: v.explanations,
        rubrics: v.rubrics,
        createdAt: now,
      };
      batch.set(doc(db, 'worksheetVersions', versionId), versionDoc, { merge: true });
      batch.set(doc(db, 'worksheetKeys', versionId), keyDoc, { merge: true });
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateWorksheetPublishState(
  worksheetId: string,
  published: boolean
): Promise<void> {
  const path = `worksheets/${worksheetId}`;
  try {
    await updateDoc(doc(db, 'worksheets', worksheetId), { published });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteWorksheetDoc(worksheetId: string): Promise<void> {
  const path = `worksheets/${worksheetId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'worksheets', worksheetId));
    (['Maverick', 'Achiever', 'Socializer', 'Competitor', 'Adventurer'] as MascaType[]).forEach(
      (masca) => {
        const vid = `${worksheetId}_${masca}`;
        batch.delete(doc(db, 'worksheetVersions', vid));
        batch.delete(doc(db, 'worksheetKeys', vid));
      }
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function getWorksheetVersion(
  worksheetId: string,
  mascaType: MascaType
): Promise<WorksheetVersion | null> {
  const versionId = `${worksheetId}_${mascaType}`;
  const path = `worksheetVersions/${versionId}`;
  try {
    const snap = await getDoc(doc(db, 'worksheetVersions', versionId));
    return snap.exists() ? (snap.data() as WorksheetVersion) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function getWorksheetKey(
  worksheetId: string,
  mascaType: MascaType
): Promise<WorksheetKey | null> {
  const versionId = `${worksheetId}_${mascaType}`;
  const path = `worksheetKeys/${versionId}`;
  try {
    const snap = await getDoc(doc(db, 'worksheetKeys', versionId));
    return snap.exists() ? (snap.data() as WorksheetKey) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

// ---- Submissions ----
export async function getSubmission(worksheetId: string, studentId: string): Promise<Submission | null> {
  const submissionId = `${worksheetId}_${studentId}`;
  const path = `submissions/${submissionId}`;
  try {
    const snap = await getDoc(doc(db, 'submissions', submissionId));
    return snap.exists() ? (snap.data() as Submission) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function listSubmissionsForStudent(studentId: string): Promise<Submission[]> {
  const path = 'submissions';
  try {
    const q = query(collection(db, path), where('studentId', '==', studentId), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Submission);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listSubmissionsForMentor(
  mentorId: string,
  isAdmin: boolean
): Promise<Submission[]> {
  const path = 'submissions';
  try {
    const q = isAdmin
      ? query(collection(db, path), limit(500))
      : query(collection(db, path), where('mentorId', '==', mentorId), limit(500));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Submission);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createOrStartSubmission(sub: Submission): Promise<void> {
  const path = `submissions/${sub.submissionId}`;
  try {
    await setDoc(doc(db, 'submissions', sub.submissionId), sub, { merge: false });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function saveDraftAnswers(
  submissionId: string,
  answers: Record<string, string>
): Promise<void> {
  const path = `submissions/${submissionId}`;
  try {
    await updateDoc(doc(db, 'submissions', submissionId), { answers });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function finalizeEvaluatedSubmission(
  submission: Submission,
  profile: UserProfile,
  existingLb: LeaderboardEntry | null,
  questionResults: QuestionEvaluationResult[]
): Promise<LeaderboardEntry> {
  const subPath = `submissions/${submission.submissionId}`;
  try {
    await updateDoc(doc(db, 'submissions', submission.submissionId), {
      answers: submission.answers,
      score: submission.score,
      totalMarks: submission.totalMarks,
      correctCount: submission.correctCount,
      totalQuestions: submission.totalQuestions,
      pointsEarned: submission.pointsEarned,
      bonusBreakdown: submission.bonusBreakdown,
      accuracy: submission.accuracy,
      questionResults: submission.questionResults,
      receiptSignature: submission.receiptSignature,
      ...(submission.autoSubmitted ? { autoSubmitted: true } : {}),
      ...(submission.autoSubmittedReason
        ? { autoSubmittedReason: submission.autoSubmittedReason }
        : {}),
      status: 'Evaluated',
      submittedAt: submission.submittedAt,
      evaluatedAt: submission.evaluatedAt,
    });

    // Update student leaderboard projection
    const nowDate = new Date(submission.submittedAt);
    const prevDate = existingLb?.lastSubmittedAt ? new Date(existingLb.lastSubmittedAt) : null;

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
        streak = Math.max(1, existingLb?.streak || 1);
        sameDay = true;
        sameWeek = true;
      } else if (diffDays === 1) {
        streak = (existingLb?.streak || 0) + 1;
        sameWeek = diffDays < 7;
      } else {
        streak = 1;
        sameWeek = diffDays < 7;
      }
    }

    const prevCompleted = existingLb?.worksheetsCompleted || 0;
    const prevAvg = existingLb?.averageAccuracy || 0;
    const nextCompleted = prevCompleted + 1;
    const nextAvg = Math.round((prevAvg * prevCompleted + submission.accuracy) / nextCompleted);

    const updatedLb: LeaderboardEntry = {
      studentId: profile.uid,
      studentName: profile.name,
      registerNumber: profile.registerNumber || submission.registerNumber,
      batchId: profile.batchId || submission.batchId,
      batchName: profile.batchName || submission.batchName || 'Unassigned',
      mentorId: profile.mentorId || submission.mentorId,
      mascaType: profile.mascaType,
      totalPoints: (existingLb?.totalPoints || 0) + submission.pointsEarned,
      dailyPoints: (sameDay ? existingLb?.dailyPoints || 0 : 0) + submission.pointsEarned,
      weeklyPoints: (sameWeek ? existingLb?.weeklyPoints || 0 : 0) + submission.pointsEarned,
      worksheetsCompleted: nextCompleted,
      averageAccuracy: nextAvg,
      currentRank: existingLb?.currentRank || 1,
      streak,
      lastSubmittedAt: submission.submittedAt,
    };

    await setDoc(doc(db, 'leaderboard', profile.uid), updatedLb, { merge: true });

    // Update concept-level mastery progress
    const byConcept = new Map<string, { attempts: number; correct: number }>();
    questionResults.forEach((qr) => {
      const key = qr.conceptTag || 'General';
      const curr = byConcept.get(key) || { attempts: 0, correct: 0 };
      curr.attempts += 1;
      if (qr.isCorrect) curr.correct += 1;
      byConcept.set(key, curr);
    });

    for (const [conceptId, delta] of byConcept.entries()) {
      const progressId = sanitizeId(`${profile.uid}_${conceptId}`);
      const pRef = doc(db, 'conceptProgress', progressId);
      const snap = await getDoc(pRef);
      const prev = snap.exists() ? (snap.data() as ConceptProgress) : null;
      const attempts = (prev?.attempts || 0) + delta.attempts;
      const correctAnswers = (prev?.correctAnswers || 0) + delta.correct;
      const accuracy = attempts > 0 ? Math.round((correctAnswers / attempts) * 100) : 0;
      const next: ConceptProgress = {
        progressId,
        studentId: profile.uid,
        conceptId,
        attempts,
        correctAnswers,
        accuracy,
        masteryLevel: computeMastery(accuracy),
      };
      await setDoc(pRef, next, { merge: true });
    }

    return updatedLb;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, subPath);
  }
}

// ---- Leaderboard & Concept Progress ----
export async function getLeaderboardEntry(studentId: string): Promise<LeaderboardEntry | null> {
  const path = `leaderboard/${studentId}`;
  try {
    const snap = await getDoc(doc(db, 'leaderboard', studentId));
    return snap.exists() ? (snap.data() as LeaderboardEntry) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function listLeaderboard(mentorId?: string, isAdmin = false): Promise<LeaderboardEntry[]> {
  const path = 'leaderboard';
  try {
    const q = query(collection(db, path), where('totalPoints', '>=', 0), limit(500));
    const snap = await getDocs(q);
    const items = snap.docs
      .map((d) => d.data() as LeaderboardEntry)
      .filter((entry) => isAdmin || !mentorId || entry.mentorId === mentorId);
    return sortAndRankLeaderboard(items, 'overall');
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export function sortAndRankLeaderboard(
  entries: LeaderboardEntry[],
  _mode: 'daily' | 'weekly' | 'overall'
): LeaderboardEntry[] {
  return [...entries]
    .sort((a, b) => {
      if (b.averageAccuracy !== a.averageAccuracy) return b.averageAccuracy - a.averageAccuracy;
      if (b.worksheetsCompleted !== a.worksheetsCompleted) {
        return b.worksheetsCompleted - a.worksheetsCompleted;
      }
      return (a.lastSubmittedAt || '').localeCompare(b.lastSubmittedAt || '');
    })
    .map((entry, idx) => ({ ...entry, currentRank: idx + 1 }));
}

export async function listConceptProgressForStudent(studentId: string): Promise<ConceptProgress[]> {
  const path = 'conceptProgress';
  try {
    const q = query(collection(db, path), where('studentId', '==', studentId), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ConceptProgress);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listAllConceptProgress(): Promise<ConceptProgress[]> {
  const path = 'conceptProgress';
  try {
    const q = query(collection(db, path), limit(500));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ConceptProgress);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}
