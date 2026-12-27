/**
 * Pre-generation timetable planning. Runs instantly in the browser and finds problems
 * that would otherwise only show up as unplaced lessons after the draft is built.
 */

export interface PlannerRow {
  perWeek: number;
  teacher_id: string;
  double?: boolean;
  morning?: boolean;
  heavy?: boolean;
}

export interface PlannerFix {
  classId: string;
  subjectId: string;
  patch: Partial<PlannerRow>;
}

export type FindingSeverity = 'blocker' | 'warning' | 'tip';

export interface PlanFinding {
  id: string;
  severity: FindingSeverity;
  message: string;
  /** Compact per-item breakdown shown behind a collapsible toggle. */
  details?: string[];
  /** Structured rows for inline live editing (e.g. assigning missing teachers). */
  unassignedItems?: Array<{ classId: string; subjectId: string; label: string }>;
  /** One-tap changes that resolve this finding. */
  fixes?: PlannerFix[];
  fixLabel?: string;
  /** Suggested daily teacher lesson limit when teachers exceed the current cap. */
  suggestedTeacherMax?: number;
}

export interface TeacherLoad {
  teacherId: string;
  name: string;
  load: number;
  limit: number;
}

export interface PlannerInput {
  classes: Array<{ id: string; label: string }>;
  plansByClass: Record<string, Record<string, PlannerRow>>;
  subjectName: (id: string) => string;
  teacherName: (id: string) => string;
  /** Optional list of active teachers so the AI can propose safe teacher_id reassignments. */
  teachers?: Array<{ id: string; name: string }>;
  activeDays: number;
  /** Lesson periods in one class's school week. */
  weekCapacity: number;
  teacherMax: number;
}

export interface PlannerResult {
  findings: PlanFinding[];
  teacherLoads: TeacherLoad[];
}

