import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  Copy,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  MessageCircle,
  Phone,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  Upload,
  Users,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { exportTable, type ExportFormat } from '../../lib/exportReport';
import { downloadCsv, formatDate, parseCsvText } from '../../lib/formatters';
import { nextAdmissionNumbers } from '../../lib/admissionNumber';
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
  StatusText,
} from '../ui/Primitives';
import { useToast } from '../ui/Toast';

const PAGE_SIZE = 12;

interface SiblingDraft {
  key: string;
  firstName: string;
  lastName: string;
  gender: 'male' | 'female';
  classId: string;
  dob: string;
  admissionNumber: string;
}

function toWhatsAppUrl(phone: string | null | undefined): string | null {
  const digits = (phone || '').replace(/\D/g, '');
  if (!digits) return null;
  const intl = digits.startsWith('234') ? digits : digits.startsWith('0') ? `234${digits.slice(1)}` : digits;
  return `https://wa.me/${intl}`;
}

export function StudentManagement({ onViewFees }: { onViewFees?: (student: Student) => void } = {}) {
  const { activeSchool, currentAcademicSession } = useAuth();
  const { notify } = useToast();

  const [students, setStudents] = useState<Student[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [search, setSearch] = useState(() => takeSearchHandoff('students')?.query ?? '');
  const [classFilter, setClassFilter] = useState('');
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

  const loadStudents = useCallback(async () => {
    if (!activeSchool) return;
    setLoading(true);
    setLoadError(null);
    try {
      const sb = requireSupabase();
      let query = sb
        .from('students')
        .select('*, class:classes(id, name, arm)', { count: 'exact' })
        .eq('school_id', activeSchool.id)
        .order('created_at', { ascending: false });

      if (statusFilter !== 'all') {
        query = query.eq('status', statusFilter);
      }
      if (classFilter) {
        query = query.eq('current_class_id', classFilter);
      }
      if (search.trim()) {
        const q = search.trim();
        query = query.or(
          `first_name.ilike.%${q}%,last_name.ilike.%${q}%,admission_number.ilike.%${q}%,guardian_name.ilike.%${q}%`
        );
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
      setStudents((data as Student[]) || []);
      setTotalCount(count || 0);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load students.';
      setLoadError(msg);
      notify('error', 'Failed to load students', msg);
    } finally {
      setLoading(false);
    }
  }, [activeSchool, classFilter, notify, page, search, statusFilter]);

  useEffect(() => {
    loadClasses();
  }, [loadClasses]);

  useEffect(() => {
    loadStudents();
  }, [loadStudents]);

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
      notify('success', 'Student deleted', 'Student record removed.');
      setConfirmDeleteStudent(null);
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
        `${saved.length} student(s) imported${skippedExistingCount > 0 ? ` · ${skippedExistingCount} already existed and were skipped` : ''}.`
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
          failed > 0 ? `${failed} failed — see details below.` : 'Admission numbers assigned automatically.'
        );
        await loadStudents();
      } else {
        notify('error', 'No students could be added', 'Check the details and try again.');
      }
    } finally {
      setBulkBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Students"
        subtitle="Add students, search records, and manage class lists."
        helpId="admin-add-student"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <ActionMenu
              title="More actions"
              align="right"
              label={
                <>
                  <span>More actions</span>
                  <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                </>
              }
            >
              {(close) => (
                <>
                  <ActionMenuItem
                    icon={Upload}
                    onClick={() => {
                      close();
                      setCsvModalOpen(true);
                    }}
                  >
                    Import students (CSV)
                  </ActionMenuItem>
                  <div className="my-1 border-t border-slate-100 pt-2">
                    <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Export student list
                    </p>
                    <ActionMenuItem
                      icon={FileText}
                      disabled={exportingFormat !== null}
                      onClick={() => void handleExportStudents('pdf', close)}
                    >
                      {exportingFormat === 'pdf' ? 'Exporting PDF...' : 'Download PDF'}
                    </ActionMenuItem>
                    <ActionMenuItem
                      icon={FileSpreadsheet}
                      disabled={exportingFormat !== null}
                      onClick={() => void handleExportStudents('csv', close)}
                    >
                      {exportingFormat === 'csv' ? 'Exporting CSV...' : 'Download CSV'}
                    </ActionMenuItem>
                  </div>
                </>
              )}
            </ActionMenu>
            <button
              type="button"
              onClick={() => {
                setBulkText('');
                setBulkResults(null);
                setBulkCreateParents(false);
                setBulkDefaultClassId(classFilter || classes[0]?.id || '');
                setBulkOpen(true);
              }}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Users className="h-4 w-4" />
              <span>Add several students</span>
            </button>
            <button type="button" onClick={openCreateModal} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700">
              <Plus className="h-4 w-4" /><span>Add Student</span>
            </button>
          </div>
        }
      />

      {/* Filter Bar */}
      <div className="mb-4 flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <SearchInput
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          placeholder="Search students"
        />
        <div className="flex flex-wrap items-center gap-2.5">
          <ActionMenu
            title="Filter students"
            align="right"
            panelClassName="sm:min-w-[260px]"
            triggerClassName="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 sm:min-h-[42px]"
            label={
              <>
                <SlidersHorizontal className="h-3.5 w-3.5 text-slate-500" />
                <span>Filters</span>
                {(classFilter || statusFilter !== 'active') && (
                  <span className="ml-0.5 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-brand px-1 text-[10px] font-bold text-white">
                    {(classFilter ? 1 : 0) + (statusFilter !== 'active' ? 1 : 0)}
                  </span>
                )}
              </>
            }
          >
            {(close) => (
              <div className="space-y-3 p-1">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">Class</label>
                  <select
                    value={classFilter}
                    onChange={(e) => {
                      setClassFilter(e.target.value);
                      setPage(1);
                    }}
                    className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700"
                  >
                    <option value="">All Classes</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} {c.arm}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <p className="mb-1 text-xs font-medium text-slate-600">Status</p>
                  <div className="flex rounded-lg bg-slate-100 p-1">
                    {(hasArchived ? (['active', 'archived', 'all'] as const) : (['active', 'all'] as const)).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => {
                          setStatusFilter(st);
                          setPage(1);
                        }}
                        className={`min-h-[38px] flex-1 rounded-md px-3 text-xs font-medium capitalize ${
                          statusFilter === st ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setClassFilter('');
                      setStatusFilter('active');
                      setPage(1);
                    }}
                    className="min-h-[40px] rounded-lg px-2 text-xs font-medium text-slate-600 hover:text-slate-900"
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    onClick={close}
                    className="min-h-[40px] rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover"
                  >
                    Done
                  </button>
                </div>
              </div>
            )}
          </ActionMenu>
        </div>
      </div>

      {loadError ? (
        <ErrorState message={loadError} onRetry={loadStudents} />
      ) : loading ? (
        <SkeletonRows rows={6} cols={5} />
      ) : students.length === 0 ? (
        <EmptyState
          icon={GraduationCap}
          title="No students added yet"
          description="Register your first student or upload a whole class list from Excel/Google Sheets."
          helpId="admin-import-students"
          steps={[
            'Make sure your classes exist first.',
            'Add one pupil, paste up to 20 with "Add several students", or import a full CSV.',
            'Include parent emails if you want logins created automatically.',
          ]}
          action={
            <>
              <button
                type="button"
                onClick={() => {
                  setBulkText('');
                  setBulkResults(null);
                  setBulkCreateParents(false);
                  setBulkDefaultClassId(classes[0]?.id || '');
                  setBulkOpen(true);
                }}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Users className="h-4 w-4" />
                <span>Add several students</span>
              </button>
              <button
                type="button"
                onClick={() => setCsvModalOpen(true)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Upload className="h-4 w-4" />
                <span>Import CSV</span>
              </button>
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover"
              >
                <Plus className="h-4 w-4" />
                <span>Add student</span>
              </button>
            </>
          }
        />
      ) : (
        <div>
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
                  <div className="flex items-center gap-3">
                    <Avatar name={`${st.first_name} ${st.last_name}`} src={st.photo_url} size="sm" />
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900">
                        {st.first_name} {st.last_name}
                      </p>
                      <p className="hidden text-xs capitalize text-slate-500 md:block">{st.gender}</p>
                    </div>
                  </div>
                ),
              },
              {
                key: 'admission_number',
                header: 'Admission No.',
                mobileRole: 'secondary',
                className: 'font-mono text-xs text-slate-700 tabular-nums',
                render: (st) => <span className="font-mono text-xs text-slate-600">{st.admission_number}</span>,
              },
              {
                key: 'class',
                header: 'Class',
                mobileRole: 'meta',
                className: 'text-xs text-slate-700',
                render: (st) => (
                  <div className="flex flex-col items-end gap-0.5 md:items-start">
                    <span className="text-xs font-semibold text-slate-800">
                      {st.class ? `${st.class.name} ${st.class.arm}` : 'Unassigned'}
                    </span>
                    <span className="md:hidden">
                      <StatusText
                        tone={st.status === 'active' ? 'success' : 'neutral'}
                        label={st.status === 'active' ? 'Active' : st.status}
                      />
                    </span>
                  </div>
                ),
              },
              {
                key: 'guardian',
                header: 'Guardian Contact',
                mobileRole: 'detail',
                render: (st) => (
                  <div>
                    <p className="text-xs font-medium text-slate-800">{st.guardian_name || '—'}</p>
                    <p className="text-[11px] text-slate-500">{st.guardian_phone || st.guardian_email || ''}</p>
                  </div>
                ),
              },
              {
                key: 'gender',
                header: 'Gender',
                mobileRole: 'detail',
                headerClassName: 'hidden',
                className: 'hidden',
                render: (st) => <span className="capitalize">{st.gender}</span>,
              },
              {
                key: 'status',
                header: 'Status',
                mobileRole: 'hidden',
                render: (st) => (
                  <StatusText
                    tone={st.status === 'active' ? 'success' : 'neutral'}
                    label={st.status === 'active' ? 'Active' : st.status}
                  />
                ),
              },
              {
                key: 'actions',
                header: 'Actions',
                align: 'right',
                mobileRole: 'actions',
                render: (st) => (
                  <div className="inline-flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => setProfileStudent(st)}
                      className="flex h-11 w-11 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 md:h-9 md:w-9"
                      title="View profile"
                      aria-label={`View ${st.first_name} profile`}
                    >
                      <Eye className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(st)}
                      className="flex h-11 w-11 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-brand md:h-9 md:w-9"
                      title="Edit student"
                      aria-label={`Edit ${st.first_name}`}
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>
                    {st.status === 'archived' && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleRestoreStudent(st)}
                        className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 md:min-h-[36px]"
                        title="Restore student"
                        aria-label={`Restore ${st.first_name}`}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Restore</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteStudent(st)}
                      className="flex h-11 w-11 items-center justify-center rounded-lg text-slate-600 hover:bg-red-50 hover:text-red-600 md:h-9 md:w-9"
                      title="Delete student"
                      aria-label={`Delete ${st.first_name}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ),
              },
            ]}
          />
          <Pagination page={page} pageSize={PAGE_SIZE} total={totalCount} onPageChange={setPage} />
        </div>
      )}

      {/* Create/Edit Student Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? 'Edit Student Record' : 'Register New Student'}
        size="lg"
      >
        <form onSubmit={handleSaveStudent} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Admission Number</label>
              <input
                type="text"
                readOnly
                value={admissionNumber || 'Assigned when you save'}
                aria-describedby="adm-auto-note"
                className="mt-1 min-h-[42px] w-full cursor-not-allowed rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-sm text-slate-600"
              />
              <p id="adm-auto-note" className="mt-1 text-[11px] text-slate-500">Generated by the portal. It cannot be edited.</p>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Class Arm</label>
              <select
                value={classId}
                onChange={(e) => setClassId(e.target.value)}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
              >
                <option value="">Unassigned</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.arm}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">First Name</label>
              <input
                type="text"
                required
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Last Name</label>
              <input
                type="text"
                required
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Gender</label>
              <select
                value={gender}
                onChange={(e) => setGender(e.target.value as 'male' | 'female')}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
              >
                <option value="female">Female</option>
                <option value="male">Male</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Date of Birth</label>
              <input
                type="date"
                value={dob}
                onChange={(e) => setDob(e.target.value)}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm"
              />
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4">
            <p className="mb-3 text-xs font-semibold text-slate-900">Guardian / Parent Contact</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">Guardian Name</label>
                <input
                  type="text"
                  value={guardianName}
                  onChange={(e) => setGuardianName(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Phone</label>
                <input
                  type="tel"
                  value={guardianPhone}
                  onChange={(e) => setGuardianPhone(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Email</label>
                <input
                  type="email"
                  value={guardianEmail}
                  onChange={(e) => setGuardianEmail(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm"
                />
              </div>
            </div>
            {!editing && (
              <div className="mt-3 rounded-lg border border-slate-200 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-900">Other children of this parent</p>
                    <p className="text-[11px] text-slate-500">Register brothers and sisters now. They share the guardian details above and one parent login.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setSiblings((prev) => [
                        ...prev,
                        { key: Math.random().toString(36).slice(2), firstName: '', lastName: lastName, gender: 'female', classId: classId, dob: '', admissionNumber: '' },
                      ])
                    }
                    className="min-h-[36px] shrink-0 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    + Add child
                  </button>
                </div>
                {siblings.map((r, idx) => {
                  const update = (patch: Partial<SiblingDraft>) =>
                    setSiblings((prev) => prev.map((x) => (x.key === r.key ? { ...x, ...patch } : x)));
                  return (
                    <div key={r.key} className="mt-3 rounded-lg bg-slate-50 p-3">
                      <div className="mb-2 flex items-center justify-between">
                        <p className="text-xs font-semibold text-slate-700">Child {idx + 2}</p>
                        <button type="button" onClick={() => setSiblings((prev) => prev.filter((x) => x.key !== r.key))} className="text-xs font-medium text-red-600">
                          Remove
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        <input type="text" placeholder="First name" value={r.firstName} onChange={(e) => update({ firstName: e.target.value })} className="min-h-[42px] rounded-lg border border-slate-200 bg-white px-3 text-sm" />
                        <input type="text" placeholder="Last name" value={r.lastName} onChange={(e) => update({ lastName: e.target.value })} className="min-h-[42px] rounded-lg border border-slate-200 bg-white px-3 text-sm" />
                        <select value={r.gender} onChange={(e) => update({ gender: e.target.value as 'male' | 'female' })} className="min-h-[42px] rounded-lg border border-slate-200 bg-white px-3 text-sm">
                          <option value="female">Female</option>
                          <option value="male">Male</option>
                        </select>
                        <select value={r.classId} onChange={(e) => update({ classId: e.target.value })} className="min-h-[42px] rounded-lg border border-slate-200 bg-white px-3 text-sm">
                          <option value="">No class yet</option>
                          {classes.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name} {c.arm}
                            </option>
                          ))}
                        </select>
                        <input type="date" value={r.dob} onChange={(e) => update({ dob: e.target.value })} aria-label="Date of birth" className="min-h-[42px] rounded-lg border border-slate-200 bg-white px-3 text-sm" />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {!editing && (
              <div className="mt-3 rounded-lg bg-slate-50 p-3">
                <label className="flex items-start gap-2 text-xs text-slate-700">
                  <input type="checkbox" checked={createParentLogin} onChange={(e) => setCreateParentLogin(e.target.checked)} className="mt-0.5 h-4 w-4" />
                  <span>
                    <span className="font-semibold text-slate-900">Create parent login now</span>
                    <span className="block text-slate-500">The parent account is created and linked to this student in one step. Siblings with the same email share one login.</span>
                  </span>
                </label>
                {createParentLogin && (
                  <div className="mt-2">
                    <label className="block text-xs font-medium text-slate-700">Temporary password (optional)</label>
                    <input
                      type="text"
                      minLength={8}
                      value={parentPassword}
                      onChange={(e) => setParentPassword(e.target.value)}
                      placeholder="Leave blank to auto-generate"
                      className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Home Address</label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Student Passport Photo</label>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => setPhotoFile(e.target.files?.[0] || null)}
                className="mt-1 block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-blue-50 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-blue-700"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2.5 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="min-h-[42px] rounded-lg border border-slate-200 px-4 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[42px] rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Register Student'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Profile Sheet Modal with Quick Actions */}
      <Modal
        open={Boolean(profileStudent)}
        onClose={() => setProfileStudent(null)}
        title="Student Profile"
        size="md"
      >
        {profileStudent && (() => {
          const waUrl = toWhatsAppUrl(profileStudent.guardian_phone);
          const phoneHref = profileStudent.guardian_phone ? `tel:${profileStudent.guardian_phone.replace(/\s+/g, '')}` : null;
          return (
            <div className="space-y-4">
              <div className="flex items-center gap-4">
                <Avatar
                  name={`${profileStudent.first_name} ${profileStudent.last_name}`}
                  src={profileStudent.photo_url}
                  size="lg"
                />
                <div className="min-w-0">
                  <h3 className="text-lg font-bold text-slate-900">
                    {profileStudent.first_name} {profileStudent.last_name}
                  </h3>
                  <p className="text-xs text-slate-600">
                    <span className="font-mono">{profileStudent.admission_number}</span>
                    {' · '}
                    {profileStudent.class ? `${profileStudent.class.name} ${profileStudent.class.arm}` : 'Unassigned'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {phoneHref ? (
                  <a
                    href={phoneHref}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    <Phone className="h-4 w-4 text-brand" />
                    <span>Call guardian</span>
                  </a>
                ) : (
                  <span className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-400">
                    <Phone className="h-4 w-4" />
                    <span>No phone</span>
                  </span>
                )}
                {waUrl ? (
                  <a
                    href={waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                  >
                    <MessageCircle className="h-4 w-4" />
                    <span>WhatsApp guardian</span>
                  </a>
                ) : (
                  <span className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-400">
                    <MessageCircle className="h-4 w-4" />
                    <span>No WhatsApp</span>
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const target = profileStudent;
                    setProfileStudent(null);
                    openEditModal(target);
                  }}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <Edit3 className="h-4 w-4 text-slate-600" />
                  <span>Edit</span>
                </button>
                {onViewFees && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = profileStudent;
                      setProfileStudent(null);
                      onViewFees(target);
                    }}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-brand px-3 text-xs font-semibold text-white hover:bg-brand-hover"
                  >
                    <Wallet className="h-4 w-4" />
                    <span>View fees</span>
                  </button>
                )}
              </div>

              <dl className="grid grid-cols-2 gap-3 border-t border-slate-200 pt-4 text-xs">
                <div>
                  <dt className="text-slate-500">Gender</dt>
                  <dd className="mt-0.5 font-medium capitalize text-slate-900">{profileStudent.gender}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Date of Birth</dt>
                  <dd className="mt-0.5 font-medium text-slate-900">{formatDate(profileStudent.date_of_birth)}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Guardian</dt>
                  <dd className="mt-0.5 font-medium text-slate-900">{profileStudent.guardian_name || '—'}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Guardian Contact</dt>
                  <dd className="mt-0.5 break-words font-medium text-slate-900">
                    {profileStudent.guardian_phone || profileStudent.guardian_email || '—'}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-slate-500">Address</dt>
                  <dd className="mt-0.5 font-medium text-slate-900">{profileStudent.address || '—'}</dd>
                </div>
              </dl>
            </div>
          );
        })()}
      </Modal>

      {/* Bulk CSV Import Modal */}
      <Modal
        open={csvModalOpen}
        onClose={() => setCsvModalOpen(false)}
        title="Import Students via CSV"
        subtitle="Columns: admission_number, first_name, last_name, gender, class, guardian_name, guardian_phone, guardian_email"
        size="lg"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={handleCsvFileUpload}
              className="block max-w-xs text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-blue-50 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-blue-700"
            />
            <button
              type="button"
              onClick={handleDownloadCsvTemplate}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download template</span>
            </button>
          </div>
          <p className="text-[11px] leading-relaxed text-slate-500">
            Required columns: <strong>first_name</strong>, <strong>last_name</strong>. Optional: admission_number (auto-filled if blank), gender (male/female), class (e.g. JSS 1 A), guardian_name, guardian_phone, guardian_email. Anything that already exists is skipped automatically.
          </p>
          <label className="flex items-start gap-2 text-xs text-slate-700">
            <input type="checkbox" checked={csvCreateLogins} onChange={(e) => setCsvCreateLogins(e.target.checked)} className="mt-0.5 h-4 w-4" />
            <span>Create parent logins for every row that has a guardian_email (siblings with the same email share one login)</span>
          </label>
          {csvAnalysis.length > 0 && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                <span className="font-semibold text-emerald-700">{validCsvRows.length} valid row(s) ready</span>
                {csvAnalysis.length - validCsvRows.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-red-700">
                      {csvAnalysis.length - validCsvRows.length} invalid row(s) will be skipped
                    </span>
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
                      className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 text-[11px] font-semibold text-red-800 hover:bg-red-100"
                    >
                      <Download className="h-3 w-3" />
                      <span>Download error list</span>
                    </button>
                  </div>
                )}
              </div>
              <div className="max-h-60 overflow-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 font-semibold text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Student</th>
                      <th className="px-3 py-2">Class</th>
                      <th className="px-3 py-2">Guardian</th>
                      <th className="px-3 py-2">Validation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {csvAnalysis.slice(0, 20).map((item) => (
                      <tr key={item.index} className={item.valid ? '' : 'bg-red-50/50'}>
                        <td className="px-3 py-2 font-medium text-slate-900">
                          {item.row.first_name || '—'} {item.row.last_name || '—'}
                        </td>
                        <td className="px-3 py-2">
                          {item.matchedClass ? `${item.matchedClass.name} ${item.matchedClass.arm}` : item.row.class || '—'}
                        </td>
                        <td className="px-3 py-2">{item.row.guardian_email || item.row.guardian_name || '—'}</td>
                        <td className="px-3 py-2">
                          {item.valid ? (
                            <span className="font-semibold text-emerald-700">Ready</span>
                          ) : (
                            <span className="text-red-700">{item.issues.join('; ')}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCsvModalOpen(false)}
              className="min-h-[40px] rounded-lg border border-slate-200 px-4 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={validCsvRows.length === 0 || saving}
              onClick={handleImportCsv}
              className="min-h-[40px] rounded-lg bg-brand px-4 text-xs font-semibold text-white disabled:opacity-50"
            >
              {saving ? 'Importing...' : `Import ${validCsvRows.length} Valid Rows`}
            </button>
          </div>
        </div>
      </Modal>

      {/* Bulk Add Several Students Modal */}
      <Modal
        open={bulkOpen}
        onClose={() => setBulkOpen(false)}
        size="lg"
        title={bulkResults ? 'Students added' : 'Add several students'}
        subtitle={
          bulkResults
            ? 'Copy or download the new admission numbers for your records.'
            : 'Paste one student per line: First name, Last name, Gender (male/female), Class (optional), Parent email (optional), Parent phone (optional) — up to 20 students.'
        }
      >
        {!bulkResults ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
              <span>Default class (used when a line leaves Class blank):</span>
              <select
                value={bulkDefaultClassId}
                onChange={(e) => setBulkDefaultClassId(e.target.value)}
                aria-label="Default class"
                className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800"
              >
                <option value="">Unassigned</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.arm}
                  </option>
                ))}
              </select>
            </div>

            <textarea
              rows={6}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder={`Chinedu, Okafor, male, JSS 1 A, parent@email.com, 08031234567\nAmina, Bello, female`}
              className="w-full rounded-xl border border-slate-200 bg-white p-3 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15"
            />

            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={bulkCreateParents}
                onChange={(e) => setBulkCreateParents(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-brand focus:ring-brand"
              />
              <span>Also create parent portal logins for rows that include a parent email</span>
            </label>

            {rawBulkStudentLines.length > 20 && (
              <p className="text-xs font-medium text-amber-700">
                Only the first 20 lines will be added in this batch ({rawBulkStudentLines.length} entered).
              </p>
            )}

            {parsedBulkStudents.length > 0 && (
              <div className="max-h-52 overflow-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 font-semibold text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Student</th>
                      <th className="px-3 py-2">Gender</th>
                      <th className="px-3 py-2">Class</th>
                      <th className="px-3 py-2">Parent</th>
                      <th className="px-3 py-2">Check</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {parsedBulkStudents.map((row) => (
                      <tr key={row.index} className={row.valid ? '' : 'bg-red-50/60'}>
                        <td className="px-3 py-2 font-medium text-slate-900">
                          {[row.firstName, row.lastName].filter(Boolean).join(' ') || '—'}
                        </td>
                        <td className="px-3 py-2 capitalize text-slate-700">{row.gender}</td>
                        <td className="px-3 py-2 text-slate-700">{row.classLabel}</td>
                        <td className="px-3 py-2 text-slate-600">
                          {row.guardianEmail || row.guardianPhone || '—'}
                        </td>
                        <td className="px-3 py-2">
                          {row.valid ? (
                            <span className="font-semibold text-emerald-700">Ready</span>
                          ) : (
                            <span className="text-red-700">{row.issues.join(', ')}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBulkOpen(false)}
                className="min-h-[42px] rounded-lg border border-slate-200 px-4 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={bulkBusy || parsedBulkStudents.filter((l) => l.valid).length === 0}
                onClick={() => void handleBulkCreateStudents()}
                className="min-h-[42px] rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-50"
              >
                {bulkBusy
                  ? 'Adding students...'
                  : `Add ${parsedBulkStudents.filter((l) => l.valid).length} student(s)`}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span>
                {bulkResults.filter((r) => r.status === 'created').length} added ·{' '}
                {bulkResults.filter((r) => r.status === 'failed').length} failed
              </span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const text = bulkResults
                      .map((r) =>
                        r.status === 'created'
                          ? `${r.firstName} ${r.lastName} · ${r.admissionNumber} · ${r.classLabel}`
                          : `${r.firstName} ${r.lastName} — Failed: ${r.error || 'Error'}`
                      )
                      .join('\n');
                    try {
                      await navigator.clipboard.writeText(text);
                      notify('success', 'Student list copied');
                    } catch {
                      notify('error', 'Could not copy');
                    }
                  }}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy all</span>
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
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download CSV</span>
                </button>
              </div>
            </div>

            <div className="max-h-72 space-y-2 overflow-auto">
              {bulkResults.map((r, i) => (
                <div
                  key={`${r.admissionNumber}-${i}`}
                  className={`rounded-xl border p-3 text-xs ${
                    r.status === 'failed' ? 'border-red-200 bg-red-50/60' : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-slate-900">
                        {r.firstName} {r.lastName}{' '}
                        {r.status === 'created' && (
                          <span className="font-mono font-normal text-slate-500">({r.admissionNumber})</span>
                        )}
                      </p>
                      <p className="mt-0.5 text-slate-600">
                        {r.classLabel} · <span className="capitalize">{r.gender}</span>
                        {r.guardianEmail ? ` · ${r.guardianEmail}` : ''}
                      </p>
                    </div>
                    <StatusText
                      tone={r.status === 'created' ? 'success' : 'danger'}
                      label={r.status === 'created' ? 'Added' : 'Failed'}
                    />
                  </div>
                  {r.status === 'failed' && r.error && (
                    <p className="mt-1 text-red-700">{r.error}</p>
                  )}
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setBulkResults(null);
                  setBulkText('');
                }}
                className="min-h-[40px] rounded-lg border border-slate-200 px-4 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Add more
              </button>
              <button
                type="button"
                onClick={() => setBulkOpen(false)}
                className="min-h-[40px] rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover"
              >
                Done
              </button>
            </div>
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
        title="Delete Student Record"
        message={
          confirmDeleteStudent
            ? `Permanently remove ${confirmDeleteStudent.first_name} ${confirmDeleteStudent.last_name} and all linked attendance/score history?`
            : ''
        }
        confirmLabel="Delete Permanently"
      />
    </div>
  );
}
