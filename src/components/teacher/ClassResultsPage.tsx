import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardList,
  Clock,
  FileText,
  LayoutGrid,
  Printer,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Table2,
  TrendingUp,
  Users,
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
import { ConfirmDialog, EmptyState, Modal, PageHeader, SkeletonRows } from '../ui/Primitives';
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

function statusPillClasses(status: 'draft' | 'submitted' | 'published') {
  if (status === 'published') return 'border-emerald-200 bg-emerald-50 text-emerald-800';
  if (status === 'submitted') return 'border-blue-200 bg-blue-50 text-blue-800';
  return 'border-amber-200 bg-amber-50 text-amber-800';
}

function statusPillLabel(status: 'draft' | 'submitted' | 'published') {
  if (status === 'published') return 'Published';
  if (status === 'submitted') return 'Submitted';
  return 'Draft';
}

function gradeBadgeClasses(avg: number | null, passMark: number): string {
  if (avg === null) return 'border-slate-200 bg-slate-50 text-slate-500';
  if (avg >= 75) return 'border-emerald-200 bg-emerald-50 text-emerald-800';
  if (avg >= passMark) return 'border-blue-200 bg-blue-50 text-blue-800';
  return 'border-rose-200 bg-rose-50 text-rose-800';
}

function scoreCellClasses(score: number | null, passMark: number): string {
  if (score === null) return 'text-slate-300';
  if (score >= 75) return 'font-semibold text-emerald-700';
  if (score < passMark) return 'font-semibold text-rose-700 bg-rose-50/60';
  return 'text-slate-800';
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
  const [viewMode, setViewMode] = useState<'table' | 'cards'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'cards' : 'table'
  );
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<'rank' | 'lowest' | 'name'>('rank');
  const [showMissingDetails, setShowMissingDetails] = useState(false);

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
        title="No active students in this class"
        description="Once active students are enrolled in this class, their compiled scores will appear here."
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
    <div className="space-y-4">
      {missingBySubject.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/90 p-3.5 text-xs text-amber-950">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <p className="font-semibold">
                {missingBySubject.length} subject{missingBySubject.length === 1 ? '' : 's'} ha
                {missingBySubject.length === 1 ? 's' : 've'} missing scores ({totalMissingEntries} total)
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowMissingDetails((prev) => !prev)}
              className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-amber-300 bg-white/80 px-2.5 text-[11px] font-semibold text-amber-900 hover:bg-white"
            >
              <span>{showMissingDetails ? 'Hide details' : 'Show details'}</span>
              {showMissingDetails ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>
          </div>
          {showMissingDetails && (
            <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-amber-200/70 pt-2.5">
              {missingBySubject.map((m) => (
                <span
                  key={m.subject.id}
                  className="rounded-md border border-amber-200 bg-white px-2.5 py-1 text-[11px] font-medium text-amber-950 tabular-nums"
                >
                  {m.subject.name}: <strong>{m.missing}</strong> missing
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Single clean toolbar row */}
      <div className="flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-white p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search student or admission no."
            className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs text-slate-900 outline-none focus:border-brand focus:bg-white focus:ring-2 focus:ring-brand/15"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Sort students"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'rank' | 'lowest' | 'name')}
            className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700"
          >
            <option value="rank">Highest average</option>
            <option value="lowest">Lowest first</option>
            <option value="name">Name (A–Z)</option>
          </select>

          <div className="inline-flex rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex min-h-[32px] items-center gap-1 rounded-md px-2.5 text-xs font-semibold ${
                viewMode === 'table' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              <Table2 className="h-3.5 w-3.5" />
              <span>Table</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`inline-flex min-h-[32px] items-center gap-1 rounded-md px-2.5 text-xs font-semibold ${
                viewMode === 'cards' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span>Cards</span>
            </button>
          </div>

          <ExportButton
            label="Export"
            title={`${classLabel} · ${examTitle}`}
            filename={`results-${classLabel.toLowerCase().replace(/\s+/g, '-')}-${examTitle
              .toLowerCase()
              .replace(/\s+/g, '-')}`}
            load={buildExport}
          />
        </div>
      </div>

      {canClickRow && (
        <p className="text-[11px] font-medium text-slate-500">
          Tap any student to view their full report card and add or update a remark.
        </p>
      )}

      {filteredStudents.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-white p-8 text-center">
          <p className="text-sm font-semibold text-slate-800">No matching students</p>
          <button
            type="button"
            onClick={() => setQuery('')}
            className="mt-3 min-h-[36px] rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            Clear search
          </button>
        </div>
      ) : viewMode === 'table' ? (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="sticky left-0 z-10 min-w-[175px] border-r border-slate-200 bg-slate-50 px-3.5 py-3">
                    Student
                  </th>
                  {activeSubjects.map((subj) => (
                    <th key={subj.id} className="whitespace-nowrap px-2.5 py-3 text-center" title={subj.name}>
                      {subj.code || subj.name.slice(0, 6)}
                    </th>
                  ))}
                  <th className="whitespace-nowrap bg-slate-50 px-3 py-3 text-right font-bold text-slate-800">
                    Total
                  </th>
                  <th className="whitespace-nowrap bg-slate-50 px-3 py-3 text-right font-bold text-slate-800">
                    Avg
                  </th>
                  {showRankings && (
                    <th className="whitespace-nowrap bg-slate-50 px-3 py-3 text-center font-bold text-slate-800">
                      Pos
                    </th>
                  )}
                  <th className="whitespace-nowrap bg-slate-50 px-3 py-3 text-center font-bold text-slate-800">
                    Grade
                  </th>
                  {canClickRow && (
                    <th className="whitespace-nowrap bg-slate-50 px-3 py-3 text-right">Report</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredStudents.map((st) => {
                  const rc = cardByStudent.get(st.id) || null;
                  const avg = rc ? Number(rc.average_score) : null;
                  const grade = avg !== null ? calculateGrade(avg, gradingScale).grade : '—';
                  const hasRemark = Boolean(
                    readOnly ? rc?.principal_remark : rc?.class_teacher_remark
                  );
                  return (
                    <tr
                      key={st.id}
                      onClick={canClickRow && rc ? () => handleOpenRow(st, rc) : undefined}
                      className={`transition ${
                        canClickRow && rc ? 'cursor-pointer hover:bg-blue-50/50' : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <td className="sticky left-0 z-10 border-r border-slate-100 bg-white px-3.5 py-2.5">
                        <p className="font-semibold text-slate-900">
                          {st.first_name} {st.last_name}
                        </p>
                        <p className="font-mono text-[10px] text-slate-400">{st.admission_number}</p>
                      </td>
                      {activeSubjects.map((subj) => {
                        const sc = scoreLookup.get(`${st.id}:${subj.id}`);
                        const val = sc ? Number(sc.total_score) : null;
                        return (
                          <td
                            key={subj.id}
                            className={`px-2.5 py-2.5 text-center tabular-nums ${scoreCellClasses(val, passMark)}`}
                          >
                            {sc ? formatScore(sc.total_score) : '—'}
                          </td>
                        );
                      })}
                      <td className="px-3 py-2.5 text-right font-semibold text-slate-900 tabular-nums">
                        {rc ? formatScore(rc.total_obtained) : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-bold text-brand tabular-nums">
                        {avg !== null ? formatAverage(avg) : '—'}
                      </td>
                      {showRankings && (
                        <td className="px-3 py-2.5 text-center font-medium text-slate-700 tabular-nums">
                          {rc?.class_position ? ordinal(rc.class_position) : '—'}
                        </td>
                      )}
                      <td className="px-3 py-2.5 text-center">
                        <span
                          className={`inline-flex min-w-[28px] items-center justify-center rounded-md border px-1.5 py-0.5 text-[11px] font-bold ${gradeBadgeClasses(
                            avg,
                            passMark
                          )}`}
                        >
                          {grade}
                        </span>
                      </td>
                      {canClickRow && (
                        <td className="px-3 py-2.5 text-right">
                          {rc ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenRow(st, rc);
                              }}
                              className={`min-h-[34px] whitespace-nowrap rounded-lg border px-2.5 text-[11px] font-semibold ${
                                hasRemark
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                  : 'border-brand/30 bg-blue-50 text-brand hover:bg-blue-100'
                              }`}
                            >
                              {hasRemark ? 'View & edit' : 'View & remark'}
                            </button>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {filteredStudents.map((st) => {
            const rc = cardByStudent.get(st.id) || null;
            const avg = rc ? Number(rc.average_score) : null;
            const grade = avg !== null ? calculateGrade(avg, gradingScale).grade : '—';
            const hasRemark = Boolean(
              readOnly ? rc?.principal_remark : rc?.class_teacher_remark
            );
            return (
              <div
                key={st.id}
                onClick={canClickRow && rc ? () => handleOpenRow(st, rc) : undefined}
                role={canClickRow && rc ? 'button' : undefined}
                tabIndex={canClickRow && rc ? 0 : undefined}
                onKeyDown={
                  canClickRow && rc
                    ? (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleOpenRow(st, rc);
                        }
                      }
                    : undefined
                }
                className={`rounded-xl border border-slate-200 bg-white p-4 transition ${
                  canClickRow && rc ? 'cursor-pointer hover:border-brand/40 hover:shadow-sm' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-slate-900">
                      {st.first_name} {st.last_name}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500">{st.admission_number}</p>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <p className="text-base font-bold text-brand">
                      {avg !== null ? formatAverage(avg) : '—'}
                    </p>
                    <span
                      className={`mt-0.5 inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${gradeBadgeClasses(
                        avg,
                        passMark
                      )}`}
                    >
                      Grade {grade}
                      {showRankings && rc?.class_position ? ` · ${ordinal(rc.class_position)}` : ''}
                    </span>
                  </div>
                </div>
                <div className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                  {activeSubjects.map((subj) => {
                    const sc = scoreLookup.get(`${st.id}:${subj.id}`);
                    const val = sc ? Number(sc.total_score) : null;
                    return (
                      <div key={subj.id} className="flex items-center justify-between gap-2 rounded px-1 py-0.5">
                        <span className="truncate text-slate-600">{subj.name}</span>
                        <span className={`tabular-nums ${scoreCellClasses(val, passMark)}`}>
                          {sc ? formatScore(sc.total_score) : '—'}
                        </span>
                      </div>
                    );
                  })}
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-xs">
                  <span className="text-slate-600 tabular-nums">
                    Total: <strong className="text-slate-900">{rc ? formatScore(rc.total_obtained) : '—'}</strong>
                  </span>
                  {canClickRow && rc && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleOpenRow(st, rc);
                      }}
                      className={`min-h-[36px] rounded-lg border px-3 text-[11px] font-semibold ${
                        hasRemark
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                          : 'border-brand/30 bg-blue-50 text-brand hover:bg-blue-100'
                      }`}
                    >
                      {hasRemark ? 'View & edit' : 'View & remark'}
                    </button>
                  )}
                </div>
                {rc?.class_teacher_remark && (
                  <p className="mt-2 rounded-lg bg-slate-50 px-2.5 py-2 text-[11px] text-slate-700">
                    <span className="font-semibold">Form teacher:</span> {rc.class_teacher_remark}
                  </p>
                )}
                {readOnly && rc?.principal_remark && (
                  <p className="mt-1.5 rounded-lg bg-blue-50/50 px-2.5 py-2 text-[11px] text-slate-700">
                    <span className="font-semibold">Principal:</span> {rc.principal_remark}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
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
  const [activeView, setActiveView] = useState<'results' | 'remarks' | 'submit'>('results');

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
  const [remarkSearch, setRemarkSearch] = useState('');
  const [savingRemarkId, setSavingRemarkId] = useState<string | null>(null);
  const [savedRemarkIds, setSavedRemarkIds] = useState<Set<string>>(() => new Set());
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
      setSavedRemarkIds((prev) => {
        const next = new Set(prev);
        next.add(rc.id);
        return next;
      });
      return true;
    } catch (err) {
      notify('error', 'Could not save remark', err instanceof Error ? err.message : undefined);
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
      setSavedRemarkIds((prev) => {
        const next = new Set(prev);
        updatedMap.forEach((_, id) => next.add(id));
        return next;
      });
      notify(
        'success',
        'Remarks filled',
        `Added suggested remarks for ${blanks.length} student${blanks.length === 1 ? '' : 's'}. You can edit any box anytime.`
      );
    } catch (err) {
      notify('error', 'Could not auto-fill remarks', err instanceof Error ? err.message : undefined);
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
  const remarksPercent = reportCards.length > 0 ? Math.round((remarksDoneCount / reportCards.length) * 100) : 0;

  const filteredReportCards = useMemo(() => {
    const q = remarkSearch.trim().toLowerCase();
    if (!q) return reportCards;
    return reportCards.filter((rc) => {
      const hay = `${rc.student?.first_name || ''} ${rc.student?.last_name || ''} ${rc.student?.admission_number || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [remarkSearch, reportCards]);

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
      notify('success', 'Submitted to admin', 'Your class results are now waiting for admin to publish.');
    } catch (err) {
      notify('error', 'Could not submit results', err instanceof Error ? err.message : undefined);
    } finally {
      setSubmitting(false);
    }
  };

  if (formClasses.length === 0) {
    return (
      <EmptyState
        icon={FileText}
        title="No form class assigned"
        description="Only form teachers assigned to a class can compile, write remarks, and submit class results."
      />
    );
  }

  if (exams.length === 0) {
    return (
      <EmptyState
        icon={FileText}
        title="No examinations yet"
        description="Your school administrator has not created an examination for this term yet."
      />
    );
  }

  const classLabel = activeClass ? `${activeClass.name} ${activeClass.arm}`.trim() : 'Class';
  const examTitle = activeExam?.title || 'Examination';

  return (
    <div className={!isLocked && activeView === 'submit' ? 'pb-24' : ''}>
      <PageHeader
        title="Class Results"
        subtitle={`${classLabel} · Tap any student to view their report card and add remarks.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold ${statusPillClasses(
                status
              )}`}
            >
              {status === 'published' ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : (
                <Clock className="h-3.5 w-3.5" />
              )}
              <span>{statusPillLabel(status)}</span>
            </span>
            {!isLocked && (
              <button
                type="button"
                disabled={compiling || loading}
                onClick={() => void loadClassResultsData(selectedClassId, selectedExamId, true)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${compiling ? 'animate-spin' : ''}`} />
                <span>{compiling ? 'Refreshing...' : 'Refresh'}</span>
              </button>
            )}
          </div>
        }
      />

      {/* Pickers */}
      <div className="mb-4 flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4">
        {formClasses.length > 1 && (
          <div className="min-w-[160px] flex-1 sm:flex-initial">
            <label className="mb-1 block text-xs font-medium text-slate-600" htmlFor="cr-class-select">
              Class
            </label>
            <select
              id="cr-class-select"
              value={selectedClassId}
              onChange={(e) => {
                setSelectedClassId(e.target.value);
                setActiveView('results');
              }}
              className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-800"
            >
              {formClasses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} {c.arm}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="min-w-[200px] flex-1 sm:max-w-sm">
          <label className="mb-1 block text-xs font-medium text-slate-600" htmlFor="cr-exam-select">
            Examination
          </label>
          <select
            id="cr-exam-select"
            value={selectedExamId}
            onChange={(e) => {
              setSelectedExamId(e.target.value);
              setActiveView('results');
            }}
            className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-800"
          >
            {exams.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.title}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* KPI summary strip */}
      {!loading && students.length > 0 && (
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-3.5">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Students</span>
              <Users className="h-3.5 w-3.5 text-slate-400" />
            </div>
            <p className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
              {kpis.compiledCount}
              <span className="text-sm font-medium text-slate-400">/{students.length}</span>
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">Compiled report cards</p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-3.5">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Class average</span>
              <TrendingUp className="h-3.5 w-3.5 text-brand" />
            </div>
            <p className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
              {kpis.classAvg !== null ? formatAverage(kpis.classAvg) : '—'}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">Pass mark {passMark}%</p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-3.5">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Pass rate</span>
              <Award className="h-3.5 w-3.5 text-emerald-600" />
            </div>
            <p className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
              {kpis.passRate !== null ? `${kpis.passRate}%` : '—'}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
              Highest {kpis.highest !== null ? formatAverage(kpis.highest) : '—'}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-3.5">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Remarks done</span>
              <CheckCircle2
                className={`h-3.5 w-3.5 ${
                  reportCards.length > 0 && blankRemarksCount === 0 ? 'text-emerald-600' : 'text-amber-500'
                }`}
              />
            </div>
            <p className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
              {remarksDoneCount}
              <span className="text-sm font-medium text-slate-400">/{reportCards.length}</span>
            </p>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full rounded-full transition-all ${
                  remarksPercent === 100 ? 'bg-emerald-500' : 'bg-brand'
                }`}
                style={{ width: `${remarksPercent}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Status banners */}
      {status === 'submitted' && (
        <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-blue-200 bg-blue-50 p-4 text-xs text-blue-900">
          <Clock className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
          <p className="font-medium">
            Submitted {formatDateTime(submission?.submitted_at)}. Waiting for the school administrator to review and publish.
          </p>
        </div>
      )}

      {status === 'published' && (
        <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
          <p className="font-medium">
            Published {formatDateTime(submission?.published_at)}. Report cards are now visible to parents.
          </p>
        </div>
      )}

      {status === 'draft' && submission?.send_back_note && (
        <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <div>
            <p className="font-semibold">Sent back by admin for updates</p>
            <p className="mt-1 text-amber-900">{submission.send_back_note}</p>
          </div>
        </div>
      )}

      {/* Segmented Workspace Tabs */}
      <div className="mb-5 grid grid-cols-3 gap-1.5 rounded-xl border border-slate-200 bg-slate-100/80 p-1.5">
        {([
          { id: 'results' as const, label: 'Results', badge: students.length > 0 ? String(students.length) : undefined },
          { id: 'remarks' as const, label: 'Remarks', badge: reportCards.length > 0 ? `${remarksDoneCount}/${reportCards.length}` : undefined },
          { id: 'submit' as const, label: 'Submit', badge: isLocked ? 'Done' : blankRemarksCount === 0 && reportCards.length > 0 ? 'Ready' : undefined },
        ]).map((tab) => {
          const isActive = activeView === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveView(tab.id)}
              className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition sm:text-sm ${
                isActive ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:bg-white/60 hover:text-slate-900'
              }`}
            >
              <span>{tab.label}</span>
              {tab.badge && (
                <span
                  className={`hidden rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums sm:inline-block ${
                    isActive ? 'bg-brand/10 text-brand' : 'bg-slate-200/80 text-slate-600'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {loading ? (
        <SkeletonRows rows={6} cols={5} />
      ) : activeView === 'results' ? (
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
      ) : activeView === 'remarks' ? (
        reportCards.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="No compiled results yet"
            description="Once subject teachers enter scores for this examination, tap Refresh to compile results and write remarks."
            action={
              !isLocked ? (
                <button
                  type="button"
                  onClick={() => void loadClassResultsData(selectedClassId, selectedExamId, true)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Refresh &amp; Compile</span>
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="space-y-4">
            <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1 sm:max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={remarkSearch}
                  onChange={(e) => setRemarkSearch(e.target.value)}
                  placeholder="Find student..."
                  className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs outline-none focus:border-brand focus:bg-white"
                />
              </div>
              {!isLocked && blankRemarksCount > 0 && (
                <button
                  type="button"
                  disabled={autoFilling}
                  onClick={() => void handleAutoFillBlankRemarks()}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-brand px-3.5 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{autoFilling ? 'Filling...' : `Auto-fill ${blankRemarksCount} blank`}</span>
                </button>
              )}
            </div>

            <div className="space-y-3">
              {filteredReportCards.map((rc) => {
                const studentName =
                  `${rc.student?.first_name || ''} ${rc.student?.last_name || ''}`.trim() || 'Student';
                const avg = Number(rc.average_score || 0);
                const { grade } = calculateGrade(avg, settings?.grading_scale);
                const draft = remarkDrafts[rc.id] ?? '';
                const savedValue = (rc.class_teacher_remark || '').trim();
                const isDirty = draft.trim() !== savedValue;
                const suggestions = remarkSuggestionsForAverage(avg);
                const isSaving = savingRemarkId === rc.id;
                const isSaved = !isDirty && savedValue.length > 0 && savedRemarkIds.has(rc.id);

                return (
                  <div key={rc.id} className="rounded-xl border border-slate-200 bg-white p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveReportCardId(rc.id)}
                        className="min-w-0 text-left hover:underline"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-bold text-slate-900">{studentName}</p>
                          <span
                            className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${gradeBadgeClasses(
                              avg,
                              passMark
                            )}`}
                          >
                            {formatAverage(avg)} · {grade}
                            {settings?.show_class_rankings !== false && rc.class_position
                              ? ` · ${ordinal(rc.class_position)}`
                              : ''}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] font-medium text-brand">View report card</p>
                      </button>
                      <div className="flex items-center gap-2">
                        {isSaving ? (
                          <span className="text-[11px] font-medium text-slate-500">Saving...</span>
                        ) : isSaved ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                            <Check className="h-3.5 w-3.5" /> Saved
                          </span>
                        ) : isDirty && !isLocked ? (
                          <button
                            type="button"
                            onClick={() => void saveRemark(rc)}
                            className="min-h-[32px] rounded-lg bg-brand px-2.5 text-[11px] font-semibold text-white hover:bg-brand-hover"
                          >
                            Save
                          </button>
                        ) : null}
                      </div>
                    </div>

                    {!isLocked && (
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {suggestions.map((chip) => (
                          <button
                            key={chip}
                            type="button"
                            disabled={isSaving}
                            onClick={() => {
                              setRemarkDrafts((prev) => ({
                                ...prev,
                                [rc.id]: chip.slice(0, MAX_REMARK_LEN),
                              }));
                              void saveRemark(rc, chip);
                            }}
                            className={`rounded-lg border px-2.5 py-1.5 text-left text-[11px] transition ${
                              draft.trim() === chip
                                ? 'border-brand bg-blue-50 font-medium text-brand'
                                : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-brand/40 hover:bg-blue-50 hover:text-brand'
                            }`}
                          >
                            {chip}
                          </button>
                        ))}
                      </div>
                    )}

                    <textarea
                      rows={2}
                      maxLength={MAX_REMARK_LEN}
                      readOnly={isLocked}
                      disabled={isLocked}
                      value={draft}
                      onChange={(e) =>
                        setRemarkDrafts((prev) => ({ ...prev, [rc.id]: e.target.value }))
                      }
                      onBlur={() => void saveRemark(rc)}
                      placeholder={
                        isLocked ? 'No remark recorded.' : 'Write your remark or tap a suggestion above...'
                      }
                      className={`mt-2.5 w-full rounded-lg border border-slate-200 p-3 text-sm text-slate-900 outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 ${
                        isLocked ? 'bg-slate-50 text-slate-600' : 'bg-white'
                      }`}
                    />
                    <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
                      <span>{isLocked ? '' : 'Auto-saves when you tap Save or leave the box.'}</span>
                      <span className="tabular-nums">
                        {draft.length}/{MAX_REMARK_LEN}
                      </span>
                    </div>

                    {rc.principal_remark && (
                      <p className="mt-2 rounded-lg bg-blue-50/50 px-3 py-2 text-xs text-slate-700">
                        <span className="font-semibold">Principal&apos;s remark:</span> {rc.principal_remark}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )
      ) : (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-base font-bold text-slate-900">Ready to submit?</h2>
            <p className="mt-1 text-xs text-slate-600">
              Submitting locks your class results and sends them to the School Administrator to review and publish to parents.
            </p>

            <ul className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200">
              <li className="flex items-center justify-between gap-3 px-4 py-3 text-xs">
                <div className="flex items-center gap-2.5">
                  <CheckCircle2
                    className={`h-4 w-4 shrink-0 ${reportCards.length > 0 ? 'text-emerald-600' : 'text-slate-300'}`}
                  />
                  <div>
                    <p className="font-semibold text-slate-900">Compiled report cards</p>
                    <p className="text-slate-500 tabular-nums">
                      {reportCards.length} of {students.length} students compiled
                    </p>
                  </div>
                </div>
                {reportCards.length === 0 && !isLocked && (
                  <button
                    type="button"
                    onClick={() => void loadClassResultsData(selectedClassId, selectedExamId, true)}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-semibold text-slate-700"
                  >
                    Compile
                  </button>
                )}
              </li>

              <li className="flex items-center justify-between gap-3 px-4 py-3 text-xs">
                <div className="flex items-center gap-2.5">
                  {missingSubjectsCount === 0 ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                  )}
                  <div>
                    <p className="font-semibold text-slate-900">Subject scores completeness</p>
                    <p className="text-slate-500">
                      {missingSubjectsCount === 0
                        ? 'All subject scores are filled in.'
                        : `${missingSubjectsCount} subject${missingSubjectsCount === 1 ? ' has' : 's have'} missing scores.`}
                    </p>
                  </div>
                </div>
                {missingSubjectsCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveView('results')}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-semibold text-slate-700"
                  >
                    Review
                  </button>
                )}
              </li>

              <li className="flex items-center justify-between gap-3 px-4 py-3 text-xs">
                <div className="flex items-center gap-2.5">
                  {blankRemarksCount === 0 && reportCards.length > 0 ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                  )}
                  <div>
                    <p className="font-semibold text-slate-900">Form teacher remarks</p>
                    <p className="text-slate-500 tabular-nums">
                      {remarksDoneCount} of {reportCards.length} completed ({remarksPercent}%)
                    </p>
                  </div>
                </div>
                {blankRemarksCount > 0 && !isLocked && (
                  <button
                    type="button"
                    onClick={() => setActiveView('remarks')}
                    className="rounded-lg border border-brand/30 bg-blue-50 px-2.5 py-1.5 font-semibold text-brand"
                  >
                    Finish {blankRemarksCount}
                  </button>
                )}
              </li>
            </ul>
          </div>

          {!isLocked && (
            <div className="no-print fixed inset-x-0 bottom-[calc(60px+env(safe-area-inset-bottom))] z-30 border-t border-slate-200 bg-white px-4 py-3 shadow-[0_-4px_16px_rgba(15,23,42,0.08)] md:static md:rounded-xl md:border md:shadow-none">
              <div className="mx-auto flex max-w-4xl items-center justify-between gap-3">
                <div className="min-w-0 text-xs text-slate-600 tabular-nums">
                  <strong className="text-slate-900">
                    {remarksDoneCount}/{reportCards.length}
                  </strong>{' '}
                  remarks done
                </div>
                <button
                  type="button"
                  disabled={submitting || reportCards.length === 0}
                  onClick={() => {
                    if (blankRemarksCount > 0) setConfirmBlankOpen(true);
                    else void handleSubmitToAdmin();
                  }}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-brand px-5 text-sm font-semibold text-white hover:bg-brand-hover disabled:opacity-50"
                >
                  <Send className="h-4 w-4" />
                  <span>{submitting ? 'Submitting...' : 'Submit to admin'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* One-flow Report Card Preview + Remark Editor Modal */}
      <Modal
        open={Boolean(activeReportCard && activeReportForPreview)}
        onClose={() => setActiveReportCardId(null)}
        title={
          activeReportCard
            ? `${activeReportCard.student?.first_name || ''} ${activeReportCard.student?.last_name || ''}`.trim() || 'Student Report Card'
            : 'Student Report Card'
        }
        subtitle={
          activeReportCard
            ? `${classLabel} · ${examTitle} · Student ${activeReportIndex + 1} of ${reportCards.length}`
            : undefined
        }
        size="xl"
        printable
      >
        {activeReportCard && activeReportForPreview && (
          <div className="space-y-4">
            <div className="no-print flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={activeReportIndex <= 0}
                  onClick={() => setActiveReportCardId(reportCards[activeReportIndex - 1]?.id || null)}
                  className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" />
                  <span>Previous</span>
                </button>
                <button
                  type="button"
                  disabled={activeReportIndex >= reportCards.length - 1}
                  onClick={() => setActiveReportCardId(reportCards[activeReportIndex + 1]?.id || null)}
                  className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  <span>Next</span>
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Printer className="h-4 w-4" />
                <span>Print</span>
              </button>
            </div>

            <ReportSheetContent
              school={activeSchool}
              reportCard={activeReportForPreview}
              scores={activeReportScores}
              showRankings={settings?.show_class_rankings !== false}
              gradingScale={settings?.grading_scale}
            />

            {!isLocked && (
              <div className="no-print rounded-xl border border-blue-200 bg-blue-50/40 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold text-slate-900">Form Teacher&apos;s Remark</p>
                  {savingRemarkId === activeReportCard.id ? (
                    <span className="text-[11px] font-medium text-slate-500">Saving...</span>
                  ) : savedRemarkIds.has(activeReportCard.id) &&
                    (remarkDrafts[activeReportCard.id] ?? '').trim() ===
                      (activeReportCard.class_teacher_remark || '').trim() ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                      <Check className="h-3.5 w-3.5" /> Saved
                    </span>
                  ) : null}
                </div>

                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {remarkSuggestionsForAverage(Number(activeReportCard.average_score || 0)).map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() =>
                        setRemarkDrafts((prev) => ({
                          ...prev,
                          [activeReportCard.id]: chip.slice(0, MAX_REMARK_LEN),
                        }))
                      }
                      className={`rounded-lg border px-2.5 py-1.5 text-left text-[11px] transition ${
                        (remarkDrafts[activeReportCard.id] ?? '').trim() === chip
                          ? 'border-brand bg-blue-100 font-medium text-brand'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-brand/40 hover:text-brand'
                      }`}
                    >
                      {chip}
                    </button>
                  ))}
                </div>

                <textarea
                  rows={2}
                  maxLength={MAX_REMARK_LEN}
                  value={remarkDrafts[activeReportCard.id] ?? ''}
                  onChange={(e) =>
                    setRemarkDrafts((prev) => ({ ...prev, [activeReportCard.id]: e.target.value }))
                  }
                  placeholder="Write your remark or tap a suggestion above..."
                  className="mt-2.5 w-full rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-900 outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
                />

                <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={savingRemarkId === activeReportCard.id}
                    onClick={async () => {
                      const ok = await saveRemark(activeReportCard);
                      if (ok) notify('success', 'Remark saved');
                    }}
                    className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                  >
                    Save remark
                  </button>
                  {activeReportIndex < reportCards.length - 1 ? (
                    <button
                      type="button"
                      disabled={savingRemarkId === activeReportCard.id}
                      onClick={async () => {
                        const ok = await saveRemark(activeReportCard);
                        if (ok) {
                          setActiveReportCardId(reportCards[activeReportIndex + 1].id);
                        }
                      }}
                      className="inline-flex min-h-[40px] items-center gap-1 rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-50"
                    >
                      <span>Save &amp; next student</span>
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={savingRemarkId === activeReportCard.id}
                      onClick={async () => {
                        const ok = await saveRemark(activeReportCard);
                        if (ok) setActiveReportCardId(null);
                      }}
                      className="min-h-[40px] rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-50"
                    >
                      Save &amp; close
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={confirmBlankOpen}
        onClose={() => setConfirmBlankOpen(false)}
        onConfirm={() => void handleSubmitToAdmin()}
        loading={submitting}
        title="Submit with blank remarks?"
        message={`${blankRemarksCount} of ${reportCards.length} students do not have a form teacher remark yet. Submit to admin anyway?`}
        confirmLabel="Submit anyway"
      />
    </div>
  );
}
