import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, GripVertical, Lightbulb, Minus, Plus, RefreshCw, Sparkles, Trash2, Undo2 } from 'lucide-react';
import { Modal } from '../ui/Primitives';
import { useToast } from '../ui/Toast';
import { requireSupabase } from '../../lib/supabase';
import { fetchTimetableAiPlan, fetchTimetableAiSuggestions, type TimetableAiPlan } from '../../lib/aiClient';
import { analysePlan, describePlanForAi, type PlannerFix, type PlanFinding } from '../../lib/timetablePlanner';
import {
  ALL_WEEK_DAYS,
  buildPeriods,
  loadSchoolSchedule,
  saveSchedule,
  saveSchoolSchedule,
  type FixedSlot,
  type Schedule,
  type TimetableConfig,
} from '../../lib/schedule';
import { subjectsForClass, teachersFor } from '../../lib/scope';
import {
  generateSchoolTimetable,
  generateTimetable,
  hasTeacherClashAt,
  isHeavySubjectName,
  moveOrSwapLesson,
  suggestPeriodsPerWeek,
  type BusySlot,
  type ClassTimetableDraft,
  type DraftLesson,
} from '../../lib/timetableGenerator';
import type { Subject, Teacher, TimetableSlot } from '../../types/database';

interface ClassItem {
  id: string;
  name: string;
  arm: string;
}

type Scope = 'single' | 'missing' | 'all';

interface Props {
  open: boolean;
  onClose: () => void;
  onPublished: () => void;
  onConfigSaved?: (schedule: Schedule) => void;
  schoolId: string;
  classId: string;
  className: string;
  classes?: ClassItem[];
  subjects: Subject[];
  teachers: Teacher[];
  slots: TimetableSlot[];
  links: Array<{ class_id: string; subject_id: string | null; teacher_id: string }>;
  initialScope?: Scope;
  settingsConfig?: TimetableConfig | null;
}

type Row = { perWeek: number; teacher_id: string; double?: boolean; morning?: boolean; heavy?: boolean };
type Step = 'day' | 'subjects' | 'plan' | 'review';

const STEPS: Array<{ id: Step; label: string }> = [
  { id: 'day', label: '1. School day & fixed slots' },
  { id: 'subjects', label: '2. Subjects' },
  { id: 'plan', label: '3. Review & fix' },
  { id: 'review', label: '4. Review & publish' },
];

const DAY_SHORT: Record<number, string> = { 1: 'Mon', 2: 'Tue', 3: 'Wed', 4: 'Thu', 5: 'Fri' };

