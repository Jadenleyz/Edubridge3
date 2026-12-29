import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Award,
  BookOpen,
  BookText,
  CalendarCheck,
  CalendarDays,
  ClipboardList,
  Clock,
  CreditCard,
  FileSpreadsheet,
  Globe,
  GraduationCap,
  HelpCircle,
  LayoutDashboard,
  MessageSquare,
  Receipt,
  Search,
  Settings,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { getHelpForRole } from '../../lib/helpContent';
import { setSearchHandoff } from '../../lib/searchHandoff';
import { requireSupabase } from '../../lib/supabase';
import { openHelpArticle } from '../ui/Primitives';

export type LauncherRole = 'admin' | 'teacher' | 'parent';

interface QuickJump {
  key: string;
  title: string;
  detail: string;
  tab: string;
  keywords: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface SearchHit {
  key: string;
  kind: 'jump' | 'help' | 'student' | 'parent' | 'receipt' | 'admission';
  title: string;
  detail: string;
  tab: string;
  query?: string;
  view?: string;
  helpId?: string;
  icon: React.ComponentType<{ className?: string }>;
}

const ROLE_JUMPS: Record<LauncherRole, QuickJump[]> = {
  admin: [
    { key: 'j-overview', title: 'Overview & Analytics', detail: 'Daily KPIs, charts, and attention queue', tab: 'overview', keywords: 'home dashboard analytics kpi', icon: LayoutDashboard },
    { key: 'j-admissions', title: 'Admission Queries', detail: 'Review new parent applications & approve accounts', tab: 'admissions', keywords: 'enrol enrollment apply intake', icon: UserPlus },
    { key: 'j-timetable', title: 'Class Timetable Builder', detail: 'Weekly schedule grid, conflict check & CSV/PDF export', tab: 'timetable', keywords: 'schedule periods roster', icon: Clock },
    { key: 'j-students', title: 'Students & Bulk CSV Import', detail: 'Student directory, profiles & template import', tab: 'students', keywords: 'pupils admission csv import', icon: GraduationCap },
    { key: 'j-fees', title: 'Fees, Payments & Reminders', detail: 'Invoices, bulk reminders, CSV import & receipts', tab: 'fees', keywords: 'tuition billing invoices remind', icon: CreditCard },
    { key: 'j-academics', title: 'Gradebook & Batch Report Packs', detail: 'Keyboard grade entry & class PDF report packs', tab: 'academics', keywords: 'scores exams report cards print', icon: Award },
    { key: 'j-attendance', title: 'Daily Attendance', detail: 'Class attendance registers & submission tracking', tab: 'attendance', keywords: 'present absent late roll call', icon: CalendarCheck },
    { key: 'j-approvals', title: 'Approvals & User Roles', detail: 'Approve pending accounts & staff permissions', tab: 'approvals', keywords: 'staff roles sub-admin pending', icon: ShieldCheck },
    { key: 'j-classes', title: 'Classes & Arms', detail: 'Manage grade levels, arms & subjects', tab: 'classes', keywords: 'jss sss primary arms', icon: BookOpen },
    { key: 'j-parents', title: 'Parent Directory', detail: 'Guardian contacts, linked children & logins', tab: 'parents', keywords: 'guardians family contacts', icon: UserCheck },
    { key: 'j-teachers', title: 'Teachers Directory', detail: 'Teaching staff & class-subject assignments', tab: 'teachers', keywords: 'staff faculty', icon: Users },
    { key: 'j-lessons', title: 'Lesson Plans Review', detail: 'Review, comment on & approve teacher lesson plans', tab: 'lessons', keywords: 'lesson plans curriculum approve review', icon: BookText },
    { key: 'j-reports', title: 'Reports & Batch Print Packs', detail: 'Financial, attendance & batch academic exports', tab: 'reports', keywords: 'export pdf csv print pack', icon: FileSpreadsheet },
    { key: 'j-comm', title: 'Communication & Announcements', detail: 'School-wide notices & direct messages', tab: 'communication', keywords: 'messages notices alerts', icon: MessageSquare },
    { key: 'j-calendar', title: 'School Calendar', detail: 'Term dates, holidays & school events', tab: 'calendar', keywords: 'events holidays terms', icon: CalendarDays },
    { key: 'j-website', title: 'School Website', detail: 'Change the pages, words and photos visitors see', tab: 'website', keywords: 'public site homepage gallery news admissions open close banner', icon: Globe },
    { key: 'j-settings', title: 'School Theme & Settings', detail: 'Customize school colors, fonts, branding & bank details', tab: 'settings', keywords: 'theme colors brand logo setup', icon: Settings },
  ],
  teacher: [
    { key: 't-overview', title: 'Teacher Overview', detail: 'Today summary, upcoming exams & notices', tab: 'overview', keywords: 'home dashboard', icon: LayoutDashboard },
    { key: 't-timetable', title: 'Weekly Timetable', detail: 'Your teaching schedule across assigned classes', tab: 'timetable', keywords: 'schedule periods classes', icon: Clock },
    { key: 't-attendance', title: 'Daily Attendance', detail: 'Mark present, late or absent for your class', tab: 'attendance', keywords: 'roll call present absent', icon: CalendarCheck },
    { key: 't-academics', title: 'Keyboard Gradebook', detail: 'Enter CA1, CA2 & Exam scores rapidly', tab: 'academics', keywords: 'scores marks grades enter', icon: Award },
    { key: 't-classes', title: 'My Assigned Classes', detail: 'View class rosters & export registers', tab: 'classes', keywords: 'students roster register', icon: BookOpen },
    { key: 't-assignments', title: 'Homework', detail: 'Publish tasks & grade student submissions', tab: 'assignments', keywords: 'homework assignments tasks grade', icon: ClipboardList },
    { key: 't-lessons', title: 'Lesson Plans', detail: 'Prepare, draft with AI & submit lesson plans', tab: 'lessons', keywords: 'curriculum lesson plans ai', icon: BookText },
    { key: 't-comm', title: 'Communication', detail: 'Messages with school admin & parents', tab: 'communication', keywords: 'messages chat', icon: MessageSquare },
    { key: 't-calendar', title: 'School Calendar', detail: 'Term events & exam dates', tab: 'calendar', keywords: 'events dates', icon: CalendarDays },
  ],
  parent: [
    { key: 'p-overview', title: 'Family Overview', detail: 'Summary of attendance, grades & fee balances', tab: 'overview', keywords: 'home dashboard', icon: LayoutDashboard },
    { key: 'p-timetable', title: 'Weekly Timetable', detail: 'View your child daily class schedule', tab: 'timetable', keywords: 'schedule subjects periods', icon: Clock },
    { key: 'p-fees', title: 'School Fees & Receipts', detail: 'View balances, pay online & download receipts', tab: 'fees', keywords: 'tuition pay invoice receipt', icon: CreditCard },
    { key: 'p-academics', title: 'Academics & Report Cards', detail: 'Scores, averages & downloadable PDF report cards', tab: 'academics', keywords: 'grades results report card pdf', icon: Award },
    { key: 'p-attendance', title: 'Attendance History', detail: 'Check daily attendance rate & remarks', tab: 'attendance', keywords: 'present absent late', icon: CalendarCheck },
    { key: 'p-assignments', title: 'Homework', detail: 'View tasks & submit homework responses', tab: 'assignments', keywords: 'homework assignments tasks due', icon: ClipboardList },
    { key: 'p-children', title: 'My Children', detail: 'Switch child profiles & admission details', tab: 'children', keywords: 'kids profiles students', icon: Users },
    { key: 'p-comm', title: 'Messages', detail: 'Announcements & messages with teachers', tab: 'communication', keywords: 'notices chat', icon: MessageSquare },
    { key: 'p-calendar', title: 'School Calendar', detail: 'Term events & holidays', tab: 'calendar', keywords: 'events holidays', icon: CalendarDays },
  ],
};

const KIND_LABELS: Record<SearchHit['kind'], string> = {
  jump: 'Go to',
  help: 'Guide',
  student: 'Student',
  parent: 'Parent',
  receipt: 'Receipt',
  admission: 'Admission',
};

const cleanFilter = (q: string) => q.replace(/[,()%*\\]/g, ' ').trim();

/**
 * Unified Ctrl/Cmd + K Command Launcher & Search across Admin, Teacher, and Parent portals.
 * Offers instant section navigation for all roles, plus live school-wide record lookup for Admins.
 */
export function CommandLauncher({
  role,
  onNavigate,
}: {
  role: LauncherRole;
  onNavigate: (tab: string) => void;
}) {
  const { activeSchool } = useAuth();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [recordHits, setRecordHits] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  const close = () => {
    setOpen(false);
    setQuery('');
    setRecordHits([]);
    returnFocusRef.current?.focus?.();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        returnFocusRef.current = document.activeElement as HTMLElement | null;
        setOpen((v) => !v);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (open) {
      setActive(0);
      inputRef.current?.focus();
    }
  }, [open]);

