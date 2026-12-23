"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.generateWorksheetVersions = exports.evaluateSubmission = exports.completeStudentPasswordSetup = exports.signInStudentByRegister = exports.provisionStudentRoster = void 0;
const https_1 = require("firebase-functions/v2/https");
const firebase_functions_1 = require("firebase-functions");
const app_1 = require("firebase-admin/app");
const auth_1 = require("firebase-admin/auth");
const firestore_1 = require("firebase-admin/firestore");
const groq_sdk_1 = __importDefault(require("groq-sdk"));
(0, app_1.initializeApp)();
const db = (0, firestore_1.getFirestore)();
const ai = new groq_sdk_1.default({
    apiKey: process.env.GROQ_API_KEY,
});
const MASCA_TYPES = ['Maverick', 'Achiever', 'Socializer', 'Competitor', 'Adventurer'];
function sanitizeRosterId(value) {
    return value.trim().replace(/[^a-zA-Z0-9_-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 120) || 'id';
}
async function requireMentorOrAdmin(uid, tokenEmail, emailVerified) {
    const userSnapshot = await db.collection('users').doc(uid).get();
    const user = userSnapshot.data();
    const isBootstrapAdmin = emailVerified === true &&
        tokenEmail?.toLowerCase() === 'vishnupriya.a.ihub@snsgroups.com';
    const adminGrant = emailVerified === true && (isBootstrapAdmin || (await db.collection('admins').doc(uid).get()).exists);
    const isActiveMentor = userSnapshot.exists && user?.active === true && user.role === 'mentor';
    if (!userSnapshot.exists || user?.active !== true || (!isActiveMentor && !adminGrant)) {
        throw new https_1.HttpsError('permission-denied', 'Only active mentors and administrators can provision student accounts.');
    }
    return { role: adminGrant ? 'admin' : 'mentor', name: String(user.name || 'Mentor') };
}
exports.provisionStudentRoster = (0, https_1.onCall)(async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError('unauthenticated', 'Mentor authentication is required to provision student accounts.');
    }
    const actor = await requireMentorOrAdmin(request.auth.uid, request.auth.token.email, request.auth.token.email_verified === true);
    const rows = request.data.rows;
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > 100) {
        throw new https_1.HttpsError('invalid-argument', 'Upload between 1 and 100 roster rows per import.');
    }
    const validationFailures = [];
    const candidates = [];
    rows.forEach((row, index) => {
        const item = row && typeof row === 'object' ? row : {};
        const registerNumber = typeof item.registerNumber === 'string' ? item.registerNumber.trim() : '';
        const rowLabel = registerNumber || `Row ${index + 2}`;
        const studentName = typeof item.studentName === 'string' ? item.studentName.trim() : '';
        const email = typeof item.email === 'string' ? item.email.trim().toLowerCase() : '';
        const temporaryPassword = typeof item.temporaryPassword === 'string' ? item.temporaryPassword : '';
        const rawMasca = typeof item.mascaType === 'string' ? item.mascaType.trim() : 'Achiever';
        const mascaType = MASCA_TYPES.find((type) => type.toLowerCase() === rawMasca.toLowerCase()) || 'Achiever';
        const hasValidData = row && typeof row === 'object' &&
            /^[a-zA-Z0-9_-]{1,40}$/.test(registerNumber) &&
            studentName.length >= 1 && studentName.length <= 120 &&
            /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 200 &&
            temporaryPassword.length >= 6 && temporaryPassword.length <= 128;
        if (!hasValidData) {
            validationFailures.push({
                registerNumber: rowLabel,
                status: 'failed',
                message: 'A valid name, register number, email, and temporary password (at least 6 characters) are required.',
            });
            return;
        }
        candidates.push({ registerNumber, studentName, email, temporaryPassword, mascaType });
    });
    const registerCounts = new Map();
    candidates.forEach((row) => {
        const key = row.registerNumber.toLowerCase();
        registerCounts.set(key, (registerCounts.get(key) || 0) + 1);
    });
    const duplicateFailures = [];
    const normalizedRows = candidates.filter((row) => {
        if ((registerCounts.get(row.registerNumber.toLowerCase()) || 0) > 1) {
            duplicateFailures.push({
                registerNumber: row.registerNumber,
                status: 'failed',
                message: 'Duplicate register number in this upload; no account was created for this number.',
            });
            return false;
        }
        return true;
    });
    const result = [...validationFailures, ...duplicateFailures];
    for (const row of normalizedRows) {
        const registerNumber = row.registerNumber;
        const rosterRef = db.collection('studentRoster').doc(registerNumber);
        const rosterSnapshot = await rosterRef.get();
        const existingRoster = rosterSnapshot.data();
        if (existingRoster?.linkedUid) {
            result.push({ registerNumber, status: 'failed', message: 'Already linked to an account; contact an administrator to reset access.' });
            continue;
        }
        if (actor.role === 'mentor' && existingRoster?.mentorId && existingRoster.mentorId !== request.auth.uid) {
            result.push({ registerNumber, status: 'failed', message: 'This roster entry belongs to another mentor.' });
            continue;
        }
        let createdUid = null;
        try {
            try {
                await (0, auth_1.getAuth)().getUserByEmail(row.email);
                result.push({ registerNumber, status: 'failed', message: 'This email is already used by a Firebase Authentication account.' });
                continue;
            }
            catch (error) {
                if (error.code !== 'auth/user-not-found')
                    throw error;
            }
            const credential = await (0, auth_1.getAuth)().createUser({
                email: row.email,
                password: row.temporaryPassword,
                displayName: row.studentName,
                disabled: false,
            });
            createdUid = credential.uid;
            await (0, auth_1.getAuth)().setCustomUserClaims(credential.uid, {
                studentRegisterNumber: registerNumber,
                passwordChangeRequired: true,
            });
            const batchId = typeof existingRoster?.batchId === 'string' && existingRoster.batchId
                ? existingRoster.batchId
                : 'batch-1';
            const batchName = typeof existingRoster?.batchName === 'string' && existingRoster.batchName
                ? existingRoster.batchName
                : 'Batch 1';
            const mentorId = actor.role === 'mentor' ? request.auth.uid :
                (typeof existingRoster?.mentorId === 'string' && existingRoster.mentorId ? existingRoster.mentorId : request.auth.uid);
            const mentorName = actor.role === 'mentor' ? actor.name :
                (typeof existingRoster?.mentorName === 'string' ? existingRoster.mentorName : actor.name);
            const rosterData = {
                registerNumber,
                studentName: row.studentName,
                email: row.email,
                batchId,
                batchName,
                mascaType: row.mascaType,
                mentorId,
                mentorName,
                linkedUid: credential.uid,
                active: true,
                createdAt: existingRoster?.createdAt || new Date().toISOString(),
            };
            await db.runTransaction(async (transaction) => {
                const latestRoster = await transaction.get(rosterRef);
                if (latestRoster.data()?.linkedUid) {
                    throw new https_1.HttpsError('already-exists', 'This register number was provisioned concurrently.');
                }
                transaction.set(rosterRef, rosterData);
                transaction.set(db.collection('users').doc(credential.uid), {
                    uid: credential.uid,
                    name: row.studentName,
                    email: row.email,
                    registerNumber,
                    role: 'student',
                    batchId,
                    batchName,
                    mentorId,
                    mentorName,
                    mascaType: row.mascaType,
                    active: true,
                    passwordChangeRequired: true,
                    createdAt: new Date().toISOString(),
                });
            });
            result.push({ registerNumber, studentName: row.studentName, status: 'provisioned' });
        }
        catch (error) {
            firebase_functions_1.logger.error('Student roster provisioning failed', {
                registerNumber,
                errorCode: error?.code,
                errorMessage: error instanceof Error ? error.message : String(error),
                errorStack: error instanceof Error ? error.stack : undefined,
            });
            if (createdUid) {
                try {
                    await (0, auth_1.getAuth)().deleteUser(createdUid);
                }
                catch (cleanupError) {
                    firebase_functions_1.logger.error('Failed to clean up provisioned Auth user', {
                        registerNumber,
                        errorMessage: cleanupError instanceof Error
                            ? cleanupError.message
                            : String(cleanupError),
                    });
                }
            }
            const message = error instanceof https_1.HttpsError && error.code === 'already-exists'
                ? 'This register number was provisioned concurrently.'
                : 'Account provisioning failed. Check Firebase Functions logs for details.';
            result.push({ registerNumber, status: 'failed', message });
        }
        return {
            provisioned: result.filter((item) => item.status === 'provisioned').length,
            provisionedRecords: result
                .filter((item) => item.status === 'provisioned')
                .map(({ registerNumber, studentName }) => ({ registerNumber, studentName: studentName || '' })),
            failed: result.filter((item) => item.status === 'failed'),
        };
    }
});
exports.signInStudentByRegister = (0, https_1.onCall)(async (request) => {
    const { registerNumber, password, firebaseApiKey } = request.data;
    if (typeof registerNumber !== 'string' || typeof password !== 'string' ||
        typeof firebaseApiKey !== 'string' || !firebaseApiKey) {
        throw new https_1.HttpsError('invalid-argument', 'Enter your register number and password.');
    }
    const normalizedRegisterNumber = registerNumber.trim();
    if (!/^[a-zA-Z0-9_-]{1,40}$/.test(normalizedRegisterNumber) || password.length < 1 || password.length > 128) {
        throw new https_1.HttpsError('unauthenticated', 'Access Denied. Your Register Number is not present in the authorized student roster. Please contact your mentor.');
    }
    try {
        const rosterSnapshot = await db.collection('studentRoster').doc(normalizedRegisterNumber).get();
        const roster = rosterSnapshot.data();
        if (!rosterSnapshot.exists || roster?.active !== true || roster.registerNumber !== normalizedRegisterNumber ||
            typeof roster.linkedUid !== 'string' || !roster.linkedUid || typeof roster.email !== 'string') {
            throw new Error('Roster authorization failed.');
        }
        const uid = roster.linkedUid;
        const [profileSnapshot, authUser] = await Promise.all([
            db.collection('users').doc(uid).get(),
            (0, auth_1.getAuth)().getUser(uid),
        ]);
        const profile = profileSnapshot.data();
        if (!profileSnapshot.exists || profile?.role !== 'student' || profile.active !== true ||
            profile.registerNumber !== normalizedRegisterNumber || profile.name !== roster.studentName ||
            profile.email?.toLowerCase() !== roster.email.toLowerCase() ||
            authUser.email?.toLowerCase() !== roster.email.toLowerCase() ||
            authUser.customClaims?.studentRegisterNumber !== normalizedRegisterNumber) {
            throw new Error('Student account is not synchronized to its authorized roster record.');
        }
        const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(firebaseApiKey)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: roster.email, password, returnSecureToken: true }),
        });
        const authResult = await response.json();
        if (!response.ok || authResult.localId !== uid) {
            throw new Error('Credentials did not authenticate the roster-linked Firebase account.');
        }
        const customToken = await (0, auth_1.getAuth)().createCustomToken(uid);
        return { customToken };
    }
    catch (error) {
        if (error instanceof https_1.HttpsError)
            throw error;
        throw new https_1.HttpsError('unauthenticated', 'Access Denied. Your Register Number is not present in the authorized student roster. Please contact your mentor.');
    }
});
exports.completeStudentPasswordSetup = (0, https_1.onCall)(async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError('unauthenticated', 'Sign in before changing your temporary password.');
    }
    const uid = request.auth.uid;
    const newPassword = request.data.newPassword;
    if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 128) {
        throw new https_1.HttpsError('invalid-argument', 'Choose a password with at least 8 characters.');
    }
    const [userRecord, profileSnapshot] = await Promise.all([
        (0, auth_1.getAuth)().getUser(uid),
        db.collection('users').doc(uid).get(),
    ]);
    const profile = profileSnapshot.data();
    const registerNumber = userRecord.customClaims?.studentRegisterNumber;
    if (!profileSnapshot.exists || profile?.role !== 'student' || profile.active !== true ||
        (profile.passwordChangeRequired !== true && userRecord.customClaims?.passwordChangeRequired !== true) ||
        typeof registerNumber !== 'string' ||
        profile.registerNumber !== registerNumber) {
        throw new https_1.HttpsError('permission-denied', 'This account is not awaiting its first password change.');
    }
    const rosterRef = db.collection('studentRoster').doc(registerNumber);
    const rosterSnapshot = await rosterRef.get();
    const roster = rosterSnapshot.data();
    if (!rosterSnapshot.exists || roster?.active !== true || roster.linkedUid !== uid ||
        roster.registerNumber !== registerNumber || roster.studentName !== profile.name) {
        throw new https_1.HttpsError('permission-denied', 'This student account is no longer authorized. Contact your mentor.');
    }
    await (0, auth_1.getAuth)().updateUser(uid, { password: newPassword });
    if (profile.passwordChangeRequired === true) {
        await db.collection('users').doc(uid).update({ passwordChangeRequired: false });
    }
    await (0, auth_1.getAuth)().setCustomUserClaims(uid, {
        ...userRecord.customClaims,
        studentRegisterNumber: registerNumber,
        passwordChangeRequired: false,
    });
    return { completed: true };
});
async function assertAuthorizedStudent(uid) {
    const [profileSnapshot, authUser] = await Promise.all([
        db.collection('users').doc(uid).get(),
        (0, auth_1.getAuth)().getUser(uid),
    ]);
    const profile = profileSnapshot.data();
    const registerNumber = profile?.registerNumber;
    if (!profileSnapshot.exists || profile?.role !== 'student' || profile.active !== true ||
        profile.passwordChangeRequired === true || authUser.customClaims?.passwordChangeRequired === true ||
        typeof registerNumber !== 'string' ||
        (typeof authUser.customClaims?.studentRegisterNumber === 'string' &&
            authUser.customClaims.studentRegisterNumber !== registerNumber)) {
        throw new https_1.HttpsError('permission-denied', 'An authorized student account is required.');
    }
    const rosterSnapshot = await db.collection('studentRoster').doc(registerNumber).get();
    const roster = rosterSnapshot.data();
    if (!rosterSnapshot.exists || roster?.active !== true || roster.linkedUid !== uid ||
        roster.registerNumber !== registerNumber || roster.studentName !== profile.name) {
        throw new https_1.HttpsError('permission-denied', 'An authorized student roster entry is required.');
    }
}
exports.evaluateSubmission = (0, https_1.onCall)({ secrets: ['GROQ_API_KEY'] }, async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError('unauthenticated', 'Authentication is required to submit worksheets.');
    }
    const { worksheetId, versionId, answers, startedAt, submittedAt } = request.data;
    if (!worksheetId || !versionId || !answers) {
        throw new https_1.HttpsError('invalid-argument', 'Missing worksheetId, versionId, or answers.');
    }
    const studentId = request.auth.uid;
    await assertAuthorizedStudent(studentId);
    const submissionId = `${worksheetId}_${studentId}`;
    const existingSub = await db.collection('submissions').doc(submissionId).get();
    if (existingSub.exists && existingSub.data()?.status === 'Evaluated') {
        throw new https_1.HttpsError('already-exists', 'This worksheet has already been submitted and evaluated.');
    }
    const [versionSnap, keySnap, worksheetSnap] = await Promise.all([
        db.collection('worksheetVersions').doc(versionId).get(),
        db.collection('worksheetKeys').doc(versionId).get(),
        db.collection('worksheets').doc(worksheetId).get(),
    ]);
    if (!versionSnap.exists || !keySnap.exists || !worksheetSnap.exists) {
        throw new https_1.HttpsError('not-found', 'Worksheet or answer key not found.');
    }
    const questions = (versionSnap.data()?.questions || []);
    const answerKey = (keySnap.data()?.answerKey || {});
    const explanations = (keySnap.data()?.explanations || {});
    let score = 0;
    let totalMarks = 0;
    let correctCount = 0;
    const questionResults = questions.map((q) => {
        totalMarks += q.marks || 10;
        const studentAns = (answers[q.id] || '').trim();
        const correctAns = (answerKey[q.id] || '').trim();
        const isCorrect = studentAns.toLowerCase() === correctAns.toLowerCase();
        if (isCorrect) {
            score += q.marks || 10;
            correctCount += 1;
        }
        return {
            questionId: q.id,
            conceptTag: q.conceptTag,
            studentAnswer: studentAns,
            correctAnswer: correctAns,
            isCorrect,
            marksAwarded: isCorrect ? q.marks || 10 : 0,
            maxMarks: q.marks || 10,
            explanation: explanations[q.id] || '',
        };
    });
    const deadline = worksheetSnap.data()?.deadline;
    const isOnTime = !deadline || new Date(submittedAt).getTime() <= new Date(deadline).getTime();
    const pointsEarned = 50 +
        correctCount * 10 +
        (score === totalMarks && totalMarks > 0 ? 50 : 0) +
        (isOnTime ? 20 : 0);
    const accuracy = totalMarks > 0 ? Math.round((score / totalMarks) * 100) : 0;
    await db.runTransaction(async (tx) => {
        tx.set(db.collection('submissions').doc(submissionId), {
            submissionId,
            worksheetId,
            versionId,
            studentId,
            answers,
            score,
            totalMarks,
            correctCount,
            totalQuestions: questions.length,
            pointsEarned,
            accuracy,
            questionResults,
            status: 'Evaluated',
            startedAt,
            submittedAt,
            evaluatedAt: firestore_1.FieldValue.serverTimestamp(),
        }, { merge: true });
        const lbRef = db.collection('leaderboard').doc(studentId);
        const lbSnap = await tx.get(lbRef);
        const prevPoints = lbSnap.exists ? lbSnap.data()?.totalPoints || 0 : 0;
        const prevCompleted = lbSnap.exists ? lbSnap.data()?.worksheetsCompleted || 0 : 0;
        const prevAvg = lbSnap.exists ? lbSnap.data()?.averageAccuracy || 0 : 0;
        const nextCompleted = prevCompleted + 1;
        const nextAvg = Math.round((prevAvg * prevCompleted + accuracy) / nextCompleted);
        tx.set(lbRef, {
            studentId,
            totalPoints: prevPoints + pointsEarned,
            worksheetsCompleted: nextCompleted,
            averageAccuracy: nextAvg,
            lastSubmittedAt: submittedAt,
        }, { merge: true });
    });
    return { score, totalMarks, correctCount, accuracy, pointsEarned, questionResults };
});
exports.generateWorksheetVersions = (0, https_1.onCall)({ secrets: ['GROQ_API_KEY'] }, async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError('unauthenticated', 'Mentor authentication required.');
    }
    const userSnap = await db.collection('users').doc(request.auth.uid).get();
    const role = userSnap.data()?.role;
    if (role !== 'mentor' && role !== 'admin') {
        throw new https_1.HttpsError('permission-denied', 'Only mentors and administrators can generate worksheets.');
    }
    const { topic, learningObjectives, difficulty, questionCount } = request.data;
    const results = await Promise.all(MASCA_TYPES.map(async (mascaType) => {
        const completion = await ai.chat.completions.create({
            model: 'openai/gpt-oss-20b',
            messages: [
                {
                    role: 'user',
                    content: `You are a friendly college worksheet creator.

Generate ${Math.min(20, Math.max(1, questionCount))} questions for MASCA learner type "${mascaType}" on topic "${topic}".

Learning objectives: ${learningObjectives}.
Difficulty: ${difficulty}.

Instructions:
- Use simple, clear, student-friendly English.
- Make questions appropriate to the selected difficulty.
- Avoid overly critical, tricky, confusing, or complex questions.
- Focus on understanding and practical application.
- Include familiar real-life examples where useful.
- Test one concept per question.
- Avoid repeating questions.
- Balance conceptual, direct, and practical questions.
- Make questions educational and encouraging, not stressful.`,
                },
            ],
        });
        return {
            mascaType,
            rawOutput: completion.choices[0]?.message?.content || '',
        };
    }));
    return { results };
});
