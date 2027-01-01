import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  FileText,
  Printer,
  Send,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { calculateGrade, formatAverage, formatDateTime, formatScore } from '../../lib/formatters';
import { requireSupabase } from '../../lib/supabase';
import type {
  Examination,
  GradeBand,
  ReportCard,
  SchoolClass,
  Student,
  StudentScore,
  Subject,
} from '../../types/database';
import { ReportSheetContent } from '../shared/PrintViews';
import { ExportButton } from '../ui/ExportButton';
import { Meter, PageBand, StickyAction, useIsDesktop } from '../layout/Band';
import { barIcon, btnMain, btnPlain, textLink } from '../ui/buttons';
import { List, ListRow } from '../ui/ListRow';
import { Avatar, ConfirmDialog, EmptyState, Modal, PageHeader, SearchInput, SkeletonRows } from '../ui/Primitives';
import { useToast } from '../ui/Toast';

export interface ClassResultSubmissionRow {
  id: string;
  school_id: string;
  examination_id: string;
  class_id: string;
  status: 'draft' | 'submitted' | 'published';
  submitted_by: string | null;
  submitted_at: string | null;
  published_at: string | null;
  send_back_note: string | null;
  sent_back_at: string | null;
}

const MAX_REMARK_LEN = 240;

function remarkSuggestionsForAverage(avg: number): string[] {
  if (avg >= 75) {
    return [
      'An outstanding performance this term. Keep up the excellent work.',
      'Consistently focused and conscientious. A role model to classmates.',
      'Brilliant academic results across subjects. Well done.',
    ];
  }
  if (avg >= 60) {
    return [
      'A commendable performance this term. Aim even higher next term.',
      'Shows good understanding and steady effort in class.',
      'Very good work overall. Consistent revision will bring top honours.',
    ];
  }
  if (avg >= 50) {
    return [
      'A satisfactory performance. More focus on weaker subjects will help.',
      'Making steady progress. Regular homework practice is encouraged.',
      'Good effort this term. Stay attentive and ask questions in class.',
    ];
  }
  return [
    'Needs more consistent study and class participation next term.',
    'Has the potential to improve significantly with extra revision and support.',
    'Please schedule time for supervised homework and review key topics.',
  ];
}

