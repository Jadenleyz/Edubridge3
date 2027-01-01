import { useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus, Sparkles, Undo2 } from 'lucide-react';
import { Meter } from '../layout/Band';
import { textLink } from '../ui/buttons';
import { Modal } from '../ui/Primitives';
import { BreaksEditor, DayPicker } from './SchoolDayEditor';
import { useToast } from '../ui/Toast';
import { requireSupabase } from '../../lib/supabase';
import { fetchTimetableAiPlan, fetchTimetableAiSuggestions, type TimetableAiPlan } from '../../lib/aiClient';
import { analysePlan, describePlanForAi, type PlannerFix, type PlanFinding } from '../../lib/timetablePlanner';
import {
  buildPeriods,
  loadSchoolSchedule,
  saveSchedule,
  saveSchoolSchedule,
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
  { id: 'day', label: 'The school day' },
  { id: 'subjects', label: 'Subjects and teachers' },
  { id: 'plan', label: 'Check the plan' },
  { id: 'review', label: 'Look and share' },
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
      notify('info', 'Add subjects first', 'Each class needs at least one lesson a week.');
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
      notify('info', 'This class has no subjects yet');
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
    notify('success', 'Made again', classLabel(activeDraft.classId));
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
        `${teacherName(sourceLesson.teacher_id)} already teaches another class at that time on ${DAY_SHORT[toDay]}.`
      );
    }
    if (
      targetLesson?.teacher_id &&
      hasTeacherClashAt(targetLesson.teacher_id, from.day, from.period, periods, activeBusy)
    ) {
      warnings.push(
        `${teacherName(targetLesson.teacher_id)} already teaches another class at that time on ${DAY_SHORT[from.day]}.`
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
      notify('error', 'AI cannot help right now', err instanceof Error ? err.message : undefined);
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
      parts.push(`give to ${teacherName(a.teacher_id)}`);
    }
    if (typeof a.morning === 'boolean') parts.push(a.morning ? 'in the morning' : 'any time of day');
    if (typeof a.double === 'boolean') parts.push(a.double ? 'two lessons together' : 'one lesson at a time');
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
          'AI found nothing to change',
          result.notes[0] || result.summary || 'Try another teacher, or allow more lessons a day.'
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
          `${bundle.appliedCount} thing${bundle.appliedCount === 1 ? '' : 's'} changed, and made again`,
          nextUnplaced < prevUnplaced
            ? `${nextUnplaced} did not fit, it was ${prevUnplaced}.`
            : nextUnplaced === 0
            ? 'Every lesson fits.'
            : `${nextUnplaced} lesson${nextUnplaced === 1 ? ' does' : 's do'} not fit yet.`
        );
      } else {
        notify(
          'success',
          `${bundle.appliedCount} thing${bundle.appliedCount === 1 ? '' : 's'} changed`,
          result.summary || 'Look at the list below.'
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Please try again later.';
      setAiPlanError(msg);
      notify('error', 'AI cannot help right now', msg);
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
    notify('info', 'Changed back');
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
            'A teacher is in two places',
            `${teacherName(clash.teacher_id)} has another class at the same time on ${DAY_SHORT[clash.day]} as ${classLabel(d.classId)}. Move or remove that lesson first.`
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
        status === 'published' ? 'Timetables shared' : 'Saved, not shared yet',
        `${totalLessons} lessons for ${nonEmptyDrafts.length} class${nonEmptyDrafts.length === 1 ? '' : 'es'}.`
      );
      p.onPublished();
      p.onClose();
    } catch (err) {
      notify('error', status === 'published' ? 'Could not share the timetables' : 'Could not save', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingMode(null);
    }
  };

  const totalUnplaced = drafts
    ? drafts.reduce((sum, d) => sum + Object.values(d.unplaced).reduce((a, b) => a + b, 0), 0)
    : 0;

  // Each step starts from its top, not from where the last one was left.
  const topRef = useRef<HTMLDivElement>(null);
  useEffect(() => topRef.current?.scrollIntoView({ block: 'start' }), [step]);

  const stepIndex = STEPS.findIndex((s) => s.id === step);
  const countLessons = (n: number) => `${n} lesson${n === 1 ? '' : 's'}`;
  const hasLessons = Boolean(drafts?.some((d) => d.lessons.length > 0));
  const classPicker = (value: string, onChange: (id: string) => void, options: Array<{ id: string; label: string }>) => (
    <label className="label block">
      Class
      <select value={value} onChange={(e) => onChange(e.target.value)} className="field mt-1.5 w-full">
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
  const undoButton = (rebuildDrafts: boolean) =>
    lastAiFixUndo && (
      <button type="button" disabled={aiFixing} onClick={() => handleUndoAiFixes({ rebuildDrafts })} className="btn-plain">
        <Undo2 className="h-5 w-5" />
        Undo
      </button>
    );
  const fixButton = (rebuildDrafts: boolean) => (
    <button
      type="button"
      disabled={aiFixing || totalAcrossTargets === 0}
      onClick={() => void handleAiOneTapFix({ rebuildDrafts })}
      className="btn-plain"
    >
      <Sparkles className="h-5 w-5" />
      {aiFixing ? 'Fixing, please wait' : 'Fix with AI'}
    </button>
  );

  return (
    <Modal
      open={p.open}
      onClose={p.onClose}
      title={STEPS[stepIndex].label}
      subtitle={`Step ${stepIndex + 1} of ${STEPS.length}, ${
        scope === 'single' ? p.className : `${targetClasses.length} class${targetClasses.length === 1 ? '' : 'es'}`
      }`}
      size="xl"
    >
      <div ref={topRef} className="mb-6 scroll-mt-6">
        <Meter value={stepIndex + 1} max={STEPS.length} label="Steps done" />
      </div>

      {step === 'day' && (
        <div className="space-y-7">
          {allClasses.length > 0 && (
            <fieldset>
              <legend className="text-lg font-bold">Make timetables for</legend>
              <div className="mt-2 divide-y divide-slate-200">
                {(
                  [
                    ['all', `All ${allClasses.length} classes`, allClasses[0]?.id, true],
                    ['missing', `The ${missingClasses.length} with no timetable yet`, missingClasses[0]?.id, missingClasses.length > 0],
                    ['single', `Only ${p.className}`, p.classId, true],
                  ] as Array<[Scope, string, string | undefined, boolean]>
                )
                  .filter(([, , , show]) => show)
                  .map(([id, label, firstId]) => (
                    <label key={id} className="flex min-h-[52px] cursor-pointer items-center gap-3">
                      <input
                        type="radio"
                        name="tt-scope"
                        checked={scope === id}
                        onChange={() => {
                          setScope(id);
                          if (firstId) setActivePlanClassId(firstId);
                        }}
                        className="h-5 w-5 accent-brand"
                      />
                      <span className="font-semibold">{label}</span>
                    </label>
                  ))}
              </div>
            </fieldset>
          )}

          <section>
            <h3 className="mb-3 text-lg font-bold">School days</h3>
            <DayPicker label="School days" days={activeDays} onChange={(days) => change({ days })} />
          </section>

          <section>
            <h3 className="mb-3 text-lg font-bold">Lessons</h3>
            <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-3">
              <label className="label">
                First lesson
                <input
                  type="time"
                  className="field mt-1.5 w-full"
                  value={schedule.start}
                  onChange={(e) => e.target.value && change({ start: e.target.value })}
                />
              </label>
              <label className="label">
                Minutes each
                <input
                  type="number"
                  inputMode="numeric"
                  className="field mt-1.5 w-full"
                  value={schedule.length}
                  onChange={(e) => change({ length: num(e.target.value, 15, 120) })}
                />
              </label>
              <label className="label">
                Lessons a day
                <input
                  type="number"
                  inputMode="numeric"
                  className="field mt-1.5 w-full"
                  value={schedule.count}
                  onChange={(e) =>
                    change({ count: num(e.target.value, 1, 12), fridayCount: Math.min(schedule.fridayCount, num(e.target.value, 1, 12)) })
                  }
                />
              </label>
              <label className="label">
                On Friday
                <input
                  type="number"
                  inputMode="numeric"
                  className="field mt-1.5 w-full"
                  value={schedule.fridayCount}
                  onChange={(e) => change({ fridayCount: num(e.target.value, 1, schedule.count) })}
                />
              </label>
              <label className="label col-span-2 sm:col-span-1">
                Most a teacher can teach in a day
                <input
                  type="number"
                  inputMode="numeric"
                  className="field mt-1.5 w-full"
                  value={teacherMax}
                  onChange={(e) => setTeacherMax(Math.max(0, Number(e.target.value) || 0))}
                />
              </label>
            </div>
            <p className="mt-3 text-sm text-slate-600">
              That is {countLessons(capacity)} a week. The last one ends at {periods[periods.length - 1]?.end}.
            </p>
          </section>

          <section>
            <h3 className="text-lg font-bold">Assembly and breaks</h3>
            <p className="mb-3 text-sm text-slate-600">Times with no lesson.</p>
            <BreaksEditor slots={schedule.fixedSlots} schoolDays={activeDays} onChange={(fixedSlots) => change({ fixedSlots })} />
          </section>

          <button type="button" className="btn-main w-full" onClick={() => setStep('subjects')}>
            Next
          </button>
        </div>
      )}

      {step === 'subjects' && (
        <div className="space-y-5">
          {targetClasses.length > 1 &&
            classPicker(
              currentPlanClassId,
              setActivePlanClassId,
              targetClasses.map((c) => ({
                id: c.id,
                label: `${classLabel(c.id)}, ${classTotal(c.id)} of ${capacity}${classTotal(c.id) > capacity ? ', too many' : ''}`,
              }))
            )}
          <div>
            <p className="mb-2">
              <strong className="text-lg">{activeTotal}</strong> of {capacity} lessons used
              {activeTotal > capacity && <strong className="text-red-700">. Take away {activeTotal - capacity}.</strong>}
            </p>
            <Meter value={activeTotal} max={capacity} label="Lessons used" />
          </div>
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={() => applySuggestedForClasses([currentPlanClassId])} className="btn-plain">
              <Sparkles className="h-5 w-5" />
              Fill in for me
            </button>
            {targetClasses.length > 1 && (
              <button type="button" onClick={() => applySuggestedForClasses(targetClasses.map((c) => c.id))} className="btn-plain">
                Fill in every class
              </button>
            )}
          </div>

          <ul className="divide-y divide-slate-200 border-y border-slate-200">
            {visibleSubjects.map((s) => {
              const row = rows[s.id] || { perWeek: 0, teacher_id: '', heavy: isHeavySubjectName(s.name) };
              const defaultTeacher = p.links.find((l) => l.class_id === currentPlanClassId && l.subject_id === s.id)?.teacher_id;
              const selectedTeacher = row.teacher_id || defaultTeacher || '';
              const setThis = (patch: Partial<Row>) => setRow(currentPlanClassId, s.id, { teacher_id: selectedTeacher, ...patch });
              return (
                <li key={s.id} className="space-y-2 py-4">
                  <div className="flex items-center justify-between gap-3">
                    <p className="min-w-0 font-bold">{s.name}</p>
                    <div className="flex shrink-0 items-center rounded-xl border border-slate-400 bg-white">
                      <button
                        type="button"
                        aria-label={`Fewer ${s.name} lessons`}
                        onClick={() => setThis({ perWeek: Math.max(0, row.perWeek - 1) })}
                        className="flex h-11 w-11 items-center justify-center rounded-l-xl hover:bg-slate-50"
                      >
                        <Minus className="h-5 w-5" />
                      </button>
                      <span className="w-8 text-center text-lg font-bold tabular-nums">{row.perWeek}</span>
                      <button
                        type="button"
                        aria-label={`More ${s.name} lessons`}
                        onClick={() => setThis({ perWeek: Math.min(10, row.perWeek + 1) })}
                        className="flex h-11 w-11 items-center justify-center rounded-r-xl hover:bg-slate-50"
                      >
                        <Plus className="h-5 w-5" />
                      </button>
                    </div>
                  </div>
                  <select
                    aria-label={`${s.name} teacher`}
                    value={selectedTeacher}
                    onChange={(e) => {
                      manualTeacherKeysRef.current.add(`${currentPlanClassId}|${s.id}`);
                      setRow(currentPlanClassId, s.id, { teacher_id: e.target.value });
                    }}
                    className="field w-full"
                  >
                    <option value="">No teacher</option>
                    {teachersFor(p.teachers, p.links, currentPlanClassId, s.id).map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.first_name} {t.last_name}
                      </option>
                    ))}
                  </select>
                  <div className="flex flex-wrap gap-x-5">
                    {(
                      [
                        ['Two lessons together', !!row.double, 'double'],
                        ['In the morning', !!row.morning, 'morning'],
                        ['Not last in the day', row.heavy ?? isHeavySubjectName(s.name), 'heavy'],
                      ] as Array<[string, boolean, 'double' | 'morning' | 'heavy']>
                    ).map(([label, on, key]) => (
                      <label key={key} className="flex min-h-[44px] items-center gap-2 text-sm">
                        <input type="checkbox" checked={on} onChange={(e) => setThis({ [key]: e.target.checked })} className="h-5 w-5 accent-brand" />
                        {label}
                      </label>
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>

          <div>
            <label className="flex min-h-[44px] items-center gap-2.5">
              <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} className="h-5 w-5 accent-brand" />
              Show subjects this class does not take
            </label>
            {scope === 'single' && (
              <label className="flex min-h-[44px] items-center gap-2.5">
                <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} className="h-5 w-5 accent-brand" />
                Keep the lessons already there and fill only the gaps
              </label>
            )}
          </div>

          {anyOverCapacity && <p className="font-semibold text-red-700">A class has more lessons than the week can hold. Take some away first.</p>}
          <div className="flex gap-3">
            <button type="button" className="btn-plain" onClick={() => setStep('day')}>
              Back
            </button>
            <button
              type="button"
              className="btn-main flex-1"
              disabled={totalAcrossTargets === 0 || anyOverCapacity}
              onClick={() => setStep('plan')}
            >
              Next
            </button>
          </div>
        </div>
      )}

      {step === 'plan' && (
        <div className="space-y-7">
          <div
            className={`rounded-xl p-4 ${
              blockerCount > 0 ? 'bg-red-50 text-red-900' : warningCount > 0 ? 'bg-amber-50 text-amber-950' : 'bg-emerald-50 text-emerald-950'
            }`}
          >
            <p className="text-lg font-bold">
              {blockerCount > 0
                ? `${blockerCount} problem${blockerCount === 1 ? '' : 's'} to fix first`
                : warningCount > 0
                ? `${warningCount} thing${warningCount === 1 ? '' : 's'} to look at`
                : 'No problems found'}
            </p>
            <p>
              {blockerCount > 0
                ? 'If you carry on, some lessons will not fit.'
                : warningCount > 0
                ? 'You can fix them here, or carry on.'
                : `${countLessons(totalAcrossTargets)} ready to place.`}
            </p>
            {(blockerCount > 0 || warningCount > 0 || lastAiFixUndo) && (
              <div className="mt-3 flex flex-wrap gap-3">
                {(blockerCount > 0 || warningCount > 0) && fixButton(false)}
                {undoButton(false)}
              </div>
            )}
          </div>

          {aiPlanError && <p className="text-amber-800">AI cannot help right now. You can still use the buttons below.</p>}

          {aiPlan && (aiPlan.summary || aiPlan.notes.length > 0 || validAdjustments.length > 0) && (
            <section>
              <h3 className="text-lg font-bold">What AI changed</h3>
              {aiPlan.summary && <p className="mt-1 text-slate-600">{aiPlan.summary}</p>}
              <ul className="mt-2 divide-y divide-slate-200">
                {validAdjustments.map((a) => {
                  const key = adjustmentKey(a);
                  return (
                    <li key={key} className="flex items-center justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <p className="font-bold">
                          {subjectName(a.subject_id)}, {classLabel(a.class_id)}
                        </p>
                        <p className="text-sm text-slate-600">{describeAdjustment(a)}</p>
                        {a.reason && <p className="text-sm text-slate-600">{a.reason}</p>}
                      </div>
                      {appliedKeys.includes(key) ? (
                        <span className="shrink-0 text-sm font-bold text-emerald-700">Done</span>
                      ) : (
                        <button type="button" className="btn-plain shrink-0" onClick={() => applyFixes([adjustmentToFix(a)], key)}>
                          Use this
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
              {aiPlan.notes.map((n, i) => (
                <p key={i} className="mt-2 text-sm text-slate-600">
                  {n}
                </p>
              ))}
            </section>
          )}

          {plannerResult.findings.length > 0 && (
            <section>
              <h3 className="text-lg font-bold">To look at</h3>
              <ul className="divide-y divide-slate-200">
                {plannerResult.findings.map((f: PlanFinding) => {
                  const hasDetails = Boolean(f.details && f.details.length > 0);
                  const isExpanded = Boolean(expandedFindings[f.id]);
                  const canRaiseMax = typeof f.suggestedTeacherMax === 'number' && f.suggestedTeacherMax > teacherMax;
                  return (
                    <li key={f.id} className="py-4">
                      {f.severity !== 'tip' && (
                        <p className={`text-sm font-bold ${f.severity === 'blocker' ? 'text-red-700' : 'text-amber-700'}`}>
                          {f.severity === 'blocker' ? 'Fix this' : 'Check this'}
                        </p>
                      )}
                      <p>{f.message}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-3">
                        {canRaiseMax && (
                          <button
                            type="button"
                            className="btn-plain"
                            onClick={() => {
                              setLastAiFixUndo({ plansByClass, teacherMax, appliedKeys });
                              setTeacherMax(f.suggestedTeacherMax!);
                            }}
                          >
                            Allow {f.suggestedTeacherMax} a day
                          </button>
                        )}
                        {f.fixes && f.fixes.length > 0 && (
                          <button type="button" className="btn-plain" onClick={() => applyFixes(f.fixes || [], `f:${f.id}`)}>
                            {f.fixLabel || 'Fix'}
                          </button>
                        )}
                        {hasDetails && (
                          <button
                            type="button"
                            className={textLink}
                            aria-expanded={isExpanded}
                            onClick={() => setExpandedFindings((prev) => ({ ...prev, [f.id]: !prev[f.id] }))}
                          >
                            {isExpanded ? 'Hide' : `See ${f.details!.length === 1 ? 'which one' : `all ${f.details!.length}`}`}
                          </button>
                        )}
                      </div>
                      {hasDetails && isExpanded && f.unassignedItems && f.unassignedItems.length > 0 ? (
                        <ul className="mt-3 space-y-3">
                          {f.unassignedItems.map((item) => (
                            <li key={`${item.classId}-${item.subjectId}`} className="grid gap-1.5 sm:grid-cols-2 sm:items-center">
                              <span className="font-semibold">{item.label}</span>
                              <select
                                aria-label={`Teacher for ${item.label}`}
                                value=""
                                onChange={(e) => {
                                  if (!e.target.value) return;
                                  manualTeacherKeysRef.current.add(`${item.classId}|${item.subjectId}`);
                                  setRow(item.classId, item.subjectId, { teacher_id: e.target.value });
                                }}
                                className="field w-full"
                              >
                                <option value="">Choose a teacher</option>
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
                        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-600">
                          {f.details!.map((item, idx) => (
                            <li key={`${f.id}-${idx}`}>{item}</li>
                          ))}
                        </ul>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {plannerResult.teacherLoads.length > 0 && (
            <section>
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-lg font-bold">How busy teachers will be</h3>
                {plannerResult.teacherLoads.length > 6 && (
                  <button type="button" className={`${textLink} shrink-0`} onClick={() => setShowAllTeachers((v) => !v)}>
                    {showAllTeachers ? 'Show fewer' : 'See all'}
                  </button>
                )}
              </div>
              <ul className="mt-2 space-y-4">
                {(showAllTeachers ? plannerResult.teacherLoads : plannerResult.teacherLoads.slice(0, 6)).map((t) => (
                  <li key={t.teacherId}>
                    <div className="mb-1.5 flex items-baseline justify-between gap-3">
                      <span className="min-w-0 truncate font-semibold">{t.name}</span>
                      <span className={`shrink-0 text-sm tabular-nums ${t.load > t.limit ? 'font-bold text-red-700' : 'text-slate-600'}`}>
                        {t.load} of {t.limit} a week{t.load > t.limit ? ', too many' : ''}
                      </span>
                    </div>
                    <Meter value={t.load} max={t.limit} label={`${t.name}, lessons a week`} tone="brand" />
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="flex gap-3">
            <button type="button" className="btn-plain" onClick={() => setStep('subjects')}>
              Back
            </button>
            <button
              type="button"
              className="btn-main flex-1"
              disabled={totalAcrossTargets === 0 || anyOverCapacity || aiFixing}
              onClick={generate}
            >
              {targetClasses.length > 1 ? 'Make the timetables' : 'Make the timetable'}
            </button>
          </div>
        </div>
      )}

      {step === 'review' && activeDraft && (
        <div className="space-y-5">
          {drafts && drafts.length > 1 ? (
            classPicker(
              activeDraft.classId,
              (id) => {
                setActiveDraftClassId(id);
                setSelectedCell(null);
                setClashWarning(null);
              },
              drafts.map((d) => {
                const missing = Object.values(d.unplaced).reduce((a, b) => a + b, 0);
                return { id: d.classId, label: `${classLabel(d.classId)}${missing > 0 ? `, ${missing} did not fit` : ''}` };
              })
            )
          ) : (
            <p className="text-lg font-bold">{classLabel(activeDraft.classId)}</p>
          )}

          {activeDraft.unplacedDetails.length > 0 && (
            <div className="rounded-xl bg-amber-50 p-4 text-amber-950">
              <p className="font-bold">Some lessons did not fit</p>
              <ul className="mt-1 space-y-2">
                {activeDraft.unplacedDetails.map((d) => (
                  <li key={d.subject_id}>
                    <strong>
                      {subjectName(d.subject_id)}, {d.missing} of {d.requested}
                      {d.teacher_id ? ` (${teacherName(d.teacher_id)})` : ''}.
                    </strong>{' '}
                    {d.suggestion}
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex flex-wrap gap-3">
                {fixButton(true)}
                {undoButton(true)}
              </div>
            </div>
          )}

          {clashWarning && (
            <p role="alert" className="rounded-xl bg-amber-50 p-4 font-semibold text-amber-950">
              {clashWarning}
            </p>
          )}

          {selectedLesson ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-100 p-4">
              <p>
                Tap where <strong>{subjectName(selectedLesson.subject_id)}</strong> should go.
              </p>
              <div className="flex gap-3">
                <button type="button" onClick={handleRemoveSelected} className="btn-plain btn-red">
                  Remove
                </button>
                <button type="button" onClick={() => setSelectedCell(null)} className="btn-plain">
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <p className="text-slate-600">To move a lesson, tap it, then tap its new place.</p>
          )}

          <div className="-mx-1 overflow-x-auto px-1">
            <table className="w-full min-w-[620px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b-2 border-brand">
                  <th className="w-14 py-2 pr-2 font-bold">Time</th>
                  {activeDays.map((d) => (
                    <th key={d} className="px-1 py-2 font-bold">
                      {DAY_SHORT[d]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {periods.map((per) => (
                  <tr key={per.index}>
                    <td className="py-2 pr-2 align-top font-bold tabular-nums">{per.start}</td>
                    {activeDays.map((dayNum) => {
                      const isOverFriday = dayNum === 5 && per.index > schedule.fridayCount;
                      const lesson = activeDraft.lessons.find((x) => x.day === dayNum && x.period === per.index);
                      const isSelected = selectedCell?.day === dayNum && selectedCell?.period === per.index;
                      const isDragOver = dragOverCell?.day === dayNum && dragOverCell?.period === per.index;
                      const cellHasClash = lesson ? hasTeacherClashAt(lesson.teacher_id, dayNum, per.index, periods, activeBusy) : false;
                      const targetBusyForSelected = Boolean(
                        selectedLesson &&
                          !isSelected &&
                          selectedLesson.teacher_id &&
                          hasTeacherClashAt(selectedLesson.teacher_id, dayNum, per.index, periods, activeBusy)
                      );

                      if (isOverFriday && !lesson) return <td key={dayNum} className="p-1" />;

                      return (
                        <td
                          key={dayNum}
                          className="p-1 align-top"
                          onDragOver={(e) => {
                            if (!draggingCell) return;
                            e.preventDefault();
                            if (!isDragOver) setDragOverCell({ day: dayNum, period: per.index });
                          }}
                          onDragLeave={() => {
                            if (isDragOver) setDragOverCell(null);
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            if (draggingCell) performMoveOrSwap(draggingCell, dayNum, per.index);
                            setDraggingCell(null);
                            setDragOverCell(null);
                          }}
                        >
                          <button
                            type="button"
                            draggable={Boolean(lesson)}
                            aria-pressed={isSelected}
                            aria-label={`${DAY_SHORT[dayNum]} ${per.start}, ${lesson ? subjectName(lesson.subject_id) : 'free'}`}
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
                            className={`min-h-[52px] w-full rounded-xl border-2 px-2 py-1.5 text-left ${
                              isSelected
                                ? 'border-brand bg-brand text-white'
                                : isDragOver
                                ? 'border-brand bg-white'
                                : cellHasClash || targetBusyForSelected
                                ? 'border-transparent bg-amber-50'
                                : lesson
                                ? 'cursor-grab border-transparent bg-slate-100 hover:bg-slate-200 active:cursor-grabbing'
                                : selectedLesson
                                ? 'border-dashed border-slate-400 bg-white hover:border-brand'
                                : 'border-transparent bg-white'
                            }`}
                          >
                            {lesson ? (
                              <>
                                <span className="block font-bold leading-tight">{subjectName(lesson.subject_id)}</span>
                                {lesson.teacher_id && <span className="block leading-tight">{teacherName(lesson.teacher_id)}</span>}
                                {cellHasClash && <span className="block font-bold text-amber-700">Teacher busy</span>}
                              </>
                            ) : targetBusyForSelected ? (
                              <span className="font-bold text-amber-700">Teacher busy</span>
                            ) : selectedLesson ? (
                              <span className="text-slate-600">Here</span>
                            ) : null}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap gap-x-5">
            <button type="button" onClick={regenerateActiveClass} className={textLink}>
              Make {classLabel(activeDraft.classId)} again
            </button>
            {targetClasses.length > 1 && (
              <button type="button" onClick={generate} className={textLink}>
                Make them all again
              </button>
            )}
            <button type="button" onClick={() => void handleAskAiTips()} disabled={aiLoading} className={textLink}>
              {aiLoading ? 'Asking AI' : 'Ask AI for advice'}
            </button>
          </div>
          {aiTips && aiTips.length > 0 && (
            <ul className="list-disc space-y-1.5 rounded-xl bg-slate-100 p-4 pl-8">
              {aiTips.map((tip, i) => (
                <li key={i}>{tip}</li>
              ))}
            </ul>
          )}

          <div className="space-y-3 border-t border-slate-200 pt-5">
            <button
              type="button"
              className="btn-main w-full"
              disabled={savingMode !== null || !hasLessons}
              onClick={() => void saveDrafts('published')}
            >
              {savingMode === 'published' ? 'Sharing' : 'Share with teachers and parents'}
            </button>
            <div className="flex gap-3">
              <button type="button" className="btn-plain" onClick={() => setStep('plan')}>
                Back
              </button>
              <button
                type="button"
                className="btn-plain flex-1"
                disabled={savingMode !== null || !hasLessons}
                onClick={() => void saveDrafts('draft')}
              >
                {savingMode === 'draft' ? 'Saving' : 'Save, share later'}
              </button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
