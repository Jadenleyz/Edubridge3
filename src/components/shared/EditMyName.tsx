import { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../ui/Toast';
import { requireSupabase } from '../../lib/supabase';

/** Lets the signed-in person correct the name shown on their account. */
export function EditMyName() {
  const { profile, refreshWorkspace } = useAuth();
  const { notify } = useToast();
  const [name, setName] = useState<string | null>(null);
  if (!profile) return null;

  const save = async () => {
    const full_name = (name || '').trim();
    if (!full_name) return;
    const sb = requireSupabase();
    const { error } = await sb.from('profiles').update({ full_name }).eq('id', profile.id);
    if (error) return notify('error', 'Could not save name', error.message);
    await sb.auth.updateUser({ data: { full_name } });
    await refreshWorkspace();
    setName(null);
    notify('success', 'Name updated');
  };

  if (name === null) {
    return (
      <button type="button" onClick={() => setName(profile.full_name || '')} className="mb-2 min-h-[36px] text-xs font-semibold text-brand hover:underline">
        Edit my name
      </button>
    );
  }
  return (
    <div className="mb-3 flex gap-2">
      <input aria-label="Your name" value={name} onChange={(e) => setName(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-slate-300 px-2 text-sm" />
      <button type="button" onClick={() => void save()} className="min-h-[38px] rounded-lg bg-brand px-3 text-xs font-semibold text-white">Save</button>
    </div>
  );
}
