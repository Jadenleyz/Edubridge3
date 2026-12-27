interface Link { class_id: string; subject_id: string | null; teacher_id: string }

/** Subjects actually assigned to a class. Falls back to all when none are set up. */
export function subjectsForClass<T extends { id: string }>(all: T[], links: Link[], classId: string): T[] {
  const ids = new Set(links.filter((l) => l.class_id === classId && l.subject_id).map((l) => l.subject_id));
  return ids.size ? all.filter((s) => ids.has(s.id)) : all;
}

/** Teachers assigned to teach this subject in this class, or everyone when none are. */
export function teachersFor<T extends { id: string }>(all: T[], links: Link[], classId: string, subjectId: string): T[] {
  const ids = new Set(
    links
      .filter((l) => l.class_id === classId && l.subject_id === subjectId && l.teacher_id)
      .map((l) => l.teacher_id)
  );
  if (!ids.size) return all;
  const matched = all.filter((t) => ids.has(t.id));
  return matched.length ? matched : all;
}

/** Exams for the current term, or all exams if the term has none yet. */
export function examsForTerm<T extends { term_id?: string | null }>(exams: T[], termId?: string | null): T[] {
  const inTerm = exams.filter((e) => e.term_id === termId);
  return inTerm.length ? inTerm : exams;
}

export const overlaps = (aStart: string, aEnd: string, bStart: string, bEnd: string) =>
  aStart.slice(0, 5) < bEnd.slice(0, 5) && bStart.slice(0, 5) < aEnd.slice(0, 5);
