import { useLiveRefresh } from '../../hooks/useLiveRefresh';
import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookText,
  CalendarDays,
  CheckCircle2,
  Clock,
  Coffee,
  Copy,
  Plus,
  RefreshCw,
  Settings2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { cacheKey, getCached, invalidateCachePrefix, setCached } from '../../lib/cache';
import { requireSupabase } from '../../lib/supabase';
import type { FixedSlot, SchoolClass, Student, Subject, Teacher, TimetableSlot } from '../../types/database';
import {
  ALL_WEEK_DAYS,
  addMinutes,
  loadSchoolSchedule,
  periodsFor,
  saveSchoolSchedule,
  timeToMinutes,
  type Period,
  type Schedule,
} from '../../lib/schedule';
import { overlaps, subjectsForClass, teachersFor } from '../../lib/scope';
import { ExportButton } from '../ui/ExportButton';
import { EmptyState, Modal, PageHeader, SkeletonRows } from '../ui/Primitives';
import { useToast } from '../ui/Toast';

const TimetableAutoBuilder = lazy(() =>
  import('./TimetableAutoBuilder').then((m) => ({ default: m.TimetableAutoBuilder }))
);

function getDefaultWeekday(): number {
  const jsDay = new Date().getDay(); // 0 Sun .. 6 Sat
  return jsDay >= 1 && jsDay <= 5 ? jsDay : 1;
}

function isCurrentPeriod(day: number, start: string, end: string): boolean {
  const now = new Date();
  if (now.getDay() !== day) return false;
  const mins = now.getHours() * 60 + now.getMinutes();
  const toMins = (t: string) => {
    const [h, m] = t.split(':').map(Number);
    return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : -1;
  };
  const s = toMins(start);
  const e = toMins(end);
  return s >= 0 && e > s && mins >= s && mins < e;
}

export const WEEK_DAYS = ALL_WEEK_DAYS;

export const DEFAULT_PERIODS = [
  { index: 1, label: 'Period 1', start: '08:00', end: '08:45' },
  { index: 2, label: 'Period 2', start: '08:45', end: '09:30' },
  { index: 3, label: 'Period 3', start: '09:30', end: '10:15' },
  { index: 4, label: 'Period 4', start: '10:35', end: '11:20' },
  { index: 5, label: 'Period 5', start: '11:20', end: '12:05' },
  { index: 6, label: 'Period 6', start: '12:05', end: '12:50' },
  { index: 7, label: 'Period 7', start: '13:20', end: '14:05' },
  { index: 8, label: 'Period 8', start: '14:05', end: '14:50' },
] as const;

type TimelineRow =
  | { kind: 'period'; sortMin: number; period: Period }
  | { kind: 'fixed'; sortMin: number; fixed: FixedSlot };

interface TimetableModuleProps {
  mode: 'admin' | 'teacher' | 'parent';
  /** Provided for teacher mode */
  teacher?: Teacher | null;
  assignedClasses?: SchoolClass[];
  /** Provided for parent mode */
  childrenList?: Student[];
  selectedChildId?: string;
  /** Optional callback for teachers to open/create a Lesson Plan directly from a timetable slot */
  onOpenLessonPlan?: (slot: TimetableSlot) => void;
}

interface SlotDraft {
  id?: string;
  day_of_week: number;
  period_index: number;
  subject_id: string;
  teacher_id: string;
  start_time: string;
  end_time: string;
  room: string;
}

function isMissingTableError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return (
    err.code === '42P01' ||
    err.code === 'PGRST205' ||
    /does not exist|schema cache/i.test(err.message || '')
  );
}

