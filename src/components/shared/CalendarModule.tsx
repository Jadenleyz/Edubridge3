import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays, Plus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { requireSupabase } from '../../lib/supabase';
import type { SchoolEvent } from '../../types/database';
import { StickyAction } from '../layout/Band';
import { btnMain } from '../ui/buttons';
import { Fold } from '../ui/Fold';
import { List, ListRow } from '../ui/ListRow';
import { EmptyState, Modal, PageHeader, SkeletonRows } from '../ui/Primitives';
import { useToast } from '../ui/Toast';

function toDateTimeLocal(value: string | null | undefined): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value.slice(0, 16);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const TYPE_NAMES: Record<SchoolEvent['event_type'], string> = {
  event: 'School event',
  examination: 'Exam',
  pta: 'PTA meeting',
  holiday: 'Holiday',
  sports: 'Sports',
};
const TIMES = { hour: 'numeric', minute: '2-digit', hour12: true } as const;

/** "School event, 9:00 am, Main hall". An event that starts at midnight lasts all day. */
function eventDetail(ev: SchoolEvent): string {
  const start = new Date(ev.start_at);
  const end = new Date(ev.end_at || ev.start_at);
  const lastsDays = start.toDateString() !== end.toDateString();
  const time = start.getHours() || start.getMinutes() ? start.toLocaleTimeString('en-NG', TIMES) : '';
  return [
    TYPE_NAMES[ev.event_type] || 'School event',
    lastsDays ? `until ${end.toLocaleDateString('en-NG', { weekday: 'long', day: 'numeric', month: 'long' })}` : time,
    ev.location,
  ]
    .filter(Boolean)
    .join(', ');
}

