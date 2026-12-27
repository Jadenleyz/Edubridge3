import { requireSupabase } from './supabase';

const PREFIX = 'EDB';

/**
 * Returns the next `count` sequential admission numbers for a school, e.g.
 * EDB/26/0001, EDB/26/0002 ... The highest number already used this year is
 * looked up, so numbers never repeat and keep counting up. The database's
 * UNIQUE (school_id, admission_number) rule still protects against two admins
 * registering at the exact same moment.
 */
export async function nextAdmissionNumbers(schoolId: string, count = 1): Promise<string[]> {
  const yy = new Date().getFullYear().toString().slice(-2);
  const stem = `${PREFIX}/${yy}/`;
  let highest = 0;
  try {
    const sb = requireSupabase();
    const { data } = await sb
      .from('students')
      .select('admission_number')
      .eq('school_id', schoolId)
      .like('admission_number', `${stem}%`)
      .order('admission_number', { ascending: false })
      .limit(50);
    (data || []).forEach((row: { admission_number: string }) => {
      const n = Number(row.admission_number.slice(stem.length));
      if (Number.isFinite(n) && n > highest) highest = n;
    });
  } catch {
    // Offline or blocked: fall back to a time-based suffix so the form still works.
    highest = Number(Date.now().toString().slice(-4));
  }
  return Array.from({ length: count }, (_, i) => `${stem}${String(highest + i + 1).padStart(4, '0')}`);
}
