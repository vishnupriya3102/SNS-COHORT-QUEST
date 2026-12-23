import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithCustomToken,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { auth, formatAuthError } from '../lib/firebase';
import {
  createOrSyncUserProfile,
  getUserProfile,
  isBootstrappedAdmin,
  completeStudentPasswordSetup as finishStudentPasswordSetup,
  signInStudentByRegister as authenticateStudentByRegister,
  verifyMentorAccess,
  verifyStudentGoogleAccess,
} from '../lib/firestoreService';
import type { UserProfile } from '../types';

export type PortalIntent = 'mentor' | 'student';

interface AuthContextValue {
  firebaseUser: User | null;
  profile: UserProfile | null;
  studentAccessDenied: boolean;
  studentPasswordChangeRequired: boolean;
  authReady: boolean;
  loadingAction: boolean;
  authError: string | null;
  clearError: () => void;
  clearStudentAccessDenied: () => void;
  completeStudentPasswordSetup: (newPassword: string) => Promise<void>;
  loginWithGoogle: (portal: PortalIntent) => Promise<void>;
  loginMentorEmail: (email: string, password: string) => Promise<void>;
  loginStudentRegNo: (registerNumber: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [studentAccessDenied, setStudentAccessDenied] = useState(false);
  const [studentPasswordChangeRequired, setStudentPasswordChangeRequired] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [loadingAction, setLoadingAction] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const authActionInFlightRef = useRef(false);

  const loadUserProfile = useCallback(async (user: User | null) => {
    if (!user) {
      setProfile(null);
      setStudentPasswordChangeRequired(false);
      setStudentAccessDenied(false);
      return;
    }
    try {
      const tokenResult = await user.getIdTokenResult(true);
      if (tokenResult.claims.passwordChangeRequired === true) {
        setProfile(null);
        setStudentAccessDenied(false);
        setStudentPasswordChangeRequired(true);
        return;
      }
      const existing = await getUserProfile(user.uid);
      if (existing && (existing.role !== 'student' || existing.passwordChangeRequired !== true)) {
        setProfile(existing);
        setStudentAccessDenied(false);
        setStudentPasswordChangeRequired(false);
        return;
      }
      // Bootstrapped admin account auto-provisions admin profile on first sign-in
      if (isBootstrappedAdmin(user.email, user.emailVerified)) {
        const adminProfile: UserProfile = {
          uid: user.uid,
          name: user.displayName || 'Cohort Lead Mentor',
          email: user.email || '',
          registerNumber: '',
          role: 'admin',
          batchId: '',
          mentorId: user.uid,
          mascaType: 'Unassigned',
          active: true,
          createdAt: new Date().toISOString(),
        };
        await createOrSyncUserProfile(adminProfile);
        setProfile(adminProfile);
        setStudentAccessDenied(false);
        setStudentPasswordChangeRequired(false);
        return;
      }
      setProfile(null);
      setStudentAccessDenied(true);
    } catch (err) {
      console.error('Profile hydration error:', err);
      setProfile(null);
      setStudentAccessDenied(true);
      setStudentPasswordChangeRequired(false);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (authActionInFlightRef.current) {
        return;
      }
      await loadUserProfile(user);
      setAuthReady(true);
    });
    return unsub;
  }, [loadUserProfile]);

  const clearError = useCallback(() => setAuthError(null), []);
  const clearStudentAccessDenied = useCallback(() => setStudentAccessDenied(false), []);

  const refreshProfile = useCallback(async () => {
    await loadUserProfile(auth.currentUser);
  }, [loadUserProfile]);

