import React, { useRef, useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  HelpCircle,
  MoreVertical,
  Plus,
  Upload,
  Users,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { exportTable, type ExportFormat } from '../../lib/exportReport';
import { downloadCsv, formatNaira, parseCsvText } from '../../lib/formatters';
import { nextAdmissionNumbers } from '../../lib/admissionNumber';
import { leftToPay } from '../../lib/fees';
import { takeSearchHandoff } from '../../lib/searchHandoff';
import { requireSupabase } from '../../lib/supabase';
import { provisionParentForStudents, type ParentLogin } from '../../lib/parentAccounts';
import { ParentLoginsModal } from './ParentLoginsModal';
import type { SchoolClass, Student } from '../../types/database';
import {
  ActionMenu,
  ActionMenuItem,
  Avatar,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Modal,
  PageHeader,
  Pagination,
  ResponsiveTable,
  SearchInput,
  SkeletonRows,
  openHelpArticle,
} from '../ui/Primitives';
import { PageBand, StickyAction } from '../layout/Band';
import { Chips } from '../ui/Chips';
import { barIcon, btnMain, btnPlain, textLink } from '../ui/buttons';
import { Fold } from '../ui/Fold';
import { PickFile } from '../ui/PickFile';
import { useToast } from '../ui/Toast';
import { RecordPayment } from './RecordPayment';
import { StudentPage } from './StudentPage';

const PAGE_SIZE = 25;

interface SiblingDraft {
  key: string;
  firstName: string;
  lastName: string;
  gender: 'male' | 'female';
  classId: string;
  dob: string;
  admissionNumber: string;
}

export function StudentManagement({ onViewFees }: { onViewFees?: (student: Student) => void } = {}) {
  const { activeSchool, currentAcademicSession, settings } = useAuth();
  const symbol = settings?.currency_symbol || '₦';
  const { notify } = useToast();

  const [students, setStudents] = useState<Student[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [handoff] = useState(() => takeSearchHandoff('students'));
  const [search, setSearch] = useState(handoff?.query ?? '');
  /** The class shown, such as "JSS 1". Empty for everyone. */
  const [levelFilter, setLevelFilter] = useState('');
  /** One arm of that class. */
  const [classFilter, setClassFilter] = useState('');
  const [owed, setOwed] = useState<Map<string, number>>(() => new Map());
  const [paying, setPaying] = useState<Student | null>(null);
  const [statusFilter, setStatusFilter] = useState<'active' | 'archived' | 'all'>('active');
  const [hasArchived, setHasArchived] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Student | null>(null);
  const [profileStudent, setProfileStudent] = useState<Student | null>(null);
  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkDefaultClassId, setBulkDefaultClassId] = useState('');
  const [bulkCreateParents, setBulkCreateParents] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkResults, setBulkResults] = useState<
    Array<{
      firstName: string;
      lastName: string;
      admissionNumber: string;
      gender: 'male' | 'female';
      classLabel: string;
      guardianEmail: string;
      guardianPhone: string;
      status: 'created' | 'failed';
      error?: string;
    }> | null
  >(null);
  const [confirmDeleteStudent, setConfirmDeleteStudent] = useState<Student | null>(null);
  const [saving, setSaving] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<ExportFormat | null>(null);

  // Student form fields
  const [admissionNumber, setAdmissionNumber] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [gender, setGender] = useState<'male' | 'female'>('female');
  const [dob, setDob] = useState('');
  const [classId, setClassId] = useState('');
  const [guardianName, setGuardianName] = useState('');
  const [guardianPhone, setGuardianPhone] = useState('');
  const [guardianEmail, setGuardianEmail] = useState('');
  const [address, setAddress] = useState('');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [siblings, setSiblings] = useState<SiblingDraft[]>([]);
  const [createParentLogin, setCreateParentLogin] = useState(true);
  const [parentPassword, setParentPassword] = useState('');
  const [csvCreateLogins, setCsvCreateLogins] = useState(true);
  const [loginsResult, setLoginsResult] = useState<ParentLogin[] | null>(null);

  // CSV Import state
  const [csvRows, setCsvRows] = useState<Array<Record<string, string>>>([]);

  const loadClasses = useCallback(async () => {
    if (!activeSchool) return;
    const sb = requireSupabase();
    const { data } = await sb
      .from('classes')
      .select('*')
      .eq('school_id', activeSchool.id)
      .order('level_order', { ascending: true });
    setClasses((data as SchoolClass[]) || []);
  }, [activeSchool]);

  const levelClassIds = useMemo(
    () => (levelFilter ? classes.filter((c) => c.name === levelFilter).map((c) => c.id) : null),
    [classes, levelFilter]
  );
  const requestRef = useRef(0);
  const openOnlyMatchRef = useRef(Boolean(handoff?.query));
  const loadStudents = useCallback(async () => {
    if (!activeSchool) return;
    const request = ++requestRef.current;
    setLoading(true);
    setLoadError(null);
    try {
      const sb = requireSupabase();
      let query = sb
        .from('students')
        .select('*, class:classes(id, name, arm)', { count: 'exact' })
        .eq('school_id', activeSchool.id)
        .order('first_name')
        .order('last_name')
        .order('id');

      if (statusFilter !== 'all') {
        query = query.eq('status', statusFilter);
      }
      if (classFilter) {
        query = query.eq('current_class_id', classFilter);
      } else if (levelClassIds) {
        query = query.in('current_class_id', levelClassIds);
      }
      if (search.trim()) {
        // Every word must match, so "Ada Obi" finds Ada Obi.
        for (const word of search.trim().split(/\s+/).map((w) => w.replace(/[,()%]/g, '')).filter(Boolean)) {
          query = query.or(
            `first_name.ilike.%${word}%,last_name.ilike.%${word}%,admission_number.ilike.%${word}%,guardian_name.ilike.%${word}%`
          );
        }
      }

      const from = (page - 1) * PAGE_SIZE;
      const to = from + PAGE_SIZE - 1;
      const [{ data, count, error }, archivedRes] = await Promise.all([
        query.range(from, to),
        sb
          .from('students')
          .select('id', { count: 'exact', head: true })
          .eq('school_id', activeSchool.id)
          .eq('status', 'archived'),
      ]);
      if (error) throw error;

      const archivedExists = (archivedRes.count ?? 0) > 0;
      setHasArchived(archivedExists);
      const shown = (data as Student[]) || [];
      const { data: feeRows } = shown.length
        ? await sb
            .from('student_fees')
            .select('student_id, amount_due, amount_paid, status')
            .eq('school_id', activeSchool.id)
            .in('student_id', shown.map((st) => st.id))
        : { data: [] };
      if (request !== requestRef.current) return;
      const balances = new Map<string, number>();
      (feeRows || []).forEach((f) => balances.set(f.student_id, (balances.get(f.student_id) || 0) + leftToPay(f)));
      setOwed(balances);
      setStudents(shown);
      setTotalCount(count || 0);
      setProfileStudent((open) => shown.find((st) => st.id === open?.id) ?? open);
      // A search that opened this page for one student goes straight to that student.
      if (openOnlyMatchRef.current) {
        openOnlyMatchRef.current = false;
        if (shown.length === 1) setProfileStudent(shown[0]);
      }
    } catch (err) {
      if (request !== requestRef.current) return;
      const msg = err instanceof Error ? err.message : 'Unable to load students.';
      setLoadError(msg);
      notify('error', 'Failed to load students', msg);
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  }, [activeSchool, classFilter, levelClassIds, notify, page, search, statusFilter]);

  useEffect(() => {
    loadClasses();
  }, [loadClasses]);

  useEffect(() => {
    // Wait for a pause in typing before asking for the list again.
    const timer = window.setTimeout(loadStudents, search ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [loadStudents, search]);

  const openCreateModal = () => {
    setEditing(null);
    setAdmissionNumber('');
    if (activeSchool) {
      void nextAdmissionNumbers(activeSchool.id).then(([n]) => setAdmissionNumber((cur) => cur || n));
    }
    setFirstName('');
    setLastName('');
    setGender('female');
    setDob('');
    setClassId(classes[0]?.id || '');
    setGuardianName('');
    setGuardianPhone('');
    setGuardianEmail('');
    setCreateParentLogin(true);
    setParentPassword('');
    setSiblings([]);
    setAddress('');
    setPhotoFile(null);
    setFormOpen(true);
  };

  // "Add a student" on the Today page opens the form, once the classes are there to choose from.
  const openFormRef = useRef(handoff?.view === 'add');
  useEffect(() => {
    if (!openFormRef.current || classes.length === 0) return;
    openFormRef.current = false;
    openCreateModal();
  });

  const openEditModal = (st: Student) => {
    setEditing(st);
    setAdmissionNumber(st.admission_number);
    setFirstName(st.first_name);
    setLastName(st.last_name);
    setGender(st.gender);
    setDob(st.date_of_birth || '');
    setClassId(st.current_class_id || '');
    setGuardianName(st.guardian_name || '');
    setGuardianPhone(st.guardian_phone || '');
    setGuardianEmail(st.guardian_email || '');
    setAddress(st.address || '');
    setPhotoFile(null);
    setFormOpen(true);
  };

  const handleSaveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSchool) return;
    setSaving(true);
    try {
      const sb = requireSupabase();
      let photoUrl = editing?.photo_url || null;

      if (!editing && createParentLogin && !guardianEmail.trim()) {
        throw new Error('Enter the guardian email to create their parent login, or untick "Create parent login".');
      }
      if (!editing && createParentLogin && parentPassword && parentPassword.length < 8) {
        throw new Error('The temporary password must be at least 8 characters, or leave it blank to auto-generate one.');
      }

      const filledSiblings = editing ? [] : siblings.filter((r) => r.firstName.trim() || r.lastName.trim() || r.admissionNumber.trim());
      if (filledSiblings.some((r) => !r.firstName.trim())) {
        throw new Error('Enter a first name for each additional child, or remove the empty row.');
      }

      if (photoFile) {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(photoFile.type)) {
          throw new Error('Only JPG, PNG, or WEBP photos are supported.');
        }
        const ext = photoFile.name.split('.').pop() || 'jpg';
        const path = `${activeSchool.id}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
        const { error: upErr } = await sb.storage.from('student-avatars').upload(path, photoFile, { upsert: true });
        if (upErr) throw upErr;
        const { data: pub } = sb.storage.from('student-avatars').getPublicUrl(path);
        photoUrl = pub.publicUrl;
      }

      const payload = {
        school_id: activeSchool.id,
        admission_number: admissionNumber.trim(),
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        gender,
        date_of_birth: dob || null,
        current_class_id: classId || null,
        guardian_name: guardianName.trim() || null,
        guardian_phone: guardianPhone.trim() || null,
        guardian_email: guardianEmail.trim().toLowerCase() || null,
        address: address.trim() || null,
        photo_url: photoUrl,
      };

      if (editing) {
        const { error } = await sb.from('students').update(payload).eq('id', editing.id);
        if (error) throw error;
        notify('success', 'Student updated', `${payload.first_name} ${payload.last_name}`);
      } else {
        const autoNumbers = await nextAdmissionNumbers(activeSchool.id, filledSiblings.length + 1);
        payload.admission_number = autoNumbers[0];
        const siblingPayloads = filledSiblings.map((r, i) => ({
          ...payload,
          admission_number: autoNumbers[i + 1],
          first_name: r.firstName.trim(),
          last_name: r.lastName.trim() || payload.last_name,
          gender: r.gender,
          date_of_birth: r.dob || null,
          current_class_id: r.classId || payload.current_class_id,
          photo_url: null,
        }));

        // One insert, so the whole family is saved together or not at all
        const { data: insertedRows, error } = await sb.from('students').insert([payload, ...siblingPayloads]).select();
        if (error) throw error;
        const saved = (insertedRows || []) as Student[];

        if (currentAcademicSession) {
          const enrolments = saved
            .filter((st) => st.current_class_id)
            .map((st) => ({
              school_id: activeSchool.id,
              student_id: st.id,
              class_id: st.current_class_id as string,
              session_id: currentAcademicSession.id,
              status: 'active',
            }));
          if (enrolments.length > 0) await sb.from('class_enrolments').upsert(enrolments, { onConflict: 'student_id,session_id' });
        }

        notify(
          'success',
          saved.length > 1 ? `${saved.length} children registered` : 'Student registered',
          saved.map((st) => st.admission_number).join(', ')
        );

        if (saved.length > 0 && createParentLogin && payload.guardian_email) {
          const login = await provisionParentForStudents({
            schoolId: activeSchool.id,
            name: payload.guardian_name || `Parent of ${payload.first_name}`,
            email: payload.guardian_email,
            phone: payload.guardian_phone || '',
            studentIds: saved.map((st) => st.id),
            studentNames: saved.map((st) => `${st.first_name} ${st.last_name}`),
            password: parentPassword,
          });
          setLoginsResult([login]);
        }
      }

      setFormOpen(false);
      await loadStudents();
    } catch (err) {
      notify('error', 'Could not save student', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteStudent = async () => {
    if (!confirmDeleteStudent) return;
    setSaving(true);
    try {
      const sb = requireSupabase();
      const { error } = await sb.from('students').delete().eq('id', confirmDeleteStudent.id);
      if (error) throw error;
      notify('success', 'Student deleted');
      setConfirmDeleteStudent(null);
      if (profileStudent) window.history.back();
      await loadStudents();
    } catch (err) {
      notify('error', 'Action failed', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const handleRestoreStudent = async (st: Student) => {
    if (!activeSchool) return;
    setSaving(true);
    try {
      const sb = requireSupabase();
      const { error } = await sb.from('students').update({ status: 'active' }).eq('id', st.id);
      if (error) throw error;
      notify('success', 'Student restored', `${st.first_name} ${st.last_name} is active again.`);
      setProfileStudent((open) => (open?.id === st.id ? { ...open, status: 'active' } : open));
      if (statusFilter === 'archived' && students.length === 1) {
        setStatusFilter('active');
        setPage(1);
      } else {
        await loadStudents();
      }
    } catch (err) {
      notify('error', 'Could not restore student', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const loadStudentExport = async () => {
    if (!activeSchool) return { headers: [], rows: [] };
    const sb = requireSupabase();
    const { data, error } = await sb
      .from('students')
      .select('*, class:classes(name, arm)')
      .eq('school_id', activeSchool.id)
      .order('last_name');
    if (error) throw new Error(error.message);
    const rows = ((data as Student[]) || []).map((s) => [
      s.admission_number,
      s.first_name,
      s.last_name,
      s.gender,
      s.class ? `${s.class.name} ${s.class.arm}` : '',
      s.guardian_name || '',
      s.guardian_phone || '',
      s.guardian_email || '',
      s.status,
      s.admission_date,
    ]);
    return {
      headers: ['Admission Number', 'First Name', 'Last Name', 'Gender', 'Class', 'Guardian', 'Guardian Phone', 'Guardian Email', 'Status', 'Admission Date'],
      rows,
    };
  };

  const handleExportStudents = async (format: ExportFormat, closeMenu: () => void) => {
    setExportingFormat(format);
    try {
      const { headers, rows } = await loadStudentExport();
      await exportTable(format, {
        filename: `students-${new Date().toISOString().slice(0, 10)}`,
        title: 'Student Population',
        schoolName: activeSchool?.name,
        headers,
        rows,
      });
      notify('success', `${format.toUpperCase()} downloaded`, `${rows.length} record${rows.length === 1 ? '' : 's'} exported.`);
      closeMenu();
    } catch (err) {
      notify('error', 'Export failed', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setExportingFormat(null);
    }
  };

  const handleCsvFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseCsvText(String(reader.result || ''));
      setCsvRows(parsed);
    };
    reader.readAsText(file);
  };

  const handleDownloadCsvTemplate = () => {
    const sampleClass = classes[0] ? `${classes[0].name} ${classes[0].arm}` : 'Primary 1 A';
    downloadCsv(
      'students-import-template.csv',
      ['admission_number', 'first_name', 'last_name', 'gender', 'class', 'guardian_name', 'guardian_phone', 'guardian_email'],
      [
        ['ADM/26/001', 'Amina', 'Bello', 'female', sampleClass, 'Mrs. Bello', '+2348000000001', 'amina.parent@example.com'],
        ['', 'Chinedu', 'Okafor', 'male', sampleClass, 'Mr. Okafor', '+2348000000002', 'okafor.family@example.com'],
      ]
    );
  };

  const csvAnalysis = useMemo(() => {
    const classMap = new Map(classes.map((c) => [`${c.name} ${c.arm}`.toLowerCase(), c]));
    const seenAdm = new Set<string>();
    return csvRows.map((r, index) => {
      const issues: string[] = [];
      if (!r.first_name?.trim() || !r.last_name?.trim()) issues.push('Missing first or last name');
      const adm = r.admission_number?.trim();
      if (adm) {
        const key = adm.toUpperCase();
        if (seenAdm.has(key)) issues.push('Duplicate admission no. in file');
        seenAdm.add(key);
      }
      if (r.guardian_email?.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(r.guardian_email.trim())) {
        issues.push('Invalid guardian email');
      }
      const matchedClass = r.class?.trim() ? classMap.get(r.class.trim().toLowerCase()) || null : classes[0] || null;
      if (r.class?.trim() && !matchedClass) {
        issues.push(`Unknown class "${r.class.trim()}"`);
      }
      return {
        index,
        row: r,
        matchedClass,
        valid: issues.length === 0,
        issues,
      };
    });
  }, [classes, csvRows]);

  const validCsvRows = useMemo(() => csvAnalysis.filter((item) => item.valid), [csvAnalysis]);

  const handleImportCsv = async () => {
    if (!activeSchool || validCsvRows.length === 0) return;
    setSaving(true);
    try {
      const sb = requireSupabase();
      const autoNumbers = await nextAdmissionNumbers(activeSchool.id, validCsvRows.length);
      const explicitAdms = validCsvRows
        .map((item) => item.row.admission_number?.trim())
        .filter((v): v is string => Boolean(v));
      const existingAdmSet = new Set<string>();
      if (explicitAdms.length > 0) {
        const { data: existingDupes } = await sb
          .from('students')
          .select('admission_number')
          .eq('school_id', activeSchool.id)
          .in('admission_number', explicitAdms);
        (existingDupes as Array<{ admission_number: string }> | null)?.forEach((d) =>
          existingAdmSet.add(d.admission_number.trim().toUpperCase())
        );
      }

      const rowsToInsert = validCsvRows.filter((item) => {
        const adm = item.row.admission_number?.trim().toUpperCase();
        return !adm || !existingAdmSet.has(adm);
      });
      const skippedExistingCount = validCsvRows.length - rowsToInsert.length;

      if (rowsToInsert.length === 0) {
        notify('info', 'Nothing new to import', 'Every valid row already exists in your school.');
        setCsvModalOpen(false);
        setCsvRows([]);
        return;
      }

      const payload = rowsToInsert.map(({ row: r, matchedClass }, idx) => ({
        school_id: activeSchool.id,
        admission_number: r.admission_number?.trim() || autoNumbers[idx],
        first_name: r.first_name.trim(),
        last_name: r.last_name.trim(),
        gender: r.gender?.toLowerCase() === 'male' ? 'male' : 'female',
        current_class_id: matchedClass?.id || null,
        guardian_name: r.guardian_name?.trim() || null,
        guardian_phone: r.guardian_phone?.trim() || null,
        guardian_email: r.guardian_email?.trim().toLowerCase() || null,
        status: 'active',
      }));

      if (payload.length === 0) throw new Error('No valid student rows found in CSV.');
      const { data: inserted, error } = await sb
        .from('students')
        .insert(payload)
        .select('id, first_name, last_name, current_class_id, guardian_name, guardian_phone, guardian_email');
      if (error) throw error;
      const saved = (inserted || []) as Array<{
        id: string; first_name: string; last_name: string; current_class_id: string | null;
        guardian_name: string | null; guardian_phone: string | null; guardian_email: string | null;
      }>;

      if (currentAcademicSession) {
        const enrolments = saved
          .filter((st) => st.current_class_id)
          .map((st) => ({
            school_id: activeSchool.id,
            student_id: st.id,
            class_id: st.current_class_id as string,
            session_id: currentAcademicSession.id,
            status: 'active',
          }));
        if (enrolments.length > 0) await sb.from('class_enrolments').upsert(enrolments, { onConflict: 'student_id,session_id' });
      }

      notify(
        'success',
        'CSV import complete',
        `${saved.length} student(s) imported${skippedExistingCount > 0 ? `, ${skippedExistingCount} already existed and were skipped` : ''}.`
      );

      // Register parents in the same step: one login per guardian email, linked to all of their children
      if (csvCreateLogins) {
        const groups = new Map<string, typeof saved>();
        for (const st of saved) {
          if (!st.guardian_email) continue;
          groups.set(st.guardian_email, [...(groups.get(st.guardian_email) || []), st]);
        }
        const logins: ParentLogin[] = [];
        for (const [email, kids] of groups) {
          logins.push(
            await provisionParentForStudents({
              schoolId: activeSchool.id,
              name: kids[0].guardian_name || `Parent of ${kids[0].first_name}`,
              email,
              phone: kids[0].guardian_phone || '',
              studentIds: kids.map((k) => k.id),
              studentNames: kids.map((k) => `${k.first_name} ${k.last_name}`),
            })
          );
        }
        if (logins.length > 0) setLoginsResult(logins);
        const withoutEmail = saved.filter((st) => !st.guardian_email).length;
        if (withoutEmail > 0) {
          notify('info', 'Some rows have no guardian email', `${withoutEmail} students were saved without a parent login.`);
        }
      }

      setCsvModalOpen(false);
      setCsvRows([]);
      await loadStudents();
    } catch (err) {
      notify('error', 'Import failed', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const classByLabel = useMemo(() => {
    const map = new Map<string, SchoolClass>();
    classes.forEach((c) => {
      const full = `${c.name} ${c.arm}`.trim().toLowerCase();
      map.set(full, c);
      map.set(full.replace(/\s+/g, ' '), c);
      map.set(`${c.name}${c.arm}`.toLowerCase(), c);
      if (!map.has(c.name.trim().toLowerCase())) {
        map.set(c.name.trim().toLowerCase(), c);
      }
    });
    return map;
  }, [classes]);

  const rawBulkStudentLines = useMemo(
    () =>
      bulkText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean),
    [bulkText]
  );

  const parsedBulkStudents = useMemo(() => {
    const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    const defaultClass = classes.find((c) => c.id === bulkDefaultClassId) || null;
    return rawBulkStudentLines.slice(0, 20).map((line, idx) => {
      const parts = line.split(/[,\t]+/).map((p) => p.trim());
      const fName = parts[0] || '';
      const lName = parts[1] || '';
      const genderRaw = (parts[2] || '').toLowerCase();
      const classRaw = parts[3] || '';
      const gEmail = (parts[4] || '').toLowerCase();
      const gPhone = parts[5] || '';

      const issues: string[] = [];
      if (!fName) issues.push('Missing first name');
      if (!lName) issues.push('Missing last name');

      let parsedGender: 'male' | 'female' = 'female';
      if (!genderRaw) {
        parsedGender = 'female';
      } else if (['male', 'm', 'boy'].includes(genderRaw)) {
        parsedGender = 'male';
      } else if (['female', 'f', 'girl'].includes(genderRaw)) {
        parsedGender = 'female';
      } else {
        issues.push('Gender must be male or female');
      }

      let matchedClass: SchoolClass | null = defaultClass;
      if (classRaw) {
        const hit = classByLabel.get(classRaw.toLowerCase().replace(/\s+/g, ' ')) || null;
        if (!hit) issues.push(`Unknown class "${classRaw}"`);
        matchedClass = hit;
      }

      if (gEmail && !emailRe.test(gEmail)) issues.push('Invalid parent email');

      return {
        index: idx,
        firstName: fName,
        lastName: lName,
        gender: parsedGender,
        classId: matchedClass?.id || null,
        classLabel: matchedClass ? `${matchedClass.name} ${matchedClass.arm}`.trim() : 'Unassigned',
        guardianEmail: gEmail,
        guardianPhone: gPhone,
        valid: issues.length === 0,
        issues,
      };
    });
  }, [bulkDefaultClassId, classByLabel, classes, rawBulkStudentLines]);

  const handleBulkCreateStudents = async () => {
    if (!activeSchool) return;
    const valid = parsedBulkStudents.filter((r) => r.valid);
    if (valid.length === 0) return;
    setBulkBusy(true);
    try {
      const sb = requireSupabase();
      const autoNumbers = await nextAdmissionNumbers(activeSchool.id, valid.length);
      const results: NonNullable<typeof bulkResults> = [];
      const createdStudents: Array<{ student: Student; email: string; phone: string }> = [];

      for (let i = 0; i < valid.length; i += 1) {
        const row = valid[i];
        const admNo = autoNumbers[i];
        try {
          const { data: inserted, error } = await sb
            .from('students')
            .insert({
              school_id: activeSchool.id,
              admission_number: admNo,
              first_name: row.firstName,
              last_name: row.lastName,
              gender: row.gender,
              current_class_id: row.classId,
              guardian_email: row.guardianEmail || null,
              guardian_phone: row.guardianPhone || null,
            })
            .select()
            .single();
          if (error) throw error;
          const st = inserted as Student;
          if (currentAcademicSession && st.current_class_id) {
            await sb.from('class_enrolments').upsert(
              {
                school_id: activeSchool.id,
                student_id: st.id,
                class_id: st.current_class_id,
                session_id: currentAcademicSession.id,
                status: 'active',
              },
              { onConflict: 'student_id,session_id' }
            );
          }
          createdStudents.push({ student: st, email: row.guardianEmail, phone: row.guardianPhone });
          results.push({
            firstName: row.firstName,
            lastName: row.lastName,
            admissionNumber: st.admission_number,
            gender: row.gender,
            classLabel: row.classLabel,
            guardianEmail: row.guardianEmail,
            guardianPhone: row.guardianPhone,
            status: 'created',
          });
        } catch (err) {
          results.push({
            firstName: row.firstName,
            lastName: row.lastName,
            admissionNumber: admNo,
            gender: row.gender,
            classLabel: row.classLabel,
            guardianEmail: row.guardianEmail,
            guardianPhone: row.guardianPhone,
            status: 'failed',
            error: err instanceof Error ? err.message : 'Could not add student',
          });
        }
      }

      if (bulkCreateParents && createdStudents.length > 0) {
        const byEmail = new Map<string, { phone: string; students: Student[] }>();
        createdStudents.forEach(({ student, email, phone }) => {
          if (!email) return;
          const existing = byEmail.get(email) || { phone, students: [] };
          existing.students.push(student);
          if (!existing.phone && phone) existing.phone = phone;
          byEmail.set(email, existing);
        });
        const logins: ParentLogin[] = [];
        for (const [email, group] of byEmail.entries()) {
          try {
            const login = await provisionParentForStudents({
              schoolId: activeSchool.id,
              name: `Parent of ${group.students[0].first_name}`,
              email,
              phone: group.phone,
              studentIds: group.students.map((s) => s.id),
              studentNames: group.students.map((s) => `${s.first_name} ${s.last_name}`),
            });
            logins.push(login);
          } catch {
            // Continue even if a single parent login fails
          }
        }
        if (logins.length > 0) setLoginsResult(logins);
      }

      setBulkResults(results);
      const added = results.filter((r) => r.status === 'created').length;
      const failed = results.length - added;
      if (added > 0) {
        notify(
          'success',
          `${added} student${added === 1 ? '' : 's'} added`,
          failed > 0 ? `${failed} not added. Check the list.` : 'Each one has an admission number.'
        );
        await loadStudents();
      } else {
        notify('error', 'No students could be added', 'Check the details and try again.');
      }
    } finally {
      setBulkBusy(false);
    }
  };

  const openBulk = () => {
    setBulkText('');
    setBulkResults(null);
    setBulkCreateParents(false);
    setBulkDefaultClassId(classFilter || classes[0]?.id || '');
    setBulkOpen(true);
  };
  const levels = [...new Set(classes.map((c) => c.name))];
  const arms = classes.filter((c) => c.name === levelFilter);
  const filtersOn = (classFilter ? 1 : 0) + (statusFilter !== 'active' ? 1 : 0);
  const people = `${totalCount} student${totalCount === 1 ? '' : 's'}`;
  const armLabel = classes.find((c) => c.id === classFilter);
  const listTitle = armLabel
    ? `${armLabel.name} ${armLabel.arm}, ${people}`
    : levelFilter
    ? `${levelFilter}, ${people}`
    : people;

  const moreMenu = (trigger: string, label: React.ReactNode) => (
    <ActionMenu title="Students" ariaLabel="More actions" triggerClassName={trigger} label={label}>
      {(close) => (
        <>
          <ActionMenuItem icon={Users} onClick={() => { close(); openBulk(); }}>
            Add several students
          </ActionMenuItem>
          <ActionMenuItem icon={Upload} onClick={() => { close(); setCsvModalOpen(true); }}>
            Add students from a file (CSV)
          </ActionMenuItem>
          <ActionMenuItem icon={FileText} disabled={exportingFormat !== null} onClick={() => void handleExportStudents('pdf', close)}>
            {exportingFormat === 'pdf' ? 'Getting the PDF...' : 'Download list as PDF'}
          </ActionMenuItem>
          <ActionMenuItem icon={FileSpreadsheet} disabled={exportingFormat !== null} onClick={() => void handleExportStudents('csv', close)}>
            {exportingFormat === 'csv' ? 'Getting the file...' : 'Download list as CSV'}
          </ActionMenuItem>
          <ActionMenuItem icon={HelpCircle} onClick={() => { close(); openHelpArticle('admin-add-student'); }}>
            How this works
          </ActionMenuItem>
        </>
      )}
    </ActionMenu>
  );

  const filterMenu = (
    <ActionMenu
      title="Filter students"
      align="right"
      panelClassName="sm:min-w-[260px]"
      triggerClassName={textLink}
      label={filtersOn ? `Filter (${filtersOn})` : 'Filter'}
    >
      {(close) => (
        <div className="space-y-4 p-1">
          {arms.length > 1 && (
            <label className="label">
              {levelFilter} arm
              <select
                value={classFilter}
                onChange={(e) => { setClassFilter(e.target.value); setPage(1); }}
                className="field mt-1.5"
              >
                <option value="">All of {levelFilter}</option>
                {arms.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.arm}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="label">
            Show
            <select
              value={statusFilter}
              onChange={(e) => { setStatusFilter(e.target.value as typeof statusFilter); setPage(1); }}
              className="field mt-1.5"
            >
              <option value="active">Active students</option>
              {hasArchived && <option value="archived">Archived students</option>}
              <option value="all">Everyone, including those who left</option>
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2.5">
            <button type="button" className={btnPlain} onClick={() => { setClassFilter(''); setStatusFilter('active'); setPage(1); }}>
              Clear
            </button>
            <button type="button" className={btnMain} onClick={close}>
              Show list
            </button>
          </div>
        </div>
      )}
    </ActionMenu>
  );

  const feeStatus = (st: Student) => {
    const left = owed.get(st.id);
    if (st.status !== 'active') return <span className="font-bold capitalize text-slate-600">{st.status}</span>;
    if (left === undefined) return <span className="text-slate-600">No fee set</span>;
    return left > 0 ? (
      <span className="font-bold tabular-nums text-amber-700">Owes {formatNaira(left, symbol)}</span>
    ) : (
      <span className="font-bold text-emerald-700">Fees paid</span>
    );
  };
  const classLabel = (st: Student) => (st.class ? `${st.class.name} ${st.class.arm}` : 'No class yet');
  const searching = Boolean(search.trim() || levelFilter || classFilter || statusFilter !== 'active');

  const listPage = (
    <>
      <PageHeader
        title="Students"
        subtitle={loading && students.length === 0 ? undefined : people}
        barActions={moreMenu(barIcon, <MoreVertical className="h-6 w-6" />)}
        actions={
          <>
            {moreMenu(btnPlain, <>More <ChevronDown className="h-4 w-4" /></>)}
            <button type="button" onClick={openCreateModal} className={btnMain}>
              <Plus className="h-5 w-5" />
              Add a student
            </button>
          </>
        }
      />
      <PageBand className="space-y-3">
        <SearchInput wide value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Name or admission number" />
        {levels.length > 0 && (
          <Chips
            onBand
            label="Class"
            value={levelFilter}
            options={[{ id: '', label: 'All' }, ...levels.map((l) => ({ id: l, label: l }))]}
            onChange={(next) => { setLevelFilter(next); setClassFilter(''); setPage(1); }}
          />
        )}
      </PageBand>

      {loadError ? (
        <ErrorState message={loadError} onRetry={loadStudents} />
      ) : loading && students.length === 0 ? (
        <SkeletonRows rows={6} cols={2} />
      ) : students.length === 0 && searching ? (
        <EmptyState
          icon={GraduationCap}
          title="No student found"
          description="Check the spelling, or look in all classes."
          action={
            <button
              type="button"
              className={btnPlain}
              onClick={() => { setSearch(''); setLevelFilter(''); setClassFilter(''); setStatusFilter('active'); setPage(1); }}
            >
              Show all students
            </button>
          }
        />
      ) : students.length === 0 ? (
        <EmptyState
          icon={GraduationCap}
          title="No students yet"
          description="Add your first student, or add a whole class at once."
          helpId="admin-import-students"
          steps={[
            'Make your classes first.',
            'Add one student, several at once, or a file from Excel or Google Sheets.',
            'Put in the parent’s email if you want the app to make their login.',
          ]}
          action={
            <>
              <button type="button" onClick={openBulk} className={btnPlain}>
                <Users className="h-5 w-5" />
                Add several students
              </button>
              <button type="button" onClick={() => setCsvModalOpen(true)} className={btnPlain}>
                <Upload className="h-5 w-5" />
                Use a file
              </button>
            </>
          }
        />
      ) : (
        <div className={loading ? 'opacity-60' : ''}>
          <div className="mb-1 flex items-center justify-between gap-3">
            <h2 className="text-lg font-bold">{listTitle}</h2>
            {filterMenu}
          </div>
          <ResponsiveTable
            rows={students}
            rowKey={(st) => st.id}
            onRowClick={(st) => setProfileStudent(st)}
            columns={[
              {
                key: 'student',
                header: 'Student',
                mobileRole: 'primary',
                render: (st) => (
                  <span className="flex items-center gap-3">
                    <Avatar name={`${st.first_name} ${st.last_name}`} src={st.photo_url} />
                    <span className="min-w-0">
                      <span className="block font-bold">
                        {st.first_name} {st.last_name}
                      </span>
                      <span className="block text-sm font-normal text-slate-600 md:hidden">{classLabel(st)}</span>
                    </span>
                  </span>
                ),
              },
              { key: 'number', header: 'Number', mobileRole: 'hidden', render: (st) => st.admission_number },
              { key: 'class', header: 'Class', mobileRole: 'hidden', render: classLabel },
              {
                key: 'parent',
                header: 'Parent',
                mobileRole: 'hidden',
                render: (st) => (
                  <>
                    <span className="block">{st.guardian_name || 'Not given'}</span>
                    <span className="block text-slate-600">{st.guardian_phone || st.guardian_email || ''}</span>
                  </>
                ),
              },
              { key: 'fees', header: 'Fees', align: 'right', mobileRole: 'meta', render: feeStatus },
            ]}
          />
          <Pagination
            page={page}
            pageSize={PAGE_SIZE}
            total={totalCount}
            onPageChange={(next) => { setPage(next); window.scrollTo(0, 0); }}
          />
        </div>
      )}
      <StickyAction>
        <button type="button" onClick={openCreateModal} className={btnMain}>
          <Plus className="h-5 w-5" />
          Add a student
        </button>
      </StickyAction>
    </>
  );

  return (
    <div>
      {paying ? (
        <RecordPayment
          key={paying.id}
          studentId={paying.id}
          onClose={(saved) => {
            setPaying(null);
            if (saved) void loadStudents();
          }}
        />
      ) : profileStudent ? (
        <StudentPage
          key={profileStudent.id}
          student={profileStudent}
          onClose={() => setProfileStudent(null)}
          onRecordPayment={() => setPaying(profileStudent)}
          onViewFees={onViewFees ? () => onViewFees(profileStudent) : undefined}
          onEdit={() => openEditModal(profileStudent)}
          onDelete={() => setConfirmDeleteStudent(profileStudent)}
          onRestore={() => void handleRestoreStudent(profileStudent)}
        />
      ) : (
        listPage
      )}

      {/* Create/Edit Student Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? 'Change student details' : 'Add a student'}
        size="lg"
      >
        <form onSubmit={handleSaveStudent} className="space-y-6">
          <div className="grid gap-5 sm:grid-cols-2">
            <label className="block">
              <span className="label">First name</span>
              <input type="text" required value={firstName} onChange={(e) => setFirstName(e.target.value)} className="field mt-1.5" />
            </label>
            <label className="block">
              <span className="label">Last name</span>
              <input type="text" required value={lastName} onChange={(e) => setLastName(e.target.value)} className="field mt-1.5" />
            </label>
            <label className="block">
              <span className="label">Class</span>
              <select value={classId} onChange={(e) => setClassId(e.target.value)} className="field mt-1.5">
                <option value="">Choose later</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.arm}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="label">Boy or girl</span>
              <select value={gender} onChange={(e) => setGender(e.target.value as 'male' | 'female')} className="field mt-1.5">
                <option value="female">Girl</option>
                <option value="male">Boy</option>
              </select>
            </label>
          </div>

          <section className="border-t border-slate-200 pt-5">
            <h3 className="text-lg font-bold">Parent or guardian</h3>
            <div className="mt-3 grid gap-5 sm:grid-cols-2">
              <label className="block sm:col-span-2">
                <span className="label">Name</span>
                <input type="text" value={guardianName} onChange={(e) => setGuardianName(e.target.value)} className="field mt-1.5" />
              </label>
              <label className="block">
                <span className="label">Phone</span>
                <input type="tel" value={guardianPhone} onChange={(e) => setGuardianPhone(e.target.value)} className="field mt-1.5" />
              </label>
              <label className="block">
                <span className="label">Email</span>
                <input type="email" value={guardianEmail} onChange={(e) => setGuardianEmail(e.target.value)} className="field mt-1.5" />
              </label>
            </div>
            {!editing && (
              <div className="mt-4">
                <label className="flex min-h-[44px] cursor-pointer items-center gap-3.5">
                  <input
                    type="checkbox"
                    checked={createParentLogin}
                    onChange={(e) => setCreateParentLogin(e.target.checked)}
                    className="h-6 w-6 shrink-0 accent-[var(--brand)]"
                  />
                  <span>
                    <span className="block font-bold">Make a login for this parent</span>
                    <span className="block text-sm text-slate-600">They need an email. One login works for all their children.</span>
                  </span>
                </label>
                {createParentLogin && (
                  <label className="mt-3 block">
                    <span className="label">Their first password</span>
                    <input
                      type="text"
                      minLength={8}
                      value={parentPassword}
                      onChange={(e) => setParentPassword(e.target.value)}
                      placeholder="Leave empty and we will make one"
                      data-no-voice
                      className="field mt-1.5"
                    />
                  </label>
                )}
              </div>
            )}
          </section>

          {!editing && (
            <section className="border-t border-slate-200 pt-5">
              <h3 className="text-lg font-bold">Brothers and sisters</h3>
              {siblings.map((r, idx) => {
                const update = (patch: Partial<SiblingDraft>) =>
                  setSiblings((prev) => prev.map((x) => (x.key === r.key ? { ...x, ...patch } : x)));
                return (
                  <div key={r.key} className="mt-3 rounded-xl bg-slate-100 p-4">
                    <div className="flex items-center justify-between">
                      <p className="font-bold">Child {idx + 2}</p>
                      <button
                        type="button"
                        onClick={() => setSiblings((prev) => prev.filter((x) => x.key !== r.key))}
                        className="min-h-[44px] font-bold text-red-700 underline underline-offset-4"
                      >
                        Remove
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <input type="text" placeholder="First name" aria-label="First name" value={r.firstName} onChange={(e) => update({ firstName: e.target.value })} className="field" />
                      <input type="text" placeholder="Last name" aria-label="Last name" value={r.lastName} onChange={(e) => update({ lastName: e.target.value })} className="field" />
                      <select aria-label="Boy or girl" value={r.gender} onChange={(e) => update({ gender: e.target.value as 'male' | 'female' })} className="field">
                        <option value="female">Girl</option>
                        <option value="male">Boy</option>
                      </select>
                      <select aria-label="Class" value={r.classId} onChange={(e) => update({ classId: e.target.value })} className="field">
                        <option value="">Class later</option>
                        {classes.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} {c.arm}
                          </option>
                        ))}
                      </select>
                      <label className="col-span-2 block">
                        <span className="label">Date of birth</span>
                        <input type="date" value={r.dob} onChange={(e) => update({ dob: e.target.value })} className="field mt-1.5" />
                      </label>
                    </div>
                  </div>
                );
              })}
              <button
                type="button"
                onClick={() =>
                  setSiblings((prev) => [
                    ...prev,
                    { key: Math.random().toString(36).slice(2), firstName: '', lastName: lastName, gender: 'female', classId: classId, dob: '', admissionNumber: '' },
                  ])
                }
                className={`${btnPlain} btn-small mt-3`}
              >
                <Plus className="h-4 w-4" />
                Add another child of this parent
              </button>
            </section>
          )}

          <Fold title="More details" detail="Date of birth, address and photo" startOpen={Boolean(editing)}>
            <div className="grid gap-5 sm:grid-cols-2">
              <label className="block">
                <span className="label">Date of birth</span>
                <input type="date" value={dob} onChange={(e) => setDob(e.target.value)} className="field mt-1.5" />
              </label>
              <label className="block">
                <span className="label">Admission number</span>
                <input type="text" readOnly value={admissionNumber || 'Given when you save'} className="field mt-1.5" />
              </label>
              <label className="block sm:col-span-2">
                <span className="label">Home address</span>
                <input type="text" value={address} onChange={(e) => setAddress(e.target.value)} className="field mt-1.5" />
              </label>
              <div className="sm:col-span-2">
                <PickFile label={photoFile ? 'Change photo' : 'Add a photo'} accept="image/jpeg,image/png,image/webp" onPick={setPhotoFile} />
                {photoFile && <p className="mt-1.5 text-sm text-slate-600 [overflow-wrap:anywhere]">{photoFile.name}</p>}
              </div>
            </div>
          </Fold>

          <button type="submit" disabled={saving} className="btn-main w-full">
            {saving ? 'Saving...' : editing ? 'Save changes' : 'Save student'}
          </button>
        </form>
      </Modal>

      {/* Add students from a file */}
      <Modal open={csvModalOpen} onClose={() => setCsvModalOpen(false)} title="Add students from a file" size="lg">
        <div className="space-y-6">
          <section>
            <h3 className="font-bold">1. Get the sheet and fill it in</h3>
            <p className="mb-3 text-sm text-slate-600">Only the first name and last name must be filled. Write classes like JSS 1 A.</p>
            <button type="button" onClick={handleDownloadCsvTemplate} className="btn-plain">
              <Download className="h-5 w-5" />
              Download the sheet
            </button>
          </section>
          <section>
            <h3 className="font-bold">2. Choose your file</h3>
            <p className="mb-3 text-sm text-slate-600">Save it as a CSV file first. Students already in the app are left out.</p>
            <input
              type="file"
              accept=".csv,text/csv"
              aria-label="Your file"
              onChange={handleCsvFileUpload}
              className="block w-full text-sm text-slate-600 file:mr-3 file:min-h-[48px] file:rounded-xl file:border-2 file:border-solid file:border-brand file:bg-white file:px-4 file:text-sm file:font-bold file:text-brand"
            />
          </section>
          {csvAnalysis.length > 0 && (
            <section>
              <h3 className="font-bold">3. Check the list</h3>
              <p className="text-sm">
                <span className="font-bold text-emerald-700">{validCsvRows.length} ready</span>
                {csvAnalysis.length > validCsvRows.length && (
                  <span className="font-bold text-red-700">, {csvAnalysis.length - validCsvRows.length} will be left out</span>
                )}
              </p>
              {csvAnalysis.length > validCsvRows.length && (
                <button
                  type="button"
                  onClick={() =>
                    downloadCsv(
                      'students-import-errors.csv',
                      ['row_number', 'first_name', 'last_name', 'class', 'guardian_email', 'issues'],
                      csvAnalysis
                        .filter((item) => !item.valid)
                        .map((item) => [
                          String(item.index + 2),
                          item.row.first_name || '',
                          item.row.last_name || '',
                          item.row.class || '',
                          item.row.guardian_email || '',
                          item.issues.join('; '),
                        ])
                    )
                  }
                  className="btn-plain btn-small mt-2"
                >
                  <Download className="h-4 w-4" />
                  Download the ones to fix
                </button>
              )}
              <ul className="mt-2 divide-y divide-slate-200 border-y border-slate-200">
                {[...csvAnalysis.filter((i) => !i.valid), ...csvAnalysis.filter((i) => i.valid)].slice(0, 20).map((item) => (
                  <li key={item.index} className="flex min-h-[52px] items-center justify-between gap-3 py-2">
                    <span className="min-w-0">
                      <span className="block font-bold">{`${item.row.first_name || ''} ${item.row.last_name || ''}`.trim() || 'No name'}</span>
                      <span className="block text-sm text-slate-600">
                        {item.matchedClass ? `${item.matchedClass.name} ${item.matchedClass.arm}` : item.row.class || 'No class'}
                      </span>
                    </span>
                    <span className={`max-w-[50%] text-right text-sm font-bold ${item.valid ? 'text-emerald-700' : 'text-red-700'}`}>
                      {item.valid ? 'Ready' : item.issues.join(', ')}
                    </span>
                  </li>
                ))}
              </ul>
              {csvAnalysis.length > 20 && <p className="mt-2 text-sm text-slate-600">And {csvAnalysis.length - 20} more.</p>}
            </section>
          )}
          <label className="flex min-h-[44px] cursor-pointer items-center gap-3.5">
            <input
              type="checkbox"
              checked={csvCreateLogins}
              onChange={(e) => setCsvCreateLogins(e.target.checked)}
              className="h-6 w-6 shrink-0 accent-[var(--brand)]"
            />
            Make a login for each parent with an email
          </label>
          <button type="button" disabled={validCsvRows.length === 0 || saving} onClick={handleImportCsv} className="btn-main w-full">
            {saving ? 'Adding...' : validCsvRows.length === 0 ? 'Add students' : `Add ${validCsvRows.length} ${validCsvRows.length === 1 ? 'student' : 'students'}`}
          </button>
        </div>
      </Modal>

      {/* Add several students */}
      <Modal open={bulkOpen} onClose={() => setBulkOpen(false)} size="lg" title={bulkResults ? 'Students added' : 'Add several students'}>
        {!bulkResults ? (
          <div className="space-y-5">
            <label className="block">
              <span className="label">Class</span>
              <select value={bulkDefaultClassId} onChange={(e) => setBulkDefaultClassId(e.target.value)} className="field mt-1.5">
                <option value="">Choose later</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.arm}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="label">One student on each line, up to 20</span>
              <span className="block text-sm text-slate-600">First name, last name, male or female. You can add a class, parent email and parent phone after that.</span>
              <textarea
                rows={6}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={`Amina, Bello, female\nChinedu, Okafor, male, JSS 1 A, parent@email.com, 08031234567`}
                className="field mt-1.5 w-full"
              />
            </label>
            {rawBulkStudentLines.length > 20 && <p className="text-sm font-bold text-amber-700">Only the first 20 will be added.</p>}
            {parsedBulkStudents.length > 0 && (
              <ul className="divide-y divide-slate-200 border-y border-slate-200">
                {parsedBulkStudents.map((row) => (
                  <li key={row.index} className="flex min-h-[52px] items-center justify-between gap-3 py-2">
                    <span className="min-w-0">
                      <span className="block font-bold">{[row.firstName, row.lastName].filter(Boolean).join(' ') || 'No name'}</span>
                      <span className="block text-sm text-slate-600">
                        {row.classLabel}, {row.gender}
                      </span>
                    </span>
                    <span className={`max-w-[50%] text-right text-sm font-bold ${row.valid ? 'text-emerald-700' : 'text-red-700'}`}>
                      {row.valid ? 'Ready' : row.issues.join(', ')}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <label className="flex min-h-[44px] cursor-pointer items-center gap-3.5">
              <input
                type="checkbox"
                checked={bulkCreateParents}
                onChange={(e) => setBulkCreateParents(e.target.checked)}
                className="h-6 w-6 shrink-0 accent-[var(--brand)]"
              />
              Make a login for each parent with an email
            </label>
            <button
              type="button"
              disabled={bulkBusy || parsedBulkStudents.every((l) => !l.valid)}
              onClick={() => void handleBulkCreateStudents()}
              className="btn-main w-full"
            >
              {bulkBusy ? 'Adding...' : `Add ${parsedBulkStudents.filter((l) => l.valid).length || ''} students`.replace('  ', ' ').replace('Add 1 students', 'Add 1 student')}
            </button>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={async () => {
                  const text = bulkResults
                    .map((r) =>
                      r.status === 'created'
                        ? `${r.firstName} ${r.lastName}, ${r.admissionNumber}, ${r.classLabel}`
                        : `${r.firstName} ${r.lastName}, not added: ${r.error || 'something went wrong'}`
                    )
                    .join('\n');
                  try {
                    await navigator.clipboard.writeText(text);
                    notify('success', 'List copied');
                  } catch {
                    notify('error', 'Could not copy');
                  }
                }}
                className="btn-plain btn-small"
              >
                <Copy className="h-4 w-4" />
                Copy the list
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    `new-students-${new Date().toISOString().slice(0, 10)}.csv`,
                    ['First name', 'Last name', 'Admission number', 'Gender', 'Class', 'Parent email', 'Parent phone', 'Status'],
                    bulkResults.map((r) => [
                      r.firstName,
                      r.lastName,
                      r.admissionNumber,
                      r.gender,
                      r.classLabel,
                      r.guardianEmail,
                      r.guardianPhone,
                      r.status,
                    ])
                  )
                }
                className="btn-plain btn-small"
              >
                <Download className="h-4 w-4" />
                Download
              </button>
            </div>
            <ul className="divide-y divide-slate-200 border-y border-slate-200">
              {bulkResults.map((r, i) => (
                <li key={`${r.admissionNumber}-${i}`} className="flex min-h-[56px] items-center justify-between gap-3 py-2">
                  <span className="min-w-0">
                    <span className="block font-bold">
                      {r.firstName} {r.lastName}
                    </span>
                    <span className="block text-sm text-slate-600">
                      {r.status === 'created' ? `${r.admissionNumber}, ${r.classLabel}` : r.error || 'Something went wrong'}
                    </span>
                  </span>
                  <span className={`shrink-0 text-sm font-bold ${r.status === 'created' ? 'text-emerald-700' : 'text-red-700'}`}>
                    {r.status === 'created' ? 'Added' : 'Not added'}
                  </span>
                </li>
              ))}
            </ul>
            <button type="button" onClick={() => setBulkOpen(false)} className="btn-main w-full">
              Done
            </button>
          </div>
        )}
      </Modal>

      <ParentLoginsModal logins={loginsResult} onClose={() => setLoginsResult(null)} />

      <ConfirmDialog
        open={Boolean(confirmDeleteStudent)}
        onClose={() => setConfirmDeleteStudent(null)}
        onConfirm={handleDeleteStudent}
        destructive
        loading={saving}
        title="Delete this student?"
        message={
          confirmDeleteStudent
            ? `${confirmDeleteStudent.first_name} ${confirmDeleteStudent.last_name}, with all their attendance and scores, will be gone for good.`
            : ''
        }
        confirmLabel="Delete"
      />
    </div>
  );
}