export function analysePlan(input: PlannerInput): PlannerResult {
  const { classes, plansByClass, subjectName, teacherName, activeDays, weekCapacity, teacherMax } = input;
  const findings: PlanFinding[] = [];

  // A teacher can only be in one room per period and has a daily lesson limit.
  const teacherLimit = Math.min(weekCapacity, teacherMax > 0 ? teacherMax * activeDays : weekCapacity);
  const loadByTeacher = new Map<string, number>();
  const unassigned: string[] = [];
  const unassignedItems: Array<{ classId: string; subjectId: string; label: string }> = [];
  const heavyNotMorning: PlannerFix[] = [];
  const heavyDetails: string[] = [];
  const overClasses: string[] = [];
  const gapClasses: string[] = [];
  const doubleSingleFixes: PlannerFix[] = [];
  const doubleSingleDetails: string[] = [];
  const repeatFixes: PlannerFix[] = [];
  const repeatDetails: string[] = [];

  for (const c of classes) {
    const rows = Object.entries(plansByClass[c.id] || {}).filter(([, r]) => r.perWeek > 0);
    const total = rows.reduce((n, [, r]) => n + r.perWeek, 0);

    if (total > weekCapacity) {
      overClasses.push(`${c.label}: ${total}/${weekCapacity} periods (+${total - weekCapacity})`);
    } else if (rows.length > 0 && weekCapacity - total >= Math.max(3, Math.round(weekCapacity * 0.15))) {
      const empty = weekCapacity - total;
      gapClasses.push(`${c.label}: ${empty} empty period${empty === 1 ? '' : 's'}`);
    }

    for (const [subjectId, r] of rows) {
      const tid = (r.teacher_id || '').trim();
      const resolvedTeacherName = tid ? (teacherName(tid) || '').trim() : '';
      const hasKnownTeacher = Boolean(tid && resolvedTeacherName && !/^no teacher$/i.test(resolvedTeacherName));
      if (hasKnownTeacher) {
        loadByTeacher.set(tid, (loadByTeacher.get(tid) || 0) + r.perWeek);
      } else {
        const label = `${subjectName(subjectId)} · ${c.label}`;
        unassigned.push(label);
        unassignedItems.push({ classId: c.id, subjectId, label });
      }

      if (r.double && r.perWeek < 2) {
        doubleSingleFixes.push({ classId: c.id, subjectId, patch: { double: false } });
        doubleSingleDetails.push(`${subjectName(subjectId)} · ${c.label} (${r.perWeek}/wk)`);
      }
      if (r.perWeek > activeDays && !r.double) {
        repeatFixes.push({ classId: c.id, subjectId, patch: { double: true } });
        repeatDetails.push(`${subjectName(subjectId)} · ${c.label} (${r.perWeek}/wk)`);
      }
      if (r.heavy && !r.morning && r.perWeek >= 3) {
        heavyNotMorning.push({ classId: c.id, subjectId, patch: { morning: true } });
        heavyDetails.push(`${subjectName(subjectId)} · ${c.label}`);
      }
    }
  }

  if (overClasses.length > 0) {
    findings.push({
      id: 'classes-over',
      severity: 'blocker',
      message:
        overClasses.length === 1
          ? `1 class has more lessons than weekly periods (${overClasses[0]}).`
          : `${overClasses.length} classes have more lessons than weekly periods (${weekCapacity}).`,
      details: overClasses.length > 1 ? overClasses : undefined,
    });
  }

  const teacherLoads: TeacherLoad[] = Array.from(loadByTeacher.entries())
    .map(([teacherId, load]) => ({ teacherId, name: (teacherName(teacherId) || '').trim(), load, limit: teacherLimit }))
    .filter((t) => Boolean(t.name) && !/^no teacher$/i.test(t.name))
    .sort((a, b) => b.load / b.limit - a.load / a.limit);

  const overloadedTeachers = teacherLoads.filter((t) => t.load > t.limit);
  const tightTeachers = teacherLoads.filter((t) => t.load <= t.limit && t.load >= t.limit * 0.85);

  if (overloadedTeachers.length > 0) {
    const maxLoad = Math.max(...overloadedTeachers.map((t) => t.load));
    const neededPerDay = activeDays > 0 ? Math.ceil(maxLoad / activeDays) : 0;
    const canRaiseDailyMax =
      teacherMax > 0 && neededPerDay > teacherMax && maxLoad <= weekCapacity;

    // Suggest smart greedy load-balancing onto available under-loaded teachers when possible.
    const balanceFixes: PlannerFix[] = [];
    if (input.teachers && input.teachers.length > 1) {
      const projected = new Map<string, number>();
      for (const t of input.teachers) {
        projected.set(t.id, loadByTeacher.get(t.id) || 0);
      }
      for (const over of overloadedTeachers) {
        let currentLoad = projected.get(over.teacherId) || over.load;
        const assignments: Array<{ classId: string; subjectId: string; perWeek: number }> = [];
        for (const c of classes) {
          for (const [subjectId, r] of Object.entries(plansByClass[c.id] || {})) {
            if (r.perWeek > 0 && r.teacher_id === over.teacherId) {
              assignments.push({ classId: c.id, subjectId, perWeek: r.perWeek });
            }
          }
        }
        assignments.sort((a, b) => a.perWeek - b.perWeek);
        for (const item of assignments) {
          if (currentLoad <= teacherLimit) break;
          let bestId: string | null = null;
          let bestLoad = Infinity;
          for (const candidate of input.teachers) {
            if (candidate.id === over.teacherId) continue;
            const cLoad = projected.get(candidate.id) || 0;
            if (cLoad + item.perWeek <= teacherLimit && cLoad < bestLoad) {
              bestLoad = cLoad;
              bestId = candidate.id;
            }
          }
          if (bestId) {
            balanceFixes.push({
              classId: item.classId,
              subjectId: item.subjectId,
              patch: { teacher_id: bestId },
            });
            projected.set(bestId, bestLoad + item.perWeek);
            currentLoad -= item.perWeek;
            projected.set(over.teacherId, currentLoad);
          }
        }
      }
    }

    const capText = teacherMax > 0 ? ` (${teacherMax}/day over ${activeDays} days)` : '';
    findings.push({
      id: 'teachers-over',
      severity: 'blocker',
      message:
        overloadedTeachers.length === 1
          ? `${overloadedTeachers[0].name} has ${overloadedTeachers[0].load} lessons planned, above the ${teacherLimit}-lesson weekly limit${capText}.`
          : `${overloadedTeachers.length} teachers exceed the ${teacherLimit}-lesson weekly limit${capText}. Reassign some lessons or raise the daily limit.`,
      details:
        overloadedTeachers.length > 1
          ? overloadedTeachers.map((t) => `${t.name}: ${t.load}/${t.limit} lessons`)
          : undefined,
      fixes: balanceFixes.length > 0 ? balanceFixes : undefined,
      fixLabel: balanceFixes.length > 0 ? `Auto-balance (${balanceFixes.length})` : undefined,
      suggestedTeacherMax: canRaiseDailyMax ? neededPerDay : undefined,
    });
  }

  if (tightTeachers.length > 0) {
    findings.push({
      id: 'teachers-tight',
      severity: 'warning',
      message:
        tightTeachers.length === 1
          ? `${tightTeachers[0].name} is near the weekly limit (${tightTeachers[0].load}/${tightTeachers[0].limit} lessons). Clashes are possible.`
          : `${tightTeachers.length} teachers are near the weekly limit (${teacherLimit} lessons). Clashes are possible.`,
      details:
        tightTeachers.length > 1
          ? tightTeachers.map((t) => `${t.name}: ${t.load}/${t.limit} lessons`)
          : undefined,
    });
  }

  if (unassigned.length > 0) {
    findings.push({
      id: 'no-teacher',
      severity: 'warning',
      message: `${unassigned.length} subject${unassigned.length === 1 ? ' has' : 's have'} no teacher assigned. Clashes cannot be checked for ${unassigned.length === 1 ? 'it' : 'them'}.`,
      details: unassigned,
      unassignedItems,
    });
  }

  if (doubleSingleFixes.length > 0) {
    findings.push({
      id: 'double-single',
      severity: 'warning',
      message: `${doubleSingleFixes.length} subject${doubleSingleFixes.length === 1 ? ' is' : 's are'} set as a double period with only 1 lesson a week.`,
      details: doubleSingleDetails,
      fixes: doubleSingleFixes,
      fixLabel: doubleSingleFixes.length === 1 ? 'Turn off double' : 'Turn off doubles',
    });
  }

  if (repeatFixes.length > 0) {
    findings.push({
      id: 'repeat-subjects',
      severity: 'tip',
      message: `${repeatFixes.length} subject${repeatFixes.length === 1 ? '' : 's'} exceed ${activeDays} lessons a week and may repeat on the same day.`,
      details: repeatDetails,
      fixes: repeatFixes,
      fixLabel: repeatFixes.length === 1 ? 'Use double period' : 'Use double periods',
    });
  }

  if (gapClasses.length > 0) {
    findings.push({
      id: 'classes-gap',
      severity: 'tip',
      message: `${gapClasses.length} class${gapClasses.length === 1 ? ' leaves' : 'es leave'} several periods empty.`,
      details: gapClasses,
    });
  }

  if (heavyNotMorning.length > 0) {
    findings.push({
      id: 'heavy-morning',
      severity: 'tip',
      message: `${heavyNotMorning.length} demanding subject${heavyNotMorning.length === 1 ? '' : 's'} (like Maths and English) can be placed in the morning.`,
      details: heavyDetails,
      fixes: heavyNotMorning,
      fixLabel: 'Prefer mornings',
    });
  }

  const order: Record<FindingSeverity, number> = { blocker: 0, warning: 1, tip: 2 };
  findings.sort((a, b) => order[a.severity] - order[b.severity]);
  return { findings, teacherLoads };
}