  const loginWithGoogle = useCallback(async (portal: PortalIntent) => {
    setAuthError(null);
    setStudentAccessDenied(false);
    setStudentPasswordChangeRequired(false);
    setLoadingAction(true);
    authActionInFlightRef.current = true;
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const cred = await signInWithPopup(auth, provider);
      const user = cred.user;

      if (portal === 'mentor') {
        try {
          const verifiedProfile = await verifyMentorAccess();
          setFirebaseUser(user);
          setProfile(verifiedProfile);
          setStudentAccessDenied(false);
          setStudentPasswordChangeRequired(false);
          return;
        } catch (verifyErr) {
          await signOut(auth);
          setFirebaseUser(null);
          setProfile(null);
          setStudentAccessDenied(false);
          setAuthError(
            verifyErr instanceof Error
              ? verifyErr.message
              : 'This Google account is not registered as a Mentor. Please sign in through the Student Portal or contact your Cohort Administrator.'
          );
          return;
        }
      }

      await signOut(auth).catch(() => {});
      setFirebaseUser(null);
      setProfile(null);
      setAuthError('Google Sign-In is disabled for the Student Portal. Please sign in with your Register Number and password provided by your mentor.');
      return;
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      authActionInFlightRef.current = false;
      setAuthReady(true);
      setLoadingAction(false);
    }
  }, []);

  const loginMentorEmail = useCallback(async (email: string, password: string) => {
    setAuthError(null);
    setLoadingAction(true);
    authActionInFlightRef.current = true;
    try {
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
      try {
        const verifiedProfile = await verifyMentorAccess();
        setFirebaseUser(cred.user);
        setProfile(verifiedProfile);
        setStudentAccessDenied(false);
        setStudentPasswordChangeRequired(false);
      } catch (verifyErr) {
        await signOut(auth);
        setFirebaseUser(null);
        setProfile(null);
        setAuthError(
          verifyErr instanceof Error
            ? verifyErr.message
            : 'Access denied. This account does not have Mentor privileges.'
        );
      }
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      authActionInFlightRef.current = false;
      setAuthReady(true);
      setLoadingAction(false);
    }
  }, []);

  const loginStudentRegNo = useCallback(async (registerNumber: string, password: string) => {
    setAuthError(null);
    setStudentAccessDenied(false);
    setStudentPasswordChangeRequired(false);
    setLoadingAction(true);
    authActionInFlightRef.current = true;
    try {
      const reg = registerNumber.trim();
      if (!reg) {
        setAuthError('Enter your Register Number.');
        return;
      }
      const firebaseApiKey = auth.app.options.apiKey;
      if (!firebaseApiKey) throw new Error('Firebase Authentication configuration is unavailable.');
      const customToken = await authenticateStudentByRegister(reg, password, firebaseApiKey);
      const cred = await signInWithCustomToken(auth, customToken);
      setFirebaseUser(cred.user);
      await loadUserProfile(cred.user);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'functions/unauthenticated' || code === 'functions/permission-denied' ||
          code === 'auth/user-not-found' || code === 'auth/invalid-credential') {
        setAuthError('Access Denied. Your Register Number is not present in the authorized student roster. Please contact your mentor.');
      } else {
        setAuthError(formatAuthError(err));
      }
    } finally {
      authActionInFlightRef.current = false;
      setAuthReady(true);
      setLoadingAction(false);
    }
  }, [loadUserProfile]);

  const completeStudentPasswordSetup = useCallback(async (newPassword: string) => {
    setAuthError(null);
    setLoadingAction(true);
    try {
      const user = auth.currentUser;
      if (!user) throw new Error('Not signed in.');
      await finishStudentPasswordSetup(newPassword);
      await user.getIdToken(true);
      await loadUserProfile(user);
      setStudentAccessDenied(false);
      setStudentPasswordChangeRequired(false);
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setLoadingAction(false);
    }
  }, [loadUserProfile]);

  const logout = useCallback(async () => {
    setAuthError(null);
    await signOut(auth);
    setProfile(null);
    setStudentAccessDenied(false);
    setStudentPasswordChangeRequired(false);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        studentAccessDenied,
        studentPasswordChangeRequired,
        authReady,
        loadingAction,
        authError,
        clearError,
        clearStudentAccessDenied,
        completeStudentPasswordSetup,
        loginWithGoogle,
        loginMentorEmail,
        loginStudentRegNo,
        logout,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
