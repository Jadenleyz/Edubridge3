export interface ScoreDraftCell {
  ca1: number | null;
  ca2: number | null;
  exam: number | null;
  locked?: boolean;
}

export function parseScoreInput(raw: string, max: number): number | null {
  if (raw.trim() === '') return null;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return null;
  return Math.min(max, Math.max(0, parsed));
}

export function formatScoreInput(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '';
  return String(value);
}

export function hasAnyScore(cell?: ScoreDraftCell | null): boolean {
  if (!cell) return false;
  return cell.ca1 !== null || cell.ca2 !== null || cell.exam !== null;
}

export function isScoreComplete(cell?: ScoreDraftCell | null): boolean {
  return Boolean(cell) && cell!.ca1 !== null && cell!.ca2 !== null && cell!.exam !== null;
}

export function isTooHigh(raw: string, max: number): boolean {
  return Number(raw) > max;
}

/**
 * A saved row as it shows in the boxes. The database stores an empty box as 0, so until the scores
 * are handed in a lone 0 shows as empty again. A row that is all zeros is a real zero.
 */
export function cellFromSaved(row: {
  ca1_score?: number | string | null;
  ca2_score?: number | string | null;
  exam_score?: number | string | null;
  is_submitted?: boolean | null;
}): ScoreDraftCell {
  const locked = Boolean(row.is_submitted);
  const nums = [row.ca1_score, row.ca2_score, row.exam_score].map((v) => Number(v ?? 0));
  const keepZeros = locked || nums.every((n) => n === 0);
  const [ca1, ca2, exam] = nums.map((n) => (n === 0 && !keepZeros ? null : n));
  return { ca1, ca2, exam, locked };
}

export function cellTotal(cell?: ScoreDraftCell | null): number | null {
  if (!hasAnyScore(cell)) return null;
  return (cell?.ca1 ?? 0) + (cell?.ca2 ?? 0) + (cell?.exam ?? 0);
}

export interface ScoreSheetSummary {
  totalStudents: number;
  enteredCount: number;
  missingCount: number;
  avg: number;
  passRate: number;
  highest: number | null;
}

export function summarizeScores(
  studentIds: string[],
  drafts: Record<string, ScoreDraftCell>
): ScoreSheetSummary {
  const totals: number[] = [];
  for (const id of studentIds) {
    const t = cellTotal(drafts[id]);
    if (t !== null) totals.push(t);
  }
  const enteredCount = totals.length;
  const missingCount = Math.max(0, studentIds.length - enteredCount);
  const avg = enteredCount > 0 ? totals.reduce((a, b) => a + b, 0) / enteredCount : 0;
  const passCount = totals.filter((t) => t >= 50).length;
  const passRate = enteredCount > 0 ? Math.round((passCount / enteredCount) * 100) : 0;
  const highest = enteredCount > 0 ? Math.max(...totals) : null;
  return {
    totalStudents: studentIds.length,
    enteredCount,
    missingCount,
    avg,
    passRate,
    highest,
  };
}

export function scoreDraftStorageKey(
  schoolId: string,
  examId: string,
  classId: string,
  subjectId: string
): string {
  return `edubridge:score-draft:${schoolId}:${examId}:${classId}:${subjectId}`;
}

export interface ScoreDraftEntry {
  drafts: Record<string, ScoreDraftCell>;
  savedAt: number | null;
}

export function loadLocalScoreDraftEntry(key: string): ScoreDraftEntry | null {
  if (typeof window === 'undefined' || !key) return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: number; drafts?: Record<string, ScoreDraftCell> };
    if (!parsed || typeof parsed !== 'object' || !parsed.drafts) return null;
    return {
      drafts: parsed.drafts,
      savedAt: typeof parsed.savedAt === 'number' && Number.isFinite(parsed.savedAt) ? parsed.savedAt : null,
    };
  } catch {
    return null;
  }
}

export function loadLocalScoreDraft(key: string): Record<string, ScoreDraftCell> | null {
  return loadLocalScoreDraftEntry(key)?.drafts ?? null;
}

export function formatDraftSavedTime(timestamp: number | null | undefined): string {
  if (!timestamp || !Number.isFinite(timestamp)) return '';
  return new Date(timestamp).toLocaleTimeString('en-NG', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

export function saveLocalScoreDraft(key: string, drafts: Record<string, ScoreDraftCell>): number {
  const savedAt = Date.now();
  if (typeof window === 'undefined' || !key) return savedAt;
  try {
    localStorage.setItem(key, JSON.stringify({ savedAt, drafts }));
  } catch {
    // Ignore quota/private mode errors
  }
  return savedAt;
}

export function clearLocalScoreDraft(key: string): void {
  if (typeof window === 'undefined' || !key) return;
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore
  }
}

export interface MissingScoreClassSummary {
  classId: string;
  className: string;
  totalStudents: number;
  missingCount: number;
  sampleStudents: string[];
}

export function computeMissingScoresForExam(
  students: Array<{ id: string; first_name: string; last_name: string; current_class_id: string | null }>,
  classes: Array<{ id: string; name: string; arm: string }>,
  scoredStudentIds: Set<string>
): MissingScoreClassSummary[] {
  const byClass = new Map<string, MissingScoreClassSummary>();
  for (const cls of classes) {
    byClass.set(cls.id, {
      classId: cls.id,
      className: `${cls.name} ${cls.arm}`.trim(),
      totalStudents: 0,
      missingCount: 0,
      sampleStudents: [],
    });
  }
  for (const st of students) {
    const cid = st.current_class_id || 'unassigned';
    const entry = byClass.get(cid) || {
      classId: cid,
      className: 'Unassigned Class',
      totalStudents: 0,
      missingCount: 0,
      sampleStudents: [],
    };
    entry.totalStudents += 1;
    if (!scoredStudentIds.has(st.id)) {
      entry.missingCount += 1;
      if (entry.sampleStudents.length < 4) {
        entry.sampleStudents.push(`${st.first_name} ${st.last_name}`.trim());
      }
    }
    byClass.set(cid, entry);
  }
  return Array.from(byClass.values()).filter((c) => c.totalStudents > 0 && c.missingCount > 0);
}
