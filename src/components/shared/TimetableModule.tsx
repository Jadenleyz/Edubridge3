import { useLiveRefresh } from '../../hooks/useLiveRefresh';
import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookText,
  CalendarDays,
  Plus,
  Sparkles,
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
import { fetchAllRows } from '../../lib/fetchAll';
import { StickyAction, useIsDesktop } from '../layout/Band';
import { BreaksEditor, DayPicker } from './SchoolDayEditor';
import { ExportButton } from '../ui/ExportButton';
import { Chips } from '../ui/Chips';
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

const hm = (time: string) => time.slice(0, 5);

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
  const desktop = useIsDesktop();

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
          fetchAllRows<TimetableSlot>(() =>
            sb
              .from('timetable_slots')
              .select('*, subject:subjects(id, name, code), teacher:teachers(id, first_name, last_name), class:classes(id, name, arm)')
              .eq('school_id', activeSchool.id)
              .order('day_of_week')
              .order('period_index')
              .order('id')
          ).then(
            (data) => ({ data, error: null }),
            (error: Error) => ({ data: [] as TimetableSlot[], error })
          ),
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

        const nextSlots = slotsRes.data;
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
        notify('error', 'Could not load the timetable', err instanceof Error ? err.message : undefined);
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
          notify('error', 'Could not load who teaches what', error.message);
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
      notify('success', 'Timetable shared', 'Teachers and parents can see it now.');
      await loadTimetable(true);
    } catch (err) {
      notify('error', 'Could not share the timetable', err instanceof Error ? err.message : undefined);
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
      notify('success', 'Saved');
      void refreshWorkspace();
    } catch (err) {
      notify('error', 'Could not save', err instanceof Error ? err.message : undefined);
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
      notify('error', 'Choose a subject first');
      return;
    }
    const startTime = editingSlot.start_time.trim() || '08:00';
    const endTime = editingSlot.end_time.trim() || '08:45';
    if (startTime >= endTime) {
      notify('error', 'Check the time', 'The lesson must end after it starts.');
      return;
    }
    if (teacherConflict) {
      const clashClass = teacherConflict.class ? `${teacherConflict.class.name} ${teacherConflict.class.arm}` : 'another class';
      const clashTeacher = teachers.find((t) => t.id === editingSlot.teacher_id);
      const tName = clashTeacher ? `${clashTeacher.first_name} ${clashTeacher.last_name}`.trim() : 'This teacher';
      notify(
        'error',
        'The teacher is busy then',
        `${tName} has ${clashClass} from ${hm(teacherConflict.start_time)} to ${hm(teacherConflict.end_time)}. Choose another teacher or time.`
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
      notify('success', 'Lesson saved');
      await loadTimetable(true);
    } catch (err) {
      notify('error', 'Could not save the lesson', err instanceof Error ? err.message : undefined);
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
      notify('info', 'Lesson removed');
      await loadTimetable(true);
    } catch (err) {
      notify('error', 'Could not remove the lesson', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingSlot(false);
    }
  };

  const handleCopyDay = async () => {
    if (!activeSchool || !effectiveClassId || copySourceDay === copyTargetDay) return;
    const sourceRows = slots.filter((s) => s.class_id === effectiveClassId && s.day_of_week === copySourceDay);
    if (sourceRows.length === 0) {
      notify('info', 'Nothing to copy', 'That day has no lessons yet.');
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
        conflicts.push(`${tName} has ${cLabel} at ${hm(s.start_time)}`);
      }
    }
    if (conflicts.length > 0) {
      const targetDayLabel = WEEK_DAYS.find((d) => d.day === copyTargetDay)?.label || 'that day';
      notify(
        'error',
        `A teacher is busy on ${targetDayLabel}`,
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
      notify('success', 'Day copied', `${payload.length} lesson${payload.length === 1 ? '' : 's'}.`);
      await loadTimetable(true);
    } catch (err) {
      notify('error', 'Could not copy the day', err instanceof Error ? err.message : undefined);
    } finally {
      setCopyingDay(false);
    }
  };

  const activeClassObj = classes.find((c) => c.id === effectiveClassId);
  const scheduleTitle =
    mode === 'teacher' && teacherScope === 'my'
      ? `Lessons for ${teacher?.first_name || ''} ${teacher?.last_name || ''}`.trim()
      : mode === 'parent' && activeParentChild
      ? `Timetable for ${activeParentChild.first_name} ${activeParentChild.last_name}`
      : `Timetable for ${activeClassObj ? `${activeClassObj.name} ${activeClassObj.arm}` : 'All'}`;

  const canEdit = mode === 'admin' && !missingTable && !loading;
  const makeButton = (look: string) => (
    <button
      type="button"
      onClick={() => {
        setAutoInitialScope('all');
        setAutoOpen(true);
      }}
      className={look}
    >
      <Sparkles className="h-5 w-5" />
      Make timetables
    </button>
  );
  const mainButton = canEdit ? (
    draftSlotsCount > 0 ? (
      <button type="button" disabled={publishingDrafts} onClick={() => void handlePublishAllDrafts()} className="btn-main">
        {publishingDrafts ? 'Sharing' : 'Share the new lessons'}
      </button>
    ) : (
      classes.length > 0 && makeButton('btn-main')
    )
  ) : null;
  const breaksButton = (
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
      className="btn-plain"
    >
      Days and breaks
    </button>
  );
  const copyButton = (
    <button type="button" onClick={() => setCopyOpen(true)} className="btn-plain">
      Copy a day
    </button>
  );
  const exportButtons = (
    <ExportButton
      label="Timetable"
      title={scheduleTitle}
      filename="weekly-timetable"
      load={() => ({
        headers: ['Lesson', 'Time', ...activeDays.map((d) => d.label)],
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
  );

  return (
    <div>
      <PageHeader
        title="Timetable"
        subtitle={mode === 'parent' && activeParentChild ? `${activeParentChild.first_name}’s week` : undefined}
        barActions={null}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {mode !== 'admin' && exportButtons}
            {mainButton && draftSlotsCount > 0 && makeButton('btn-plain')}
            {mainButton}
          </div>
        }
      />

      {canEdit && draftSlotsCount > 0 && (
        <p className="mb-5 rounded-xl bg-amber-50 p-4 text-amber-950">
          <strong>
            {draftSlotsCount} lesson{draftSlotsCount === 1 ? ' is' : 's are'} not shared yet.
          </strong>{' '}
          Teachers and parents cannot see {draftSlotsCount === 1 ? 'it' : 'them'} until you share.
        </p>
      )}

      {missingTable ? (
        <div className="rounded-xl bg-amber-50 p-4 text-amber-950">
          <p className="font-bold">The timetable is not set up yet</p>
          <p className="mt-1">The person who set up this app needs to run supabase/migrations/0001_complete_setup.sql in Supabase.</p>
        </div>
      ) : loading ? (
        <SkeletonRows rows={6} cols={5} />
      ) : (
        <>
          <div className="mb-5 flex flex-wrap items-end gap-3">
            {mode === 'teacher' && (
              <Chips
                label="Which timetable"
                value={teacherScope}
                onChange={setTeacherScope}
                options={[
                  { id: 'my', label: 'My lessons' },
                  { id: 'class', label: 'A whole class' },
                ]}
              />
            )}
            {(mode === 'admin' || (mode === 'teacher' && teacherScope === 'class')) && (
              <label className="label block w-full sm:w-64">
                Class
                <select value={selectedClassId} onChange={(e) => setSelectedClassId(e.target.value)} className="field mt-1.5">
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.arm}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {mode === 'parent' && childrenList.length > 1 && (
              <Chips
                label="Child"
                value={activeParentChild?.id || ''}
                onChange={setParentChildId}
                options={childrenList.map((ch) => ({ id: ch.id, label: ch.first_name }))}
              />
            )}
          </div>

          {mode !== 'teacher' && !effectiveClassId ? (
            <EmptyState
              icon={CalendarDays}
              title="No class yet"
              description={
                mode === 'admin'
                  ? 'Add your classes first. Then you can make their timetables.'
                  : 'When your child is put in a class, the timetable shows here.'
              }
              helpId={mode === 'admin' ? 'admin-build-timetable' : undefined}
            />
          ) : visibleSlots.length === 0 ? (
            <EmptyState
              icon={CalendarDays}
              title="No timetable yet"
              description={
                mode === 'admin'
                  ? 'We can make timetables for every class, with no teacher in two places. Or add lessons yourself.'
                  : mode === 'teacher' && teacherScope === 'my'
                  ? 'Your lessons show here once the school shares the timetable.'
                  : 'It shows here once the school shares it.'
              }
              helpId={mode === 'admin' ? 'admin-build-timetable' : undefined}
              action={
                mode === 'admin' && effectiveClassId ? (
                  <button type="button" onClick={() => openCellEditor(mobileDay, periods[0]?.index || 1)} className="btn-plain">
                    Add one lesson
                  </button>
                ) : undefined
              }
            />
          ) : (
            <>
              {/* Mobile: segmented day picker + vertical timeline with fixed slots */}
              <div className="space-y-3 md:hidden">
                <Chips
                  label="Day"
                  value={String(mobileDay)}
                  onChange={(d) => setMobileDay(Number(d))}
                  options={activeDays.map((d) => ({ id: String(d.day), label: new Date().getDay() === d.day ? `${d.short}, today` : d.short }))}
                />
                <div className="divide-y divide-slate-200">
                  {timelineRows.map((row) => {
                    if (row.kind === 'fixed') {
                      if (!row.fixed.days.includes(mobileDay)) return null;
                      return (
                        <div
                          key={`fixed-${row.fixed.id}`}
                          className="flex min-h-[48px] items-center gap-4 text-sm text-slate-600"
                        >
                          <span className="w-12 shrink-0 tabular-nums">{hm(row.fixed.start)}</span>
                          {row.fixed.name}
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
                        className="py-3.5"
                      >
                        <div className="flex items-start gap-4">
                          <div className="w-12 shrink-0">
                            <p className="font-bold tabular-nums">{hm(first?.start_time || period.start)}</p>
                            {activeNow && <p className="text-sm font-bold text-emerald-700">Now</p>}
                            {first?.status === 'draft' && <p className="text-sm font-bold text-amber-700">Draft</p>}
                          </div>

                          <div className="min-w-0 flex-1">
                            {cellSlots.length === 0 ? (
                              mode === 'admin' ? (
                                <button
                                  type="button"
                                  onClick={() => openCellEditor(mobileDay, period.index)}
                                  className="btn-plain w-full border-dashed"
                                >
                                  <Plus className="mr-1 h-4 w-4" />
                                  <span>Add a lesson</span>
                                </button>
                              ) : (
                                <p className="text-slate-600">Free</p>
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
                                    onOpenLessonPlan &&
                                    slot.teacher_id === teacher?.id;
                                  const body = (
                                    <div className="min-w-0 text-left">
                                      <p className="text-base font-bold">{label}</p>
                                      {subMeta && <p className="text-sm text-slate-600">{subMeta}</p>}
                                      {slot.room && (
                                        <p className="text-sm text-slate-600">Room {slot.room}</p>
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
                                          className="btn-plain btn-small"
                                        >
                                          <BookText className="h-3.5 w-3.5" />
                                          <span>Lesson plan</span>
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
              <div className="hidden md:block">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b-2 border-brand">
                        <th className="w-28 py-3 pr-3 font-bold">Time</th>
                        {activeDays.map((d) => (
                          <th key={d.day} className="px-2 py-3 font-bold">
                            {d.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/80">
                      {timelineRows.map((row) => {
                        if (row.kind === 'fixed') {
                          return (
                            <tr key={`fixed-${row.fixed.id}`} className="text-slate-600">
                              <td className="py-2 pr-3 tabular-nums">{hm(row.fixed.start)}</td>
                              {activeDays.map((d) => (
                                <td key={d.day} className="px-2 py-2">
                                  {row.fixed.days.includes(d.day) ? row.fixed.name : ''}
                                </td>
                              ))}
                            </tr>
                          );
                        }

                        const period = row.period;
                        return (
                          <tr key={period.index}>
                            <td className="py-3 pr-3 align-top font-bold tabular-nums">{hm(period.start)}</td>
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
                                  className="p-1.5 align-top"
                                >
                                  {cellSlots.length === 0 ? (
                                    mode === 'admin' ? (
                                      <button
                                        type="button"
                                        onClick={() => openCellEditor(day.day, period.index)}
                                        className="flex min-h-[56px] w-full items-center justify-center rounded-xl border border-dashed border-slate-400 font-semibold text-slate-600 hover:bg-slate-50"
                                      >
                                        <Plus className="mr-1 h-4 w-4" />
                                        Add
                                      </button>
                                    ) : (
                                      <p className="px-2.5 py-2 text-slate-600">Free</p>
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
                                          onOpenLessonPlan &&
                                          slot.teacher_id === teacher?.id;
                                        const content = (
                                          <div
                                            className={`rounded-xl px-3 py-2.5 text-left ${
                                              activeNow
                                                ? 'bg-brand text-white'
                                                : slot.status === 'draft'
                                                ? 'bg-amber-50 hover:bg-amber-100'
                                                : `bg-slate-100 ${mode === 'admin' || canOpenPlan ? 'hover:bg-slate-200' : ''}`
                                            }`}
                                          >
                                            <p className="font-bold">{label}</p>
                                            {subMeta && <p>{subMeta}</p>}
                                            {slot.room && <p>Room {slot.room}</p>}
                                            {slot.status === 'draft' && <p className="font-bold text-amber-700">Draft</p>}
                                            {canOpenPlan && <p className="mt-1 font-bold underline underline-offset-4">Lesson plan</p>}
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

      {canEdit && (
        <div className="mt-7 flex flex-wrap gap-3">
          {breaksButton}
          {effectiveClassId && copyButton}
          {visibleSlots.length > 0 && exportButtons}
          {!desktop && draftSlotsCount > 0 && makeButton('btn-plain')}
        </div>
      )}
      {mainButton && <StickyAction>{mainButton}</StickyAction>}

      {mode === 'admin' && activeSchool && autoOpen && (
        <Suspense
          fallback={
            <Modal open onClose={() => setAutoOpen(false)} title="Make timetables">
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
        title="Days and breaks"
      >
        <div className="space-y-6">
          <section>
            <h3 className="mb-3 text-lg font-bold">School days</h3>
            <DayPicker label="School days" days={draftSchedule.days} onChange={(days) => setDraftSchedule({ ...draftSchedule, days })} />
          </section>
          <section>
            <h3 className="text-lg font-bold">Assembly and breaks</h3>
            <p className="mb-3 text-sm text-slate-600">Times with no lesson. They show on every timetable.</p>
            <BreaksEditor
              slots={draftSchedule.fixedSlots}
              schoolDays={draftSchedule.days}
              onChange={(fixedSlots) => setDraftSchedule({ ...draftSchedule, fixedSlots })}
            />
          </section>
          <button type="button" disabled={savingConfig} onClick={() => void handleSaveTimetableSettings()} className="btn-main w-full">
            {savingConfig ? 'Saving' : 'Save'}
          </button>
        </div>
      </Modal>

      {/* Admin Slot Editor Modal */}
      <Modal
        open={Boolean(editingSlot)}
        onClose={() => setEditingSlot(null)}
        title={
          editingSlot
            ? `${WEEK_DAYS.find((d) => d.day === editingSlot.day_of_week)?.label || ''}, lesson ${editingSlot.period_index}`
            : ''
        }
        subtitle={activeClassObj ? `${activeClassObj.name} ${activeClassObj.arm}` : undefined}
      >
        {editingSlot && (
          <form onSubmit={handleSaveSlot} className="space-y-4">
            <label className="block">
              <span className="label">Subject</span>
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
                className="field mt-1.5 w-full"
              >
                <option value="">Choose a subject</option>
                {subjects
                  .filter(
                    (x) =>
                      x.id === editingSlot.subject_id ||
                      subjectsForClass(subjects, links, effectiveClassId).includes(x)
                  )
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </select>
            </label>

            <label className="block">
              <span className="label">Teacher</span>
              <select
                value={editingSlot.teacher_id}
                onChange={(e) => setEditingSlot({ ...editingSlot, teacher_id: e.target.value })}
                className="field mt-1.5 w-full"
              >
                <option value="">Choose later</option>
                {teachers
                  .filter(
                    (x) =>
                      x.id === editingSlot.teacher_id ||
                      teachersFor(teachers, links, effectiveClassId, editingSlot.subject_id).includes(x)
                  )
                  .map((t) => (
                    <option key={t.id} value={t.id} disabled={Boolean(slotTeacherBusy(t.id))}>
                      {t.first_name} {t.last_name} 
                      {slotTeacherBusy(t.id) ? ', busy then' : ''}
                    </option>
                  ))}
              </select>
            </label>

            {teacherConflict && (
              <p role="alert" className="rounded-xl bg-red-50 p-4 font-semibold text-red-900">
                This teacher has {teacherConflict.class ? `${teacherConflict.class.name} ${teacherConflict.class.arm}` : 'another class'} from{' '}
                {hm(teacherConflict.start_time)} to {hm(teacherConflict.end_time)}. Choose another teacher or time.
              </p>
            )}

            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="label">Starts</span>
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
                  className="field mt-1.5 w-full tabular-nums"
                />
              </label>
              <label className="block">
                <span className="label">Ends</span>
                <input
                  type="time"
                  value={editingSlot.end_time}
                  onChange={(e) => setEditingSlot({ ...editingSlot, end_time: e.target.value })}
                  className="field mt-1.5 w-full tabular-nums"
                />
              </label>
              <label className="col-span-2 block">
                <span className="label">Room</span>
                <input
                  type="text"
                  value={editingSlot.room}
                  onChange={(e) => setEditingSlot({ ...editingSlot, room: e.target.value })}
                  placeholder="You can leave this empty"
                  className="field mt-1.5 w-full"
                />
              </label>
            </div>

            <button type="submit" disabled={savingSlot || Boolean(teacherConflict)} className="btn-main w-full">
              {savingSlot ? 'Saving' : 'Save lesson'}
            </button>
            {editingSlot.id && (
              <button type="button" disabled={savingSlot} onClick={() => void handleDeleteSlot()} className="btn-plain btn-red w-full">
                Remove this lesson
              </button>
            )}
          </form>
        )}
      </Modal>

      {/* Admin Copy Day Modal */}
      <Modal
        open={copyOpen}
        onClose={() => setCopyOpen(false)}
        title="Copy a day"
        subtitle={activeClassObj ? `${activeClassObj.name} ${activeClassObj.arm}` : undefined}
      >
        <div className="space-y-4">
          <p className="text-slate-600">Every lesson on one day is copied to another day. Lessons already at those times are replaced.</p>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="label">Copy from</span>
              <select
                value={copySourceDay}
                onChange={(e) => setCopySourceDay(Number(e.target.value))}
                className="field mt-1.5 w-full"
              >
                {activeDays.map((d) => (
                  <option key={d.day} value={d.day}>
                    {d.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="label">To</span>
              <select
                value={copyTargetDay}
                onChange={(e) => setCopyTargetDay(Number(e.target.value))}
                className="field mt-1.5 w-full"
              >
                {activeDays.map((d) => (
                  <option key={d.day} value={d.day}>
                    {d.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <button type="button" disabled={copyingDay || copySourceDay === copyTargetDay} onClick={() => void handleCopyDay()} className="btn-main w-full">
            {copyingDay ? 'Copying' : 'Copy'}
          </button>
        </div>
      </Modal>
    </div>
  );
}
