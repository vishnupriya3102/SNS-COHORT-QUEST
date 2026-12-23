import { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  deleteRosterEntry,
  provisionStudentRoster,
  saveBatch,
  saveRosterEntry,
  updateUserProfile,
  type MentorOption,
} from '../../lib/firestoreService';
import { downloadCsv } from '../../lib/csv';
import readXlsxFile from 'read-excel-file/browser';
import {
  MASCA_TYPES,
  sanitizeId,
  type Batch,
  type MascaType,
  type StudentRosterEntry,
  type Submission,
} from '../../types';

interface StudentManagementProps {
  roster: StudentRosterEntry[];
  batches: Batch[];
  submissions: Submission[];
  mentors?: MentorOption[];
  onRefresh: () => Promise<void>;
}

interface RosterUploadReport {
  fileName: string;
  studentCount: number;
  status: 'processing' | 'completed' | 'failed';
  successful: Array<{ registerNumber: string; studentName: string }>;
  failed: Array<{ registerNumber: string; message: string }>;
  summaryMessage?: string;
}

export function StudentManagement({
  roster,
  batches,
  submissions,
  mentors = [],
  onRefresh,
}: StudentManagementProps) {
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [search, setSearch] = useState('');
  const [mascaFilter, setMascaFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [bulkMentorId, setBulkMentorId] = useState('');

  // Add / Edit Student modal state
  const [showStudentModal, setShowStudentModal] = useState(false);
  const [editingReg, setEditingReg] = useState<string | null>(null);
  const [regNo, setRegNo] = useState('');
  const [studentName, setStudentName] = useState('');
  const [studentEmail, setStudentEmail] = useState('');
  const [temporaryPassword, setTemporaryPassword] = useState('');
  const [batchId, setBatchId] = useState('');
  const [assignedMentorId, setAssignedMentorId] = useState('');
  const [mascaType, setMascaType] = useState<MascaType>('Maverick');

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [rosterUploadReport, setRosterUploadReport] = useState<RosterUploadReport | null>(null);

  const completionByReg = useMemo(() => {
    const map = new Map<string, number>();
    submissions
      .filter((s) => s.status === 'Evaluated' || s.status === 'Completed')
      .forEach((s) => {
        const key = s.registerNumber || '';
        map.set(key, (map.get(key) || 0) + 1);
      });
    return map;
  }, [submissions]);

  const filtered = useMemo(() => {
    return roster.filter((s) => {
      if (mascaFilter !== 'all' && s.mascaType !== mascaFilter) return false;
      const done = completionByReg.get(s.registerNumber) || 0;
      if (statusFilter === 'completed' && done === 0) return false;
      if (statusFilter === 'pending' && done > 0) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          s.registerNumber.toLowerCase().includes(q) ||
          s.studentName.toLowerCase().includes(q) ||
          (s.email || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [roster, mascaFilter, statusFilter, search, completionByReg]);

  const openAddModal = () => {
    setEditingReg(null);
    setRegNo('');
    setStudentName('');
    setStudentEmail('');
    setTemporaryPassword('');
    setBatchId(batches[0]?.batchId || '');
    setAssignedMentorId(profile?.uid || '');
    setMascaType('Maverick');
    setShowStudentModal(true);
  };

  const openEditModal = (entry: StudentRosterEntry) => {
    setEditingReg(entry.registerNumber);
    setRegNo(entry.registerNumber);
    setStudentName(entry.studentName);
    setStudentEmail(entry.email || '');
    setTemporaryPassword('');
    setBatchId(entry.batchId);
    setAssignedMentorId(entry.mentorId || profile?.uid || '');
    setMascaType(entry.mascaType);
    setShowStudentModal(true);
  };

  const handleSaveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    if (!regNo.trim() || !studentName.trim()) {
      setMessage({ type: 'err', text: 'Register Number and Student Name are required.' });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      let targetBatch = batches.find((b) => b.batchId === batchId);
      if (!targetBatch) {
        const defaultId = sanitizeId('batch-1');
        targetBatch = {
          batchId: defaultId,
          batchName: 'Batch 1',
          mentorId: profile.uid,
          mentorName: profile.name,
          studentCount: 0,
          createdAt: new Date().toISOString(),
        };
        await saveBatch(targetBatch);
      }

      const existing = editingReg ? roster.find((r) => r.registerNumber === editingReg) : undefined;
      const safeReg = sanitizeId(regNo);
      const normalizedEmail = studentEmail.trim().toLowerCase();

      if ((!existing?.linkedUid || !editingReg) && temporaryPassword.length < 6) {
        setMessage({ type: 'err', text: 'Enter a temporary password of at least 6 characters.' });
        setBusy(false);
        return;
      }

      const selectedMentor = isAdmin
        ? mentors.find((m) => m.uid === assignedMentorId)
        : undefined;
      const targetMentorId = selectedMentor?.uid || profile.uid;
      const targetMentorName = selectedMentor?.name || profile.name;

      if (existing?.linkedUid) {
        await updateUserProfile(existing.linkedUid, {
          name: studentName.trim(),
          batchId: targetBatch.batchId,
          mentorId: targetMentorId,
          mascaType,
          active: true,
        });
        await saveRosterEntry({
          registerNumber: safeReg,
          studentName: studentName.trim(),
          email: normalizedEmail,
          batchId: targetBatch.batchId,
          batchName: targetBatch.batchName,
          mascaType,
          mentorId: targetMentorId,
          mentorName: targetMentorName,
          linkedUid: existing.linkedUid,
          active: true,
          createdAt: existing.createdAt || new Date().toISOString(),
        });
      } else {
        // Brand-new (or unlinked) student: let Admin SDK provision Auth + users + studentRoster together
        const provision = await provisionStudentRoster(
          [{
            registerNumber: safeReg,
            studentName: studentName.trim(),
            email: normalizedEmail,
            temporaryPassword,
            mascaType,
            batchId: targetBatch.batchId,
            batchName: targetBatch.batchName,
            mentorId: targetMentorId,
            mentorName: targetMentorName,
          }],
          isAdmin ? targetMentorId : undefined
        );

        const failedStudents = (provision.results || []).filter(
          (student) => !student.success
        );

        if (failedStudents.length > 0) {
          throw new Error(failedStudents[0].message);
        }
      }


      setShowStudentModal(false);
      await onRefresh();
      setMessage({
        type: 'ok',
        text: editingReg ? `Updated ${studentName.trim()}.` : `Allocated ${studentName.trim()} (${regNo.trim()}).`,
      });
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof Error ? err.message : 'Failed to save student.' });
    } finally {
      setTemporaryPassword('');
      setBusy(false);
    }
  };

  const handleRosterUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setMessage(null);
    setRosterUploadReport({
      fileName: file.name,
      studentCount: 0,
      status: 'processing',
      successful: [],
      failed: [],
    });
    let rows: Array<{
      registerNumber: string;
      studentName: string;
      email: string;
      temporaryPassword: string;
      mascaType?: string;
      batchId?: string;
      batchName?: string;
      mentorEmail?: string;
      mentorName?: string;
      mentorId?: string;
    }> = [];
    try {
      const workbookSheets = await readXlsxFile(file);
      const sheetRows = workbookSheets[0]?.data;
      if (!sheetRows) throw new Error('The workbook contains no sheets.');
      if (sheetRows.length < 2) throw new Error('The first worksheet needs a header row and at least one student row.');

      const normalizeHeader = (value: unknown) => String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const headers = sheetRows[0].map(normalizeHeader);
      const findHeader = (...names: string[]) => names.map(normalizeHeader).map((name) => headers.indexOf(name)).find((index) => index >= 0);
      const nameColumn = findHeader('Student Name', 'Name', 'Full Name');
      const registerColumn = findHeader('Register Number', 'Register No', 'RegisterNumber', 'Reg No', 'Reg Number');
      const emailColumn = findHeader('Email', 'Email Address');
      const passwordColumn = findHeader('Temporary Password', 'Temp Password', 'TemporaryPassword');
      const mascaColumn = findHeader('MASCA Category', 'MASCA', 'Learner Type');
      const mentorEmailColumn = findHeader('Mentor Email', 'Mentor Mail', 'MentorEmail');
      const mentorNameColumn = findHeader('Mentor Name', 'Mentor', 'Assigned Mentor');
      const mentorIdColumn = findHeader('Mentor ID', 'MentorId', 'Mentor UID');
      if (nameColumn === undefined || registerColumn === undefined || emailColumn === undefined || passwordColumn === undefined) {
        throw new Error('Required Excel columns: Student Name, Register Number, Email, Temporary Password. MASCA Category and Mentor columns are optional.');
      }

      const defaultBatch = batches[0];
      rows = sheetRows.slice(1).map((row) => ({
        studentName: String(row[nameColumn] ?? '').trim(),
        registerNumber: String(row[registerColumn] ?? '').trim(),
        email: String(row[emailColumn] ?? '').trim().toLowerCase(),
        temporaryPassword: String(row[passwordColumn] ?? ''),
        mascaType: mascaColumn === undefined ? undefined : String(row[mascaColumn] ?? '').trim(),
        batchId: defaultBatch?.batchId || 'batch-1',
        batchName: defaultBatch?.batchName || 'Batch 1',
        mentorEmail: mentorEmailColumn === undefined ? undefined : String(row[mentorEmailColumn] ?? '').trim().toLowerCase(),
        mentorName: mentorNameColumn === undefined ? undefined : String(row[mentorNameColumn] ?? '').trim(),
        mentorId: mentorIdColumn === undefined ? undefined : String(row[mentorIdColumn] ?? '').trim(),
      })).filter((row) => row.studentName || row.registerNumber || row.email || row.temporaryPassword);
      if (rows.length === 0) {
        throw new Error('No student rows were found in the workbook.');
      }
      setRosterUploadReport((current) => current ? { ...current, studentCount: rows.length } : current);

      const results = [];
      for (let index = 0; index < rows.length; index += 20) {
        results.push(
          await provisionStudentRoster(
            rows.slice(index, index + 20),
            isAdmin && bulkMentorId ? bulkMentorId : undefined
          )
        );
      }
      const nameByRegister = new Map(
        rows.map((row) => [row.registerNumber.trim().toLowerCase(), row.studentName])
      );
      const allRecords = results.flatMap((result) =>
        Array.isArray(result?.results) ? result.results : []
      );
      const successful = allRecords
        .filter((record) => record.success)
        .map((record) => ({
          registerNumber: record.registerNumber,
          studentName:
            record.studentName ||
            nameByRegister.get(String(record.registerNumber || '').trim().toLowerCase()) ||
            '',
        }));
      const failures = allRecords
        .filter((record) => !record.success)
        .map((record) => ({
          registerNumber: record.registerNumber || 'Invalid row',
          message: record.message || 'Account creation failed.',
        }));

      await onRefresh();
      setRosterUploadReport({
        fileName: file.name,
        studentCount: rows.length,
        status: 'completed',
        successful,
        failed: failures,
        summaryMessage: `${successful.length} of ${rows.length} student account${rows.length === 1 ? '' : 's'} provisioned.`,
      });
    } catch (err) {
      const callableCode = (err as { code?: string })?.code;
      const errorMessage = err instanceof Error ? err.message : '';
      const safeMessage = callableCode === 'functions/internal' || /internal\s*\[?\d*\]?/i.test(errorMessage)
        ? 'The provisioning service encountered an internal error. No success is assumed; retry the upload or contact your administrator.'
        : errorMessage || 'Excel roster upload failed. Please review the workbook and try again.';
      setRosterUploadReport((current) => current ? {
        ...current,
        status: 'failed',
        failed: current.studentCount > 0
          ? [{ registerNumber: 'Upload', message: safeMessage }]
          : [],
        summaryMessage: safeMessage,
      } : {
        fileName: file.name,
        studentCount: 0,
        status: 'failed',
        successful: [],
        failed: [{ registerNumber: 'Upload', message: safeMessage }],
        summaryMessage: safeMessage,
      });
    } finally {
      rows.forEach((row) => { row.temporaryPassword = ''; });
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleExportCsv = () => {
    downloadCsv(
      'sns-cohort-student-allocation.csv',
      ['Register Number', 'Student Name', 'MASCA', 'Email', 'Account Linked', 'Completed Worksheets'],
      filtered.map((s) => [
        s.registerNumber,
        s.studentName,
        s.mascaType,
        s.email || '',
        s.linkedUid ? 'Linked' : 'Pending',
        completionByReg.get(s.registerNumber) || 0,
      ])
    );
  };

  const handleDeleteStudent = async (entry: StudentRosterEntry) => {
    setBusy(true);
    setMessage(null);
    try {
      await deleteRosterEntry(entry.registerNumber);
      await onRefresh();
      setMessage({ type: 'ok', text: `Removed ${entry.registerNumber} from roster.` });
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof Error ? err.message : 'Failed to remove student.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold font-display text-slate-900">
            Student Management & Allocation
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Allocate students by register number and map MASCA learner profiles.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isAdmin && mentors.length > 0 && (
            <select
              value={bulkMentorId}
              onChange={(e) => setBulkMentorId(e.target.value)}
              aria-label="Default mentor for bulk upload"
              className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-500"
            >
              <option value="">Assign bulk upload to: Myself</option>
              {mentors.map((m) => (
                <option key={m.uid} value={m.uid}>
                  {m.name} ({m.role})
                </option>
              ))}
            </select>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="hidden"
            onChange={handleRosterUpload}
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            Upload Excel Roster
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Student
          </button>
        </div>
      </div>

      {message && (
        <div
          className={`px-4 py-3 rounded-lg border text-xs flex items-center justify-between gap-4 ${
            message.type === 'ok'
              ? 'bg-teal-50 border-teal-200 text-teal-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            {message.type === 'ok' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
            {message.text}
          </span>
          <button type="button" onClick={() => setMessage(null)} aria-label="Dismiss">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {rosterUploadReport && (
        <section
          aria-live="polite"
          className={`rounded-2xl border p-5 sm:p-6 ${
            rosterUploadReport.status === 'failed'
              ? 'border-rose-200 bg-rose-50/70'
              : rosterUploadReport.status === 'processing'
                ? 'border-indigo-200 bg-indigo-50/60'
                : rosterUploadReport.failed.length
                  ? 'border-amber-200 bg-amber-50/60'
                  : 'border-emerald-200 bg-emerald-50/60'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500">Excel roster upload</p>
              <h2 className="mt-1 text-base font-semibold text-slate-900 break-all">
                {rosterUploadReport.fileName}
              </h2>
              <p className="mt-1 text-xs text-slate-600">
                {rosterUploadReport.studentCount} student record{rosterUploadReport.studentCount === 1 ? '' : 's'} found
              </p>
            </div>
            <span className={`inline-flex items-center gap-2 self-start rounded-full px-3 py-1.5 text-xs font-semibold ${
              rosterUploadReport.status === 'processing'
                ? 'bg-indigo-100 text-indigo-800'
                : rosterUploadReport.status === 'failed'
                  ? 'bg-rose-100 text-rose-800'
                  : rosterUploadReport.failed.length
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-emerald-100 text-emerald-800'
            }`}>
              {rosterUploadReport.status === 'processing' && <span className="w-2 h-2 rounded-full bg-indigo-500 animate-pulse" />}
              {rosterUploadReport.status === 'processing'
                ? 'Processing accounts…'
                : rosterUploadReport.status === 'failed'
                  ? 'Upload failed'
                  : rosterUploadReport.failed.length
                    ? 'Completed with errors'
                    : 'Completed'}
            </span>
          </div>

          {rosterUploadReport.summaryMessage && (
            <p className="mt-4 text-sm font-medium text-slate-800">
              {rosterUploadReport.summaryMessage}
            </p>
          )}

          {(rosterUploadReport.status === 'completed' || rosterUploadReport.status === 'failed') && (
            <div className="mt-5 grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-xl border border-emerald-200 bg-white/80 p-4">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-emerald-800">
                  <CheckCircle2 className="w-4 h-4" />
                  Successful ({rosterUploadReport.successful?.length ?? 0})
                </h3>
                {rosterUploadReport.successful.length ? (
                  <ul className="mt-3 max-h-48 overflow-y-auto divide-y divide-slate-100 text-xs">
                    {(rosterUploadReport.successful ?? []).map((record) => (
                      <li key={record.registerNumber} className="py-2 flex items-center justify-between gap-3">
                        <span className="font-medium text-slate-800 truncate">{record.studentName}</span>
                        <span className="font-mono text-slate-500 shrink-0">{record.registerNumber}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-3 text-xs text-slate-500">No accounts were provisioned.</p>
                )}
              </div>
              <div className="rounded-xl border border-rose-200 bg-white/80 p-4">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-rose-800">
                  <X className="w-4 h-4" />
                  Failed ({rosterUploadReport.failed.length})
                </h3>
                {rosterUploadReport.failed.length ? (
                  <ul className="mt-3 max-h-48 overflow-y-auto divide-y divide-slate-100 text-xs">
                    {rosterUploadReport.failed.map((record, index) => (
                      <li key={`${record.registerNumber}-${index}`} className="py-2">
                        <p className="font-semibold text-slate-800">{record.registerNumber}</p>
                        <p className="mt-0.5 text-slate-600 leading-relaxed">{record.message}</p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-3 text-xs text-slate-500">No failed student records.</p>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      <div className="rounded-xl border border-indigo-100 bg-indigo-50/70 px-4 py-3 text-xs text-indigo-900">
        Excel roster columns: <span className="font-semibold">Student Name, Register Number, Email, Temporary Password</span>.
        MASCA Category and <span className="font-semibold">Mentor Email / Mentor Name</span> are optional. Temporary passwords are sent to Firebase Authentication and are never saved in Firestore or included in exports.
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search register number or name..."
            className="w-full pl-9 pr-3.5 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-500"
          />
        </div>
        <select
          value={mascaFilter}
          onChange={(e) => setMascaFilter(e.target.value)}
          className="px-3.5 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-500"
        >
          <option value="all">All MASCA Types</option>
          {MASCA_TYPES.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3.5 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-500"
        >
          <option value="all">All Status</option>
          <option value="completed">Has Submissions</option>
          <option value="pending">No Submissions Yet</option>
        </select>
      </div>

      {/* Allocation Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-12 text-center">
            <h3 className="text-base font-semibold font-display text-slate-900 mb-1">
              No students allocated
            </h3>
            <p className="text-sm text-slate-500 mb-5">
              Add students manually or upload an Excel roster to provision accounts.
            </p>
            <button
              type="button"
              onClick={openAddModal}
              className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg"
            >
              Add First Student
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 text-left">
                  <th className="py-3 px-4">Register Number</th>
                  <th className="py-3 px-4">Student Name</th>
                  <th className="py-3 px-4">MASCA</th>
                  {isAdmin && <th className="py-3 px-4">Mentor</th>}
                  <th className="py-3 px-4">Account Status</th>
                  <th className="py-3 px-4 text-right">Completed</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((s) => (
                  <tr key={s.registerNumber} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono tabular-nums font-medium text-slate-900">
                      {s.registerNumber}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900">{s.studentName}</p>
                      {s.email && <p className="text-xs text-slate-500">{s.email}</p>}
                    </td>
                    <td className="py-3 px-4 text-slate-700">{s.mascaType}</td>
                    {isAdmin && (
                      <td className="py-3 px-4 text-xs text-slate-600">
                        {s.mentorName || 'Unassigned'}
                      </td>
                    )}
                    <td className="py-3 px-4 text-xs font-medium">
                      <span className={s.linkedUid ? 'text-teal-700' : 'text-slate-500'}>
                        {s.linkedUid ? 'Linked' : 'Awaiting login'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                      {completionByReg.get(s.registerNumber) || 0}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(s)}
                          className="p-1.5 text-slate-500 hover:text-indigo-600 rounded-md"
                          aria-label={`Edit ${s.studentName}`}
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteStudent(s)}
                          className="p-1.5 text-slate-500 hover:text-red-600 rounded-md"
                          aria-label={`Remove ${s.studentName}`}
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

      {/* Add / Edit Modal */}
      {showStudentModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-6">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-lg font-bold font-display text-slate-900">
                {editingReg ? 'Edit Student Allocation' : 'Allocate New Student'}
              </h2>
              <button
                type="button"
                onClick={() => setShowStudentModal(false)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveStudent} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Register Number
                </label>
                <input
                  type="text"
                  required
                  disabled={Boolean(editingReg)}
                  value={regNo}
                  onChange={(e) => setRegNo(e.target.value)}
                  placeholder="e.g., 101"
                  className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-500 disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Student Name
                </label>
                <input
                  type="text"
                  required
                  value={studentName}
                  onChange={(e) => setStudentName(e.target.value)}
                  placeholder="Full name"
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  MASCA Category
                </label>
                <select
                  value={mascaType}
                  onChange={(e) => setMascaType(e.target.value as MascaType)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-500"
                >
                  {MASCA_TYPES.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              {isAdmin && mentors.length > 0 && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Assigned Mentor
                  </label>
                  <select
                    value={assignedMentorId}
                    onChange={(e) => setAssignedMentorId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-500"
                  >
                    {mentors.map((m) => (
                      <option key={m.uid} value={m.uid}>
                        {m.name} ({m.email})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Email Address
                        </label>
                <input
                  type="email"
                          required={!roster.find((entry) => entry.registerNumber === editingReg)?.linkedUid}
                  value={studentEmail}
                  onChange={(e) => setStudentEmail(e.target.value)}
                  placeholder="student@snsgroups.com"
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-500"
                />
              </div>
              {!roster.find((entry) => entry.registerNumber === editingReg)?.linkedUid && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Temporary Password
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    autoComplete="new-password"
                    value={temporaryPassword}
                    onChange={(e) => setTemporaryPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-500"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">Students must replace this on first login. It is not saved to Firestore.</p>
                </div>
              )}
              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowStudentModal(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg disabled:opacity-60"
                >
                  {busy ? 'Saving...' : editingReg ? 'Save Updates' : 'Allocate Student'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