  const q = cleanFilter(query);

  const matchingJumps = useMemo<SearchHit[]>(() => {
    const jumps = ROLE_JUMPS[role] || [];
    const ql = q.toLowerCase();
    const list = ql
      ? jumps.filter(
          (j) =>
            j.title.toLowerCase().includes(ql) ||
            j.detail.toLowerCase().includes(ql) ||
            j.keywords.toLowerCase().includes(ql)
        )
      : jumps.slice(0, 8);
    return list.map((j) => ({
      key: j.key,
      kind: 'jump',
      title: j.title,
      detail: j.detail,
      tab: j.tab,
      icon: j.icon,
    }));
  }, [q, role]);

  const matchingHelp = useMemo<SearchHit[]>(() => {
    const articles = getHelpForRole(role);
    const ql = q.toLowerCase();
    if (!ql) return [];
    return articles
      .filter(
        (a) =>
          a.title.toLowerCase().includes(ql) ||
          a.summary.toLowerCase().includes(ql) ||
          a.keywords.toLowerCase().includes(ql)
      )
      .slice(0, 5)
      .map((a) => ({
        key: `help-${a.id}`,
        kind: 'help' as const,
        title: `How to: ${a.title}`,
        detail: a.summary,
        tab: a.tab,
        helpId: a.id,
        icon: HelpCircle,
      }));
  }, [q, role]);

