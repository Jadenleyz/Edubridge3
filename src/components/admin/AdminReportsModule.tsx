import React, { useState } from 'react';
import { CalendarCheck, GraduationCap, Printer, School, Users, Wallet, Award, type LucideIcon } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { formatNaira, formatScore } from '../../lib/formatters';
import { exportTable, downloadTablePdf, type ExportFormat } from '../../lib/exportReport';
import { requireSupabase } from '../../lib/supabase';
import { fetchAllRows } from '../../lib/fetchAll';
import type { Examination, ReportCard, StudentScore } from '../../types/database';
import { BatchReportCardsModal, type BatchReportItem } from '../shared/PrintViews';
import { btnPlain } from '../ui/buttons';
import { List, ListRow } from '../ui/ListRow';
import { Modal, PageHeader } from '../ui/Primitives';
import { useToast } from '../ui/Toast';

interface ReportData {
  headers: string[];
  rows: Array<Array<unknown>>;
}
interface ReportDef {
  id: string;
  title: string;
  desc: string;
  icon: LucideIcon;
  file: string;
  load: () => Promise<ReportData>;
}

const fullName = (p?: { first_name?: string; last_name?: string } | null) =>
  p ? `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim() : '';
const classLabel = (c?: { name?: string; arm?: string } | null) => (c ? `${c.name ?? ''} ${c.arm ?? ''}`.trim() : '');

export function AdminReportsModule() {
  const { activeSchool, settings } = useAuth();
  const { notify } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [chosen, setChosen] = useState<ReportDef | null>(null);
  const [exams, setExams] = useState<Examination[] | null>(null);
  const [batchPack, setBatchPack] = useState<BatchReportItem[] | null>(null);
  const symbol = settings?.currency_symbol || '₦';
  const today = new Date().toISOString().slice(0, 10);

  const sb = () => requireSupabase();
  const sid = () => activeSchool!.id;

  const reports: ReportDef[] = [
    {
      id: 'pop',
      title: 'Students',
      desc: 'Names, numbers, classes and admission dates',
      icon: GraduationCap,
      file: 'population-report',
      load: async () => {
        const data = await fetchAllRows<Record<string, unknown>>(() =>
          sb()
            .from('students')
            .select('admission_number, first_name, last_name, gender, status, admission_date, class:classes(name, arm)')
            .eq('school_id', sid())
            .order('admission_number')
            .order('id')
        );
        return {
          headers: ['Admission No', 'First Name', 'Last Name', 'Gender', 'Class', 'Status', 'Admission Date'],
          rows: data.map((s) => [
            s.admission_number,
            s.first_name,
            s.last_name,
            s.gender,
            classLabel(s.class as never) || 'Unassigned',
            s.status,
            s.admission_date,
          ]),
        };
      },
    },
    {
      id: 'att',
      title: 'Attendance',
      desc: 'Every day marked, for every class',
      icon: CalendarCheck,
      file: 'attendance-report',
      load: async () => {
        const data = await fetchAllRows<Record<string, unknown>>(() =>
          sb()
            .from('attendance')
            .select('attendance_date, status, student:students(admission_number, first_name, last_name), class:classes(name, arm)')
            .eq('school_id', sid())
            .order('attendance_date', { ascending: false })
            .order('id')
        );
        return {
          headers: ['Date', 'Admission No', 'Student', 'Class', 'Status'],
          rows: data.map((a) => {
            const st = a.student as { admission_number?: string; first_name?: string; last_name?: string } | null;
            return [a.attendance_date, st?.admission_number || '', fullName(st), classLabel(a.class as never), a.status];
          }),
        };
      },
    },
    {
      id: 'fin',
      title: 'Fees and debts',
      desc: 'What each student owes and has paid',
      icon: Wallet,
      file: 'financial-report',
      load: async () => {
        const data = await fetchAllRows<Record<string, unknown>>(() =>
          sb()
            .from('student_fees')
            .select('amount_due, amount_paid, status, student:students(admission_number, first_name, last_name), fee_category:fee_categories(name)')
            .eq('school_id', sid())
            .order('id')
        );
        return {
          headers: ['Admission No', 'Student', 'Fee for', 'Amount Due', 'Amount Paid', 'Balance', 'Status'],
          rows: data.map((f) => {
            const st = f.student as { admission_number?: string; first_name?: string; last_name?: string } | null;
            const due = Number(f.amount_due || 0);
            const paid = Number(f.amount_paid || 0);
            return [
              st?.admission_number || '',
              fullName(st),
              (f.fee_category as { name?: string } | null)?.name || '',
              formatNaira(due, symbol),
              formatNaira(paid, symbol),
              formatNaira(Math.max(0, due - paid), symbol),
              f.status,
            ];
          }),
        };
      },
    },
    {
      id: 'acad',
      title: 'Scores and grades',
      desc: 'Every score in every subject',
      icon: Award,
      file: 'academic-performance',
      load: async () => {
        const data = await fetchAllRows<Record<string, unknown>>(() =>
          sb()
            .from('student_scores')
            .select('ca1_score, ca2_score, exam_score, total_score, grade, student:students(admission_number, first_name, last_name), subject:subjects(name), class:classes(name, arm)')
            .eq('school_id', sid())
            .order('id')
        );
        return {
          headers: ['Admission No', 'Student', 'Class', 'Subject', 'CA1', 'CA2', 'Exam', 'Total', 'Grade'],
          rows: data.map((sc) => {
            const st = sc.student as { admission_number?: string; first_name?: string; last_name?: string } | null;
            return [
              st?.admission_number || '',
              fullName(st),
              classLabel(sc.class as never),
              (sc.subject as { name?: string } | null)?.name || '',
              formatScore(sc.ca1_score as number | string | null | undefined),
              formatScore(sc.ca2_score as number | string | null | undefined),
              formatScore(sc.exam_score as number | string | null | undefined),
              formatScore(sc.total_score as number | string | null | undefined),
              sc.grade || '',
            ];
          }),
        };
      },
    },
    {
      id: 'tch',
      title: 'Teachers',
      desc: 'Names, phone numbers and qualifications',
      icon: Users,
      file: 'teacher-directory',
      load: async () => {
        const data = await fetchAllRows<Record<string, unknown>>(() =>
          sb()
            .from('teachers')
            .select('staff_number, first_name, last_name, email, phone, qualification, specialization, is_active')
            .eq('school_id', sid())
            .order('staff_number')
            .order('id')
        );
        return {
          headers: ['Staff No', 'Full Name', 'Email', 'Phone', 'Qualification', 'Specialization', 'Status'],
          rows: data.map((t) => [
            t.staff_number,
            fullName(t as never),
            t.email,
            t.phone || '',
            t.qualification || '',
            t.specialization || '',
            t.is_active ? 'Active' : 'Inactive',
          ]),
        };
      },
    },
  ];

  const run = async (r: ReportDef, format: ExportFormat) => {
    if (!activeSchool) return;
    setBusy(r.id);
    try {
      const { headers, rows } = await r.load();
      await exportTable(format, {
        filename: `${r.file}-${today}`,
        title: r.title,
        subtitle: r.desc,
        schoolName: activeSchool.name,
        headers,
        rows,
      });
      setChosen(null);
      notify('success', `${r.title} downloaded`, `${rows.length} line${rows.length === 1 ? '' : 's'}.`);
    } catch (e) {
      notify('error', 'Could not make the file', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const downloadSummary = async () => {
    if (!activeSchool) return;
    setBusy('summary');
    try {
      const [students, teachers, classes, fees, pays] = await Promise.all([
        fetchAllRows<Record<string, unknown>>(() => sb().from('students').select('id').eq('school_id', sid()).eq('status', 'active').order('id')),
        fetchAllRows<Record<string, unknown>>(() => sb().from('teachers').select('id').eq('school_id', sid()).eq('is_active', true).order('id')),
        fetchAllRows<Record<string, unknown>>(() => sb().from('classes').select('id').eq('school_id', sid()).order('id')),
        fetchAllRows<Record<string, unknown>>(() => sb().from('student_fees').select('amount_due, amount_paid').eq('school_id', sid()).order('id')),
        fetchAllRows<Record<string, unknown>>(() => sb().from('payments').select('amount').eq('school_id', sid()).eq('verification_status', 'verified').order('id')),
      ]);
      const due = fees.reduce((a, f) => a + Number(f.amount_due || 0), 0);
      const paid = fees.reduce((a, f) => a + Number(f.amount_paid || 0), 0);
      const collected = pays.reduce((a, p) => a + Number(p.amount || 0), 0);
      await downloadTablePdf({
        filename: `school-summary-${today}`,
        title: 'School summary',
        subtitle: 'Numbers for the whole school',
        schoolName: activeSchool.name,
        headers: ['Measure', 'Value'],
        rows: [
          ['Students', students.length],
          ['Teachers', teachers.length],
          ['Classes', classes.length],
          ['Fees to pay', formatNaira(due, symbol)],
          ['Fees received', formatNaira(collected, symbol)],
          ['Left to pay', formatNaira(Math.max(0, due - paid), symbol)],
        ],
      });
      notify('success', 'Summary downloaded');
    } catch (e) {
      notify('error', 'Could not make the file', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusy(null);
    }
  };

  /** Report cards are printed one exam at a time, so the pack stays a sensible size. */
  const chooseExam = async () => {
    if (!activeSchool) return;
    setBusy('exams');
    try {
      const { data, error } = await sb().from('examinations').select('*').eq('school_id', sid()).order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      setExams((data as Examination[]) || []);
    } catch (e) {
      notify('error', 'Could not load the exams', e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(null);
    }
  };

  const openPack = async (exam: Examination) => {
    setBusy(exam.id);
    try {
      const [cards, scores] = await Promise.all([
        fetchAllRows<ReportCard>(() =>
          sb()
            .from('report_cards')
            .select('*, student:students(*), class:classes(*), examination:examinations(*)')
            .eq('school_id', sid())
            .eq('examination_id', exam.id)
            .order('class_id')
            .order('average_score', { ascending: false })
            .order('id')
        ),
        fetchAllRows<StudentScore>(() =>
          sb().from('student_scores').select('*, subject:subjects(name, code)').eq('school_id', sid()).eq('examination_id', exam.id).order('id')
        ),
      ]);
      if (cards.length === 0) {
        notify('info', 'No report cards for this exam yet', 'Publish the results first.');
        return;
      }
      const byStudent = new Map<string, StudentScore[]>();
      scores.forEach((sc) => {
        const list = byStudent.get(sc.student_id);
        if (list) list.push(sc);
        else byStudent.set(sc.student_id, [sc]);
      });
      setExams(null);
      setBatchPack(cards.map((card) => ({ card, scores: byStudent.get(card.student_id) || [] })));
    } catch (e) {
      notify('error', 'Could not get the report cards', e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div>
      <PageHeader title="Reports" subtitle="Download or print" barActions={null} />
      <List columns>
        {reports.map((r) => (
          <ListRow key={r.id} icon={r.icon} title={r.title} detail={r.desc} onClick={() => setChosen(r)} />
        ))}
        <ListRow
          icon={Printer}
          title="Report cards to print"
          detail={busy === 'exams' ? 'Opening' : 'Every student for one exam, one on each page'}
          onClick={() => void chooseExam()}
        />
        <ListRow
          icon={School}
          title="School summary"
          detail={busy === 'summary' ? 'Getting it ready' : 'One page with the main numbers'}
          onClick={() => busy !== 'summary' && void downloadSummary()}
        />
      </List>

      <Modal open={Boolean(chosen)} onClose={() => setChosen(null)} title={chosen?.title || ''} subtitle={chosen?.desc} size="sm">
        {chosen && (
          <div className="space-y-3">
            <button type="button" disabled={busy === chosen.id} onClick={() => void run(chosen, 'pdf')} className="btn-main w-full">
              {busy === chosen.id ? 'Getting it ready' : 'Download PDF to print'}
            </button>
            <button type="button" disabled={busy === chosen.id} onClick={() => void run(chosen, 'csv')} className={`${btnPlain} w-full`}>
              Download for Excel
            </button>
          </div>
        )}
      </Modal>

      <Modal open={exams !== null} onClose={() => setExams(null)} title="Which exam?" size="sm">
        {exams?.length === 0 ? (
          <p className="text-slate-600">No exams yet. Add one in Results.</p>
        ) : (
          <List>
            {exams?.map((ex) => (
              <ListRow key={ex.id} title={ex.title} side={busy === ex.id ? 'Opening' : undefined} onClick={() => void openPack(ex)} />
            ))}
          </List>
        )}
      </Modal>

      <BatchReportCardsModal
        open={Boolean(batchPack)}
        onClose={() => setBatchPack(null)}
        school={activeSchool}
        items={batchPack || []}
        showRankings={settings?.show_class_rankings !== false}
        gradingScale={settings?.grading_scale}
        title="Report cards to print"
      />
    </div>
  );
}