function ordinal(n: number | null | undefined): string {
  if (!n || n <= 0) return '—';
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

export interface ClassResultsSheetProps {
  classLabel: string;
  examTitle: string;
  students: Student[];
  subjects: Subject[];
  scores: StudentScore[];
  reportCards: ReportCard[];
  gradingScale?: GradeBand[];
  passMark?: number;
  showRankings?: boolean;
  onEditRemark?: (rc: ReportCard) => void;
  onSelectStudent?: (student: Student, rc: ReportCard | null) => void;
  readOnly?: boolean;
}

/**
 * Shared class broadsheet (students x subjects + Total, Average, Position, Grade)
 * with streamlined search/sort, mobile-first Cards default, score highlights,
 * clickable rows/cards to open report card + remark flow, and PDF/CSV export.
 */
export function ClassResultsSheet({
  classLabel,
  examTitle,
  students,
  subjects,
  scores,
  reportCards,
  gradingScale,
  passMark = 50,
  showRankings = true,
  onEditRemark,
  onSelectStudent,
  readOnly = false,
}: ClassResultsSheetProps) {
  const desktop = useIsDesktop();
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<'rank' | 'lowest' | 'name'>('rank');

  const cardByStudent = useMemo(() => {
    const map = new Map<string, ReportCard>();
    reportCards.forEach((rc) => map.set(rc.student_id, rc));
    return map;
  }, [reportCards]);

  const scoreLookup = useMemo(() => {
    const map = new Map<string, StudentScore>();
    scores.forEach((s) => map.set(`${s.student_id}:${s.subject_id}`, s));
    return map;
  }, [scores]);

  const activeSubjects = useMemo(() => {
    const withScores = new Set(scores.map((s) => s.subject_id));
    const filtered = subjects.filter((subj) => withScores.has(subj.id));
    return filtered.length > 0 ? filtered : subjects;
  }, [scores, subjects]);

  const missingBySubject = useMemo(() => {
    if (students.length === 0) return [];
    const list: Array<{ subject: Subject; missing: number }> = [];
    subjects.forEach((subj) => {
      let missing = 0;
      students.forEach((st) => {
        if (!scoreLookup.has(`${st.id}:${subj.id}`)) missing += 1;
      });
      if (missing > 0) list.push({ subject: subj, missing });
    });
    return list;
  }, [scoreLookup, students, subjects]);

  const totalMissingEntries = useMemo(
    () => missingBySubject.reduce((sum, item) => sum + item.missing, 0),
    [missingBySubject]
  );

  const filteredStudents = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = students.filter((st) => {
      if (!q) return true;
      const hay = `${st.first_name} ${st.last_name} ${st.admission_number}`.toLowerCase();
      return hay.includes(q);
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'name') {
        return `${a.first_name} ${a.last_name}`.localeCompare(`${b.first_name} ${b.last_name}`);
      }
      const ca = cardByStudent.get(a.id);
      const cb = cardByStudent.get(b.id);
      const avgA = ca ? Number(ca.average_score) : null;
      const avgB = cb ? Number(cb.average_score) : null;
      if (sortBy === 'lowest') {
        if (avgA === null && avgB === null) return 0;
        if (avgA === null) return 1;
        if (avgB === null) return -1;
        if (avgA !== avgB) return avgA - avgB;
      } else {
        const vA = avgA ?? -1;
        const vB = avgB ?? -1;
        if (vB !== vA) return vB - vA;
      }
      return `${a.last_name} ${a.first_name}`.localeCompare(`${b.last_name} ${b.first_name}`);
    });
  }, [cardByStudent, query, sortBy, students]);

  const buildExport = () => {
    const headers = [
      'Student',
      'Admission No.',
      ...activeSubjects.map((s) => s.code || s.name),
      'Total',
      'Average',
      ...(showRankings ? ['Position'] : []),
      'Grade',
      'Form Teacher Remark',
      ...(readOnly ? ["Principal's Remark"] : []),
    ];
    const rows = filteredStudents.map((st) => {
      const rc = cardByStudent.get(st.id);
      const avg = rc ? Number(rc.average_score) : null;
      const grade = avg !== null ? calculateGrade(avg, gradingScale).grade : '—';
      return [
        `${st.first_name} ${st.last_name}`.trim(),
        st.admission_number,
        ...activeSubjects.map((subj) => {
          const sc = scoreLookup.get(`${st.id}:${subj.id}`);
          return sc ? formatScore(sc.total_score) : '—';
        }),
        rc ? formatScore(rc.total_obtained) : '—',
        avg !== null ? formatAverage(avg) : '—',
        ...(showRankings ? [rc?.class_position ? ordinal(rc.class_position) : '—'] : []),
        grade,
        rc?.class_teacher_remark || '',
        ...(readOnly ? [rc?.principal_remark || ''] : []),
      ];
    });
    return { headers, rows };
  };

  if (students.length === 0) {
    return (
      <EmptyState
        icon={ClipboardList}
        title="No students in this class yet"
        description="Their results will show here."
      />
    );
  }

  const handleOpenRow = (st: Student, rc: ReportCard | null) => {
    if (onSelectStudent) {
      onSelectStudent(st, rc);
    } else if (onEditRemark && rc) {
      onEditRemark(rc);
    }
  };

  const canClickRow = Boolean(onSelectStudent || onEditRemark);

  return (
    <div className="space-y-6">
      {missingBySubject.length > 0 && (
        <details className="rounded-xl bg-amber-50 px-4 py-3 text-amber-950">
          <summary className="min-h-[28px] cursor-pointer font-bold">
            {totalMissingEntries} score{totalMissingEntries === 1 ? '' : 's'} missing in {missingBySubject.length} subject
            {missingBySubject.length === 1 ? '' : 's'}
          </summary>
          <ul className="mt-2 space-y-1 text-sm">
            {missingBySubject.map((m) => (
              <li key={m.subject.id} className="flex justify-between gap-3">
                <span>{m.subject.name}</span>
                <strong>
                  {m.missing} student{m.missing === 1 ? '' : 's'}
                </strong>
              </li>
            ))}
          </ul>
        </details>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-[160px] flex-1 sm:max-w-sm">
          <SearchInput value={query} onChange={setQuery} placeholder="Find a student" wide />
        </div>
        <select
          aria-label="Order"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as 'rank' | 'lowest' | 'name')}
          className="field !w-auto"
        >
          <option value="rank">Highest first</option>
          <option value="lowest">Lowest first</option>
          <option value="name">By name</option>
        </select>
      </div>

      {filteredStudents.length === 0 ? (
        <p className="text-slate-600">No student matches “{query}”.</p>
      ) : !desktop ? (
        <List>
          {filteredStudents.map((st) => {
            const rc = cardByStudent.get(st.id) || null;
            const avg = rc ? Number(rc.average_score) : null;
            const name = `${st.first_name} ${st.last_name}`;
            const hasRemark = Boolean(readOnly ? rc?.principal_remark : rc?.class_teacher_remark);
            return (
              <ListRow
                key={st.id}
                lead={<Avatar name={name} src={st.photo_url} />}
                title={name}
                detail={
                  rc
                    ? [showRankings && rc.class_position ? `${ordinal(rc.class_position)} in class` : '', hasRemark ? 'comment written' : 'no comment yet']
                        .filter(Boolean)
                        .join(', ')
                        .replace(/^./, (c) => c.toUpperCase())
                    : 'No result yet'
                }
                side={
                  avg !== null ? (
                    <span className={`text-base ${avg < passMark ? 'text-red-700' : 'text-slate-900'}`}>
                      {formatAverage(avg)}
                      <span className="block text-sm font-normal text-slate-600">{calculateGrade(avg, gradingScale).grade}</span>
                    </span>
                  ) : undefined
                }
                onClick={canClickRow && rc ? () => handleOpenRow(st, rc) : undefined}
              />
            );
          })}
        </List>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-[15px]">
            <thead className="border-b-2 border-brand text-sm">
              <tr>
                <th className="sticky left-0 z-10 min-w-[190px] bg-white py-3 pr-3">Student</th>
                {activeSubjects.map((subj) => (
                  <th key={subj.id} className="whitespace-nowrap px-2.5 py-3 text-center" title={subj.name}>
                    {subj.code || subj.name.slice(0, 6)}
                  </th>
                ))}
                <th className="px-3 py-3 text-right">Total</th>
                <th className="px-3 py-3 text-right">Average</th>
                {showRankings && <th className="px-3 py-3 text-center">Position</th>}
                <th className="px-3 py-3 text-center">Grade</th>
                {canClickRow && <th className="py-3 pl-3 text-right">Comment</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredStudents.map((st) => {
                const rc = cardByStudent.get(st.id) || null;
                const avg = rc ? Number(rc.average_score) : null;
                const hasRemark = Boolean(readOnly ? rc?.principal_remark : rc?.class_teacher_remark);
                const open = canClickRow && rc ? () => handleOpenRow(st, rc) : undefined;
                return (
                  <tr key={st.id} onClick={open} className={open ? 'group cursor-pointer hover:bg-slate-50' : ''}>
                    <td className="sticky left-0 z-10 bg-white py-3 pr-3 font-bold group-hover:bg-slate-50">
                      {st.first_name} {st.last_name}
                    </td>
                    {activeSubjects.map((subj) => {
                      const sc = scoreLookup.get(`${st.id}:${subj.id}`);
                      const val = sc ? Number(sc.total_score) : null;
                      return (
                        <td
                          key={subj.id}
                          className={`px-2.5 py-3 text-center tabular-nums ${val !== null && val < passMark ? 'font-bold text-red-700' : ''}`}
                        >
                          {sc ? formatScore(sc.total_score) : ''}
                        </td>
                      );
                    })}
                    <td className="px-3 py-3 text-right tabular-nums">{rc ? formatScore(rc.total_obtained) : ''}</td>
                    <td className="px-3 py-3 text-right font-bold tabular-nums">{avg !== null ? formatAverage(avg) : ''}</td>
                    {showRankings && (
                      <td className="px-3 py-3 text-center tabular-nums">{rc?.class_position ? ordinal(rc.class_position) : ''}</td>
                    )}
                    <td className="px-3 py-3 text-center font-bold">{avg !== null ? calculateGrade(avg, gradingScale).grade : ''}</td>
                    {canClickRow && (
                      <td className="py-2 pl-3 text-right">
                        {rc ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenRow(st, rc);
                            }}
                            className="btn-plain btn-small whitespace-nowrap"
                          >
                            {hasRemark ? 'Open' : 'Write comment'}
                          </button>
                        ) : (
                          <span className="text-sm text-slate-600">No result yet</span>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <ExportButton
        label="Download"
        title={`${classLabel}, ${examTitle}`}
        filename={`results-${classLabel.toLowerCase().replace(/\s+/g, '-')}-${examTitle.toLowerCase().replace(/\s+/g, '-')}`}
        load={buildExport}
      />
    </div>
  );
}

export function ClassResultsPage({
  formClasses,
  exams,
  initialClassId,
}: {
  formClasses: SchoolClass[];
  exams: Examination[];
  initialClassId?: string;
}) {
  const { activeSchool, settings } = useAuth();
  const { notify } = useToast();
  const passMark = Number(settings?.pass_mark) > 0 ? Number(settings?.pass_mark) : 50;

  const [selectedClassId, setSelectedClassId] = useState(
    () => (initialClassId && formClasses.some((c) => c.id === initialClassId) ? initialClassId : formClasses[0]?.id || '')
  );
  const [selectedExamId, setSelectedExamId] = useState(() => exams[0]?.id || '');
  const [pickerOpen, setPickerOpen] = useState(false);

  const [loading, setLoading] = useState(true);
  const [compiling, setCompiling] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [autoFilling, setAutoFilling] = useState(false);
  const [confirmBlankOpen, setConfirmBlankOpen] = useState(false);

  const [students, setStudents] = useState<Student[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [scores, setScores] = useState<StudentScore[]>([]);
  const [reportCards, setReportCards] = useState<ReportCard[]>([]);
  const [submission, setSubmission] = useState<ClassResultSubmissionRow | null>(null);

  const [remarkDrafts, setRemarkDrafts] = useState<Record<string, string>>({});
  const [savingRemarkId, setSavingRemarkId] = useState<string | null>(null);
  const [activeReportCardId, setActiveReportCardId] = useState<string | null>(null);
  const autoCompiledKeyRef = useRef<string>('');

  useEffect(() => {
    if (initialClassId && formClasses.some((c) => c.id === initialClassId)) {
      setSelectedClassId(initialClassId);
    } else if (!selectedClassId && formClasses[0]?.id) {
      setSelectedClassId(formClasses[0].id);
    }
  }, [formClasses, initialClassId, selectedClassId]);

  useEffect(() => {
    if (!selectedExamId && exams[0]?.id) {
      setSelectedExamId(exams[0].id);
    }
  }, [exams, selectedExamId]);

  const activeClass = useMemo(
    () => formClasses.find((c) => c.id === selectedClassId) || null,
    [formClasses, selectedClassId]
  );
  const activeExam = useMemo(
    () => exams.find((e) => e.id === selectedExamId) || null,
    [exams, selectedExamId]
  );

  const status: 'draft' | 'submitted' | 'published' = submission?.status || 'draft';
  const isLocked = status === 'submitted' || status === 'published';

  const loadClassResultsData = useCallback(
    async (classId: string, examId: string, runCompile = false) => {
      if (!activeSchool || !classId || !examId) {
        setLoading(false);
        return;
      }
      if (runCompile) setCompiling(true);
      else setLoading(true);
      try {
        const sb = requireSupabase();

        const { data: subRow, error: subErr } = await sb
          .from('class_result_submissions')
          .select('*')
          .eq('school_id', activeSchool.id)
          .eq('examination_id', examId)
          .eq('class_id', classId)
          .maybeSingle();
        if (subErr && subErr.code !== 'PGRST116') throw subErr;
        const currentSub = (subRow as ClassResultSubmissionRow | null) || null;
        const canCompile = !currentSub || currentSub.status === 'draft';

        if (runCompile && canCompile) {
          const { error: compErr } = await sb.rpc('compile_class_results', {
            p_school_id: activeSchool.id,
            p_examination_id: examId,
            p_class_id: classId,
          });
          if (compErr) throw compErr;
        }

        const [stuRes, taRes, allSubjRes, scoreRes, rcRes, latestSubRes] = await Promise.all([
          sb
            .from('students')
            .select('*')
            .eq('school_id', activeSchool.id)
            .eq('current_class_id', classId)
            .eq('status', 'active')
            .order('last_name'),
          sb
            .from('teacher_assignments')
            .select('subject:subjects(*)')
            .eq('school_id', activeSchool.id)
            .eq('class_id', classId)
            .not('subject_id', 'is', null),
          sb.from('subjects').select('*').eq('school_id', activeSchool.id).order('name'),
          sb
            .from('student_scores')
            .select('*')
            .eq('school_id', activeSchool.id)
            .eq('examination_id', examId)
            .eq('class_id', classId),
          sb
            .from('report_cards')
            .select('*, student:students(*)')
            .eq('school_id', activeSchool.id)
            .eq('examination_id', examId)
            .eq('class_id', classId)
            .order('average_score', { ascending: false }),
          sb
            .from('class_result_submissions')
            .select('*')
            .eq('school_id', activeSchool.id)
            .eq('examination_id', examId)
            .eq('class_id', classId)
            .maybeSingle(),
        ]);

        if (stuRes.error) throw stuRes.error;
        if (scoreRes.error) throw scoreRes.error;
        if (rcRes.error) throw rcRes.error;

        const scoreRows = (scoreRes.data as StudentScore[]) || [];
        const rcRows = (rcRes.data as ReportCard[]) || [];

        const subjMap = new Map<string, Subject>();
        ((taRes.data || []) as Array<{ subject?: Subject | Subject[] | null }>).forEach((r) => {
          const subj = Array.isArray(r.subject) ? r.subject[0] : r.subject;
          if (subj) subjMap.set(subj.id, subj);
        });
        const allSubjs = (allSubjRes.data as Subject[]) || [];
        const allSubjById = new Map(allSubjs.map((s) => [s.id, s]));
        scoreRows.forEach((sc) => {
          const found = allSubjById.get(sc.subject_id);
          if (found) subjMap.set(found.id, found);
        });
        const classSubjects = Array.from(subjMap.values()).sort((a, b) => a.name.localeCompare(b.name));

        setStudents((stuRes.data as Student[]) || []);
        setSubjects(classSubjects);
        setScores(scoreRows);
        setReportCards(rcRows);
        setSubmission((latestSubRes.data as ClassResultSubmissionRow | null) || null);

        const drafts: Record<string, string> = {};
        rcRows.forEach((rc) => {
          drafts[rc.id] = rc.class_teacher_remark || '';
        });
        setRemarkDrafts(drafts);
      } catch (err) {
        notify('error', 'Could not load class results', err instanceof Error ? err.message : undefined);
      } finally {
        setLoading(false);
        setCompiling(false);
      }
    },
    [activeSchool, notify]
  );

  useEffect(() => {
    if (!activeSchool || !selectedClassId || !selectedExamId) {
      setLoading(false);
      return;
    }
    const key = `${activeSchool.id}:${selectedClassId}:${selectedExamId}`;
    const shouldAutoCompile = autoCompiledKeyRef.current !== key;
    if (shouldAutoCompile) {
      autoCompiledKeyRef.current = key;
    }
    void loadClassResultsData(selectedClassId, selectedExamId, shouldAutoCompile);
  }, [activeSchool, loadClassResultsData, selectedClassId, selectedExamId]);

  const subjectById = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);

  const saveRemark = async (rc: ReportCard, rawText?: string): Promise<boolean> => {
    if (isLocked) return true;
    const nextRemark = (rawText ?? remarkDrafts[rc.id] ?? '').trim().slice(0, MAX_REMARK_LEN);
    const prevRemark = (rc.class_teacher_remark || '').trim();
    if (nextRemark === prevRemark) return true;

    setSavingRemarkId(rc.id);
    try {
      const sb = requireSupabase();
      const { error } = await sb.rpc('update_class_teacher_remark', {
        p_report_card_id: rc.id,
        p_remark: nextRemark,
      });
      if (error) throw error;
      setReportCards((prev) =>
        prev.map((row) => (row.id === rc.id ? { ...row, class_teacher_remark: nextRemark || null } : row))
      );
      setRemarkDrafts((prev) => ({ ...prev, [rc.id]: nextRemark }));
      return true;
    } catch (err) {
      notify('error', 'Comment not saved', err instanceof Error ? err.message : undefined);
      return false;
    } finally {
      setSavingRemarkId(null);
    }
  };

  const handleAutoFillBlankRemarks = async () => {
    if (isLocked) return;
    const blanks = reportCards.filter((rc) => !(remarkDrafts[rc.id] ?? rc.class_teacher_remark ?? '').trim());
    if (blanks.length === 0) return;

    setAutoFilling(true);
    try {
      const sb = requireSupabase();
      const nextDrafts = { ...remarkDrafts };
      const updatedMap = new Map<string, string>();
      for (const rc of blanks) {
        const avg = Number(rc.average_score || 0);
        const suggested = remarkSuggestionsForAverage(avg)[0].slice(0, MAX_REMARK_LEN);
        const { error } = await sb.rpc('update_class_teacher_remark', {
          p_report_card_id: rc.id,
          p_remark: suggested,
        });
        if (error) throw error;
        nextDrafts[rc.id] = suggested;
        updatedMap.set(rc.id, suggested);
      }
      setRemarkDrafts(nextDrafts);
      setReportCards((prev) =>
        prev.map((row) => (updatedMap.has(row.id) ? { ...row, class_teacher_remark: updatedMap.get(row.id)! } : row))
      );
      notify('success', `${blanks.length} comment${blanks.length === 1 ? '' : 's'} filled in`, 'Tap a student to change one.');
    } catch (err) {
      notify('error', 'Could not fill in the comments', err instanceof Error ? err.message : undefined);
    } finally {
      setAutoFilling(false);
    }
  };

  const kpis = useMemo(() => {
    const compiledCount = reportCards.length;
    if (compiledCount === 0) {
      return {
        compiledCount: 0,
        classAvg: null as number | null,
        passRate: null as number | null,
        highest: null as number | null,
      };
    }
    const avgs = reportCards.map((rc) => Number(rc.average_score || 0));
    const classAvg = avgs.reduce((sum, v) => sum + v, 0) / avgs.length;
    const passed = avgs.filter((v) => v >= passMark).length;
    const highest = Math.max(...avgs);
    return {
      compiledCount,
      classAvg,
      passRate: Math.round((passed / compiledCount) * 100),
      highest,
    };
  }, [passMark, reportCards]);

  const missingSubjectsCount = useMemo(() => {
    if (students.length === 0) return 0;
    const lookup = new Set(scores.map((s) => `${s.student_id}:${s.subject_id}`));
    return subjects.filter((subj) => students.some((st) => !lookup.has(`${st.id}:${subj.id}`))).length;
  }, [scores, students, subjects]);

  const remarksDoneCount = useMemo(
    () => reportCards.filter((rc) => (remarkDrafts[rc.id] ?? rc.class_teacher_remark ?? '').trim().length > 0).length,
    [remarkDrafts, reportCards]
  );

  const blankRemarksCount = Math.max(0, reportCards.length - remarksDoneCount);

  const activeReportIndex = useMemo(
    () => (activeReportCardId ? reportCards.findIndex((rc) => rc.id === activeReportCardId) : -1),
    [activeReportCardId, reportCards]
  );
  const activeReportCard = activeReportIndex >= 0 ? reportCards[activeReportIndex] : null;
  const activeReportScores = useMemo(() => {
    if (!activeReportCard) return [];
    return scores
      .filter((sc) => sc.student_id === activeReportCard.student_id)
      .map((sc) => ({ ...sc, subject: sc.subject || subjectById.get(sc.subject_id) }))
      .sort((a, b) => (a.subject?.name || '').localeCompare(b.subject?.name || ''));
  }, [activeReportCard, scores, subjectById]);

  const activeReportForPreview = useMemo(() => {
    if (!activeReportCard) return null;
    return {
      ...activeReportCard,
      class: activeReportCard.class || activeClass || undefined,
      examination: activeReportCard.examination || activeExam || undefined,
      total_students_in_class: activeReportCard.total_students_in_class || students.length,
      class_teacher_remark: remarkDrafts[activeReportCard.id] ?? activeReportCard.class_teacher_remark,
    } as ReportCard;
  }, [activeClass, activeExam, activeReportCard, remarkDrafts, students.length]);

  const handleSubmitToAdmin = async () => {
    if (!activeSchool || !selectedClassId || !selectedExamId || isLocked) return;
    setSubmitting(true);
    try {
      const sb = requireSupabase();
      for (const rc of reportCards) {
        const nextRemark = (remarkDrafts[rc.id] ?? '').trim();
        const prevRemark = (rc.class_teacher_remark || '').trim();
        if (nextRemark !== prevRemark) {
          const { error: remErr } = await sb.rpc('update_class_teacher_remark', {
            p_report_card_id: rc.id,
            p_remark: nextRemark,
          });
          if (remErr) throw remErr;
        }
      }

      const { data, error } = await sb.rpc('submit_class_results', {
        p_school_id: activeSchool.id,
        p_examination_id: selectedExamId,
        p_class_id: selectedClassId,
      });
      if (error) throw error;

      setSubmission(data as ClassResultSubmissionRow);
      setConfirmBlankOpen(false);
      notify('success', 'Results sent', 'The school office will check them and share them with parents.');
    } catch (err) {
      notify('error', 'Results not sent', err instanceof Error ? err.message : undefined);
    } finally {
      setSubmitting(false);
    }
  };

  if (formClasses.length === 0) {
    return (
      <EmptyState
        icon={FileText}
        title="You are not a form teacher yet"
        description="Form teachers check their class results here. Ask the school office if you should have a class."
      />
    );
  }

  if (exams.length === 0) {
    return (
      <EmptyState
        icon={FileText}
        title="No exam yet"
        description="The school office has not added an exam for this term."
      />
    );
  }

  const classLabel = activeClass ? `${activeClass.name} ${activeClass.arm}`.trim() : 'Class';
  const examTitle = activeExam?.title || 'Exam';
  const remarkFor = (rc: ReportCard) => remarkDrafts[rc.id] ?? '';
  const sendButton = !loading && !isLocked && reportCards.length > 0 && (
    <button
      type="button"
      disabled={submitting}
      onClick={() => {
        if (blankRemarksCount > 0 || missingSubjectsCount > 0) setConfirmBlankOpen(true);
        else void handleSubmitToAdmin();
      }}
      className={btnMain}
    >
      <Send className="h-5 w-5" />
      {submitting ? 'Sending...' : 'Send to the school office'}
    </button>
  );

  return (
    <div>
      <PageHeader
        title={`${classLabel} results`}
        subtitle={examTitle}
        barActions={
          <button type="button" aria-label="Choose class and exam" onClick={() => setPickerOpen(true)} className={barIcon}>
            <SlidersHorizontal className="h-6 w-6" />
          </button>
        }
        actions={
          <>
            <button type="button" onClick={() => setPickerOpen(true)} className={btnPlain}>
              <SlidersHorizontal className="h-5 w-5" />
              {formClasses.length > 1 ? 'Change class or exam' : 'Change exam'}
            </button>
            {sendButton}
          </>
        }
      />

      {loading ? (
        <SkeletonRows rows={6} cols={5} />
      ) : (
        <div className="space-y-7">
          {reportCards.length > 0 && (
            <PageBand>
              <div className="mb-3 flex items-end justify-between gap-3">
                <p>
                  <span className="block font-display text-[34px] font-bold leading-none tracking-tight">
                    {kpis.classAvg !== null ? formatAverage(kpis.classAvg) : ''}
                  </span>
                  class average
                </p>
                <p className="text-right">
                  <strong className="text-lg">{kpis.passRate}%</strong> passed
                </p>
              </div>
              <Meter onBand label="Comments written" value={remarksDoneCount} max={reportCards.length} />
              <p className="mt-2 text-sm text-white/80">
                {remarksDoneCount} of {reportCards.length} comments written
              </p>
            </PageBand>
          )}

          {status === 'submitted' && (
            <p className="flex items-center gap-3 rounded-xl bg-slate-100 p-4 font-semibold">
              <Clock className="h-5 w-5 shrink-0" />
              Sent {formatDateTime(submission?.submitted_at)}. The school office will check it and share it with parents.
            </p>
          )}
          {status === 'published' && (
            <p className="flex items-center gap-3 rounded-xl bg-emerald-50 p-4 font-semibold text-emerald-700">
              <CheckCircle2 className="h-5 w-5 shrink-0" />
              Parents can see these results.
            </p>
          )}
          {status === 'draft' && submission?.send_back_note && (
            <div className="rounded-xl bg-amber-50 p-4 text-amber-950">
              <p className="font-bold">The school office sent this back</p>
              <p className="mt-1">{submission.send_back_note}</p>
            </div>
          )}

          {!isLocked && blankRemarksCount > 0 && (
            <div className="rounded-xl bg-slate-100 p-4 sm:flex sm:items-center sm:justify-between sm:gap-6">
              <p>
                <strong>
                  {blankRemarksCount} student{blankRemarksCount === 1 ? ' needs' : 's need'} a comment.
                </strong>{' '}
                Tap a name to write one, or let the app fill them in. You can change them after.
              </p>
              <button
                type="button"
                disabled={autoFilling}
                onClick={() => void handleAutoFillBlankRemarks()}
                className={`${btnPlain} mt-3 w-full shrink-0 sm:mt-0 sm:w-auto`}
              >
                <Sparkles className="h-5 w-5" />
                {autoFilling ? 'Filling in...' : 'Fill in comments'}
              </button>
            </div>
          )}

          {students.length > 0 && reportCards.length === 0 && (
            <p className="rounded-xl bg-slate-100 p-4">
              No results yet. They show here once subject teachers enter their scores.
            </p>
          )}

          <ClassResultsSheet
            classLabel={classLabel}
            examTitle={examTitle}
            students={students}
            subjects={subjects}
            scores={scores}
            reportCards={reportCards}
            gradingScale={settings?.grading_scale}
            passMark={passMark}
            showRankings={settings?.show_class_rankings !== false}
            onSelectStudent={(_st, rc) => {
              if (rc) setActiveReportCardId(rc.id);
            }}
          />
          {!isLocked && (
            <button
              type="button"
              disabled={compiling}
              onClick={() => void loadClassResultsData(selectedClassId, selectedExamId, true)}
              className={`${textLink} disabled:opacity-50`}
            >
              {compiling ? 'Checking...' : 'Check for new scores'}
            </button>
          )}
        </div>
      )}
      {sendButton && <StickyAction>{sendButton}</StickyAction>}

      <Modal open={pickerOpen} onClose={() => setPickerOpen(false)} title="Which results?" size="sm">
        <div className="space-y-4">
          {formClasses.length > 1 && (
            <label className="label block">
              Class
              <select value={selectedClassId} onChange={(e) => setSelectedClassId(e.target.value)} className="field mt-1.5">
                {formClasses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.arm}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="label block">
            Exam
            <select value={selectedExamId} onChange={(e) => setSelectedExamId(e.target.value)} className="field mt-1.5">
              {exams.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.title}
                </option>
              ))}
            </select>
          </label>
          <button type="button" onClick={() => setPickerOpen(false)} className="btn-main w-full">
            Show results
          </button>
        </div>
      </Modal>

      <Modal
        open={Boolean(activeReportCard && activeReportForPreview)}
        onClose={() => {
          if (activeReportCard) void saveRemark(activeReportCard);
          setActiveReportCardId(null);
        }}
        title={
          activeReportCard
            ? `${activeReportCard.student?.first_name || ''} ${activeReportCard.student?.last_name || ''}`.trim() || 'Report card'
            : 'Report card'
        }
        subtitle={activeReportCard ? `${classLabel}, student ${activeReportIndex + 1} of ${reportCards.length}` : undefined}
        size="xl"
        printable
      >
        {activeReportCard && activeReportForPreview && (
          <div className="space-y-5">
            {!isLocked && (
              <div className="no-print space-y-3">
                <label className="label block">
                  Your comment
                  <textarea
                    rows={3}
                    maxLength={MAX_REMARK_LEN}
                    value={remarkFor(activeReportCard)}
                    onChange={(e) => setRemarkDrafts((prev) => ({ ...prev, [activeReportCard.id]: e.target.value }))}
                    placeholder="Write a comment, or choose one below"
                    className="field mt-1.5"
                  />
                </label>
                <div className="space-y-2">
                  {remarkSuggestionsForAverage(Number(activeReportCard.average_score || 0)).map((text) => {
                    const on = remarkFor(activeReportCard).trim() === text;
                    return (
                      <button
                        key={text}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setRemarkDrafts((prev) => ({ ...prev, [activeReportCard.id]: text.slice(0, MAX_REMARK_LEN) }))}
                        className={`block min-h-[44px] w-full rounded-xl border px-4 py-2.5 text-left text-sm ${
                          on ? 'border-brand bg-brand text-white' : 'border-slate-400 hover:bg-slate-50'
                        }`}
                      >
                        {text}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  disabled={savingRemarkId === activeReportCard.id}
                  onClick={async () => {
                    const next = reportCards[activeReportIndex + 1]?.id || null;
                    if (await saveRemark(activeReportCard)) setActiveReportCardId(next);
                  }}
                  className="btn-main w-full"
                >
                  {savingRemarkId === activeReportCard.id
                    ? 'Saving...'
                    : activeReportIndex < reportCards.length - 1
                    ? 'Save and open next student'
                    : 'Save and close'}
                </button>
              </div>
            )}

            <div className="no-print flex gap-2 border-t border-slate-200 pt-4 [&>button]:flex-1 sm:[&>button]:flex-none">
              <button
                type="button"
                disabled={activeReportIndex <= 0}
                onClick={() => {
                  void saveRemark(activeReportCard);
                  setActiveReportCardId(reportCards[activeReportIndex - 1]?.id || null);
                }}
                className="btn-plain btn-small"
              >
                <ChevronLeft className="h-4 w-4" />
                Back
              </button>
              <button
                type="button"
                disabled={activeReportIndex >= reportCards.length - 1}
                onClick={() => {
                  void saveRemark(activeReportCard);
                  setActiveReportCardId(reportCards[activeReportIndex + 1]?.id || null);
                }}
                className="btn-plain btn-small"
              >
                Next
                <ChevronRight className="h-4 w-4" />
              </button>
              <button type="button" onClick={() => window.print()} className="btn-plain btn-small">
                <Printer className="h-4 w-4" />
                Print
              </button>
            </div>

            <ReportSheetContent
              school={activeSchool}
              reportCard={activeReportForPreview}
              scores={activeReportScores}
              showRankings={settings?.show_class_rankings !== false}
              gradingScale={settings?.grading_scale}
            />
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={confirmBlankOpen}
        onClose={() => setConfirmBlankOpen(false)}
        onConfirm={() => void handleSubmitToAdmin()}
        loading={submitting}
        title="Send these results now?"
        message={[
          missingSubjectsCount > 0 && `${missingSubjectsCount} subject${missingSubjectsCount === 1 ? ' has' : 's have'} missing scores.`,
          blankRemarksCount > 0 && `${blankRemarksCount} student${blankRemarksCount === 1 ? ' has' : 's have'} no comment.`,
          'You cannot change anything after you send it, unless the school office sends it back.',
        ]
          .filter(Boolean)
          .join(' ')}
        confirmLabel="Send anyway"
      />
    </div>
  );
}