  // Live school-wide lookup for Administrators
  useEffect(() => {
    if (!open || role !== 'admin' || !activeSchool || q.length < 2) {
      setRecordHits([]);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const sb = requireSupabase();
        const like = `%${q}%`;
        const [stu, par, rec, adm] = await Promise.all([
          sb
            .from('students')
            .select('id, first_name, last_name, admission_number, status')
            .eq('school_id', activeSchool.id)
            .or(`first_name.ilike.${like},last_name.ilike.${like},admission_number.ilike.${like}`)
            .limit(5),
          sb
            .from('parents')
            .select('id, full_name, email, phone')
            .eq('school_id', activeSchool.id)
            .or(`full_name.ilike.${like},email.ilike.${like},phone.ilike.${like}`)
            .limit(4),
          sb
            .from('payments')
            .select('id, receipt_number, amount, student:students(first_name, last_name)')
            .eq('school_id', activeSchool.id)
            .ilike('receipt_number', like)
            .limit(4),
          sb
            .from('admission_applications')
            .select('id, reference_code, parent_name, parent_email, status')
            .eq('school_id', activeSchool.id)
            .or(`reference_code.ilike.${like},parent_name.ilike.${like},parent_email.ilike.${like}`)
            .limit(4),
        ]);

        if (cancelled) return;
        const next: SearchHit[] = [];
        (stu.data || []).forEach((s: { id: string; first_name: string; last_name: string; admission_number: string; status: string }) =>
          next.push({
            key: `s-${s.id}`,
            kind: 'student',
            title: `${s.first_name} ${s.last_name}`,
            detail: `${s.admission_number}${s.status !== 'active' ? ` · ${s.status}` : ''}`,
            tab: 'students',
            query: s.admission_number,
            icon: GraduationCap,
          })
        );
        (par.data || []).forEach((p: { id: string; full_name: string; email: string; phone: string | null }) =>
          next.push({
            key: `p-${p.id}`,
            kind: 'parent',
            title: p.full_name,
            detail: [p.email, p.phone].filter(Boolean).join(' · '),
            tab: 'parents',
            query: p.full_name,
            icon: UserCheck,
          })
        );
        (rec.data || []).forEach((r: { id: string; receipt_number: string; student?: unknown }) => {
          const st = (Array.isArray(r.student) ? r.student[0] : r.student) as { first_name: string; last_name: string } | undefined;
          next.push({
            key: `r-${r.id}`,
            kind: 'receipt',
            title: r.receipt_number,
            detail: st ? `${st.first_name} ${st.last_name}` : 'Fee Receipt',
            tab: 'fees',
            query: r.receipt_number,
            view: 'history',
            icon: Receipt,
          });
        });
        if (!adm.error) {
          (adm.data || []).forEach((a: { id: string; reference_code: string; parent_name: string; status: string }) =>
            next.push({
              key: `a-${a.id}`,
              kind: 'admission',
              title: `${a.parent_name} · ${a.reference_code}`,
              detail: `Admission query · ${a.status.replace('_', ' ')}`,
              tab: 'admissions',
              query: a.reference_code,
              icon: UserPlus,
            })
          );
        }
        setRecordHits(next);
        setActive(0);
      } catch {
        if (!cancelled) setRecordHits([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [q, open, activeSchool, role]);

  const combinedHits = useMemo(() => {
    if (role === 'admin' && q.length >= 2) {
      return [...recordHits, ...matchingJumps, ...matchingHelp];
    }
    return [...matchingJumps, ...matchingHelp];
  }, [matchingHelp, matchingJumps, q.length, recordHits, role]);

  const choose = (hit: SearchHit) => {
    if (hit.kind === 'help' && hit.helpId) {
      close();
      openHelpArticle(hit.helpId);
      return;
    }
    if (hit.query) {
      setSearchHandoff({ tab: hit.tab, query: hit.query, view: hit.view });
    }
    close();
    onNavigate(hit.tab);
  };

  const onInputKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'ArrowDown' && combinedHits.length) {
      e.preventDefault();
      setActive((a) => (a + 1) % combinedHits.length);
    } else if (e.key === 'ArrowUp' && combinedHits.length) {
      e.preventDefault();
      setActive((a) => (a - 1 + combinedHits.length) % combinedHits.length);
    } else if (e.key === 'Enter' && combinedHits[active]) {
      e.preventDefault();
      choose(combinedHits[active]);
    }
  };

  const placeholder =
    role === 'admin'
      ? 'Jump to a page or search students, parents, receipts, admissions...'
      : 'Jump to timetable, attendance, grades, fees, or messages...';

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          returnFocusRef.current = e.currentTarget;
          setOpen(true);
        }}
        className="flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3 text-slate-500 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-800 sm:w-52 sm:justify-start"
        aria-label={role === 'admin' ? 'Quick search and command launcher' : 'Quick jump launcher'}
        title="Quick Jump & Search (Ctrl/Cmd + K)"
      >
        <Search className="h-[18px] w-[18px] shrink-0" />
        <span className="hidden text-xs font-medium sm:inline">
          {role === 'admin' ? 'Search or jump...' : 'Quick jump...'}
        </span>
        <kbd className="ml-auto hidden rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-semibold text-slate-400 md:inline">
          Ctrl K
        </kbd>
      </button>

