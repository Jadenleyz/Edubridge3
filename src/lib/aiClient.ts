import { requireSupabase } from './supabase';

export interface GeneratedLessonPlan {
  objectives: string;
  content: string;
  resources: string;
  assessment: string;
}

export type LessonPlanSectionKey = keyof GeneratedLessonPlan;

export interface TimetableAiAdjustment {
  class_id: string;
  subject_id: string;
  per_week?: number;
  morning?: boolean;
  double?: boolean;
  teacher_id?: string;
  reason: string;
}

export interface TimetableAiPlan {
  summary: string;
  teacher_max?: number;
  adjustments: TimetableAiAdjustment[];
  notes: string[];
}

async function extractFunctionError(error: unknown, fallback: string): Promise<string> {
  if (error && typeof error === 'object' && 'context' in error) {
    const ctx = (error as { context?: unknown }).context;
    if (ctx && typeof ctx === 'object' && 'text' in ctx && typeof (ctx as Response).text === 'function') {
      try {
        const cloned = typeof (ctx as Response).clone === 'function' ? (ctx as Response).clone() : (ctx as Response);
        const raw = await cloned.text();
        if (raw) {
          try {
            const parsed = JSON.parse(raw) as { error?: string; message?: string };
            if (parsed.error) return parsed.error;
            if (parsed.message) return parsed.message;
          } catch {
            return raw.slice(0, 240);
          }
        }
      } catch {
        // fall through to generic message
      }
    }
  }
  if (error instanceof Error && error.message && !/non-2xx status code/i.test(error.message)) {
    if (/failed to send a request to the edge function|failed to fetch|networkerror/i.test(error.message)) {
      return 'Could not reach the AI service. Check your connection and confirm the ai-assist Edge Function is deployed with this site in ALLOWED_ORIGINS.';
    }
    return error.message;
  }
  return fallback;
}

async function invokeAiAssist<T>(body: Record<string, unknown>, fallbackError: string): Promise<T> {
  const sb = requireSupabase();
  const { data: sessionData } = await sb.auth.getSession();
  if (!sessionData.session?.access_token) {
    throw new Error('Your session has expired. Please sign in again.');
  }

  const { data, error } = await sb.functions.invoke('ai-assist', { body });
  if (error) {
    throw new Error(await extractFunctionError(error, fallbackError));
  }
  if (data && typeof data === 'object' && 'error' in data && (data as { error?: string }).error) {
    throw new Error(String((data as { error: string }).error));
  }
  return data as T;
}

export async function generateLessonPlanDraft(params: {
  schoolId: string;
  className: string;
  subject: string;
  topic: string;
  durationMinutes: number;
  weekNumber: number;
}): Promise<GeneratedLessonPlan> {
  const data = await invokeAiAssist<Partial<GeneratedLessonPlan>>(
    {
      action: 'lesson-plan',
      school_id: params.schoolId,
      className: params.className,
      subject: params.subject,
      topic: params.topic,
      durationMinutes: params.durationMinutes,
      weekNumber: params.weekNumber,
    },
    'Could not generate a lesson plan draft right now.'
  );
  return {
    objectives: data?.objectives || '',
    content: data?.content || '',
    resources: data?.resources || '',
    assessment: data?.assessment || '',
  };
}

export async function regenerateLessonPlanSection(params: {
  schoolId: string;
  className: string;
  subject: string;
  topic: string;
  durationMinutes: number;
  weekNumber: number;
  section: LessonPlanSectionKey;
  existingPlan: Partial<GeneratedLessonPlan>;
}): Promise<string> {
  const data = await invokeAiAssist<{ text?: string }>(
    {
      action: 'lesson-plan',
      school_id: params.schoolId,
      className: params.className,
      subject: params.subject,
      topic: params.topic,
      durationMinutes: params.durationMinutes,
      weekNumber: params.weekNumber,
      section: params.section,
      existingPlan: params.existingPlan,
    },
    'Could not regenerate this section right now.'
  );
  return data?.text || '';
}

export async function fetchTimetableAiSuggestions(schoolId: string, summary: string): Promise<string[]> {
  const data = await invokeAiAssist<{ suggestions?: string[] }>(
    {
      action: 'timetable-suggestions',
      school_id: schoolId,
      summary,
    },
    'Could not generate timetable suggestions right now.'
  );
  return Array.isArray(data?.suggestions) ? data.suggestions : [];
}

/** Asks the AI to review or fix the subject plan before or after a timetable is generated. */
export async function fetchTimetableAiPlan(params: {
  schoolId: string;
  context: string;
  allowed: Array<{ class_id: string; subject_id: string }>;
  allowedTeachers?: string[];
  mode?: 'review' | 'fix';
}): Promise<TimetableAiPlan> {
  const data = await invokeAiAssist<Partial<TimetableAiPlan>>(
    {
      action: 'timetable-plan',
      school_id: params.schoolId,
      context: params.context,
      allowed: params.allowed,
      ...(params.allowedTeachers?.length ? { allowed_teachers: params.allowedTeachers } : {}),
      ...(params.mode ? { mode: params.mode } : {}),
    },
    params.mode === 'fix'
      ? 'Could not fix timetable errors with AI right now.'
      : 'Could not plan the timetable with AI right now.'
  );
  return {
    summary: data?.summary || '',
    ...(typeof data?.teacher_max === 'number' ? { teacher_max: data.teacher_max } : {}),
    adjustments: Array.isArray(data?.adjustments) ? data.adjustments : [],
    notes: Array.isArray(data?.notes) ? data.notes : [],
  };
}
