import { useCallback, useEffect, useState } from 'react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { LayoutDashboard, RefreshCw, Trophy, User } from 'lucide-react';
import { AppShell, type NavItem } from '../../components/AppShell';
import { useAuth } from '../../context/AuthContext';
import { db } from '../../lib/firebase';
import {
  getLeaderboardEntry,
  getWorksheetVersion,
  listConceptProgressForStudent,
  listPublishedWorksheetsForStudent,
  listSubmissionsForStudent,
} from '../../lib/firestoreService';
import type {
  ConceptProgress,
  LeaderboardEntry,
  MascaType,
  Submission,
  Worksheet,
  WorksheetVersion,
} from '../../types';
import { LeaderboardPage } from '../LeaderboardPage';
import { ProfilePage } from '../ProfilePage';
import { StudentDashboard } from './StudentDashboard';
import { WorksheetRunner } from './WorksheetRunner';

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'leaderboard', label: 'Leaderboard', icon: Trophy },
  { id: 'profile', label: 'Profile', icon: User },
];

export function StudentWorkspace() {
  const { profile } = useAuth();
  const [activeTab, setActiveTab] = useState('dashboard');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [worksheets, setWorksheets] = useState<Worksheet[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [lbEntry, setLbEntry] = useState<LeaderboardEntry | null>(null);
  const [conceptProgress, setConceptProgress] = useState<ConceptProgress[]>([]);

  // Active worksheet solving state
  const [activeWorksheet, setActiveWorksheet] = useState<{
    ws: Worksheet;
    version: WorksheetVersion;
    sub: Submission | null;
  } | null>(null);

  const loadData = useCallback(async () => {
    if (!profile) return;
    setLoading(true);
    setError(null);
    try {
      const [ws, subs, lb, cp] = await Promise.all([
        listPublishedWorksheetsForStudent(
          profile.batchId,
          profile.uid,
          profile.registerNumber,
          profile.mentorId
        ),
        listSubmissionsForStudent(profile.uid),
        getLeaderboardEntry(profile.uid).catch(() => null),
        listConceptProgressForStudent(profile.uid),
      ]);
      setWorksheets(ws);
      setSubmissions(subs);
      setLbEntry(lb);
      setConceptProgress(cp);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load student workspace.');
    } finally {
      setLoading(false);
    }
  }, [profile]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Real-time subscription: show newly published worksheets from the student's mentor within ~1-2s
  useEffect(() => {
    if (!profile) return;
    const q = query(collection(db, 'worksheets'), where('published', '==', true), limit(200));
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const filtered = snap.docs
          .map((d) => d.data() as Worksheet)
          .filter((w) => {
            if (profile.mentorId && w.createdBy && w.createdBy !== profile.mentorId) return false;
            const noRestrictions =
              (!w.assignedBatchIds || w.assignedBatchIds.length === 0) &&
              (!w.assignedStudentIds || w.assignedStudentIds.length === 0);
            if (noRestrictions) return true;
            if (profile.batchId && w.assignedBatchIds?.includes(profile.batchId)) return true;
            if (w.assignedStudentIds?.includes(profile.uid)) return true;
            if (profile.registerNumber && w.assignedStudentIds?.includes(profile.registerNumber)) {
              return true;
            }
            return false;
          })
          .sort((a, b) => (b.date || b.createdAt).localeCompare(a.date || a.createdAt));
        setWorksheets(filtered);
      },
      (err) => {
        console.error('Worksheet realtime listener error:', err);
      }
    );
    return unsubscribe;
  }, [profile]);

  const handleStartWorksheet = async (ws: Worksheet, sub: Submission | null) => {
    if (!profile) return;
    setError(null);
    try {
      const masca: MascaType =
        profile.mascaType !== 'Unassigned' ? (profile.mascaType as MascaType) : 'Achiever';
      const version = await getWorksheetVersion(ws.worksheetId, masca);
      if (!version) {
        setError(
          `The adaptive version for "${ws.title}" is not available yet. Please ask your mentor to publish the worksheet.`
        );
        return;
      }
      setActiveWorksheet({ ws, version, sub });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to open worksheet.');
    }
  };

  const activeLabel = activeWorksheet
    ? activeWorksheet.ws.title
    : NAV_ITEMS.find((n) => n.id === activeTab)?.label || 'Dashboard';

  return (
    <AppShell
      navItems={NAV_ITEMS}
      activeTab={activeTab}
      onSelectTab={(id) => {
        setActiveWorksheet(null);
        setActiveTab(id);
      }}
      breadcrumb={activeLabel}
      headerAction={
        !activeWorksheet ? (
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        ) : undefined
      }
    >
      {error && (
        <div className="mb-6 p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
          {error}
        </div>
      )}

      {activeWorksheet ? (
        <WorksheetRunner
          worksheet={activeWorksheet.ws}
          version={activeWorksheet.version}
          existingSubmission={activeWorksheet.sub}
          currentLeaderboard={lbEntry}
          onExit={() => setActiveWorksheet(null)}
          onSubmitted={loadData}
        />
      ) : loading && activeTab === 'dashboard' && worksheets.length === 0 ? (
        <div className="space-y-8 animate-pulse" aria-label="Loading your dashboard">
          <div className="h-56 rounded-3xl bg-gradient-to-r from-slate-200 via-slate-100 to-slate-200" />
          <div className="grid grid-cols-1 min-[480px]:grid-cols-2 xl:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((item) => <div key={item} className="portal-card h-32 bg-slate-100" />)}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-4">
            {[1, 2, 3].map((item) => <div key={item} className="portal-card h-56 bg-slate-100" />)}
          </div>
        </div>
      ) : (
        <>
          {activeTab === 'dashboard' && (
            <StudentDashboard
              worksheets={worksheets}
              submissions={submissions}
              leaderboardEntry={lbEntry}
              conceptProgress={conceptProgress}
              onStartWorksheet={handleStartWorksheet}
            />
          )}
          {activeTab === 'leaderboard' && <LeaderboardPage />}
          {activeTab === 'profile' && <ProfilePage />}
        </>
      )}
    </AppShell>
  );
}
