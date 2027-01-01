import { useEffect, useState } from 'react';
import { levelOfClass, type LevelKey } from '../../lib/school';
import { requireSupabase } from '../../lib/supabase';
import type { SchoolClass, Subject } from '../../types/database';
import { Modal } from '../ui/Primitives';
import { useToast } from '../ui/Toast';

const COMMON = ['English Language', 'Mathematics', 'Basic Science', 'Social Studies', 'Civic Education', 'Computer Studies'];

const JUNIOR = ['English Language', 'Mathematics', 'Basic Science', 'Basic Technology', 'Social Studies', 'Civic Education', 'Business Studies', 'Computer Studies', 'Agricultural Science'];
const EARLY = ['Literacy', 'Numeracy', 'Social Habits', 'Rhymes', 'Creative Arts'];
const USUAL: Record<LevelKey, string[]> = {
  creche: ['Social Habits', 'Rhymes', 'Creative Arts'],
  prenursery: EARLY,
  kg: EARLY,
  nursery: ['Literacy', 'Numeracy', 'Elementary Science', 'Social Habits', 'Rhymes', 'Creative Arts'],
  primary: ['English Language', 'Mathematics', 'Basic Science', 'Social Studies', 'Civic Education', 'Computer Studies', 'Creative Arts', 'Verbal Reasoning', 'Quantitative Reasoning'],
  jss: JUNIOR,
  sss: ['English Language', 'Mathematics', 'Biology', 'Chemistry', 'Physics', 'Economics', 'Government', 'Literature in English', 'Civic Education'],
};

/** Add subjects to every class at once, or edit the list for one class. */
export function ClassSubjectsModal({
  schoolId,
  classes,
  target,
  onClose,
  onSaved,
}: {
  schoolId: string;
  classes: SchoolClass[];
  /** 'all', a class id, or null when closed. */
  target: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { notify } = useToast();
  const [applyTo, setApplyTo] = useState('all');
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (target) setApplyTo(target);
  }, [target]);

  useEffect(() => {
    if (!target) return;
    let live = true;
    setPicked([]);
    setTyped('');
    const sb = requireSupabase();
    void Promise.all([
      sb.from('subjects').select('*').eq('school_id', schoolId).order('name'),
      sb.from('class_subjects').select('class_id, subject_id').eq('school_id', schoolId),
    ]).then(([s, links]) => {
      if (!live) return;
      const error = s.error || links.error;
      if (error) return notify('error', 'Subjects did not load', error.message);
      const list = (s.data as Subject[]) || [];
      setSubjects(list);
      const mine = (links.data || []).filter((l) => l.class_id === applyTo);
      const current = list.filter((x) => mine.some((l) => l.subject_id === x.id)).map((x) => x.name);
      // A class with nothing yet starts with the usual subjects for its level.
      const cls = classes.find((c) => c.id === applyTo);
      setPicked(current.length || !cls ? current : USUAL[levelOfClass(cls)]);
    });
    return () => {
      live = false;
    };
    // classes is only read for the level of the chosen class.
  }, [target, applyTo, schoolId, notify]);

  const names = [...new Set([...subjects.map((s) => s.name), ...COMMON, ...picked])];
  const toggle = (n: string) => setPicked((p) => (p.includes(n) ? p.filter((x) => x !== n) : [...p, n]));

  const save = async (byLevel = false) => {
    setBusy(true);
    try {
      const sb = requireSupabase();
      const chosen = [...picked, ...typed.split(',').map((t) => t.trim()).filter(Boolean)];
      const wanted = [...new Set(byLevel ? classes.flatMap((c) => USUAL[levelOfClass(c)]) : chosen)];
      const known = new Map(subjects.map((s) => [s.name.toLowerCase(), s.id]));
      const missing = wanted.filter((n) => !known.has(n.toLowerCase()));
      if (missing.length) {
        const { data, error } = await sb
          .from('subjects')
          .insert(
            missing.map((name) => ({
              school_id: schoolId,
              name,
              code: `${name.slice(0, 3).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
            }))
          )
          .select('id, name');
        if (error) throw error;
        (data || []).forEach((s) => known.set(s.name.toLowerCase(), s.id));
      }
      const ids = wanted.map((n) => known.get(n.toLowerCase()) as string);
      const classIds = applyTo === 'all' ? classes.map((c) => c.id) : [applyTo];
      const rows = byLevel
        ? classes.flatMap((c) =>
            USUAL[levelOfClass(c)].map((n) => ({ school_id: schoolId, class_id: c.id, subject_id: known.get(n.toLowerCase()) as string }))
          )
        : classIds.flatMap((class_id) => ids.map((subject_id) => ({ school_id: schoolId, class_id, subject_id })));
      if (rows.length) {
        const { error } = await sb.from('class_subjects').upsert(rows, { onConflict: 'class_id,subject_id', ignoreDuplicates: true });
        if (error) throw error;
      }
      // Editing one class: unticked subjects are removed. "All classes" only adds.
      if (applyTo !== 'all') {
        let query = sb.from('class_subjects').delete().eq('class_id', applyTo);
        if (ids.length) query = query.not('subject_id', 'in', `(${ids.join(',')})`);
        const { error } = await query;
        if (error) throw error;
      }
      notify('success', 'Subjects saved');
      onSaved();
      onClose();
    } catch (err) {
      notify('error', 'The subjects were not saved', (err as { message?: string }).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={Boolean(target)} onClose={onClose} title="Subjects">
      <label className="label">
        For
        <select value={applyTo} onChange={(e) => setApplyTo(e.target.value)} className="field mt-1.5 w-full">
          <option value="all">All classes</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} {c.arm}
            </option>
          ))}
        </select>
      </label>
      {applyTo === 'all' && (
        <>
          <button type="button" disabled={busy || !classes.length} onClick={() => void save(true)} className="btn-plain mt-4 w-full">
            Fill every class with usual subjects
          </button>
          <p className="mt-5 font-bold">Or choose them yourself</p>
        </>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {names.map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={picked.includes(n)}
            onClick={() => toggle(n)}
            className={`min-h-[44px] rounded-xl border px-4 text-sm font-bold ${
              picked.includes(n) ? 'border-brand bg-brand text-white' : 'border-slate-400 bg-white text-slate-900'
            }`}
          >
            {n}
          </button>
        ))}
      </div>
      <input
        aria-label="Other subjects"
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        placeholder="Other subjects, separated by commas"
        className="field mt-3 w-full"
      />
      <button
        type="button"
        disabled={busy || !classes.length || (applyTo === 'all' && !picked.length && !typed.trim())}
        onClick={() => void save()}
        className="btn-main mt-4 w-full"
      >
        {busy ? 'Saving' : 'Save subjects'}
      </button>
    </Modal>
  );
}
