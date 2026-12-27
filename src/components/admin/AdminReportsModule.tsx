import React, { useState } from 'react';
import { Download, FileSpreadsheet, FileText, Printer } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { formatNaira, formatScore } from '../../lib/formatters';
import { exportTable, downloadTablePdf, type ExportFormat } from '../../lib/exportReport';
import { requireSupabase } from '../../lib/supabase';
import { fetchAllRows } from '../../lib/fetchAll';
import type { ReportCard, StudentScore } from '../../types/database';
import { BatchReportCardsModal, type BatchReportItem } from '../shared/PrintViews';
import { PageHeader } from '../ui/Primitives';
import { useToast } from '../ui/Toast';

interface ReportData {
  headers: string[];
  rows: Array<Array<unknown>>;
}
interface ReportDef {
  id: string;
  title: string;
  desc: string;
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
  const [formats, setFormats] = useState<Record<string, ExportFormat>>({});
  const [batchPack, setBatchPack] = useState<BatchReportItem[] | null>(null);
  const symbol = settings?.currency_symbol || '₦';
  const today = new Date().toISOString().slice(0, 10);

  const sb = () => requireSupabase();
  const sid = () => activeSchool!.id;

  const reports: ReportDef[] = [
    {
      id: 'pop',
      title: 'Student Population Report',
      desc: 'Complete enrolled roster with admission numbers, gender, class arms, and status.',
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
      title: 'Attendance Report',
      desc: 'Daily attendance register history across all classes and dates.',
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
      title: 'Financial & Debtors Report',
      desc: 'Termly fee invoices, verified Naira inflows, and outstanding balances.',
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
      title: 'Academic Performance Report',
      desc: 'CA1, CA2, Exam totals, and WAEC grades across subjects and classes.',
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
      title: 'Teacher Responsibility Report',
      desc: 'Active teaching staff directory, qualifications, and specializations.',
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

  const run = async (r: ReportDef) => {
    if (!activeSchool) return;
    const format = formats[r.id] || 'pdf';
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
      notify('success', `${r.title} exported`, `${rows.length} rows saved as ${format.toUpperCase()}.`);
    } catch (e) {
      notify('error', 'Export failed', e instanceof Error ? e.message : 'Please try again.');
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
        title: 'School Summary Report',
        subtitle: 'Key figures from live school records',
        schoolName: activeSchool.name,
        headers: ['Measure', 'Value'],
        rows: [
          ['Active students', students.length],
          ['Active teachers', teachers.length],
          ['Classes', classes.length],
          ['Total fees invoiced', formatNaira(due, symbol)],
          ['Verified fees collected', formatNaira(collected, symbol)],
          ['Outstanding balance', formatNaira(Math.max(0, due - paid), symbol)],
        ],
      });
      notify('success', 'Summary PDF downloaded');
    } catch (e) {
      notify('error', 'Export failed', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const openPublishedBatchPack = async () => {
    if (!activeSchool) return;
    setBusy('batch-pack');
    try {
      const [cardsRes, scoresRes] = await Promise.all([
        sb()
          .from('report_cards')
          .select('*, student:students(*), class:classes(*), examination:examinations(*)')
          .eq('school_id', sid())
          .order('average_score', { ascending: false })
          .limit(120),
        sb()
          .from('student_scores')
          .select('*, subject:subjects(name, code)')
          .eq('school_id', sid()),
      ]);
      if (cardsRes.error) throw cardsRes.error;
      const cards = (cardsRes.data as ReportCard[]) || [];
      if (cards.length === 0) {
        notify('info', 'No published report cards yet', 'Publish an examination in Academics & Exams first.');
        return;
      }
      const scores = (scoresRes.data as StudentScore[]) || [];
      setBatchPack(
        cards.map((card) => ({
          card,
          scores: scores.filter((sc) => sc.examination_id === card.examination_id && sc.student_id === card.student_id),
        }))
      );
    } catch (e) {
      notify('error', 'Could not prepare batch pack', e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="Reports & Data Exports"
        subtitle="Download the school reports you need. Choose a report and its format."
        actions={
          <button
            type="button"
            disabled={busy === 'summary'}
            onClick={downloadSummary}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <FileText className="h-3.5 w-3.5" />
            <span>{busy === 'summary' ? 'Preparing…' : 'Download Summary'}</span>
          </button>
        }
      />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {reports.map((c) => {
          const format = formats[c.id] || 'pdf';
          return (
            <div key={c.id} className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5">
              <div>
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                  <FileSpreadsheet className="h-5 w-5" />
                </div>
                <h3 className="mt-4 text-base font-bold text-slate-900">{c.title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{c.desc}</p>
              </div>
              <div className="mt-5 space-y-2">
                <div role="radiogroup" aria-label={`${c.title} format`} className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
                  {(['pdf', 'csv'] as ExportFormat[]).map((f) => (
                    <button
                      key={f}
                      type="button"
                      role="radio"
                      aria-checked={format === f}
                      onClick={() => setFormats((p) => ({ ...p, [c.id]: f }))}
                      className={`min-h-[36px] rounded-md text-xs font-semibold uppercase transition ${
                        format === f ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={busy === c.id}
                  onClick={() => run(c)}
                  className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{busy === c.id ? `Preparing ${format.toUpperCase()}…` : `Download ${format.toUpperCase()}`}</span>
                </button>
              </div>
            </div>
          );
        })}

        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5">
          <div>
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
              <Printer className="h-5 w-5" />
            </div>
            <h3 className="mt-4 text-base font-bold text-slate-900">Batch Report Card Print Pack</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              Combine all published student report sheets into one print-ready pack, automatically page-broken one per student.
            </p>
          </div>
          <div className="mt-5">
            <button
              type="button"
              disabled={busy === 'batch-pack'}
              onClick={openPublishedBatchPack}
              className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>{busy === 'batch-pack' ? 'Preparing Pack…' : 'Open Print Pack'}</span>
            </button>
          </div>
        </div>
      </div>

      <BatchReportCardsModal
        open={Boolean(batchPack)}
        onClose={() => setBatchPack(null)}
        school={activeSchool}
        items={batchPack || []}
        showRankings={settings?.show_class_rankings !== false}
        gradingScale={settings?.grading_scale}
        title="Published Student Report Cards Pack"
      />
    </div>
  );
}