/** Compact text of the plan for the AI planner. Ids are included so changes can be applied safely. */
export function describePlanForAi(input: PlannerInput, result: PlannerResult): string {
  const lines: string[] = [
    `School days: ${input.activeDays}. Lesson periods per class per week: ${input.weekCapacity}. Max lessons per teacher per day: ${input.teacherMax}.`,
  ];
  for (const c of input.classes) {
    const rows = Object.entries(input.plansByClass[c.id] || {}).filter(([, r]) => r.perWeek > 0);
    if (rows.length === 0) continue;
    lines.push(`Class ${c.label} [class_id=${c.id}]:`);
    for (const [subjectId, r] of rows) {
      const flags = [r.double ? 'double' : '', r.morning ? 'morning' : '', r.heavy ? 'heavy' : ''].filter(Boolean).join(',');
      lines.push(
        `- ${input.subjectName(subjectId)} [subject_id=${subjectId}] x${r.perWeek}/week, teacher: ${r.teacher_id ? input.teacherName(r.teacher_id) : 'none'}${flags ? `, flags: ${flags}` : ''}`
      );
    }
  }
  if (result.teacherLoads.length > 0) {
    lines.push('Teacher weekly loads:');
    for (const t of result.teacherLoads.slice(0, 30)) lines.push(`- ${t.name} [teacher_id=${t.teacherId}]: ${t.load}/${t.limit}`);
  }
  if (input.teachers && input.teachers.length > 0) {
    const loadMap = new Map(result.teacherLoads.map((t) => [t.teacherId, t.load]));
    lines.push('Available teachers (use only these teacher_id values):');
    for (const t of input.teachers.slice(0, 40)) {
      lines.push(`- ${t.name} [teacher_id=${t.id}]: ${loadMap.get(t.id) || 0} lessons`);
    }
  }
  if (result.findings.length > 0) {
    lines.push('Issues already found:');
    for (const f of result.findings.slice(0, 12)) {
      const preview = f.details?.length
        ? ` (${f.details.slice(0, 6).join('; ')}${f.details.length > 6 ? `, +${f.details.length - 6} more` : ''})`
        : '';
      lines.push(`- ${f.message}${preview}`);
    }
  }
  return lines.join('\n');
}