export function CalendarModule({ canManage = false }: { canManage?: boolean }) {
  const { activeSchool, user } = useAuth();
  const { notify } = useToast();

  const [events, setEvents] = useState<SchoolEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [title, setTitle] = useState('');
  const [eventType, setEventType] = useState<'event' | 'examination' | 'holiday' | 'pta' | 'sports'>('event');
  const [startAt, setStartAt] = useState('');
  const [endAt, setEndAt] = useState('');
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');

  const loadEvents = useCallback(async () => {
    if (!activeSchool) return;
    try {
      const sb = requireSupabase();
      const { data, error } = await sb
        .from('school_events')
        .select('*')
        .eq('school_id', activeSchool.id)
        .order('start_at', { ascending: true });
      if (error) throw new Error(error.message);
      setEvents((data as SchoolEvent[]) || []);
    } catch (err) {
      notify('error', 'Could not load the calendar', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [activeSchool, notify]);

  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  const openCreateModal = () => {
    setEditingId(null);
    setTitle('');
    setEventType('event');
    setStartAt('');
    setEndAt('');
    setLocation('');
    setDescription('');
    setModalOpen(true);
  };

  const openEditModal = (ev: SchoolEvent) => {
    setEditingId(ev.id);
    setTitle(ev.title || '');
    setEventType(ev.event_type);
    setStartAt(toDateTimeLocal(ev.start_at));
    setEndAt(toDateTimeLocal(ev.end_at));
    setLocation(ev.location || '');
    setDescription(ev.description || '');
    setModalOpen(true);
  };

  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSchool) return;
    if (endAt && endAt < startAt) {
      notify('error', 'Check the end', 'It is before the start.');
      return;
    }
    setSaving(true);
    try {
      const sb = requireSupabase();
      const payload = {
        title: title.trim(),
        event_type: eventType,
        // The boxes hold the time on this device's clock. Without this it is stored an hour out.
        start_at: new Date(startAt).toISOString(),
        end_at: new Date(endAt || startAt).toISOString(),
        location: location.trim() || null,
        description: description.trim() || null,
      };
      if (editingId) {
        const { error } = await sb
          .from('school_events')
          .update(payload)
          .eq('id', editingId)
          .eq('school_id', activeSchool.id);
        if (error) throw error;
        notify('success', 'Event saved', title.trim());
      } else {
        const { error } = await sb.from('school_events').insert({
          school_id: activeSchool.id,
          created_by: user?.id || null,
          ...payload,
        });
        if (error) throw error;
        notify('success', 'Event added', title.trim());
      }
      setModalOpen(false);
      setEditingId(null);
      setTitle('');
      setDescription('');
      await loadEvents();
    } catch (err) {
      notify('error', 'Could not save the event', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const { months, past } = useMemo(() => {
    const todayStart = new Date().setHours(0, 0, 0, 0);
    const isPast = (ev: SchoolEvent) => new Date(ev.end_at || ev.start_at).getTime() < todayStart;
    const byMonth = new Map<string, SchoolEvent[]>();
    events
      .filter((ev) => !isPast(ev))
      .forEach((ev) => {
        const month = new Date(ev.start_at).toLocaleDateString('en-NG', { month: 'long', year: 'numeric' });
        byMonth.set(month, [...(byMonth.get(month) || []), ev]);
      });
    return { months: [...byMonth], past: events.filter(isPast).reverse() };
  }, [events]);

  const row = (ev: SchoolEvent) => {
    const start = new Date(ev.start_at);
    return (
      <ListRow
        key={ev.id}
        lead={
          <span className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-xl bg-slate-100 text-brand">
            <span className="text-xl font-bold leading-none">{start.getDate()}</span>
            <span className="mt-1 text-[13px] leading-none">{start.toLocaleDateString('en-NG', { weekday: 'short' })}</span>
          </span>
        }
        title={ev.title}
        detail={
          <>
            {eventDetail(ev)}
            {ev.description && <span className="mt-0.5 block whitespace-pre-line">{ev.description}</span>}
          </>
        }
        onClick={canManage ? () => openEditModal(ev) : undefined}
      />
    );
  };

  const addButton = canManage && (
    <button type="button" onClick={openCreateModal} className={btnMain}>
      <Plus className="h-5 w-5" />
      Add an event
    </button>
  );
  const closeModal = () => {
    setModalOpen(false);
    setEditingId(null);
  };

  return (
    <div>
      <PageHeader title="Calendar" actions={addButton || undefined} barActions={null} />

      {loading ? (
        <SkeletonRows rows={4} cols={3} />
      ) : events.length === 0 ? (
        <EmptyState
          icon={CalendarDays}
          title="Nothing on the calendar yet"
          description={
            canManage ? 'Add exams, holidays and PTA meetings. Teachers and parents will see them too.' : 'Exams, holidays and PTA meetings will show here.'
          }
        />
      ) : (
        <div className="max-w-3xl space-y-7">
          {months.length === 0 && <p className="text-slate-600">Nothing coming up.</p>}
          {months.map(([month, list]) => (
            <section key={month}>
              <h2 className="mb-1 text-lg font-bold">{month}</h2>
              <List>{list.map(row)}</List>
            </section>
          ))}
          {past.length > 0 && (
            <Fold title="Past events">
              <List>
                {past.map((ev, i) => {
                  const month = new Date(ev.start_at).toLocaleDateString('en-NG', { month: 'long', year: 'numeric' });
                  const before = i > 0 ? new Date(past[i - 1].start_at).toLocaleDateString('en-NG', { month: 'long', year: 'numeric' }) : '';
                  return (
                    <React.Fragment key={ev.id}>
                      {month !== before && <li className="pb-1 pt-4 text-sm font-bold text-slate-600">{month}</li>}
                      {row(ev)}
                    </React.Fragment>
                  );
                })}
              </List>
            </Fold>
          )}
        </div>
      )}
      {addButton && <StickyAction>{addButton}</StickyAction>}

      <Modal open={modalOpen} onClose={closeModal} title={editingId ? 'Change this event' : 'Add an event'} size="sm">
        <form onSubmit={handleSaveEvent} className="space-y-4">
          <div>
            <label className="label" htmlFor="event-title">What is happening?</label>
            <input id="event-title" type="text" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="PTA meeting" className="field mt-1.5 w-full" />
          </div>
          <div>
            <label className="label" htmlFor="event-type">Kind</label>
            <select id="event-type" value={eventType} onChange={(e) => setEventType(e.target.value as typeof eventType)} className="field mt-1.5 w-full">
              {Object.entries(TYPE_NAMES).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="event-start">Starts</label>
            <input id="event-start" type="datetime-local" required value={startAt} onChange={(e) => setStartAt(e.target.value)} className="field mt-1.5 w-full" />
          </div>
          <Fold title="More details" detail="End, place and a note" startOpen={Boolean(editingId)}>
            <div>
              <label className="label" htmlFor="event-end">Ends</label>
              <input id="event-end" type="datetime-local" value={endAt} onChange={(e) => setEndAt(e.target.value)} className="field mt-1.5 w-full" />
            </div>
            <div>
              <label className="label" htmlFor="event-place">Place</label>
              <input id="event-place" type="text" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="School hall" className="field mt-1.5 w-full" />
            </div>
            <div>
              <label className="label" htmlFor="event-note">Note</label>
              <textarea id="event-note" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} className="field mt-1.5 w-full" />
            </div>
          </Fold>
          <button type="submit" disabled={saving} className="btn-main w-full">
            {saving ? 'Saving' : editingId ? 'Save' : 'Add event'}
          </button>
        </form>
      </Modal>
    </div>
  );
}
