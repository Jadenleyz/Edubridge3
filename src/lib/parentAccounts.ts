import { requireSupabase } from './supabase';

export interface ParentLogin {
  name: string;
  email: string;
  phone: string;
  password: string; // empty when the parent already had an account
  children: string[]; // student names
  status: 'created' | 'linked' | 'failed';
  error?: string;
}

/** Readable temporary password with no look-alike characters (no 0/O, 1/l/I). */
export function generateTempPassword(length = 10): string {
  const chars = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint32Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

/**
 * Creates (or finds) the parent's login and links it to the given students in one call.
 * Siblings sharing a guardian email end up under a single parent account.
 */
export async function provisionParentForStudents(args: {
  schoolId: string;
  name: string;
  email: string;
  phone: string;
  studentIds: string[];
  studentNames: string[];
  password?: string;
}): Promise<ParentLogin> {
  const password = args.password?.trim() || generateTempPassword();
  const base = { name: args.name, email: args.email, phone: args.phone, children: args.studentNames };
  try {
    const sb = requireSupabase();
    const { data, error } = await sb.functions.invoke('provision-school-user', {
      body: {
        school_id: args.schoolId,
        role: 'parent',
        email: args.email,
        full_name: args.name,
        phone: args.phone || undefined,
        temporary_password: password,
        student_ids: args.studentIds,
      },
    });
    if (error || data?.error) throw new Error(data?.error || error?.message || 'Provisioning failed');
    const created = data?.account_created !== false;
    return { ...base, password: created ? password : '', status: created ? 'created' : 'linked' };
  } catch (err) {
    return { ...base, password: '', status: 'failed', error: err instanceof Error ? err.message : 'Provisioning failed' };
  }
}
