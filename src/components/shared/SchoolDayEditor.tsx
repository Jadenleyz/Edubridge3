import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { ALL_WEEK_DAYS, type FixedSlot } from '../../lib/schedule';
import { btnPlain } from '../ui/buttons';

/** Turns a day on or off. The last one stays on. */
const withDay = (days: number[], day: number) => {
  if (!days.includes(day)) return [...days, day].sort();
  return days.length === 1 ? days : days.filter((d) => d !== day);
};

export function DayPicker({ label, days, onChange }: { label: string; days: number[]; onChange: (days: number[]) => void }) {
  return (
    <div role="group" aria-label={label} className="grid grid-cols-5 gap-2">
      {ALL_WEEK_DAYS.map((d) => {
        const on = days.includes(d.day);
        return (
          <button
            key={d.day}
            type="button"
            aria-pressed={on}
            aria-label={d.label}
            onClick={() => onChange(withDay(days, d.day))}
            className={`min-h-[44px] rounded-xl border text-sm font-bold ${
              on ? 'border-brand bg-brand text-white' : 'border-slate-400 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            {d.short}
          </button>
        );
      })}
    </div>
  );
}

/** Times with no lesson, such as assembly and lunch. */
export function BreaksEditor({
  slots,
  schoolDays,
  onChange,
}: {
  slots: FixedSlot[];
  schoolDays: number[];
  onChange: (slots: FixedSlot[]) => void;
}) {
  const change = (id: string, patch: Partial<FixedSlot>) => onChange(slots.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  return (
    <div className="space-y-3">
      {slots.map((slot) => (
        <div key={slot.id} className="space-y-3 rounded-xl bg-slate-100 p-4">
          <div className="flex gap-2">
            <input
              type="text"
              aria-label="Name"
              value={slot.name}
              onChange={(e) => change(slot.id, { name: e.target.value })}
              className="field min-w-0 flex-1"
            />
            <button
              type="button"
              aria-label={`Remove ${slot.name}`}
              onClick={() => onChange(slots.filter((s) => s.id !== slot.id))}
              className="flex h-12 w-11 shrink-0 items-center justify-center rounded-xl text-red-700 hover:bg-red-50"
            >
              <Trash2 className="h-5 w-5" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="label">
              From
              <input type="time" value={slot.start} onChange={(e) => change(slot.id, { start: e.target.value })} className="field mt-1.5 w-full" />
            </label>
            <label className="label">
              To
              <input type="time" value={slot.end} onChange={(e) => change(slot.id, { end: e.target.value })} className="field mt-1.5 w-full" />
            </label>
          </div>
          <DayPicker label={`Days for ${slot.name}`} days={slot.days} onChange={(days) => change(slot.id, { days })} />
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange([...slots, { id: `fixed-${Date.now()}`, name: 'Break', start: '10:15', end: '10:35', days: [...schoolDays] }])}
        className={btnPlain}
      >
        <Plus className="h-5 w-5" />
        Add a break
      </button>
    </div>
  );
}
