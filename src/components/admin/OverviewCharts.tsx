import React from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatNaira } from '../../lib/formatters';

const compactNumber = (n: number) =>
  new Intl.NumberFormat('en-NG', { notation: 'compact', maximumFractionDigits: 1 }).format(n);

export interface OverviewChartData {
  enrolmentTrend: Array<{ month: string; students: number }>;
  attendanceTrend: Array<{ date: string; present: number; absent: number; late: number }>;
  feeTrend: Array<{ month: string; amount: number }>;
  classPerformance: Array<{ name: string; average: number }>;
  subjectPerformance: Array<{ subject: string; average: number }>;
}

function ChartEmpty({ message }: { message: string }) {
  return (
    <div className="flex h-full items-center justify-center rounded-xl bg-slate-100 px-4 text-center text-sm text-slate-600">
      {message}
    </div>
  );
}

function CompactCategoryTick({ x = 0, y = 0, payload }: { x?: number; y?: number; payload?: { value?: string } }) {
  const label = String(payload?.value ?? '');
  const compact = label.length > 15 ? `${label.slice(0, 14).trim()}…` : label;
  return (
    <g transform={`translate(${x},${y})`}>
      <text x={-8} y={4} textAnchor="end" fill="#64748B" fontSize={11}>
        {compact}
      </text>
    </g>
  );
}

export function OverviewCharts({
  data,
  symbol,
  brandColor,
  accentColor,
}: {
  data: OverviewChartData;
  symbol: string;
  brandColor: string;
  accentColor: string;
}) {
  return (
    <>
      <div className="mt-6 grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
        <section className="min-w-0 border-t border-slate-200 pt-5">
          <h2 className="text-lg font-bold">Number of students</h2>
          <p className="text-sm text-slate-600">Students at the end of each month</p>
          <div className="mt-4 h-64">
            {data.enrolmentTrend.some((p) => p.students > 0) ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.enrolmentTrend} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748B' }} interval="preserveStartEnd" padding={{ left: 12, right: 12 }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748B' }} allowDecimals={false} width={36} />
                  <Tooltip formatter={(v) => [String(v), 'Students']} />
                  <Area
                    type="monotone"
                    dataKey="students"
                    name="Students"
                    stroke={brandColor}
                    fill={brandColor}
                    fillOpacity={0.14}
                    strokeWidth={2}
                    dot={{ r: 3, fill: brandColor }}
                    activeDot={{ r: 5 }}
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <ChartEmpty message="Enroll students to track cumulative intake trends." />
            )}
          </div>
        </section>

        <section className="min-w-0 border-t border-slate-200 pt-5">
          <h2 className="text-lg font-bold">Attendance</h2>
          <p className="text-sm text-slate-600">Here, late and absent each day</p>
          <div className="mt-4 h-64">
            {data.attendanceTrend.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.attendanceTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748B' }} allowDecimals={false} width={36} />
                  <Tooltip />
                  <Bar dataKey="present" name="Present" fill="#16A34A" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="late" name="Late" fill="#D97706" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="absent" name="Absent" fill="#DC2626" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <ChartEmpty message="No attendance registers submitted yet." />
            )}
          </div>
        </section>

        <section className="min-w-0 border-t border-slate-200 pt-5">
          <h2 className="text-lg font-bold">Fees paid ({symbol})</h2>
          <p className="text-sm text-slate-600">Payments each month</p>
          <div className="mt-4 h-64">
            {data.feeTrend.some((p) => p.amount > 0) ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.feeTrend} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748B' }} interval="preserveStartEnd" padding={{ left: 12, right: 12 }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748B' }} width={48} tickFormatter={(v) => compactNumber(Number(v))} />
                  <Tooltip formatter={(v) => [formatNaira(Number(v ?? 0), symbol), 'Collected']} />
                  <Area type="monotone" dataKey="amount" name="Collected" stroke="#16A34A" fill="#DCFCE7" strokeWidth={2} dot={{ r: 3, fill: '#16A34A' }} activeDot={{ r: 5 }} isAnimationActive={false} />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <ChartEmpty message="Verified fee collections will appear here." />
            )}
          </div>
        </section>

        <section className="min-w-0 border-t border-slate-200 pt-5">
          <h2 className="text-lg font-bold">How each class is doing</h2>
          <p className="text-sm text-slate-600">Average score in each class, out of 100</p>
          <div className="mt-4" style={{ height: Math.max(240, data.classPerformance.length * 34 + 32) }}>
            {data.classPerformance.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.classPerformance} layout="vertical" margin={{ top: 4, right: 12, bottom: 4, left: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 10, fill: '#64748B' }} />
                  <YAxis type="category" dataKey="name" width={92} interval={0} tick={<CompactCategoryTick />} />
                  <Tooltip formatter={(value) => [`${Number(value).toFixed(1)}%`, 'Class average']} />
                  <Bar dataKey="average" name="Avg Score" fill={brandColor} radius={[0, 4, 4, 0]} barSize={18} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <ChartEmpty message="Record examination scores to compare class averages." />
            )}
          </div>
        </section>
      </div>

      <section className="mt-4 min-w-0 border-t border-slate-200 pt-5">
        <h2 className="text-lg font-bold">How each subject is going</h2>
        <p className="text-sm text-slate-600">Average score in each subject, out of 100</p>
        <div className="mt-4" style={{ height: Math.max(260, data.subjectPerformance.length * 34 + 32) }}>
          {data.subjectPerformance.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.subjectPerformance} layout="vertical" margin={{ top: 4, right: 12, bottom: 4, left: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 10, fill: '#64748B' }} />
                <YAxis type="category" dataKey="subject" width={104} interval={0} tick={<CompactCategoryTick />} />
                <Tooltip formatter={(value) => [`${Number(value).toFixed(1)}%`, 'Subject average']} />
                <Bar dataKey="average" name="Subject Avg" fill={accentColor} radius={[0, 4, 4, 0]} barSize={18} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <ChartEmpty message="Subject averages will populate once CA/Exam scores are entered." />
          )}
        </div>
      </section>
    </>
  );
}
