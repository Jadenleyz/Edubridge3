import { createPortal } from 'react-dom';
import { OPEN_SEARCH_EVENT } from '../../lib/openSearch';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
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
    { key: 'j-overview', title: 'Today', detail: 'What needs doing, attendance and fees', tab: 'overview', keywords: 'home dashboard analytics kpi', icon: LayoutDashboard },
    { key: 'j-admissions', title: 'Admissions', detail: 'Answer new applications', tab: 'admissions', keywords: 'enrol enrollment apply intake', icon: UserPlus },
    { key: 'j-timetable', title: 'Timetable', detail: 'Build, check and print class timetables', tab: 'timetable', keywords: 'schedule periods roster', icon: Clock },
    { key: 'j-students', title: 'Students', detail: 'Find, add or import students', tab: 'students', keywords: 'pupils admission csv import', icon: GraduationCap },
    { key: 'j-fees', title: 'Fees', detail: 'Record payments, send reminders and see receipts', tab: 'fees', keywords: 'tuition billing invoices remind', icon: CreditCard },
    { key: 'j-academics', title: 'Results', detail: 'Exams, scores and report cards', tab: 'academics', keywords: 'scores exams report cards print', icon: Award },
    { key: 'j-attendance', title: 'Attendance', detail: 'See which classes are marked', tab: 'attendance', keywords: 'present absent late roll call', icon: CalendarCheck },
    { key: 'j-approvals', title: 'Who can sign in', detail: 'Approve accounts and set staff roles', tab: 'approvals', keywords: 'staff roles sub-admin pending', icon: ShieldCheck },
    { key: 'j-classes', title: 'Classes', detail: 'Classes, arms and subjects', tab: 'classes', keywords: 'jss sss primary arms', icon: BookOpen },
    { key: 'j-parents', title: 'Parents', detail: 'Contacts, linked children and invites', tab: 'parents', keywords: 'guardians family contacts', icon: UserCheck },
    { key: 'j-teachers', title: 'Teachers', detail: 'Staff, classes and subjects', tab: 'teachers', keywords: 'staff faculty', icon: Users },
    { key: 'j-lessons', title: 'Lesson plans', detail: 'Read and approve lesson plans', tab: 'lessons', keywords: 'lesson plans curriculum approve review', icon: BookText },
    { key: 'j-reports', title: 'Reports', detail: 'Print or download school records', tab: 'reports', keywords: 'export pdf csv print pack', icon: FileSpreadsheet },
    { key: 'j-comm', title: 'Messages', detail: 'Write to people or post an announcement', tab: 'communication', keywords: 'messages notices alerts', icon: MessageSquare },
    { key: 'j-calendar', title: 'Calendar', detail: 'Term dates, holidays and events', tab: 'calendar', keywords: 'events holidays terms', icon: CalendarDays },
    { key: 'j-website', title: 'Website', detail: 'Change the pages, words and photos visitors see', tab: 'website', keywords: 'public site homepage gallery news admissions open close banner', icon: Globe },
    { key: 'j-settings', title: 'Settings', detail: 'School details, colours, logo and bank account', tab: 'settings', keywords: 'theme colors brand logo setup', icon: Settings },
  ],
  teacher: [
    { key: 't-overview', title: 'Today', detail: 'Your classes and what needs doing', tab: 'overview', keywords: 'home dashboard', icon: LayoutDashboard },
    { key: 't-timetable', title: 'Timetable', detail: 'Your lessons for the week', tab: 'timetable', keywords: 'schedule periods classes', icon: Clock },
    { key: 't-attendance', title: 'Attendance', detail: 'Mark who is here', tab: 'attendance', keywords: 'roll call present absent', icon: CalendarCheck },
    { key: 't-academics', title: 'Scores', detail: 'Enter test and exam scores', tab: 'academics', keywords: 'scores marks grades enter', icon: Award },
    { key: 't-classes', title: 'My classes', detail: 'Students in each class you teach', tab: 'classes', keywords: 'students roster register', icon: BookOpen },
    { key: 't-assignments', title: 'Homework', detail: 'Post homework and see who finished', tab: 'assignments', keywords: 'homework assignments tasks grade', icon: ClipboardList },
    { key: 't-lessons', title: 'Lesson plans', detail: 'Write and send your lesson plans', tab: 'lessons', keywords: 'curriculum lesson plans ai', icon: BookText },
    { key: 't-comm', title: 'Messages', detail: 'Write to the office or to parents', tab: 'communication', keywords: 'messages chat', icon: MessageSquare },
    { key: 't-calendar', title: 'Calendar', detail: 'School events and exam dates', tab: 'calendar', keywords: 'events dates', icon: CalendarDays },
  ],
  parent: [
    { key: 'p-overview', title: 'Home', detail: 'How your child is doing today', tab: 'overview', keywords: 'home dashboard', icon: LayoutDashboard },
    { key: 'p-timetable', title: 'Timetable', detail: 'Your child’s lessons', tab: 'timetable', keywords: 'schedule subjects periods', icon: Clock },
    { key: 'p-fees', title: 'Fees', detail: 'What you owe, how to pay and receipts', tab: 'fees', keywords: 'tuition pay invoice receipt', icon: CreditCard },
    { key: 'p-academics', title: 'Results', detail: 'Scores and report cards', tab: 'academics', keywords: 'grades results report card pdf', icon: Award },
    { key: 'p-attendance', title: 'Attendance', detail: 'Days present, late or absent', tab: 'attendance', keywords: 'present absent late', icon: CalendarCheck },
    { key: 'p-assignments', title: 'Homework', detail: 'See homework and confirm when done', tab: 'assignments', keywords: 'homework assignments tasks due', icon: ClipboardList },
    { key: 'p-children', title: 'My children', detail: 'Your children’s details, or add a child', tab: 'children', keywords: 'kids profiles students', icon: Users },
    { key: 'p-comm', title: 'Messages', detail: 'Write to the school', tab: 'communication', keywords: 'notices chat', icon: MessageSquare },
    { key: 'p-calendar', title: 'Calendar', detail: 'Events and holidays', tab: 'calendar', keywords: 'events holidays', icon: CalendarDays },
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
    const onOpen = () => setOpen(true);
    document.addEventListener('keydown', onKey);
    window.addEventListener(OPEN_SEARCH_EVENT, onOpen);
    return () => {
      document.removeEventListener('keydown', onKey);
      window.removeEventListener(OPEN_SEARCH_EVENT, onOpen);
    };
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
            detail: `${s.admission_number}${s.status !== 'active' ? `, ${s.status}` : ''}`,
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
            detail: [p.email, p.phone].filter(Boolean).join(', '),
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
              title: a.parent_name,
              detail: `Application ${a.reference_code}, ${a.status.replace('_', ' ')}`,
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
      ? 'Find a page, student, parent or receipt'
      : 'Find a page';

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          returnFocusRef.current = e.currentTarget;
          setOpen(true);
        }}
        className="flex h-11 w-11 shrink-0 items-center justify-center gap-2 rounded-xl hover:bg-white/10 lg:h-12 lg:w-auto lg:border-2 lg:border-brand lg:bg-white lg:px-4 lg:text-sm lg:font-bold lg:text-brand lg:hover:bg-slate-50"
        aria-label="Search"
        title="Search (Ctrl + K)"
      >
        <Search className="h-[22px] w-[22px] shrink-0 lg:h-5 lg:w-5" />
        <span className="hidden lg:inline">Search</span>
      </button>

      {open && createPortal(
        <div
          className="no-print fixed inset-0 z-[60] flex items-start justify-center bg-slate-900/50 lg:px-3 lg:pt-[6vh]"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) close();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Search"
            className="flex h-full w-full flex-col overflow-hidden bg-white lg:h-auto lg:max-w-xl lg:rounded-2xl"
          >
            <div className="flex shrink-0 items-center gap-3 border-b border-slate-200 pl-5 pr-2 pt-[env(safe-area-inset-top)]">
              <Search className="h-5 w-5 shrink-0 text-slate-600" />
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
                className="h-16 w-full min-w-0 bg-transparent text-base outline-none placeholder:text-slate-500"
              />
              <button
                type="button"
                onClick={close}
                aria-label="Close search"
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-slate-700 hover:bg-slate-100"
              >
                <X className="h-6 w-6" />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-2 lg:max-h-[60vh]" aria-live="polite">
              {q.length < 2 && (
                <p className="px-3 pb-1.5 pt-2 font-bold">
                  Pages
                </p>
              )}

              {loading && combinedHits.length === 0 ? (
                <p className="px-3 py-8 text-center text-slate-600">Searching...</p>
              ) : combinedHits.length === 0 ? (
                <p className="px-3 py-8 text-center text-slate-600">
                  Nothing found for &ldquo;{q}&rdquo;.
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
                      className={`flex min-h-[60px] w-full items-center gap-3.5 rounded-xl px-3 py-2 text-left ${
                        isActive ? 'bg-slate-100 text-slate-900' : 'hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                          isActive ? 'bg-brand text-white' : 'bg-slate-100 text-brand'
                        }`}
                      >
                        <Icon className="h-5 w-5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-base font-bold">{h.title}</span>
                        <span className="block truncate text-sm text-slate-600">{h.detail}</span>
                      </span>
                      {h.kind !== 'jump' && <span className="shrink-0 text-sm text-slate-600">{KIND_LABELS[h.kind]}</span>}
                    </button>
                  );
                })
              )}
            </div>

            <div className="hidden items-center justify-between border-t border-slate-200 lg:flex px-4 py-2 text-xs text-slate-500">
              <span>Use the arrow keys to move and Enter to open</span>
              <span>Esc to close</span>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
