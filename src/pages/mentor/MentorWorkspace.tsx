import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  ClipboardCheck,
  LayoutDashboard,
  RefreshCw,
  Trophy,
  User,
  Users,
  Wand2,
} from 'lucide-react';
import { AppShell, type NavItem } from '../../components/AppShell';
import { useAuth } from '../../context/AuthContext';
import {
  fetchAdminDashboardData,
  listAllConceptProgress,
  listAvailableMentors,
  listBatchesForMentor,
  listLeaderboard,
  listRosterForMentor,
  listSubmissionsForMentor,
  listWorksheetsForMentor,
  type MentorOption,
} from '../../lib/firestoreService';
import type {
  Batch,
  ConceptProgress,
  LeaderboardEntry,
  StudentRosterEntry,
  Submission,
  Worksheet,
} from '../../types';
import { LeaderboardPage } from '../LeaderboardPage';
import { ProfilePage } from '../ProfilePage';
import { CompletionTracking } from './CompletionTracking';
import { MentorAnalytics } from './MentorAnalytics';
import { MentorOverview } from './MentorOverview';
import { StudentManagement } from './StudentManagement';
import { WorksheetStudio } from './WorksheetStudio';

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'students', label: 'Student Allocation', icon: Users },
  { id: 'studio', label: 'Worksheet Studio', icon: Wand2 },
  { id: 'tracking', label: 'Completion Tracking', icon: ClipboardCheck },
  { id: 'leaderboard', label: 'Leaderboard', icon: Trophy },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'profile', label: 'Profile', icon: User },
];

export function MentorWorkspace() {
  const { profile } = useAuth();
  const [activeTab, setActiveTab] = useState('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [roster, setRoster] = useState<StudentRosterEntry[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [worksheets, setWorksheets] = useState<Worksheet[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [conceptProgress, setConceptProgress] = useState<ConceptProgress[]>([]);
  const [mentors, setMentors] = useState<MentorOption[]>([]);

  const isAdmin = profile?.role === 'admin';

  const loadData = useCallback(async () => {
    if (!profile) return;
    setLoading(true);
    setError(null);
    try {
      if (isAdmin) {
        const [data, mentorList] = await Promise.all([
          fetchAdminDashboardData(),
          listAvailableMentors(),
        ]);
        setRoster(data.roster);
        setBatches(data.batches);
        setWorksheets(data.worksheets);
        setSubmissions(data.submissions);
        setLeaderboard(data.leaderboard);
        setConceptProgress(data.conceptProgress);
        setMentors(mentorList);
      } else {
        const [r, b, w, s, l, cp] = await Promise.all([
          listRosterForMentor(profile.uid, false),
          listBatchesForMentor(profile.uid, false),
          listWorksheetsForMentor(profile.uid, false),
          listSubmissionsForMentor(profile.uid, false),
          listLeaderboard(profile.uid, false),
          listAllConceptProgress(),
        ]);
        const allocatedStudentIds = new Set(
          r.map((entry) => entry.linkedUid).filter(Boolean)
        );
        const scopedConceptProgress = cp.filter((entry) =>
          allocatedStudentIds.has(entry.studentId)
        );
        setRoster(r);
        setBatches(b);
        setWorksheets(w);
        setSubmissions(s);
        setLeaderboard(l);
        setConceptProgress(scopedConceptProgress);
        setMentors([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load mentor data.');
    } finally {
      setLoading(false);
    }
  }, [profile, isAdmin]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const activeLabel = NAV_ITEMS.find((n) => n.id === activeTab)?.label || 'Overview';

  return (
    <AppShell
      navItems={NAV_ITEMS}
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      breadcrumb={activeLabel}
      headerAction={
        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      }
    >
      {error && (
        <div className="mb-6 p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
          {error}
        </div>
      )}

      {activeTab === 'overview' && (
        <MentorOverview
          roster={roster}
          worksheets={worksheets}
          submissions={submissions}
          leaderboard={leaderboard}
          onNavigate={setActiveTab}
        />
      )}
      {activeTab === 'students' && (
        <StudentManagement
          roster={roster}
          batches={batches}
          submissions={submissions}
          mentors={mentors}
          onRefresh={loadData}
        />
      )}
      {activeTab === 'studio' && (
        <WorksheetStudio worksheets={worksheets} mentors={mentors} onRefresh={loadData} />
      )}
      {activeTab === 'tracking' && (
        <CompletionTracking
          roster={roster}
          worksheets={worksheets}
          submissions={submissions}
        />
      )}
      {activeTab === 'leaderboard' && <LeaderboardPage submissions={submissions} />}
      {activeTab === 'analytics' && (
        <MentorAnalytics
          submissions={submissions}
          conceptProgress={conceptProgress}
        />
      )}
      {activeTab === 'profile' && <ProfilePage />}
    </AppShell>
  );
}