export function TimetableAutoBuilder(p: Props) {
  const { notify } = useToast();
  const [step, setStep] = useState<Step>('day');
  const [scope, setScope] = useState<Scope>(p.initialScope || 'single');
  const [plansByClass, setPlansByClass] = useState<Record<string, Record<string, Row>>>({});
  const [activePlanClassId, setActivePlanClassId] = useState(p.classId);
  const [keep, setKeep] = useState(false);
  const [drafts, setDrafts] = useState<ClassTimetableDraft[] | null>(null);
  const [activeDraftClassId, setActiveDraftClassId] = useState(p.classId);
  const [selectedCell, setSelectedCell] = useState<{ day: number; period: number } | null>(null);
  const [draggingCell, setDraggingCell] = useState<{ day: number; period: number } | null>(null);
  const [dragOverCell, setDragOverCell] = useState<{ day: number; period: number } | null>(null);
  const [clashWarning, setClashWarning] = useState<string | null>(null);
  const [savingMode, setSavingMode] = useState<'draft' | 'published' | null>(null);
  const [schedule, setSchedule] = useState<Schedule>(() => loadSchoolSchedule(p.schoolId, p.settingsConfig));
  const [teacherMax, setTeacherMax] = useState(6);
  const [showAll, setShowAll] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiTips, setAiTips] = useState<string[] | null>(null);
  const [aiPlan, setAiPlan] = useState<TimetableAiPlan | null>(null);
  const [aiPlanError, setAiPlanError] = useState<string | null>(null);
  const [appliedKeys, setAppliedKeys] = useState<string[]>([]);
  const [expandedFindings, setExpandedFindings] = useState<Record<string, boolean>>({});
  const [showAllTeachers, setShowAllTeachers] = useState(false);
  const [aiFixing, setAiFixing] = useState(false);
  const [lastAiFixUndo, setLastAiFixUndo] = useState<{
    plansByClass: Record<string, Record<string, Row>>;
    teacherMax: number;
    appliedKeys: string[];
  } | null>(null);
  const manualTeacherKeysRef = useRef<Set<string>>(new Set());

  const allClasses = useMemo<ClassItem[]>(() => p.classes || [], [p.classes]);
  const missingClasses = useMemo(
    () => allClasses.filter((c) => !p.slots.some((s) => s.class_id === c.id)),
    [allClasses, p.slots]
  );

  const targetClasses: ClassItem[] = useMemo(() => {
    if (scope === 'all' && allClasses.length > 0) return allClasses;
    if (scope === 'missing' && missingClasses.length > 0) return missingClasses;
    return [{ id: p.classId, name: p.className, arm: '' }];
  }, [allClasses, missingClasses, p.classId, p.className, scope]);

  const classLabel = (classId: string) => {
    const found = allClasses.find((c) => c.id === classId);
    if (found) return `${found.name} ${found.arm}`.trim();
    if (classId === p.classId) return p.className;
    return 'Class';
  };

  const activeDays = useMemo(
    () => (schedule.days && schedule.days.length > 0 ? [...schedule.days].sort() : [1, 2, 3, 4, 5]),
    [schedule.days]
  );

  const periods = buildPeriods(schedule);
  const capacity = activeDays.reduce(
    (sum, d) => sum + (d === 5 ? Math.min(schedule.fridayCount, schedule.count) : schedule.count),
    0
  );

  const change = (patch: Partial<Schedule>) => setSchedule((prev) => ({ ...prev, ...patch }));
  const num = (v: string, min: number, max: number) => Math.max(min, Math.min(max, Number(v) || min));

  const toggleDay = (day: number) => {
    const exists = activeDays.includes(day);
    if (exists && activeDays.length === 1) return;
    const next = exists ? activeDays.filter((d) => d !== day) : [...activeDays, day].sort();
    change({ days: next });
  };

  const updateFixedSlot = (id: string, patch: Partial<FixedSlot>) => {
    change({
      fixedSlots: schedule.fixedSlots.map((f) => (f.id === id ? { ...f, ...patch } : f)),
    });
  };

  const toggleFixedSlotDay = (id: string, day: number) => {
    const slot = schedule.fixedSlots.find((f) => f.id === id);
    if (!slot) return;
    const exists = slot.days.includes(day);
    if (exists && slot.days.length === 1) return;
    const days = exists ? slot.days.filter((d) => d !== day) : [...slot.days, day].sort();
    updateFixedSlot(id, { days });
  };

  const addFixedSlot = () => {
    const newSlot: FixedSlot = {
      id: `fixed-${Date.now()}`,
      name: 'Assembly / Break',
      start: '10:15',
      end: '10:35',
      days: [...activeDays],
    };
    change({ fixedSlots: [...schedule.fixedSlots, newSlot] });
  };

  const removeFixedSlot = (id: string) => {
    change({ fixedSlots: schedule.fixedSlots.filter((f) => f.id !== id) });
  };

  // Build initial subject plans from current timetable and teacher assignments.
  useEffect(() => {
    if (!p.open) return;
    const desiredScope = p.initialScope || (allClasses.length > 1 ? 'all' : 'single');
    setStep('day');
    setScope(desiredScope === 'missing' && missingClasses.length === 0 ? 'all' : desiredScope);
    setDrafts(null);
    setSelectedCell(null);
    setDraggingCell(null);
    setDragOverCell(null);
    setClashWarning(null);
    setAiTips(null);
    setAiPlan(null);
    setAiPlanError(null);
    setShowAllTeachers(false);
    setAppliedKeys([]);
    manualTeacherKeysRef.current.clear();
    const loaded = loadSchoolSchedule(p.schoolId, p.settingsConfig);
    setSchedule(loaded);

    const activeTeacherIds = new Set(p.teachers.map((t) => t.id));
    const pickAssignedTeacher = (classId: string, subjectId: string): string => {
      const linked = p.links.find(
        (l) => l.class_id === classId && l.subject_id === subjectId && l.teacher_id && (activeTeacherIds.size === 0 || activeTeacherIds.has(l.teacher_id))
      );
      if (linked?.teacher_id) return linked.teacher_id;
      const fromSlot = p.slots.find(
        (x) => x.class_id === classId && x.subject_id === subjectId && x.teacher_id && (activeTeacherIds.size === 0 || activeTeacherIds.has(x.teacher_id))
      );
      return fromSlot?.teacher_id || '';
    };

    const initialPlans: Record<string, Record<string, Row>> = {};
    const classIds = new Set<string>([p.classId, ...allClasses.map((c) => c.id)]);
    const initCapacity = (loaded.days || [1, 2, 3, 4, 5]).reduce(
      (sum, d) => sum + (d === 5 ? Math.min(loaded.fridayCount, loaded.count) : loaded.count),
      0
    );

    for (const cid of classIds) {
      const next: Record<string, Row> = {};
      for (const s of p.slots.filter((x) => x.class_id === cid)) {
        if (!s.subject_id) continue;
        const subj = p.subjects.find((x) => x.id === s.subject_id);
        const row = next[s.subject_id] || {
          perWeek: 0,
          teacher_id: pickAssignedTeacher(cid, s.subject_id),
          heavy: subj ? isHeavySubjectName(subj.name) : false,
        };
        next[s.subject_id] = { ...row, perWeek: row.perWeek + 1 };
      }
      for (const l of p.links) {
        if (l.class_id !== cid || !l.subject_id) continue;
        const subj = p.subjects.find((x) => x.id === l.subject_id);
        const row = next[l.subject_id];
        next[l.subject_id] = {
          perWeek: row?.perWeek ?? 3,
          teacher_id: pickAssignedTeacher(cid, l.subject_id) || row?.teacher_id || '',
          double: row?.double,
          morning: row?.morning,
          heavy: row?.heavy ?? (subj ? isHeavySubjectName(subj.name) : false),
        };
      }
      // If a class has linked subjects but no existing timetable slots yet, pre-fill sensible counts
      if (Object.keys(next).length > 0 && !p.slots.some((x) => x.class_id === cid)) {
        const classSubjects = subjectsForClass(p.subjects, p.links, cid);
        const suggested = suggestPeriodsPerWeek(classSubjects, initCapacity);
        for (const s of classSubjects) {
          if (!next[s.id]) continue;
          next[s.id] = {
            ...next[s.id],
            perWeek: suggested[s.id] ?? next[s.id].perWeek,
            heavy: isHeavySubjectName(s.name),
          };
        }
      }
      initialPlans[cid] = next;
    }

    setPlansByClass(initialPlans);
    setActivePlanClassId(desiredScope === 'all' && allClasses.length > 0 ? allClasses[0].id : p.classId);
    setActiveDraftClassId(desiredScope === 'all' && allClasses.length > 0 ? allClasses[0].id : p.classId);
  }, [p.open, p.classId, p.schoolId]);

  // Sync assigned teachers if links or teachers finish loading after the builder opens (never overwrite manual choices).
  useEffect(() => {
    if (!p.open) return;
    if (p.links.length === 0 && p.teachers.length === 0) return;
    const activeTeacherIds = new Set(p.teachers.map((t) => t.id));
    setPlansByClass((prev) => {
      let changed = false;
      const nextAll: Record<string, Record<string, Row>> = { ...prev };
      const classIds = new Set<string>([p.classId, ...allClasses.map((c) => c.id), ...Object.keys(prev)]);
      for (const cid of classIds) {
        const classRows = { ...(prev[cid] || {}) };
        let classChanged = false;
        for (const l of p.links) {
          if (l.class_id !== cid || !l.subject_id) continue;
          const key = `${cid}|${l.subject_id}`;
          if (manualTeacherKeysRef.current.has(key)) continue;
          const validLinkedTeacher =
            l.teacher_id && (activeTeacherIds.size === 0 || activeTeacherIds.has(l.teacher_id))
              ? l.teacher_id
              : '';
          if (!validLinkedTeacher) continue;
          const existing = classRows[l.subject_id];
          if (!existing) {
            const subj = p.subjects.find((x) => x.id === l.subject_id);
            classRows[l.subject_id] = {
              perWeek: 3,
              teacher_id: validLinkedTeacher,
              heavy: subj ? isHeavySubjectName(subj.name) : false,
            };
            classChanged = true;
          } else if (existing.teacher_id !== validLinkedTeacher) {
            classRows[l.subject_id] = { ...existing, teacher_id: validLinkedTeacher };
            classChanged = true;
          }
        }
        // Fallback to existing slot teacher only when row still has no valid teacher.
        for (const s of p.slots) {
          if (s.class_id !== cid || !s.subject_id || !s.teacher_id) continue;
          const key = `${cid}|${s.subject_id}`;
          if (manualTeacherKeysRef.current.has(key)) continue;
          if (activeTeacherIds.size > 0 && !activeTeacherIds.has(s.teacher_id)) continue;
          const existing = classRows[s.subject_id];
          if (existing && (!existing.teacher_id || (activeTeacherIds.size > 0 && !activeTeacherIds.has(existing.teacher_id)))) {
            classRows[s.subject_id] = { ...existing, teacher_id: s.teacher_id };
            classChanged = true;
          }
        }
        if (classChanged) {
          nextAll[cid] = classRows;
          changed = true;
        }
      }
      return changed ? nextAll : prev;
    });
  }, [p.open, p.links, p.teachers, p.slots, p.classId, p.subjects, allClasses]);

  const currentPlanClassId = targetClasses.some((c) => c.id === activePlanClassId)
    ? activePlanClassId
    : targetClasses[0]?.id || p.classId;
  const rows = plansByClass[currentPlanClassId] || {};
  const visibleSubjects = showAll ? p.subjects : subjectsForClass(p.subjects, p.links, currentPlanClassId);

  const setRow = (classId: string, subjectId: string, patch: Partial<Row>) => {
    const subj = p.subjects.find((s) => s.id === subjectId);
    setPlansByClass((prev) => {
      const classRows = prev[classId] || {};
      const existing = classRows[subjectId] || {
        perWeek: 0,
        teacher_id: '',
        heavy: subj ? isHeavySubjectName(subj.name) : false,
      };
      return { ...prev, [classId]: { ...classRows, [subjectId]: { ...existing, ...patch } } };
    });
  };

  const applySuggestedForClasses = (classIds: string[]) => {
    setPlansByClass((prev) => {
      const nextAll = { ...prev };
      for (const classId of classIds) {
        const classSubjects = showAll ? p.subjects : subjectsForClass(p.subjects, p.links, classId);
        const suggested = suggestPeriodsPerWeek(classSubjects, capacity);
        const classRows = { ...(nextAll[classId] || {}) };
        for (const s of classSubjects) {
          const assignedTeacher =
            classRows[s.id]?.teacher_id ||
            p.links.find((l) => l.class_id === classId && l.subject_id === s.id)?.teacher_id ||
            '';
          classRows[s.id] = {
            ...(classRows[s.id] || { perWeek: 0, teacher_id: assignedTeacher }),
            teacher_id: assignedTeacher,
            perWeek: suggested[s.id] ?? 0,
            heavy: classRows[s.id]?.heavy ?? isHeavySubjectName(s.name),
          };
        }
        nextAll[classId] = classRows;
      }
      return nextAll;
    });
  };

  const classTotal = (classId: string) =>
    Object.values(plansByClass[classId] || {}).reduce((n, r) => n + r.perWeek, 0);

  const activeTotal = classTotal(currentPlanClassId);
  const anyOverCapacity = targetClasses.some((c) => classTotal(c.id) > capacity);
  const totalAcrossTargets = targetClasses.reduce((n, c) => n + classTotal(c.id), 0);

  const draftClassIds = useMemo(() => (drafts ? drafts.map((d) => d.classId) : []), [drafts]);
  const externalBusy = useMemo<BusySlot[]>(
    () =>
      p.slots
        .filter((s) => !draftClassIds.includes(s.class_id))
        .map((s) => ({
          day_of_week: s.day_of_week,
          start_time: s.start_time,
          end_time: s.end_time,
          teacher_id: s.teacher_id,
        })),
    [draftClassIds, p.slots]
  );

  const busyForDraftClass = (classId: string): BusySlot[] => {
    const otherDraftBusy: BusySlot[] = [];
    for (const d of drafts || []) {
      if (d.classId === classId) continue;
      for (const l of d.lessons) {
        if (!l.teacher_id) continue;
        const per = periods.find((x) => x.index === l.period);
        if (!per) continue;
        otherDraftBusy.push({
          day_of_week: l.day,
          start_time: per.start,
          end_time: per.end,
          teacher_id: l.teacher_id,
        });
      }
    }
    return [...externalBusy, ...otherDraftBusy];
  };

  const buildPlanForClass = (classId: string, sourcePlans: Record<string, Record<string, Row>> = plansByClass) => {
    const classRows = sourcePlans[classId] || {};
    return Object.entries(classRows)
      .filter(([, r]) => r.perWeek > 0)
      .map(([subject_id, r]) => {
        const subj = p.subjects.find((s) => s.id === subject_id);
        return {
          subject_id,
          teacher_id: r.teacher_id,
          perWeek: r.perWeek,
          double: !!r.double,
          morning: !!r.morning,
          heavy: r.heavy ?? (subj ? isHeavySubjectName(subj.name) : false),
        };
      });
  };

  const generateWithOverrides = (
    sourcePlans: Record<string, Record<string, Row>> = plansByClass,
    sourceTeacherMax: number = teacherMax
  ): ClassTimetableDraft[] | null => {
    const rules = {
      periods,
      fridayCount: schedule.fridayCount,
      breaksAfter: schedule.breaks.map((b) => b.after),
      teacherMax: sourceTeacherMax,
      days: activeDays,
    };
    const classPlans = targetClasses
      .map((c) => {
        const plan = buildPlanForClass(c.id, sourcePlans);
        const kept =
          scope === 'single' && keep
            ? p.slots
                .filter((s) => s.class_id === c.id && s.subject_id && s.period_index <= schedule.count)
                .map((s) => ({
                  day: s.day_of_week,
                  period: s.period_index,
                  subject_id: s.subject_id as string,
                  teacher_id: s.teacher_id || '',
                }))
            : [];
        return { classId: c.id, plan, kept };
      })
      .filter((entry) => entry.plan.length > 0 || (entry.kept && entry.kept.length > 0));

    if (classPlans.length === 0) {
      notify('info', 'Add subjects first', 'Set at least one period per week before creating a draft.');
      return null;
    }

    saveSchedule(p.schoolId, schedule);
    for (const c of targetClasses) {
      saveSchedule(`${p.schoolId}:${c.id}`, schedule);
    }

    const baseBusy = p.slots
      .filter((s) => !classPlans.some((cp) => cp.classId === s.class_id))
      .map((s) => ({
        day_of_week: s.day_of_week,
        start_time: s.start_time,
        end_time: s.end_time,
        teacher_id: s.teacher_id,
      }));

    const generated = generateSchoolTimetable(classPlans, rules, baseBusy);
    setDrafts(generated);
    setActiveDraftClassId(generated[0].classId);
    setSelectedCell(null);
    setClashWarning(null);
    setAiTips(null);
    setStep('review');
    return generated;
  };

  const generate = () => {
    generateWithOverrides();
  };

  const regenerateActiveClass = () => {
    if (!drafts || !activeDraft) return;
    const plan = buildPlanForClass(activeDraft.classId);
    if (plan.length === 0) {
      notify('info', 'No subjects configured for this class');
      return;
    }
    const rules = {
      periods,
      fridayCount: schedule.fridayCount,
      breaksAfter: schedule.breaks.map((b) => b.after),
      teacherMax,
      days: activeDays,
    };
    const busy = busyForDraftClass(activeDraft.classId);
    const result = generateTimetable(plan, rules, busy, [], 200);
    setDrafts(
      drafts.map((d) =>
        d.classId === activeDraft.classId
          ? {
              classId: d.classId,
              lessons: result.lessons,
              unplaced: result.unplaced,
              unplacedDetails: result.unplacedDetails,
            }
          : d
      )
    );
    setSelectedCell(null);
    setClashWarning(null);
    notify('success', 'Regenerated', `Updated draft for ${classLabel(activeDraft.classId)}.`);
  };

  const activeDraft = drafts?.find((d) => d.classId === activeDraftClassId) || drafts?.[0] || null;
  const activeBusy = activeDraft ? busyForDraftClass(activeDraft.classId) : externalBusy;

  const subjectName = (id: string) => p.subjects.find((s) => s.id === id)?.name || 'Lesson';
  const teacherName = (id: string) => {
    const t = p.teachers.find((x) => x.id === id);
    return t ? `${t.first_name} ${t.last_name}`.trim() : 'No teacher';
  };

  const performMoveOrSwap = (from: { day: number; period: number }, toDay: number, toPeriod: number) => {
    if (!drafts || !activeDraft) return;
    if (from.day === toDay && from.period === toPeriod) {
      setSelectedCell(null);
      return;
    }
    const sourceLesson = activeDraft.lessons.find((l) => l.day === from.day && l.period === from.period);
    if (!sourceLesson) return;
    const targetLesson = activeDraft.lessons.find((l) => l.day === toDay && l.period === toPeriod);

    const warnings: string[] = [];
    if (sourceLesson.teacher_id && hasTeacherClashAt(sourceLesson.teacher_id, toDay, toPeriod, periods, activeBusy)) {
      warnings.push(
        `${teacherName(sourceLesson.teacher_id)} is already teaching another class on ${DAY_SHORT[toDay]} P${toPeriod}.`
      );
    }
    if (
      targetLesson?.teacher_id &&
      hasTeacherClashAt(targetLesson.teacher_id, from.day, from.period, periods, activeBusy)
    ) {
      warnings.push(
        `${teacherName(targetLesson.teacher_id)} is already teaching another class on ${DAY_SHORT[from.day]} P${from.period}.`
      );
    }

    const updated = moveOrSwapLesson(activeDraft.lessons, from, toDay, toPeriod);
    setDrafts(drafts.map((d) => (d.classId === activeDraft.classId ? { ...d, lessons: updated } : d)));
    setSelectedCell(null);
    setClashWarning(warnings.length > 0 ? warnings.join(' ') : null);
  };

  const handleCellTap = (day: number, period: number) => {
    if (!drafts || !activeDraft) return;
    const tappedLesson = activeDraft.lessons.find((l) => l.day === day && l.period === period);
    if (!selectedCell) {
      if (tappedLesson) {
        setSelectedCell({ day, period });
        setClashWarning(null);
      }
      return;
    }
    if (selectedCell.day === day && selectedCell.period === period) {
      setSelectedCell(null);
      setClashWarning(null);
      return;
    }
    performMoveOrSwap(selectedCell, day, period);
  };

  const handleRemoveSelected = () => {
    if (!drafts || !activeDraft || !selectedCell) return;
    const updated = activeDraft.lessons.filter(
      (l) => !(l.day === selectedCell.day && l.period === selectedCell.period)
    );
    setDrafts(drafts.map((d) => (d.classId === activeDraft.classId ? { ...d, lessons: updated } : d)));
    setSelectedCell(null);
    setClashWarning(null);
  };

  const handleAskAiTips = async () => {
    if (!drafts?.length) return;
    setAiLoading(true);
    try {
      const lines = drafts.map((d) => {
        const unplacedText =
          d.unplacedDetails.length > 0
            ? d.unplacedDetails
                .map((u) => `${subjectName(u.subject_id)} (${u.missing} unplaced: ${u.cause})`)
                .join(', ')
            : 'all lessons placed';
        return `${classLabel(d.classId)}: ${d.lessons.length} lessons, ${unplacedText}`;
      });
      const summary = [
        `Days: ${activeDays.map((d) => DAY_SHORT[d]).join(', ')}`,
        `Periods/day: ${schedule.count} (Friday: ${schedule.fridayCount}), Max/teacher/day: ${teacherMax}`,
        ...lines,
      ].join('\n');
      const tips = await fetchTimetableAiSuggestions(p.schoolId, summary);
      setAiTips(tips);
    } catch (err) {
      notify('error', 'AI suggestions unavailable', err instanceof Error ? err.message : undefined);
    } finally {
      setAiLoading(false);
    }
  };

  // ---- Step 3: plan the week with AI before any draft is generated ----
  const activeTeacherOptions = useMemo(
    () =>
      p.teachers
        .map((t) => ({ id: t.id, name: `${t.first_name} ${t.last_name}`.trim() }))
        .filter((t) => Boolean(t.id && t.name)),
    [p.teachers]
  );
  const allowedTeacherIds = useMemo(() => activeTeacherOptions.map((t) => t.id), [activeTeacherOptions]);

  const plannerInput = useMemo(
    () => ({
      classes: targetClasses.map((c) => ({ id: c.id, label: classLabel(c.id) })),
      plansByClass,
      subjectName,
      teacherName,
      teachers: activeTeacherOptions,
      activeDays: activeDays.length,
      weekCapacity: capacity,
      teacherMax,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [targetClasses, plansByClass, activeTeacherOptions, activeDays.length, capacity, teacherMax, p.subjects, p.teachers]
  );
  const plannerResult = useMemo(() => analysePlan(plannerInput), [plannerInput]);
  const blockerCount = plannerResult.findings.filter((f) => f.severity === 'blocker').length;
  const warningCount = plannerResult.findings.filter((f) => f.severity === 'warning').length;
  const unassignedCount = plannerResult.findings.find((f) => f.id === 'no-teacher')?.unassignedItems?.length || 0;
  const overloadedCount = plannerResult.teacherLoads.filter((t) => t.load > t.limit).length;

  const applyFixes = (fixes: PlannerFix[], key: string) => {
    setLastAiFixUndo({ plansByClass, teacherMax, appliedKeys });
    setPlansByClass((prev) => {
      const next: Record<string, Record<string, Row>> = {};
      for (const [cid, rows] of Object.entries(prev)) next[cid] = { ...rows };
      for (const f of fixes) {
        const subj = p.subjects.find((s) => s.id === f.subjectId);
        const classRows = next[f.classId] || {};
        const existing = classRows[f.subjectId] || {
          perWeek: 0,
          teacher_id: '',
          heavy: subj ? isHeavySubjectName(subj.name) : false,
        };
        classRows[f.subjectId] = { ...existing, ...f.patch };
        if (typeof f.patch.teacher_id === 'string') {
          manualTeacherKeysRef.current.add(`${f.classId}|${f.subjectId}`);
        }
        next[f.classId] = classRows;
      }
      return next;
    });
    setAppliedKeys((prev) => (prev.includes(key) ? prev : [...prev, key]));
  };

  const adjustmentKey = (a: TimetableAiPlan['adjustments'][number]) => `ai:${a.class_id}:${a.subject_id}`;
  const adjustmentToFix = (a: TimetableAiPlan['adjustments'][number]): PlannerFix => ({
    classId: a.class_id,
    subjectId: a.subject_id,
    patch: {
      ...(typeof a.per_week === 'number' ? { perWeek: Math.max(1, Math.min(10, a.per_week)) } : {}),
      ...(typeof a.morning === 'boolean' ? { morning: a.morning } : {}),
      ...(typeof a.double === 'boolean' ? { double: a.double } : {}),
      ...(typeof a.teacher_id === 'string' && allowedTeacherIds.includes(a.teacher_id)
        ? { teacher_id: a.teacher_id }
        : {}),
    },
  });
  const validAdjustments = (aiPlan?.adjustments || []).filter(
    (a) => Boolean(plansByClass[a.class_id]?.[a.subject_id]) && targetClasses.some((c) => c.id === a.class_id)
  );
  const describeAdjustment = (a: TimetableAiPlan['adjustments'][number]) => {
    const current = plansByClass[a.class_id]?.[a.subject_id];
    const parts: string[] = [];
    if (typeof a.per_week === 'number' && current && a.per_week !== current.perWeek) {
      parts.push(`${current.perWeek} to ${a.per_week} lessons a week`);
    }
    if (typeof a.teacher_id === 'string' && current && a.teacher_id !== current.teacher_id) {
      parts.push(`reassign to ${teacherName(a.teacher_id)}`);
    }
    if (typeof a.morning === 'boolean') parts.push(a.morning ? 'prefer mornings' : 'no morning preference');
    if (typeof a.double === 'boolean') parts.push(a.double ? 'double period' : 'single periods');
    return parts.join(', ') || 'No change needed';
  };

  const applyAiPlanBundle = (
    plan: TimetableAiPlan
  ): { nextPlans: Record<string, Record<string, Row>>; nextTeacherMax: number; appliedCount: number; newAppliedKeys: string[] } => {
    const nextPlans: Record<string, Record<string, Row>> = {};
    for (const [cid, rows] of Object.entries(plansByClass)) {
      nextPlans[cid] = { ...rows };
    }
    let nextTeacherMax = teacherMax;
    let appliedCount = 0;
    const newAppliedKeys: string[] = [];

    if (
      typeof plan.teacher_max === 'number' &&
      Number.isFinite(plan.teacher_max) &&
      Math.round(plan.teacher_max) !== teacherMax &&
      Math.round(plan.teacher_max) >= 1 &&
      Math.round(plan.teacher_max) <= 20
    ) {
      nextTeacherMax = Math.round(plan.teacher_max);
      appliedCount += 1;
      newAppliedKeys.push('ai:teacher_max');
    }

    for (const a of plan.adjustments || []) {
      const existing = nextPlans[a.class_id]?.[a.subject_id];
      if (!existing || !targetClasses.some((c) => c.id === a.class_id)) continue;
      const fix = adjustmentToFix(a);
      if (Object.keys(fix.patch).length === 0) continue;
      nextPlans[a.class_id][a.subject_id] = { ...existing, ...fix.patch };
      if (typeof fix.patch.teacher_id === 'string') {
        manualTeacherKeysRef.current.add(`${a.class_id}|${a.subject_id}`);
      }
      appliedCount += 1;
      newAppliedKeys.push(adjustmentKey(a));
    }

    return { nextPlans, nextTeacherMax, appliedCount, newAppliedKeys };
  };

  const handleAiOneTapFix = async (opts?: { rebuildDrafts?: boolean }) => {
    if (aiFixing || totalAcrossTargets === 0) return;
    setAiFixing(true);
    setAiPlanError(null);
    try {
      const allowed = targetClasses.flatMap((c) =>
        Object.entries(plansByClass[c.id] || {})
          .filter(([, r]) => r.perWeek > 0)
          .map(([subject_id]) => ({ class_id: c.id, subject_id }))
      );
      const unplacedContext =
        opts?.rebuildDrafts && drafts?.length
          ? '\n\nUnplaced lessons from the last draft:\n' +
            drafts
              .filter((d) => d.unplacedDetails.length > 0)
              .map(
                (d) =>
                  `- ${classLabel(d.classId)}: ` +
                  d.unplacedDetails
                    .map(
                      (u) =>
                        `${subjectName(u.subject_id)} (${u.missing}/${u.requested} unplaced, cause=${u.cause}${u.teacher_id ? `, teacher=${teacherName(u.teacher_id)}` : ''})`
                    )
                    .join('; ')
              )
              .join('\n')
          : '';

      const result = await fetchTimetableAiPlan({
        schoolId: p.schoolId,
        context: describePlanForAi(plannerInput, plannerResult) + unplacedContext,
        allowed,
        allowedTeachers: allowedTeacherIds,
        mode: 'fix',
      });

      const bundle = applyAiPlanBundle(result);
      setAiPlan(result);

      if (bundle.appliedCount === 0) {
        notify(
          'info',
          'No automatic changes available',
          result.notes[0] || result.summary || 'Try adjusting teacher assignments or daily limits manually.'
        );
        return;
      }

      setLastAiFixUndo({
        plansByClass,
        teacherMax,
        appliedKeys,
      });
      setPlansByClass(bundle.nextPlans);
      setTeacherMax(bundle.nextTeacherMax);
      const mergedKeys = Array.from(new Set([...appliedKeys.filter((k) => !k.startsWith('ai:')), ...bundle.newAppliedKeys]));
      setAppliedKeys(mergedKeys);

      if (opts?.rebuildDrafts) {
        const prevUnplaced = totalUnplaced;
        const rebuilt = generateWithOverrides(bundle.nextPlans, bundle.nextTeacherMax);
        const nextUnplaced = rebuilt
          ? rebuilt.reduce((sum, d) => sum + Object.values(d.unplaced).reduce((a, b) => a + b, 0), 0)
          : prevUnplaced;
        notify(
          'success',
          `Applied ${bundle.appliedCount} AI fix${bundle.appliedCount === 1 ? '' : 'es'} & rebuilt`,
          nextUnplaced < prevUnplaced
            ? `Unplaced lessons dropped from ${prevUnplaced} to ${nextUnplaced}.`
            : nextUnplaced === 0
            ? 'All lessons now fit cleanly.'
            : `${nextUnplaced} lesson${nextUnplaced === 1 ? '' : 's'} still unplaced.`
        );
      } else {
        notify(
          'success',
          `Applied ${bundle.appliedCount} AI fix${bundle.appliedCount === 1 ? '' : 'es'}`,
          result.summary || 'Review the updated plan checks below.'
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI fix is unavailable right now.';
      setAiPlanError(msg);
      notify('error', 'AI fix unavailable', msg);
    } finally {
      setAiFixing(false);
    }
  };

  const handleUndoAiFixes = (opts?: { rebuildDrafts?: boolean }) => {
    if (!lastAiFixUndo) return;
    setPlansByClass(lastAiFixUndo.plansByClass);
    setTeacherMax(lastAiFixUndo.teacherMax);
    setAppliedKeys(lastAiFixUndo.appliedKeys);
    if (opts?.rebuildDrafts) {
      generateWithOverrides(lastAiFixUndo.plansByClass, lastAiFixUndo.teacherMax);
    }
    setLastAiFixUndo(null);
    setAiPlan(null);
    notify('info', 'AI fixes undone', 'Restored your previous timetable plan.');
  };

  const selectedLesson: DraftLesson | undefined =
    activeDraft && selectedCell
      ? activeDraft.lessons.find((l) => l.day === selectedCell.day && l.period === selectedCell.period)
      : undefined;

  const saveDrafts = async (status: 'draft' | 'published') => {
    if (!drafts?.length) return;
    const nonEmptyDrafts = drafts.filter((d) => d.lessons.length > 0);
    if (nonEmptyDrafts.length === 0) return;

    if (status === 'published') {
      for (const d of nonEmptyDrafts) {
        const classBusy = busyForDraftClass(d.classId);
        const clash = d.lessons.find((l) => hasTeacherClashAt(l.teacher_id, l.day, l.period, periods, classBusy));
        if (clash) {
          setActiveDraftClassId(d.classId);
          notify(
            'error',
            'Teacher clash found',
            `${teacherName(clash.teacher_id)} is double-booked on ${DAY_SHORT[clash.day]} P${clash.period} in ${classLabel(d.classId)}. Move or remove that lesson first.`
          );
          return;
        }
      }
    }

    setSavingMode(status);
    try {
      const sb = requireSupabase();
      // Persist school-wide timetable config (days + fixed slots + schedule)
      await saveSchoolSchedule(p.schoolId, schedule).catch(() => {
        /* ignore if migration not yet applied */
      });
      p.onConfigSaved?.(schedule);

      // Remove stale slots across rebuilt classes first so teachers moving between classes don't temporarily clash
      for (const d of nonEmptyDrafts) {
        const current = p.slots.filter((s) => s.class_id === d.classId);
        const stale = current
          .filter((s) => !d.lessons.some((l) => l.day === s.day_of_week && l.period === s.period_index))
          .map((s) => s.id);
        if (stale.length) {
          const del = await sb.from('timetable_slots').delete().in('id', stale);
          if (del.error) throw del.error;
        }
      }

      let totalLessons = 0;
      for (const d of nonEmptyDrafts) {
        const current = p.slots.filter((s) => s.class_id === d.classId);
        const payload = d.lessons.map((l) => {
          const def = periods.find((x) => x.index === l.period) || periods[l.period - 1];
          const old = current.find((s) => s.day_of_week === l.day && s.period_index === l.period);
          return {
            school_id: p.schoolId,
            class_id: d.classId,
            day_of_week: l.day,
            period_index: l.period,
            subject_id: l.subject_id,
            teacher_id: l.teacher_id || null,
            start_time: def.start,
            end_time: def.end,
            room: old?.room || null,
            status,
          };
        });
        const { error } = await sb
          .from('timetable_slots')
          .upsert(payload, { onConflict: 'class_id,day_of_week,period_index' });
        if (error) {
          // Fallback if status column migration hasn't been run yet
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
        totalLessons += payload.length;
      }

      notify(
        'success',
        status === 'published' ? 'Timetables approved & published' : 'Draft timetables saved',
        `${totalLessons} lessons saved across ${nonEmptyDrafts.length} class${nonEmptyDrafts.length === 1 ? '' : 'es'}.`
      );
      p.onPublished();
      p.onClose();
    } catch (err) {
      notify('error', status === 'published' ? 'Could not publish' : 'Could not save draft', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingMode(null);
    }
  };

  const totalUnplaced = drafts
    ? drafts.reduce((sum, d) => sum + Object.values(d.unplaced).reduce((a, b) => a + b, 0), 0)
    : 0;

  const field = 'mt-1 block min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs';
  const btn = 'min-h-[40px] rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50';
  const primary = 'min-h-[40px] rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-50';

  return (
    <Modal
      open={p.open}
      onClose={p.onClose}
      title={scope === 'all' ? 'Generate All Timetables' : 'Timetable builder'}
      subtitle={
        scope === 'all'
          ? `Building drafts for all ${targetClasses.length} classes`
          : scope === 'missing'
          ? `${targetClasses.length} classes without a timetable`
          : p.className
      }
      size="xl"
    >
      {/* 3-step indicator */}
      <div className="mb-4 flex gap-1 rounded-lg bg-slate-100 p-1">
        {STEPS.map((s) => {
          const disabled = s.id === 'review' && !drafts;
          return (
            <button
              key={s.id}
              type="button"
              disabled={disabled}
              onClick={() => setStep(s.id)}
              className={`min-h-[36px] flex-1 rounded-md px-2 text-xs font-semibold transition disabled:opacity-45 ${
                step === s.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {s.label}
            </button>
          );
        })}
      </div>

      {step === 'day' && (
        <div className="space-y-4 text-xs">
          {allClasses.length > 0 && (
            <fieldset className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <legend className="px-1 font-semibold text-slate-800">Which classes?</legend>
              <div className="mt-1 grid grid-cols-1 gap-2 sm:grid-cols-3">
                <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5">
                  <input
                    type="radio"
                    name="tt-scope"
                    checked={scope === 'all'}
                    onChange={() => {
                      setScope('all');
                      if (allClasses[0]) setActivePlanClassId(allClasses[0].id);
                    }}
                  />
                  <span className="font-medium text-slate-800">All classes ({allClasses.length})</span>
                </label>
                {missingClasses.length > 0 && (
                  <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5">
                    <input
                      type="radio"
                      name="tt-scope"
                      checked={scope === 'missing'}
                      onChange={() => {
                        setScope('missing');
                        setActivePlanClassId(missingClasses[0].id);
                      }}
                    />
                    <span className="font-medium text-slate-800">
                      Missing only ({missingClasses.length})
                    </span>
                  </label>
                )}
                <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5">
                  <input
                    type="radio"
                    name="tt-scope"
                    checked={scope === 'single'}
                    onChange={() => {
                      setScope('single');
                      setActivePlanClassId(p.classId);
                    }}
                  />
                  <span className="font-medium text-slate-800">This class ({p.className})</span>
                </label>
              </div>
            </fieldset>
          )}

          {/* School days */}
          <div className="rounded-lg border border-slate-200 p-3">
            <p className="font-semibold text-slate-800">School days</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {ALL_WEEK_DAYS.map((d) => {
                const checked = activeDays.includes(d.day);
                return (
                  <button
                    key={d.day}
                    type="button"
                    onClick={() => toggleDay(d.day)}
                    className={`min-h-[34px] rounded-lg border px-3 font-semibold transition ${
                      checked
                        ? 'border-brand bg-brand text-white'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {d.short}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <label className="font-medium text-slate-700">
              First lesson starts
              <input
                type="time"
                className={field}
                value={schedule.start}
                onChange={(e) => e.target.value && change({ start: e.target.value })}
              />
            </label>
            <label className="font-medium text-slate-700">
              Period length (min)
              <input
                type="number"
                className={field}
                value={schedule.length}
                onChange={(e) => change({ length: num(e.target.value, 15, 120) })}
              />
            </label>
            <label className="font-medium text-slate-700">
              Periods per day
              <input
                type="number"
                className={field}
                value={schedule.count}
                onChange={(e) =>
                  change({ count: num(e.target.value, 1, 12), fridayCount: Math.min(schedule.fridayCount, num(e.target.value, 1, 12)) })
                }
              />
            </label>
            <label className="font-medium text-slate-700">
              Friday periods
              <input
                type="number"
                className={field}
                value={schedule.fridayCount}
                onChange={(e) => change({ fridayCount: num(e.target.value, 1, schedule.count) })}
              />
            </label>
            <label className="font-medium text-slate-700">
              Teacher max / day
              <input
                type="number"
                className={field}
                value={teacherMax}
                onChange={(e) => setTeacherMax(Math.max(0, Number(e.target.value) || 0))}
              />
            </label>
          </div>

          {/* Fixed non-teaching slots */}
          <div className="rounded-lg border border-slate-200 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-semibold text-slate-800">Fixed non-teaching slots (Devotion, Break / Lunch)</p>
                <p className="text-[11px] text-slate-500">
                  Shown chronologically on every class, teacher, and parent timetable.
                </p>
              </div>
              <button
                type="button"
                onClick={addFixedSlot}
                className="font-semibold text-brand hover:underline"
              >
                + Add fixed slot
              </button>
            </div>
            <div className="mt-2.5 space-y-2">
              {schedule.fixedSlots.map((slot) => (
                <div key={slot.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-100 bg-slate-50 p-2">
                  <input
                    type="text"
                    value={slot.name}
                    onChange={(e) => updateFixedSlot(slot.id, { name: e.target.value })}
                    placeholder="Slot name"
                    className="min-h-[34px] w-36 rounded-md border border-slate-200 bg-white px-2 text-xs font-medium"
                  />
                  <input
                    type="time"
                    value={slot.start}
                    onChange={(e) => updateFixedSlot(slot.id, { start: e.target.value })}
                    className="min-h-[34px] rounded-md border border-slate-200 bg-white px-2 text-xs"
                  />
                  <span className="text-slate-400">to</span>
                  <input
                    type="time"
                    value={slot.end}
                    onChange={(e) => updateFixedSlot(slot.id, { end: e.target.value })}
                    className="min-h-[34px] rounded-md border border-slate-200 bg-white px-2 text-xs"
                  />
                  <div className="flex flex-wrap gap-1">
                    {ALL_WEEK_DAYS.map((d) => {
                      const on = slot.days.includes(d.day);
                      return (
                        <button
                          key={d.day}
                          type="button"
                          onClick={() => toggleFixedSlotDay(slot.id, d.day)}
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                            on
                              ? 'border-brand/40 bg-brand/10 text-brand'
                              : 'border-slate-200 bg-white text-slate-400'
                          }`}
                        >
                          {d.short[0]}
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() => removeFixedSlot(slot.id)}
                    aria-label={`Remove ${slot.name}`}
                    className="ml-auto rounded p-1 text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <p className="text-slate-500">
            {capacity} teaching periods available per week · Last period ends {periods[periods.length - 1]?.end}
          </p>

          <div className="flex justify-end border-t border-slate-200 pt-3">
            <button type="button" className={primary} onClick={() => setStep('subjects')}>
              Next: Subjects
            </button>
          </div>
        </div>
      )}

      {step === 'subjects' && (
        <div className="space-y-3 text-xs">
          {targetClasses.length > 1 && (
            <div className="flex gap-1 overflow-x-auto pb-1">
              {targetClasses.map((c) => {
                const count = classTotal(c.id);
                const over = count > capacity;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setActivePlanClassId(c.id)}
                    className={`min-h-[34px] whitespace-nowrap rounded-lg border px-3 text-xs font-semibold ${
                      currentPlanClassId === c.id
                        ? 'border-brand bg-brand/5 text-brand'
                        : over
                        ? 'border-red-300 bg-red-50 text-red-700'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    {c.name} {c.arm} ({count}/{capacity})
                  </button>
                );
              })}
            </div>
          )}

          <div
            role="status"
            className={`rounded-lg border px-3 py-2 font-medium ${
              blockerCount
                ? 'border-red-200 bg-red-50 text-red-800'
                : warningCount
                ? 'border-amber-200 bg-amber-50 text-amber-800'
                : 'border-emerald-200 bg-emerald-50 text-emerald-800'
            }`}
          >
            {blockerCount || warningCount
              ? plannerResult.findings
                  .filter((f) => f.severity === 'blocker' || f.severity === 'warning')
                  .slice(0, 3)
                  .map((f) => <p key={f.id}>{f.message}</p>)
              : 'No problems found in your plan so far.'}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => applySuggestedForClasses([currentPlanClassId])}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-brand/30 bg-brand/5 px-3 font-semibold text-brand hover:bg-brand/10"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Suggest for this class</span>
              </button>
              {targetClasses.length > 1 && (
                <button
                  type="button"
                  onClick={() => applySuggestedForClasses(targetClasses.map((c) => c.id))}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Suggest for all {targetClasses.length} classes
                </button>
              )}
            </div>
            <label className="flex items-center gap-2 text-slate-700">
              <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
              Show all subjects
            </label>
          </div>

          <div className="max-h-[42vh] space-y-2.5 overflow-y-auto pr-1">
            {visibleSubjects.map((s) => {
              const row = rows[s.id] || {
                perWeek: 0,
                teacher_id: '',
                heavy: isHeavySubjectName(s.name),
              };
              const defaultTeacher = p.links.find(
                (l) => l.class_id === currentPlanClassId && l.subject_id === s.id
              )?.teacher_id;
              const selectedTeacher = row.teacher_id || defaultTeacher || '';
              return (
                <div key={s.id} className="rounded-lg border border-slate-200 bg-white p-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="min-w-[120px] flex-1 truncate font-semibold text-slate-800">{s.name}</span>
                    <div className="inline-flex items-center rounded-lg border border-slate-200">
                      <button
                        type="button"
                        aria-label={`Decrease ${s.name} periods`}
                        onClick={() =>
                          setRow(currentPlanClassId, s.id, {
                            perWeek: Math.max(0, row.perWeek - 1),
                            teacher_id: selectedTeacher,
                          })
                        }
                        className="flex h-9 w-9 items-center justify-center text-slate-600 hover:bg-slate-50"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="w-8 text-center font-semibold text-slate-900 tabular-nums">{row.perWeek}</span>
                      <button
                        type="button"
                        aria-label={`Increase ${s.name} periods`}
                        onClick={() =>
                          setRow(currentPlanClassId, s.id, {
                            perWeek: Math.min(10, row.perWeek + 1),
                            teacher_id: selectedTeacher,
                          })
                        }
                        className="flex h-9 w-9 items-center justify-center text-slate-600 hover:bg-slate-50"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <select
                      aria-label={`${s.name} teacher`}
                      value={selectedTeacher}
                      onChange={(e) => {
                        manualTeacherKeysRef.current.add(`${currentPlanClassId}|${s.id}`);
                        setRow(currentPlanClassId, s.id, { teacher_id: e.target.value });
                      }}
                      className="min-h-[38px] min-w-[150px] flex-1 rounded-lg border border-slate-200 bg-white px-2 sm:flex-initial"
                    >
                      <option value="">No teacher</option>
                      {teachersFor(p.teachers, p.links, currentPlanClassId, s.id).map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.first_name} {t.last_name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-4 text-slate-500">
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={!!row.double}
                        onChange={(e) =>
                          setRow(currentPlanClassId, s.id, { double: e.target.checked, teacher_id: selectedTeacher })
                        }
                      />
                      Double period
                    </label>
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={!!row.morning}
                        onChange={(e) =>
                          setRow(currentPlanClassId, s.id, { morning: e.target.checked, teacher_id: selectedTeacher })
                        }
                      />
                      Prefer mornings
                    </label>
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={row.heavy ?? isHeavySubjectName(s.name)}
                        onChange={(e) =>
                          setRow(currentPlanClassId, s.id, { heavy: e.target.checked, teacher_id: selectedTeacher })
                        }
                      />
                      Heavy subject (avoid last period)
                    </label>
                  </div>
                </div>
              );
            })}
          </div>

          {scope === 'single' && (
            <label className="flex items-center gap-2 text-slate-700">
              <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
              Keep existing lessons and only fill empty periods
            </label>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`font-medium tabular-nums ${activeTotal > capacity || anyOverCapacity ? 'text-red-700' : 'text-slate-600'}`}>
                {activeTotal} of {capacity} periods
                {targetClasses.length > 1 ? ` (${totalAcrossTargets} across ${targetClasses.length} classes)` : ''}
              </span>
              {totalAcrossTargets > 0 && (
                <span
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                    overloadedCount > 0 || anyOverCapacity
                      ? 'bg-red-50 text-red-700'
                      : unassignedCount > 0
                        ? 'bg-amber-50 text-amber-800'
                        : 'bg-emerald-50 text-emerald-700'
                  }`}
                >
                  {overloadedCount > 0
                    ? `${overloadedCount} teacher${overloadedCount === 1 ? '' : 's'} overloaded`
                    : anyOverCapacity
                      ? 'Class over capacity'
                      : unassignedCount > 0
                        ? `${unassignedCount} missing teacher${unassignedCount === 1 ? '' : 's'}`
                        : 'Live check: ready'}
                </span>
              )}
            </div>
            <div className="flex gap-2">
              <button type="button" className={btn} onClick={() => setStep('day')}>
                Back
              </button>
              <button
                type="button"
                className={primary}
                disabled={totalAcrossTargets === 0 || anyOverCapacity}
                onClick={() => setStep('plan')}
              >
                Review &amp; fix
              </button>
            </div>
          </div>
        </div>
      )}

      {step === 'plan' && (
        <div className="space-y-3 text-xs">
          <div
            className={`flex flex-wrap items-center justify-between gap-2.5 rounded-xl border px-3.5 py-3 ${
              blockerCount > 0
                ? 'border-red-200 bg-red-50 text-red-900'
                : warningCount > 0
                ? 'border-amber-200 bg-amber-50 text-amber-950'
                : 'border-emerald-200 bg-emerald-50 text-emerald-950'
            }`}
          >
            <div className="flex min-w-0 items-start gap-2.5">
              {blockerCount > 0 || warningCount > 0 ? (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <div>
                <p className="font-semibold">
                  {blockerCount > 0
                    ? `${blockerCount} problem${blockerCount === 1 ? '' : 's'} will leave lessons unplaced`
                    : warningCount > 0
                    ? `${warningCount} thing${warningCount === 1 ? '' : 's'} to look at before you generate`
                    : 'This plan is ready to generate'}
                </p>
                <p className="mt-0.5 opacity-90">
                  Checks and workloads update live as you apply fixes below.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {lastAiFixUndo && (
                <button
                  type="button"
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                  disabled={aiFixing}
                  onClick={() => handleUndoAiFixes()}
                >
                  <Undo2 className="h-3.5 w-3.5" />
                  <span>Undo</span>
                </button>
              )}
              <button
                type="button"
                disabled={aiFixing || totalAcrossTargets === 0}
                onClick={() => void handleAiOneTapFix()}
                className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg bg-brand px-3.5 text-xs font-semibold text-white shadow-xs hover:bg-brand-hover disabled:opacity-60"
              >
                {aiFixing ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                <span>{aiFixing ? 'Fixing with AI...' : 'Fix with AI'}</span>
              </button>
            </div>
          </div>

          {aiPlanError && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-amber-950">
              AI fix is unavailable right now ({aiPlanError}). Use the live instant fixes below to update your plan.
            </div>
          )}

          {aiPlan && (aiPlan.summary || aiPlan.notes.length > 0 || validAdjustments.length > 0) && (
            <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-3.5 space-y-2">
              <p className="inline-flex items-center gap-1.5 font-semibold text-blue-950">
                <Sparkles className="h-3.5 w-3.5 text-brand" />
                <span>Applied AI fix summary</span>
              </p>
              {aiPlan.summary && <p className="leading-relaxed text-slate-700">{aiPlan.summary}</p>}
              {validAdjustments.length > 0 && (
                <ul className="divide-y divide-blue-100 rounded-lg border border-blue-200 bg-white">
                  {validAdjustments.map((a) => {
                    const key = adjustmentKey(a);
                    const done = appliedKeys.includes(key);
                    return (
                      <li key={key} className="flex items-start justify-between gap-3 px-3 py-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900">
                            {subjectName(a.subject_id)} · {classLabel(a.class_id)}
                          </p>
                          <p className="text-slate-700">{describeAdjustment(a)}</p>
                          {a.reason && <p className="mt-0.5 text-slate-500">{a.reason}</p>}
                        </div>
                        {done ? (
                          <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-emerald-700">
                            <CheckCircle2 className="h-4 w-4" /> Applied
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="min-h-[32px] shrink-0 rounded-lg border border-brand/30 bg-blue-50 px-2.5 text-xs font-semibold text-brand hover:bg-blue-100"
                            onClick={() => applyFixes([adjustmentToFix(a)], key)}
                          >
                            Apply
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              {aiPlan.notes.length > 0 && (
                <ul className="space-y-1">
                  {aiPlan.notes.map((n, i) => (
                    <li key={i} className="flex items-start gap-2 text-slate-700">
                      <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                      <span>{n}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {plannerResult.findings.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <p className="font-semibold text-slate-900">Checks on your plan</p>
              <ul className="mt-2 divide-y divide-slate-100">
                {plannerResult.findings.map((f: PlanFinding) => {
                  const key = `f:${f.id}`;
                  const hasDetails = Boolean(f.details && f.details.length > 0);
                  const isExpanded = Boolean(expandedFindings[f.id]);
                  const canRaiseMax =
                    typeof f.suggestedTeacherMax === 'number' && f.suggestedTeacherMax > teacherMax;
                  return (
                    <li key={f.id} className="py-2.5">
                      <div className="flex flex-wrap items-start justify-between gap-2.5">
                        <div className="flex min-w-0 flex-1 items-start gap-2">
                          <span
                            className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                              f.severity === 'blocker' ? 'bg-red-500' : f.severity === 'warning' ? 'bg-amber-500' : 'bg-blue-400'
                            }`}
                            aria-label={f.severity}
                          />
                          <div className="min-w-0">
                            <p className="text-slate-700">{f.message}</p>
                            {hasDetails && (
                              <button
                                type="button"
                                className="mt-1 text-[11px] font-medium text-brand hover:underline"
                                aria-expanded={isExpanded}
                                onClick={() =>
                                  setExpandedFindings((prev) => ({ ...prev, [f.id]: !prev[f.id] }))
                                }
                              >
                                {isExpanded
                                  ? 'Hide details'
                                  : `Show ${f.details!.length} detail${f.details!.length === 1 ? '' : 's'}`}
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {canRaiseMax && (
                            <button
                              type="button"
                              className="min-h-[34px] shrink-0 rounded-lg border border-brand/30 bg-blue-50 px-3 text-xs font-semibold text-brand hover:bg-blue-100"
                              onClick={() => {
                                setLastAiFixUndo({ plansByClass, teacherMax, appliedKeys });
                                setTeacherMax(f.suggestedTeacherMax!);
                              }}
                            >
                              Set max to {f.suggestedTeacherMax}/day
                            </button>
                          )}
                          {f.fixes && f.fixes.length > 0 && (
                            <button
                              type="button"
                              className="min-h-[34px] shrink-0 rounded-lg border border-brand/30 bg-blue-50 px-3 text-xs font-semibold text-brand hover:bg-blue-100"
                              onClick={() => applyFixes(f.fixes || [], key)}
                            >
                              {f.fixLabel || 'Fix'}
                            </button>
                          )}
                        </div>
                      </div>
                      {hasDetails && isExpanded && f.unassignedItems && f.unassignedItems.length > 0 ? (
                        <ul className="mt-2 ml-4 space-y-1.5">
                          {f.unassignedItems.map((item) => (
                            <li
                              key={`${item.classId}-${item.subjectId}`}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5"
                            >
                              <span className="font-medium text-slate-700">{item.label}</span>
                              <select
                                aria-label={`Assign teacher for ${item.label}`}
                                value=""
                                onChange={(e) => {
                                  if (!e.target.value) return;
                                  manualTeacherKeysRef.current.add(`${item.classId}|${item.subjectId}`);
                                  setRow(item.classId, item.subjectId, { teacher_id: e.target.value });
                                }}
                                className="min-h-[32px] rounded-md border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-800"
                              >
                                <option value="">Assign teacher...</option>
                                {teachersFor(p.teachers, p.links, item.classId, item.subjectId).map((t) => (
                                  <option key={t.id} value={t.id}>
                                    {t.first_name} {t.last_name}
                                  </option>
                                ))}
                              </select>
                            </li>
                          ))}
                        </ul>
                      ) : hasDetails && isExpanded ? (
                        <ul className="mt-2 ml-4 flex flex-wrap gap-1.5">
                          {f.details!.map((item, idx) => (
                            <li
                              key={`${f.id}-${idx}`}
                              className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-700"
                            >
                              {item}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {plannerResult.teacherLoads.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-slate-900">
                  Teacher workload (max {teacherMax}/day)
                </p>
                {plannerResult.teacherLoads.length > 6 && (
                  <button
                    type="button"
                    className="text-[11px] font-semibold text-brand hover:underline"
                    onClick={() => setShowAllTeachers((v) => !v)}
                  >
                    {showAllTeachers ? 'Show top 6' : `Show all ${plannerResult.teacherLoads.length}`}
                  </button>
                )}
              </div>
              <ul className="mt-2 space-y-2">
                {(showAllTeachers ? plannerResult.teacherLoads : plannerResult.teacherLoads.slice(0, 6)).map((t) => {
                  const pct = Math.min(100, Math.round((t.load / t.limit) * 100));
                  return (
                    <li key={t.teacherId}>
                      <div className="flex items-center justify-between gap-2 text-slate-700">
                        <span className="truncate">{t.name}</span>
                        <span className={`shrink-0 tabular-nums ${t.load > t.limit ? 'font-semibold text-red-700' : ''}`}>
                          {t.load} of {t.limit} lessons
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${t.load > t.limit ? 'bg-red-500' : pct >= 85 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
            <span className="text-slate-500 tabular-nums">
              {totalAcrossTargets} lessons across {targetClasses.length} class{targetClasses.length === 1 ? '' : 'es'}
            </span>
            <div className="flex gap-2">
              <button type="button" className={btn} onClick={() => setStep('subjects')}>
                Edit subjects
              </button>
              <button
                type="button"
                className={primary}
                disabled={totalAcrossTargets === 0 || anyOverCapacity || aiFixing}
                onClick={generate}
              >
                {blockerCount > 0
                  ? 'Generate anyway'
                  : targetClasses.length > 1
                  ? 'Generate all drafts'
                  : 'Generate timetable'}
              </button>
            </div>
          </div>
        </div>
      )}

      {step === 'review' && activeDraft && (
        <div className="space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {drafts && drafts.length > 1 ? (
              <div className="flex max-w-full gap-1 overflow-x-auto pb-1">
                {drafts.map((d) => {
                  const missingCount = Object.values(d.unplaced).reduce((a, b) => a + b, 0);
                  return (
                    <button
                      key={d.classId}
                      type="button"
                      onClick={() => {
                        setActiveDraftClassId(d.classId);
                        setSelectedCell(null);
                        setClashWarning(null);
                      }}
                      className={`min-h-[34px] whitespace-nowrap rounded-lg border px-3 text-xs font-semibold ${
                        activeDraft.classId === d.classId
                          ? 'border-brand bg-brand/5 text-brand'
                          : missingCount > 0
                          ? 'border-amber-300 bg-amber-50 text-amber-800'
                          : 'border-slate-200 bg-white text-slate-600'
                      }`}
                    >
                      {classLabel(d.classId)} ({d.lessons.length}{missingCount > 0 ? ` · ${missingCount} unplaced` : ''})
                    </button>
                  );
                })}
              </div>
            ) : (
              <span className="font-semibold text-slate-700">{classLabel(activeDraft.classId)}</span>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={regenerateActiveClass}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Regenerate class</span>
              </button>
              <button
                type="button"
                onClick={handleAskAiTips}
                disabled={aiLoading}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-brand/30 bg-brand/5 px-3 font-semibold text-brand hover:bg-brand/10 disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{aiLoading ? 'Checking...' : totalUnplaced > 0 ? 'AI conflict tips' : 'AI balance tips'}</span>
              </button>
            </div>
          </div>

          {aiTips && aiTips.length > 0 && (
            <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-3 text-slate-800">
              <p className="flex items-center gap-1.5 font-semibold text-blue-900">
                <Sparkles className="h-3.5 w-3.5" />
                <span>AI scheduling suggestions</span>
              </p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] leading-relaxed">
                {aiTips.map((tip, i) => (
                  <li key={i}>{tip}</li>
                ))}
              </ul>
            </div>
          )}

          {activeDraft.unplacedDetails.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-950">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">Some lessons could not fit:</p>
                <div className="flex flex-wrap items-center gap-2">
                  {lastAiFixUndo && (
                    <button
                      type="button"
                      disabled={aiFixing}
                      onClick={() => handleUndoAiFixes({ rebuildDrafts: true })}
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 text-xs font-semibold text-amber-900 hover:bg-amber-100/60"
                    >
                      <Undo2 className="h-3.5 w-3.5" />
                      <span>Undo</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={aiFixing}
                    onClick={() => void handleAiOneTapFix({ rebuildDrafts: true })}
                    className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg bg-brand px-3 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
                  >
                    {aiFixing ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                    <span>{aiFixing ? 'Fixing & rebuilding...' : 'Fix with AI'}</span>
                  </button>
                </div>
              </div>
              <ul className="mt-1.5 space-y-1">
                {activeDraft.unplacedDetails.map((d) => (
                  <li key={d.subject_id}>
                    <span className="font-semibold">
                      {subjectName(d.subject_id)} ({d.missing} of {d.requested} unplaced
                      {d.teacher_id ? ` · ${teacherName(d.teacher_id)}` : ''}):
                    </span>{' '}
                    {d.suggestion}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {clashWarning && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-amber-950">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <span>{clashWarning}</span>
            </div>
          )}

          {selectedLesson ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-brand/30 bg-brand/5 px-3 py-2 text-slate-800">
              <span>
                Selected: <strong>{subjectName(selectedLesson.subject_id)}</strong> ({DAY_SHORT[selectedLesson.day]} P{selectedLesson.period}). Tap any cell to move or swap it.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleRemoveSelected}
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-red-200 bg-white px-2.5 font-semibold text-red-700 hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Remove</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedCell(null)}
                  className="min-h-[32px] rounded-md border border-slate-200 bg-white px-2.5 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <p className="text-slate-600">Drag and drop lessons on desktop, or tap to move/swap on phone.</p>
          )}

          <div className="max-h-[46vh] overflow-auto rounded-lg border border-slate-200">
            <table className="w-full min-w-[520px] text-[11px]">
              <thead className="bg-slate-50">
                <tr>
                  <th className="w-20 p-1.5 text-left font-semibold text-slate-600">Period</th>
                  {activeDays.map((d) => (
                    <th key={d} className="p-1.5 text-left font-semibold text-slate-600">{DAY_SHORT[d]}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {periods.map((per) => (
                  <tr key={per.index} className="border-t border-slate-100">
                    <td className="p-1.5 font-medium text-slate-500">
                      <div>P{per.index}</div>
                      <div className="text-[10px] text-slate-400 tabular-nums">{per.start}</div>
                    </td>
                    {activeDays.map((dayNum) => {
                      const isOverFriday = dayNum === 5 && per.index > schedule.fridayCount;
                      const lesson = activeDraft.lessons.find((x) => x.day === dayNum && x.period === per.index);
                      const isSelected = selectedCell?.day === dayNum && selectedCell?.period === per.index;
                      const isDragOver = dragOverCell?.day === dayNum && dragOverCell?.period === per.index;
                      const cellHasClash = lesson
                        ? hasTeacherClashAt(lesson.teacher_id, dayNum, per.index, periods, activeBusy)
                        : false;
                      const targetBusyForSelected = Boolean(
                        selectedLesson &&
                          !isSelected &&
                          selectedLesson.teacher_id &&
                          hasTeacherClashAt(selectedLesson.teacher_id, dayNum, per.index, periods, activeBusy)
                      );

                      if (isOverFriday && !lesson) {
                        return (
                          <td key={dayNum} className="bg-slate-50 p-1 text-center text-slate-300">
                            —
                          </td>
                        );
                      }

                      return (
                        <td
                          key={dayNum}
                          className="p-1"
                          onDragOver={(e) => {
                            if (!draggingCell) return;
                            e.preventDefault();
                            if (dragOverCell?.day !== dayNum || dragOverCell?.period !== per.index) {
                              setDragOverCell({ day: dayNum, period: per.index });
                            }
                          }}
                          onDragLeave={() => {
                            if (dragOverCell?.day === dayNum && dragOverCell?.period === per.index) {
                              setDragOverCell(null);
                            }
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            if (draggingCell) {
                              performMoveOrSwap(draggingCell, dayNum, per.index);
                            }
                            setDraggingCell(null);
                            setDragOverCell(null);
                          }}
                        >
                          <button
                            type="button"
                            draggable={Boolean(lesson)}
                            onDragStart={() => {
                              if (lesson) {
                                setDraggingCell({ day: dayNum, period: per.index });
                                setSelectedCell(null);
                              }
                            }}
                            onDragEnd={() => {
                              setDraggingCell(null);
                              setDragOverCell(null);
                            }}
                            onClick={() => handleCellTap(dayNum, per.index)}
                            className={`min-h-[46px] w-full rounded-md border p-1.5 text-left transition ${
                              isDragOver
                                ? 'border-brand bg-brand/15 ring-2 ring-brand/40'
                                : isSelected
                                ? 'border-brand bg-brand/10 ring-2 ring-brand/30'
                                : cellHasClash
                                ? 'border-amber-400 bg-amber-50'
                                : targetBusyForSelected
                                ? 'border-amber-300 bg-amber-50/60'
                                : lesson
                                ? 'cursor-grab border-slate-200 bg-slate-50 hover:bg-slate-100 active:cursor-grabbing'
                                : selectedLesson
                                ? 'border-dashed border-slate-300 bg-white hover:border-brand hover:bg-brand/5'
                                : 'border-transparent bg-white text-slate-300'
                            }`}
                          >
                            {lesson ? (
                              <div className="flex items-start gap-1">
                                <GripVertical className="mt-0.5 h-3 w-3 shrink-0 text-slate-300" />
                                <div className="min-w-0 flex-1">
                                  <p className="truncate font-semibold text-slate-900">{subjectName(lesson.subject_id)}</p>
                                  {lesson.teacher_id && (
                                    <p className="truncate text-[10px] text-slate-500">{teacherName(lesson.teacher_id)}</p>
                                  )}
                                  {cellHasClash && (
                                    <p className="text-[10px] font-semibold text-amber-800">Teacher busy</p>
                                  )}
                                </div>
                              </div>
                            ) : targetBusyForSelected ? (
                              <span className="text-[10px] font-semibold text-amber-700">Busy</span>
                            ) : selectedLesson ? (
                              <span className="text-[10px] text-slate-400">Move here</span>
                            ) : (
                              <span>—</span>
                            )}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
            <button type="button" className={btn} onClick={() => setStep('plan')}>
              Back to subjects
            </button>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btn} onClick={generate}>
                Regenerate all
              </button>
              <button
                type="button"
                className={btn}
                disabled={savingMode !== null || !drafts?.some((d) => d.lessons.length > 0)}
                onClick={() => saveDrafts('draft')}
              >
                {savingMode === 'draft' ? 'Saving...' : 'Save as draft'}
              </button>
              <button
                type="button"
                className={primary}
                disabled={savingMode !== null || !drafts?.some((d) => d.lessons.length > 0)}
                onClick={() => saveDrafts('published')}
              >
                {savingMode === 'published' ? 'Publishing...' : 'Approve & publish all'}
              </button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