export function TimetableModule({
  mode,
  teacher,
  assignedClasses = [],
  childrenList = [],
  selectedChildId,
  onOpenLessonPlan,
}: TimetableModuleProps) {
  const { activeSchool, settings, refreshWorkspace } = useAuth();
  const { notify } = useToast();

  const [loading, setLoading] = useState(true);
  const [missingTable, setMissingTable] = useState(false);
  const [slots, setSlots] = useState<TimetableSlot[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [schoolSchedule, setSchoolSchedule] = useState<Schedule>(() =>
    loadSchoolSchedule(activeSchool?.id || 'default', settings?.timetable_config)
  );

  const [selectedClassId, setSelectedClassId] = useState('');
  const [teacherScope, setTeacherScope] = useState<'my' | 'class'>('my');
  const [parentChildId, setParentChildId] = useState('');
  const [mobileDay, setMobileDay] = useState<number>(() => getDefaultWeekday());

  // Edit / Create modal (admin only)
  const [editingSlot, setEditingSlot] = useState<SlotDraft | null>(null);
  const [savingSlot, setSavingSlot] = useState(false);

  // Auto-builder modal (admin only)
  const [autoOpen, setAutoOpen] = useState(false);
  const [autoInitialScope, setAutoInitialScope] = useState<'single' | 'missing' | 'all'>('all');
  const [links, setLinks] = useState<Array<{ class_id: string; subject_id: string | null; teacher_id: string }>>([]);
  const [publishingDrafts, setPublishingDrafts] = useState(false);

  // Timetable settings (Fixed slots: Devotion, Break/Lunch + days)
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [draftSchedule, setDraftSchedule] = useState<Schedule>(schoolSchedule);
  const [savingConfig, setSavingConfig] = useState(false);

  // Quick Copy Day modal (admin only)
  const [copyOpen, setCopyOpen] = useState(false);
  const [copySourceDay, setCopySourceDay] = useState<number>(1);
  const [copyTargetDay, setCopyTargetDay] = useState<number>(2);
  const [copyingDay, setCopyingDay] = useState(false);

  useEffect(() => {
    if (!activeSchool) return;
    setSchoolSchedule(loadSchoolSchedule(activeSchool.id, settings?.timetable_config));
  }, [activeSchool?.id, settings?.timetable_config]);

  useEffect(() => {
    if (mode !== 'parent') return;
    if (selectedChildId && selectedChildId !== 'all') {
      setParentChildId(selectedChildId);
    } else if (childrenList.length > 0 && !childrenList.some((c) => c.id === parentChildId)) {
      setParentChildId(childrenList[0].id);
    }
  }, [mode, selectedChildId, childrenList, parentChildId]);

  const loadTimetable = useCallback(
    async (forceRefresh = false) => {
      if (!activeSchool) return;
      const key = cacheKey(activeSchool.id, `timetable:v2:${mode}:${teacher?.id || 'all'}`);
      if (!forceRefresh) {
        const cached = getCached<{
          slots: TimetableSlot[];
          classes: SchoolClass[];
          subjects: Subject[];
          teachers: Teacher[];
        }>(key);
        if (cached.hit && cached.data) {
          setSlots(cached.data.slots);
          setClasses(cached.data.classes);
          setSubjects(cached.data.subjects);
          setTeachers(cached.data.teachers);
          setLoading(false);
        }
      }

      setMissingTable(false);
      try {
        const sb = requireSupabase();
        const [slotsRes, clsRes, subjRes, tchRes] = await Promise.all([
          sb
            .from('timetable_slots')
            .select('*, subject:subjects(id, name, code), teacher:teachers(id, first_name, last_name), class:classes(id, name, arm)')
            .eq('school_id', activeSchool.id)
            .order('day_of_week')
            .order('period_index'),
          mode === 'teacher' && assignedClasses.length > 0
            ? Promise.resolve({ data: assignedClasses, error: null })
            : sb.from('classes').select('*').eq('school_id', activeSchool.id).order('level_order'),
          mode === 'admin'
            ? sb.from('subjects').select('*').eq('school_id', activeSchool.id).order('name')
            : Promise.resolve({ data: [], error: null }),
          mode === 'admin'
            ? sb.from('teachers').select('*').eq('school_id', activeSchool.id).eq('is_active', true).order('last_name')
            : Promise.resolve({ data: [], error: null }),
        ]);

        if (isMissingTableError(slotsRes.error)) {
          setMissingTable(true);
          setSlots([]);
          setLoading(false);
          return;
        }
        if (slotsRes.error) throw slotsRes.error;
        if (clsRes.error) throw clsRes.error;
        if (subjRes.error) throw subjRes.error;
        if (tchRes.error) throw tchRes.error;

        const nextSlots = (slotsRes.data as TimetableSlot[]) || [];
        const nextClasses = (clsRes.data as SchoolClass[]) || [];
        const nextSubjects = (subjRes.data as Subject[]) || [];
        const nextTeachers = (tchRes.data as Teacher[]) || [];

        setSlots(nextSlots);
        setClasses(nextClasses);
        setSubjects(nextSubjects);
        setTeachers(nextTeachers);
        setCached(key, {
          slots: nextSlots,
          classes: nextClasses,
          subjects: nextSubjects,
          teachers: nextTeachers,
        });

        if (nextClasses.length > 0 && !selectedClassId) {
          setSelectedClassId(nextClasses[0].id);
        }
      } catch (err) {
        notify('error', 'Failed to load timetable', err instanceof Error ? err.message : undefined);
      } finally {
        setLoading(false);
      }
    },
    [activeSchool, assignedClasses, mode, notify, selectedClassId, teacher?.id]
  );
  useLiveRefresh(() => loadTimetable(true));

  useEffect(() => {
    if (mode !== 'admin' || !activeSchool) return;
    const sb = requireSupabase();
    void Promise.all([
      sb.from('teacher_assignments').select('class_id, subject_id, teacher_id').eq('school_id', activeSchool.id),
      sb.from('class_subjects').select('class_id, subject_id').eq('school_id', activeSchool.id),
    ]).then(([{ data, error }, offered]) => {
        if (error) {
          notify('error', 'Failed to load teacher assignments', error.message);
          return;
        }
        setLinks([...(data || []), ...(offered.data || []).map((o) => ({ ...o, teacher_id: '' }))]);
      });
  }, [mode, activeSchool, notify]);

  useEffect(() => {
    void loadTimetable();
  }, [loadTimetable]);

  const activeParentChild = useMemo(
    () => childrenList.find((c) => c.id === parentChildId) || childrenList[0] || null,
    [childrenList, parentChildId]
  );

  const effectiveClassId = useMemo(() => {
    if (mode === 'parent') return activeParentChild?.current_class_id || '';
    return selectedClassId;
  }, [mode, activeParentChild?.current_class_id, selectedClassId]);

  const visibleSlots = useMemo(() => {
    const filtered = mode === 'admin' ? slots : slots.filter((s) => s.status !== 'draft');
    if (mode === 'teacher' && teacherScope === 'my' && teacher) {
      return filtered.filter((s) => s.teacher_id === teacher.id);
    }
    if (!effectiveClassId) return [];
    return filtered.filter((s) => s.class_id === effectiveClassId);
  }, [effectiveClassId, mode, slots, teacher, teacherScope]);

  const draftSlotsCount = useMemo(
    () => slots.filter((s) => s.status === 'draft').length,
    [slots]
  );

  const activeDays = useMemo(
    () =>
      schoolSchedule.days && schoolSchedule.days.length > 0
        ? WEEK_DAYS.filter((d) => schoolSchedule.days.includes(d.day))
        : WEEK_DAYS,
    [schoolSchedule.days]
  );

  const periods = useMemo(() => periodsFor(schoolSchedule, visibleSlots), [schoolSchedule, visibleSlots]);

  const timelineRows = useMemo<TimelineRow[]>(() => {
    const rows: TimelineRow[] = periods.map((p) => ({
      kind: 'period',
      sortMin: timeToMinutes(p.start),
      period: p,
    }));
    for (const fixed of schoolSchedule.fixedSlots || []) {
      rows.push({
        kind: 'fixed',
        sortMin: timeToMinutes(fixed.start),
        fixed,
      });
    }
    return rows.sort((a, b) => a.sortMin - b.sortMin || (a.kind === 'fixed' ? -1 : 1));
  }, [periods, schoolSchedule.fixedSlots]);

  const slotTeacherBusy = (teacherId: string) =>
    editingSlot
      ? slots.find(
          (s) =>
            s.teacher_id === teacherId &&
            s.class_id !== effectiveClassId &&
            s.day_of_week === editingSlot.day_of_week &&
            overlaps(editingSlot.start_time, editingSlot.end_time, s.start_time, s.end_time)
        ) || null
      : null;

  const slotLookup = useMemo(() => {
    const map = new Map<string, TimetableSlot[]>();
    for (const s of visibleSlots) {
      const k = `${s.day_of_week}-${s.period_index}`;
      const arr = map.get(k) || [];
      arr.push(s);
      map.set(k, arr);
    }
    return map;
  }, [visibleSlots]);

  const teacherConflict = editingSlot?.teacher_id ? slotTeacherBusy(editingSlot.teacher_id) : null;

  const handlePublishAllDrafts = async () => {
    if (!activeSchool) return;
    setPublishingDrafts(true);
    try {
      const { error } = await requireSupabase()
        .from('timetable_slots')
        .update({ status: 'published' })
        .eq('school_id', activeSchool.id)
        .eq('status', 'draft');
      if (error) throw error;
      invalidateCachePrefix(cacheKey(activeSchool.id, 'timetable:'));
      notify('success', 'Timetables published', 'Teachers and parents can now view the updated schedule.');
      await loadTimetable(true);
    } catch (err) {
      notify('error', 'Could not publish drafts', err instanceof Error ? err.message : undefined);
    } finally {
      setPublishingDrafts(false);
    }
  };

  const handleSaveTimetableSettings = async () => {
    if (!activeSchool) return;
    setSavingConfig(true);
    try {
      await saveSchoolSchedule(activeSchool.id, draftSchedule);
      setSchoolSchedule(draftSchedule);
      setSettingsOpen(false);
      notify('success', 'Timetable settings saved', 'Fixed slots and school days now apply to all views.');
      void refreshWorkspace();
    } catch (err) {
      notify('error', 'Could not save settings', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingConfig(false);
    }
  };

  const openCellEditor = (day: number, periodIndex: number) => {
    if (mode !== 'admin' || !effectiveClassId) return;
    const existing = slotLookup.get(`${day}-${periodIndex}`)?.[0];
    const def = periods.find((p) => p.index === periodIndex) || periods[0];
    setEditingSlot({
      id: existing?.id,
      day_of_week: day,
      period_index: periodIndex,
      subject_id: existing?.subject_id || '',
      teacher_id: existing?.teacher_id || '',
      start_time: existing?.start_time || def.start,
      end_time: existing?.end_time || def.end,
      room: existing?.room || '',
    });
  };

  const handleSaveSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSchool || !effectiveClassId || !editingSlot) return;
    if (!editingSlot.subject_id) {
      notify('error', 'Please select a subject for this period');
      return;
    }
    const startTime = editingSlot.start_time.trim() || '08:00';
    const endTime = editingSlot.end_time.trim() || '08:45';
    if (startTime >= endTime) {
      notify('error', 'Invalid time range', 'End time must be after start time.');
      return;
    }
    if (teacherConflict) {
      const clashClass = teacherConflict.class ? `${teacherConflict.class.name} ${teacherConflict.class.arm}` : 'another class';
      const clashTeacher = teachers.find((t) => t.id === editingSlot.teacher_id);
      const tName = clashTeacher ? `${clashTeacher.first_name} ${clashTeacher.last_name}`.trim() : 'This teacher';
      notify(
        'error',
        'Teacher timetable clash',
        `${tName} is already teaching ${clashClass} (${teacherConflict.start_time}–${teacherConflict.end_time}). Choose another teacher or time.`
      );
      return;
    }

    setSavingSlot(true);
    try {
      const sb = requireSupabase();
      const payload = {
        school_id: activeSchool.id,
        class_id: effectiveClassId,
        day_of_week: editingSlot.day_of_week,
        period_index: editingSlot.period_index,
        subject_id: editingSlot.subject_id,
        teacher_id: editingSlot.teacher_id || null,
        start_time: editingSlot.start_time.trim() || '08:00',
        end_time: editingSlot.end_time.trim() || '08:45',
        room: editingSlot.room.trim() || null,
        status: 'published',
      };
      const { error } = await sb
        .from('timetable_slots')
        .upsert(payload, { onConflict: 'class_id,day_of_week,period_index' });
      if (error) {
        if (/status/i.test(error.message || '')) {
          const { status: _s, ...fallback } = payload;
          const fb = await sb
            .from('timetable_slots')
            .upsert(fallback, { onConflict: 'class_id,day_of_week,period_index' });
          if (fb.error) throw fb.error;
        } else {
          throw error;
        }
      }

      invalidateCachePrefix(cacheKey(activeSchool.id, 'timetable:'));
      setEditingSlot(null);
      notify('success', 'Timetable updated');
      await loadTimetable(true);
    } catch (err) {
      notify('error', 'Could not save period', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingSlot(false);
    }
  };

  const handleDeleteSlot = async () => {
    if (!activeSchool || !editingSlot?.id) return;
    setSavingSlot(true);
    try {
      const { error } = await requireSupabase().from('timetable_slots').delete().eq('id', editingSlot.id);
      if (error) throw error;
      invalidateCachePrefix(cacheKey(activeSchool.id, 'timetable:'));
      setEditingSlot(null);
      notify('info', 'Period cleared');
      await loadTimetable(true);
    } catch (err) {
      notify('error', 'Could not clear period', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingSlot(false);
    }
  };

  const handleCopyDay = async () => {
    if (!activeSchool || !effectiveClassId || copySourceDay === copyTargetDay) return;
    const sourceRows = slots.filter((s) => s.class_id === effectiveClassId && s.day_of_week === copySourceDay);
    if (sourceRows.length === 0) {
      notify('info', 'Nothing to copy', 'The source day has no scheduled periods yet.');
      return;
    }

    const conflicts: string[] = [];
    for (const s of sourceRows) {
      if (!s.teacher_id) continue;
      const clash = slots.find(
        (other) =>
          other.teacher_id === s.teacher_id &&
          other.class_id !== effectiveClassId &&
          other.day_of_week === copyTargetDay &&
          overlaps(s.start_time, s.end_time, other.start_time, other.end_time)
      );
      if (clash) {
        const tch = teachers.find((t) => t.id === s.teacher_id);
        const tName = tch ? `${tch.first_name} ${tch.last_name}`.trim() : 'Teacher';
        const cLabel = clash.class ? `${clash.class.name} ${clash.class.arm}` : 'another class';
        conflicts.push(`${tName} (P${s.period_index} clashes with ${cLabel})`);
      }
    }
    if (conflicts.length > 0) {
      const targetDayLabel = WEEK_DAYS.find((d) => d.day === copyTargetDay)?.label || 'that day';
      notify(
        'error',
        `Cannot copy to ${targetDayLabel} — teacher clash`,
        conflicts.slice(0, 3).join('; ') + (conflicts.length > 3 ? ` (+${conflicts.length - 3} more)` : '')
      );
      return;
    }

    setCopyingDay(true);
    try {
      const sb = requireSupabase();
      const payload = sourceRows.map((s) => ({
        school_id: activeSchool.id,
        class_id: effectiveClassId,
        day_of_week: copyTargetDay,
        period_index: s.period_index,
        subject_id: s.subject_id,
        teacher_id: s.teacher_id,
        start_time: s.start_time,
        end_time: s.end_time,
        room: s.room,
        status: s.status || 'published',
      }));
      const { error } = await sb
        .from('timetable_slots')
        .upsert(payload, { onConflict: 'class_id,day_of_week,period_index' });
      if (error) {
        if (/status/i.test(error.message || '')) {
          const fallbackPayload = payload.map(({ status: _s, ...rest }) => rest);
          const fb = await sb
            .from('timetable_slots')
            .upsert(fallbackPayload, { onConflict: 'class_id,day_of_week,period_index' });
          if (fb.error) throw fb.error;
        } else {
          throw error;
        }
      }

      invalidateCachePrefix(cacheKey(activeSchool.id, 'timetable:'));
      setCopyOpen(false);
      notify('success', 'Day schedule copied', `${payload.length} periods copied.`);
      await loadTimetable(true);
    } catch (err) {
      notify('error', 'Copy failed', err instanceof Error ? err.message : undefined);
    } finally {
      setCopyingDay(false);
    }
  };

  const activeClassObj = classes.find((c) => c.id === effectiveClassId);
  const scheduleTitle =
    mode === 'teacher' && teacherScope === 'my'
      ? `Teaching Timetable · ${teacher?.first_name || ''} ${teacher?.last_name || ''}`.trim()
      : mode === 'parent' && activeParentChild
      ? `Weekly Timetable · ${activeParentChild.first_name} ${activeParentChild.last_name}`
      : `Class Timetable · ${activeClassObj ? `${activeClassObj.name} ${activeClassObj.arm}` : 'All'}`;

  return (
    <div>
      <PageHeader
        title={mode === 'admin' ? 'Class Timetable Builder' : 'Weekly Class Timetable'}
        subtitle={
          mode === 'admin'
            ? 'Build clash-free timetables for every class with fixed devotion and break slots.'
            : mode === 'teacher'
            ? teacherScope === 'my'
              ? 'View your weekly teaching periods across classes.'
              : 'View weekly class timetables across your assigned classes.'
            : 'Follow your child’s weekly subjects, devotion, breaks, and lesson times.'
        }
        helpId={mode === 'admin' ? 'admin-build-timetable' : undefined}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {mode === 'admin' && !missingTable && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setDraftSchedule({
                      ...schoolSchedule,
                      days: [...schoolSchedule.days],
                      fixedSlots: schoolSchedule.fixedSlots.map((f) => ({ ...f, days: [...f.days] })),
                    });
                    setSettingsOpen(true);
                  }}
                  className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Settings2 className="h-3.5 w-3.5" />
                  <span>Fixed Slots</span>
                </button>
                {effectiveClassId && (
                  <button
                    type="button"
                    onClick={() => setCopyOpen(true)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy Day</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setAutoInitialScope('all');
                    setAutoOpen(true);
                  }}
                  className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg bg-brand px-3.5 text-xs font-semibold text-white hover:bg-brand-hover"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Generate All Timetables</span>
                </button>
              </>
            )}
            <ExportButton
              label="Timetable"
              title={scheduleTitle}
              filename="weekly-timetable"
              load={() => ({
                headers: ['Slot', 'Time', ...activeDays.map((d) => d.label)],
                rows: timelineRows.map((row) => {
                  if (row.kind === 'fixed') {
                    return [
                      row.fixed.name,
                      `${row.fixed.start}–${row.fixed.end}`,
                      ...activeDays.map((d) => (row.fixed.days.includes(d.day) ? row.fixed.name : '—')),
                    ];
                  }
                  const p = row.period;
                  return [
                    p.label,
                    `${p.start}–${p.end}`,
                    ...activeDays.map((d) => {
                      const list = slotLookup.get(`${d.day}-${p.index}`) || [];
                      if (list.length === 0) return '—';
                      return list
                        .map((item) => {
                          const subj = item.subject?.name || 'Lesson';
                          const extra =
                            mode === 'teacher' && teacherScope === 'my'
                              ? item.class
                                ? ` (${item.class.name} ${item.class.arm})`
                                : ''
                              : item.teacher
                              ? ` (${item.teacher.first_name} ${item.teacher.last_name})`
                              : '';
                          return `${subj}${extra}`;
                        })
                        .join(' / ');
                    }),
                  ];
                }),
              })}
            />
            <button
              type="button"
              onClick={() => loadTimetable(true)}
              className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Refresh</span>
            </button>
          </div>
        }
      />

      {mode === 'admin' && draftSlotsCount > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <p>
              <strong>{draftSlotsCount} draft periods</strong> are hidden from teachers and parents until approved and published.
            </p>
          </div>
          <button
            type="button"
            disabled={publishingDrafts}
            onClick={handlePublishAllDrafts}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-amber-700 px-3.5 font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>{publishingDrafts ? 'Publishing...' : 'Approve & Publish All'}</span>
          </button>
        </div>
      )}

      {missingTable ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
          <p className="font-semibold">Timetable database migration required</p>
          <p className="mt-1 text-xs leading-relaxed">
            Run <span className="font-mono font-semibold">supabase/migrations/0001_complete_setup.sql</span> in your
            Supabase SQL Editor to enable interactive class timetables.
          </p>
        </div>
      ) : loading ? (
        <SkeletonRows rows={6} cols={5} />
      ) : (
        <>
          {/* Filter / Selector Toolbar */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center gap-3">
              {mode === 'teacher' && (
                <div className="inline-flex rounded-lg bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => setTeacherScope('my')}
                    className={`min-h-[36px] rounded-md px-3 text-xs font-semibold transition ${
                      teacherScope === 'my' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    My Teaching Periods
                  </button>
                  <button
                    type="button"
                    onClick={() => setTeacherScope('class')}
                    className={`min-h-[36px] rounded-md px-3 text-xs font-semibold transition ${
                      teacherScope === 'class' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    Full Class Timetable
                  </button>
                </div>
              )}

              {(mode === 'admin' || (mode === 'teacher' && teacherScope === 'class')) && (
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                  <span>Class:</span>
                  <select
                    value={selectedClassId}
                    onChange={(e) => setSelectedClassId(e.target.value)}
                    className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-900"
                  >
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} {c.arm}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {mode === 'parent' && childrenList.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  {childrenList.map((ch) => (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => setParentChildId(ch.id)}
                      className={`min-h-[38px] rounded-lg border px-3 text-xs font-semibold transition ${
                        activeParentChild?.id === ch.id
                          ? 'border-brand bg-blue-50/60 text-brand'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {ch.first_name} {ch.last_name}
                      {ch.class ? ` · ${ch.class.name} ${ch.class.arm}` : ''}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <p className="flex items-center gap-1.5 text-xs text-slate-500 tabular-nums">
              <Clock className="h-3.5 w-3.5" />
              <span>{visibleSlots.length} scheduled periods</span>
            </p>
          </div>

          {mode !== 'teacher' && !effectiveClassId ? (
            <EmptyState
              icon={CalendarDays}
              title="No class assigned yet"
              description={
                mode === 'admin'
                  ? 'Create a class under Classes before building a weekly timetable.'
                  : 'Once your child is placed in a class stream, their weekly timetable will appear here.'
              }
              helpId={mode === 'admin' ? 'admin-build-timetable' : undefined}
            />
          ) : visibleSlots.length === 0 ? (
            <EmptyState
              icon={CalendarDays}
              title="No timetable published yet"
              description={
                mode === 'admin'
                  ? 'Generate clash-free drafts for all classes at once, or tap a period to add it yourself.'
                  : mode === 'teacher' && teacherScope === 'my'
                  ? 'No teaching periods have been published for you yet.'
                  : 'Once the school publishes a timetable for this class, periods will appear here.'
              }
              helpId={mode === 'admin' ? 'admin-build-timetable' : undefined}
              action={
                mode === 'admin' && effectiveClassId ? (
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setAutoInitialScope('all');
                        setAutoOpen(true);
                      }}
                      className="min-h-[44px] rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover"
                    >
                      Generate All Timetables
                    </button>
                    <button
                      type="button"
                      onClick={() => openCellEditor(mobileDay, periods[0]?.index || 1)}
                      className="min-h-[44px] rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Add first period
                    </button>
                  </div>
                ) : undefined
              }
            />
          ) : (
            <>
              {/* Mobile: segmented day picker + vertical timeline with fixed slots */}
              <div className="space-y-3 md:hidden">
                <div
                  role="tablist"
                  aria-label="Choose day"
                  className="grid gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1"
                  style={{ gridTemplateColumns: `repeat(${activeDays.length}, minmax(0, 1fr))` }}
                >
                  {activeDays.map((d) => {
                    const selected = mobileDay === d.day;
                    const isToday = new Date().getDay() === d.day;
                    return (
                      <button
                        key={d.day}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        onClick={() => setMobileDay(d.day)}
                        className={`relative flex min-h-[44px] flex-col items-center justify-center rounded-lg text-xs font-semibold transition ${
                          selected
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <span>{d.short}</span>
                        {isToday && (
                          <span
                            className={`mt-0.5 h-1 w-1 rounded-full ${
                              selected ? 'bg-brand' : 'bg-slate-400'
                            }`}
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-2.5">
                  {timelineRows.map((row) => {
                    if (row.kind === 'fixed') {
                      if (!row.fixed.days.includes(mobileDay)) return null;
                      return (
                        <div
                          key={`fixed-${row.fixed.id}`}
                          className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3.5 py-2.5"
                        >
                          <div className="flex items-center gap-2">
                            <Coffee className="h-4 w-4 text-slate-500" />
                            <span className="text-xs font-semibold text-slate-700">{row.fixed.name}</span>
                          </div>
                          <span className="text-[11px] font-medium text-slate-500 tabular-nums">
                            {row.fixed.start}–{row.fixed.end}
                          </span>
                        </div>
                      );
                    }

                    const period = row.period;
                    const cellSlots = slotLookup.get(`${mobileDay}-${period.index}`) || [];
                    const first = cellSlots[0];
                    const activeNow = isCurrentPeriod(
                      mobileDay,
                      first?.start_time || period.start,
                      first?.end_time || period.end
                    );

                    return (
                      <div
                        key={period.index}
                        className={`rounded-xl border p-3.5 transition ${
                          activeNow
                            ? 'border-brand bg-blue-50/50 ring-1 ring-brand/20'
                            : first?.status === 'draft'
                            ? 'border-amber-200 bg-amber-50/40'
                            : 'border-slate-200 bg-white'
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <div className="w-[74px] shrink-0 pt-0.5">
                            <p className="text-xs font-semibold text-slate-900">{period.label}</p>
                            <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                              {first?.start_time || period.start}–{first?.end_time || period.end}
                            </p>
                            {activeNow && (
                              <span className="mt-1 inline-block text-[10px] font-bold uppercase tracking-wide text-brand">
                                Now
                              </span>
                            )}
                            {first?.status === 'draft' && (
                              <span className="mt-1 inline-block text-[10px] font-bold uppercase tracking-wide text-amber-700">
                                Draft
                              </span>
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            {cellSlots.length === 0 ? (
                              mode === 'admin' ? (
                                <button
                                  type="button"
                                  onClick={() => openCellEditor(mobileDay, period.index)}
                                  className="flex min-h-[44px] w-full items-center justify-center rounded-lg border border-dashed border-slate-200 text-xs font-medium text-slate-500 hover:border-brand/50 hover:text-brand"
                                >
                                  <Plus className="mr-1 h-4 w-4" />
                                  <span>Assign period</span>
                                </button>
                              ) : (
                                <p className="py-2 text-xs text-slate-400">Free period</p>
                              )
                            ) : (
                              <div className="space-y-2">
                                {cellSlots.map((slot) => {
                                  const label = slot.subject?.name || 'Lesson';
                                  const subMeta =
                                    mode === 'teacher' && teacherScope === 'my'
                                      ? slot.class
                                        ? `${slot.class.name} ${slot.class.arm}`
                                        : ''
                                      : slot.teacher
                                      ? `${slot.teacher.first_name} ${slot.teacher.last_name}`
                                      : '';
                                  const canOpenPlan =
                                    mode === 'teacher' &&
                                    teacherScope !== 'my' &&
                                    onOpenLessonPlan &&
                                    slot.teacher_id === teacher?.id;
                                  const body = (
                                    <div className="min-w-0 text-left">
                                      <p className="text-sm font-bold text-slate-900">{label}</p>
                                      {subMeta && <p className="mt-0.5 text-xs text-slate-600">{subMeta}</p>}
                                      {slot.room && (
                                        <p className="mt-0.5 text-xs text-slate-500">Room: {slot.room}</p>
                                      )}
                                    </div>
                                  );
                                  return (
                                    <div key={slot.id} className="space-y-1.5">
                                      {mode === 'admin' && slot === first ? (
                                        <button
                                          type="button"
                                          onClick={() => openCellEditor(mobileDay, period.index)}
                                          className="block min-h-[44px] w-full rounded-lg p-1 -m-1 hover:bg-slate-50"
                                        >
                                          {body}
                                        </button>
                                      ) : (
                                        body
                                      )}
                                      {canOpenPlan && (
                                        <button
                                          type="button"
                                          onClick={() => onOpenLessonPlan(slot)}
                                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-brand/25 bg-brand/5 px-2.5 text-[11px] font-semibold text-brand hover:bg-brand/10"
                                        >
                                          <BookText className="h-3.5 w-3.5" />
                                          <span>Lesson Plan</span>
                                        </button>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Desktop: Full weekly grid with fixed slots */}
              <div className="hidden overflow-hidden rounded-xl border border-slate-200 bg-white md:block">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <th className="w-36 px-3.5 py-3 font-semibold">Period / Slot</th>
                        {activeDays.map((d) => (
                          <th key={d.day} className="border-l border-slate-200/80 px-3 py-3 font-semibold">
                            {d.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/80">
                      {timelineRows.map((row) => {
                        if (row.kind === 'fixed') {
                          return (
                            <tr key={`fixed-${row.fixed.id}`} className="bg-slate-50/90">
                              <td className="px-3.5 py-2">
                                <p className="flex items-center gap-1.5 font-semibold text-slate-700">
                                  <Coffee className="h-3.5 w-3.5 text-slate-500" />
                                  <span>{row.fixed.name}</span>
                                </p>
                                <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                                  {row.fixed.start}–{row.fixed.end}
                                </p>
                              </td>
                              {activeDays.map((d) => (
                                <td
                                  key={d.day}
                                  className="border-l border-slate-200/80 px-3 py-2 text-center text-[11px] font-medium text-slate-500"
                                >
                                  {row.fixed.days.includes(d.day) ? row.fixed.name : '—'}
                                </td>
                              ))}
                            </tr>
                          );
                        }

                        const period = row.period;
                        return (
                          <tr key={period.index}>
                            <td className="bg-slate-50/60 px-3.5 py-3 align-top">
                              <p className="font-semibold text-slate-900">{period.label}</p>
                              <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                                {period.start}–{period.end}
                              </p>
                            </td>
                            {activeDays.map((day) => {
                              const cellSlots = slotLookup.get(`${day.day}-${period.index}`) || [];
                              const first = cellSlots[0];
                              const activeNow = isCurrentPeriod(
                                day.day,
                                first?.start_time || period.start,
                                first?.end_time || period.end
                              );
                              return (
                                <td
                                  key={day.day}
                                  className={`border-l border-slate-200/80 p-2 align-top ${
                                    activeNow ? 'bg-blue-50/40' : ''
                                  }`}
                                >
                                  {cellSlots.length === 0 ? (
                                    mode === 'admin' ? (
                                      <button
                                        type="button"
                                        onClick={() => openCellEditor(day.day, period.index)}
                                        className="group flex min-h-[62px] w-full items-center justify-center rounded-lg border border-dashed border-slate-200 text-[11px] font-medium text-slate-400 transition hover:border-brand/50 hover:bg-blue-50/40 hover:text-brand"
                                      >
                                        <Plus className="mr-1 h-3.5 w-3.5 opacity-60 group-hover:opacity-100" />
                                        <span>Assign</span>
                                      </button>
                                    ) : (
                                      <div className="flex min-h-[56px] items-center justify-center text-[11px] text-slate-300">
                                        —
                                      </div>
                                    )
                                  ) : (
                                    <div className="space-y-1.5">
                                      {cellSlots.map((slot) => {
                                        const label = slot.subject?.name || 'Lesson';
                                        const subMeta =
                                          mode === 'teacher' && teacherScope === 'my'
                                            ? slot.class
                                              ? `${slot.class.name} ${slot.class.arm}`
                                              : ''
                                            : slot.teacher
                                            ? `${slot.teacher.first_name} ${slot.teacher.last_name}`
                                            : '';
                                        const canOpenPlan =
                                          mode === 'teacher' &&
                                          teacherScope !== 'my' &&
                                          onOpenLessonPlan &&
                                          slot.teacher_id === teacher?.id;
                                        const content = (
                                          <div
                                            className={`rounded-lg border px-2.5 py-2 text-left transition ${
                                              activeNow
                                                ? 'border-brand bg-white ring-1 ring-brand/20'
                                                : slot.status === 'draft'
                                                ? 'border-amber-300 bg-amber-50/60'
                                                : 'border-slate-200 bg-slate-50/80 hover:border-brand/40'
                                            }`}
                                          >
                                            <div className="flex items-center justify-between gap-1">
                                              <p className="truncate font-semibold text-slate-900">{label}</p>
                                              {slot.status === 'draft' && (
                                                <span className="shrink-0 text-[9px] font-bold uppercase text-amber-700">
                                                  Draft
                                                </span>
                                              )}
                                            </div>
                                            {subMeta && (
                                              <p className="mt-0.5 truncate text-[11px] text-slate-600">{subMeta}</p>
                                            )}
                                            <p className="mt-0.5 text-[10px] text-slate-500 tabular-nums">
                                              {slot.start_time}–{slot.end_time}
                                              {slot.room ? ` · ${slot.room}` : ''}
                                            </p>
                                            {canOpenPlan && (
                                              <span className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-brand">
                                                <BookText className="h-3 w-3" />
                                                <span>Open Lesson Plan</span>
                                              </span>
                                            )}
                                          </div>
                                        );
                                        if (mode === 'admin' && slot === first) {
                                          return (
                                            <button
                                              key={slot.id}
                                              type="button"
                                              onClick={() => openCellEditor(day.day, period.index)}
                                              className="block w-full"
                                            >
                                              {content}
                                            </button>
                                          );
                                        }
                                        if (canOpenPlan) {
                                          return (
                                            <button
                                              key={slot.id}
                                              type="button"
                                              onClick={() => onOpenLessonPlan(slot)}
                                              className="block w-full"
                                            >
                                              {content}
                                            </button>
                                          );
                                        }
                                        return <div key={slot.id}>{content}</div>;
                                      })}
                                    </div>
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </>
      )}

      {mode === 'admin' && activeSchool && autoOpen && (
        <Suspense
          fallback={
            <Modal open onClose={() => setAutoOpen(false)} title="Generate All Timetables">
              <SkeletonRows rows={4} cols={2} />
            </Modal>
          }
        >
          <TimetableAutoBuilder
            key={`${effectiveClassId}-${autoInitialScope}`}
            open={autoOpen}
            onClose={() => setAutoOpen(false)}
            onPublished={() => {
              invalidateCachePrefix(cacheKey(activeSchool.id, 'timetable:'));
              void loadTimetable(true);
            }}
            onConfigSaved={(cfg) => {
              setSchoolSchedule(cfg);
              void refreshWorkspace();
            }}
            schoolId={activeSchool.id}
            classId={effectiveClassId || classes[0]?.id || ''}
            className={activeClassObj ? `${activeClassObj.name} ${activeClassObj.arm}` : ''}
            classes={classes}
            subjects={subjects}
            teachers={teachers}
            slots={slots}
            links={links}
            initialScope={autoInitialScope}
            settingsConfig={settings?.timetable_config}
          />
        </Suspense>
      )}

      {/* Admin Fixed Slots & School Days Settings Modal */}
      <Modal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        title="Fixed Slots & School Days"
        subtitle="Configure Devotion, Break/Lunch, and active school days shown on every timetable."
        size="lg"
      >
        <div className="space-y-4 text-xs">
          <div>
            <p className="font-semibold text-slate-800">School Days</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {WEEK_DAYS.map((d) => {
                const on = draftSchedule.days.includes(d.day);
                return (
                  <button
                    key={d.day}
                    type="button"
                    onClick={() => {
                      if (on && draftSchedule.days.length === 1) return;
                      const days = on
                        ? draftSchedule.days.filter((x) => x !== d.day)
                        : [...draftSchedule.days, d.day].sort();
                      setDraftSchedule({ ...draftSchedule, days });
                    }}
                    className={`min-h-[36px] rounded-lg border px-3 font-semibold ${
                      on ? 'border-brand bg-brand text-white' : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    {d.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="font-semibold text-slate-800">Fixed Non-Teaching Slots</p>
              <button
                type="button"
                onClick={() =>
                  setDraftSchedule({
                    ...draftSchedule,
                    fixedSlots: [
                      ...draftSchedule.fixedSlots,
                      {
                        id: `fixed-${Date.now()}`,
                        name: 'Break',
                        start: '10:15',
                        end: '10:35',
                        days: [...draftSchedule.days],
                      },
                    ],
                  })
                }
                className="font-semibold text-brand hover:underline"
              >
                + Add slot
              </button>
            </div>
            {draftSchedule.fixedSlots.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-slate-500">
                No fixed slots configured yet.
              </p>
            ) : (
              draftSchedule.fixedSlots.map((slot) => (
                <div key={slot.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                  <input
                    type="text"
                    value={slot.name}
                    onChange={(e) =>
                      setDraftSchedule({
                        ...draftSchedule,
                        fixedSlots: draftSchedule.fixedSlots.map((f) =>
                          f.id === slot.id ? { ...f, name: e.target.value } : f
                        ),
                      })
                    }
                    className="min-h-[36px] w-40 rounded-md border border-slate-200 bg-white px-2.5 font-medium"
                  />
                  <input
                    type="time"
                    value={slot.start}
                    onChange={(e) =>
                      setDraftSchedule({
                        ...draftSchedule,
                        fixedSlots: draftSchedule.fixedSlots.map((f) =>
                          f.id === slot.id ? { ...f, start: e.target.value } : f
                        ),
                      })
                    }
                    className="min-h-[36px] rounded-md border border-slate-200 bg-white px-2"
                  />
                  <span className="text-slate-400">to</span>
                  <input
                    type="time"
                    value={slot.end}
                    onChange={(e) =>
                      setDraftSchedule({
                        ...draftSchedule,
                        fixedSlots: draftSchedule.fixedSlots.map((f) =>
                          f.id === slot.id ? { ...f, end: e.target.value } : f
                        ),
                      })
                    }
                    className="min-h-[36px] rounded-md border border-slate-200 bg-white px-2"
                  />
                  <div className="flex gap-1">
                    {WEEK_DAYS.map((d) => {
                      const on = slot.days.includes(d.day);
                      return (
                        <button
                          key={d.day}
                          type="button"
                          onClick={() => {
                            if (on && slot.days.length === 1) return;
                            const days = on
                              ? slot.days.filter((x) => x !== d.day)
                              : [...slot.days, d.day].sort();
                            setDraftSchedule({
                              ...draftSchedule,
                              fixedSlots: draftSchedule.fixedSlots.map((f) =>
                                f.id === slot.id ? { ...f, days } : f
                              ),
                            });
                          }}
                          className={`rounded border px-1.5 py-1 text-[10px] font-semibold ${
                            on ? 'border-brand/40 bg-brand/10 text-brand' : 'border-slate-200 bg-white text-slate-400'
                          }`}
                        >
                          {d.short[0]}
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setDraftSchedule({
                        ...draftSchedule,
                        fixedSlots: draftSchedule.fixedSlots.filter((f) => f.id !== slot.id),
                      })
                    }
                    className="ml-auto rounded p-1.5 text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className="min-h-[40px] rounded-lg border border-slate-200 px-4 font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={savingConfig}
              onClick={handleSaveTimetableSettings}
              className="min-h-[40px] rounded-lg bg-brand px-4 font-semibold text-white hover:bg-brand-hover disabled:opacity-50"
            >
              {savingConfig ? 'Saving...' : 'Save Settings'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Admin Slot Editor Modal */}
      <Modal
        open={Boolean(editingSlot)}
        onClose={() => setEditingSlot(null)}
        title={
          editingSlot
            ? `${WEEK_DAYS.find((d) => d.day === editingSlot.day_of_week)?.label || ''} · Period ${editingSlot.period_index}`
            : ''
        }
        subtitle={activeClassObj ? `${activeClassObj.name} ${activeClassObj.arm}` : undefined}
      >
        {editingSlot && (
          <form onSubmit={handleSaveSlot} className="space-y-4">
            <label className="block">
              <span className="block text-xs font-medium text-slate-700">Subject *</span>
              <select
                required
                value={editingSlot.subject_id}
                onChange={(e) => {
                  const options = teachersFor(teachers, links, effectiveClassId, e.target.value);
                  const free = options.filter((t) => !slotTeacherBusy(t.id));
                  setEditingSlot({
                    ...editingSlot,
                    subject_id: e.target.value,
                    teacher_id: free.length === 1 ? free[0].id : '',
                  });
                }}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
              >
                <option value="">Select a subject...</option>
                {subjects
                  .filter(
                    (x) =>
                      x.id === editingSlot.subject_id ||
                      subjectsForClass(subjects, links, effectiveClassId).includes(x)
                  )
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.code})
                    </option>
                  ))}
              </select>
            </label>

            <label className="block">
              <span className="block text-xs font-medium text-slate-700">Assigned Teacher (optional)</span>
              <select
                value={editingSlot.teacher_id}
                onChange={(e) => setEditingSlot({ ...editingSlot, teacher_id: e.target.value })}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
              >
                <option value="">Unassigned</option>
                {teachers
                  .filter(
                    (x) =>
                      x.id === editingSlot.teacher_id ||
                      teachersFor(teachers, links, effectiveClassId, editingSlot.subject_id).includes(x)
                  )
                  .map((t) => (
                    <option key={t.id} value={t.id} disabled={Boolean(slotTeacherBusy(t.id))}>
                      {t.first_name} {t.last_name} ({t.staff_number})
                      {slotTeacherBusy(t.id) ? ' · busy' : ''}
                    </option>
                  ))}
              </select>
            </label>

            {teacherConflict && (
              <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
                <span>
                  Schedule clash: this teacher is already scheduled in{' '}
                  <span className="font-semibold">
                    {teacherConflict.class ? `${teacherConflict.class.name} ${teacherConflict.class.arm}` : 'another class'}
                  </span>{' '}
                  ({teacherConflict.start_time}–{teacherConflict.end_time}). Please choose another teacher or time before saving.
                </span>
              </div>
            )}

            <div className="grid grid-cols-3 gap-3">
              <label className="block">
                <span className="block text-xs font-medium text-slate-700">Start Time</span>
                <input
                  type="time"
                  value={editingSlot.start_time}
                  onChange={(e) =>
                    setEditingSlot({
                      ...editingSlot,
                      start_time: e.target.value,
                      end_time: e.target.value ? addMinutes(e.target.value, schoolSchedule.length) : editingSlot.end_time,
                    })
                  }
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-200 px-2.5 text-sm tabular-nums"
                />
              </label>
              <label className="block">
                <span className="block text-xs font-medium text-slate-700">End Time</span>
                <input
                  type="time"
                  value={editingSlot.end_time}
                  onChange={(e) => setEditingSlot({ ...editingSlot, end_time: e.target.value })}
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-200 px-2.5 text-sm tabular-nums"
                />
              </label>
              <label className="block">
                <span className="block text-xs font-medium text-slate-700">Room</span>
                <input
                  type="text"
                  value={editingSlot.room}
                  onChange={(e) => setEditingSlot({ ...editingSlot, room: e.target.value })}
                  placeholder="Room 4B"
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4">
              {editingSlot.id ? (
                <button
                  type="button"
                  disabled={savingSlot}
                  onClick={handleDeleteSlot}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-red-200 px-3 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clear Period</span>
                </button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingSlot(null)}
                  className="min-h-[40px] rounded-lg border border-slate-200 px-4 text-xs font-medium text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingSlot || Boolean(teacherConflict)}
                  className="min-h-[40px] rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-50"
                >
                  {savingSlot ? 'Saving...' : 'Save Period'}
                </button>
              </div>
            </div>
          </form>
        )}
      </Modal>

      {/* Admin Copy Day Modal */}
      <Modal
        open={copyOpen}
        onClose={() => setCopyOpen(false)}
        title="Copy Day Schedule"
        subtitle={activeClassObj ? `${activeClassObj.name} ${activeClassObj.arm}` : undefined}
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-600">
            Duplicate all periods from one day onto another day for quick setup, then adjust individual slots as needed.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-xs font-medium text-slate-700">Copy From</span>
              <select
                value={copySourceDay}
                onChange={(e) => setCopySourceDay(Number(e.target.value))}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
              >
                {activeDays.map((d) => (
                  <option key={d.day} value={d.day}>
                    {d.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="block text-xs font-medium text-slate-700">Copy Into</span>
              <select
                value={copyTargetDay}
                onChange={(e) => setCopyTargetDay(Number(e.target.value))}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
              >
                {activeDays.map((d) => (
                  <option key={d.day} value={d.day}>
                    {d.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setCopyOpen(false)}
              className="min-h-[40px] rounded-lg border border-slate-200 px-4 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={copyingDay || copySourceDay === copyTargetDay}
              onClick={handleCopyDay}
              className="min-h-[40px] rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-50"
            >
              {copyingDay ? 'Copying...' : 'Copy Periods'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
