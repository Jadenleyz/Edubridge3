import React, { useCallback, useEffect, useState } from 'react';
import { CalendarDays, MapPin, Pencil, Plus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { formatDateTime } from '../../lib/formatters';
import { requireSupabase } from '../../lib/supabase';
import type { SchoolEvent } from '../../types/database';
import { EmptyState, Modal, PageHeader, SkeletonRows } from '../ui/Primitives';
import { useToast } from '../ui/Toast';

function toDateTimeLocal(value: string | null | undefined): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value.slice(0, 16);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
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
    setLoading(true);
    try {
      const sb = requireSupabase();
      const { data } = await sb
        .from('school_events')
        .select('*')
        .eq('school_id', activeSchool.id)
        .order('start_at', { ascending: true });
      setEvents((data as SchoolEvent[]) || []);
    } finally {
      setLoading(false);
    }
  }, [activeSchool]);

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
    setSaving(true);
    try {
      const sb = requireSupabase();
      const payload = {
        title: title.trim(),
        event_type: eventType,
        start_at: startAt,
        end_at: endAt || startAt,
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
        notify('success', 'Event updated', title.trim());
      } else {
        const { error } = await sb.from('school_events').insert({
          school_id: activeSchool.id,
          created_by: user?.id || null,
          ...payload,
        });
        if (error) throw error;
        notify('success', 'Event scheduled', title.trim());
      }
      setModalOpen(false);
      setEditingId(null);
      setTitle('');
      setDescription('');
      await loadEvents();
    } catch (err) {
      notify('error', editingId ? 'Failed to update event' : 'Failed to create event', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="School Academic Calendar"
        subtitle="Examinations, holidays, Parent-Teacher Association (PTA) meetings, and school events."
        actions={
          canManage ? (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" />
              <span>Add Event</span>
            </button>
          ) : undefined
        }
      />

      {loading ? (
        <SkeletonRows rows={4} cols={3} />
      ) : events.length === 0 ? (
        <EmptyState
          icon={CalendarDays}
          title="No upcoming calendar events"
          description="Examination dates, mid-term breaks, and PTA meetings added to the calendar appear here."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {events.map((ev) => (
            <div key={ev.id} className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-blue-700">{ev.event_type}</p>
                  <h3 className="mt-1 text-base font-bold text-slate-900">{ev.title}</h3>
                </div>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => openEditModal(ev)}
                    className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>Edit</span>
                  </button>
                )}
              </div>
              <p className="mt-2 font-mono text-xs text-slate-600">{formatDateTime(ev.start_at)}</p>
              {ev.location && (
                <p className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-500">
                  <MapPin className="h-3.5 w-3.5" />
                  <span>{ev.location}</span>
                </p>
              )}
              {ev.description && <p className="mt-2 text-xs text-slate-600">{ev.description}</p>}
            </div>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingId(null);
        }}
        title={editingId ? 'Update School Event' : 'Schedule School Event'}
      >
        <form onSubmit={handleSaveEvent} className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-700">Event Title</label>
            <input type="text" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Second Term PTA Meeting" className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Event Type</label>
              <select value={eventType} onChange={(e) => setEventType(e.target.value as typeof eventType)} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm">
                <option value="event">School Event</option>
                <option value="examination">Examination</option>
                <option value="pta">PTA Meeting</option>
                <option value="holiday">Holiday / Break</option>
                <option value="sports">Inter-House Sports</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Location</label>
              <input type="text" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Main Assembly Hall" className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Starts</label>
              <input type="datetime-local" required value={startAt} onChange={(e) => setStartAt(e.target.value)} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Ends</label>
              <input type="datetime-local" value={endAt} onChange={(e) => setEndAt(e.target.value)} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Description</label>
            <textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-3 text-sm" />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setModalOpen(false);
                setEditingId(null);
              }}
              className="min-h-[40px] rounded-lg border border-slate-200 px-4 text-xs"
            >
              Cancel
            </button>
            <button type="submit" disabled={saving} className="min-h-[40px] rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white">
              {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Add Event'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