      {open && (
        <div
          className="no-print fixed inset-0 z-[60] flex items-start justify-center bg-slate-900/50 px-3 pt-[8vh] backdrop-blur-[1px]"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) close();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Quick command launcher"
            className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
          >
            <div className="flex items-center gap-2 border-b border-slate-100 px-4">
              <Search className="h-4 w-4 shrink-0 text-slate-400" />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(0);
                }}
                onKeyDown={onInputKeyDown}
                placeholder={placeholder}
                aria-label={placeholder}
                className="h-14 w-full bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400"
              />
              <button
                type="button"
                onClick={close}
                aria-label="Close quick launcher"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[60vh] overflow-y-auto p-2" aria-live="polite">
              {q.length < 2 && (
                <p className="px-3 pb-1.5 pt-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Quick Jumps{role === 'admin' ? ' · Type 2+ chars to search records' : ''}
                </p>
              )}

              {loading && combinedHits.length === 0 ? (
                <p className="px-3 py-8 text-center text-xs text-slate-500">Searching school records...</p>
              ) : combinedHits.length === 0 ? (
                <p className="px-3 py-8 text-center text-xs text-slate-500">
                  No matches for &ldquo;{q}&rdquo;.
                </p>
              ) : (
                combinedHits.map((h, i) => {
                  const Icon = h.icon;
                  const isActive = i === active;
                  return (
                    <button
                      key={h.key}
                      type="button"
                      onMouseEnter={() => setActive(i)}
                      onClick={() => choose(h)}
                      className={`flex min-h-[50px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition ${
                        isActive ? 'bg-slate-100 text-slate-900' : 'hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                          isActive ? 'bg-brand text-white' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-slate-900">{h.title}</span>
                        <span className="block truncate text-xs text-slate-500">{h.detail}</span>
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                        <span>{KIND_LABELS[h.kind]}</span>
                        {isActive && <ArrowRight className="h-3 w-3 text-brand" />}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/70 px-4 py-2 text-[11px] text-slate-500">
              <span>Arrow Up/Down to move · Enter to open</span>
              <span>Esc to close</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
