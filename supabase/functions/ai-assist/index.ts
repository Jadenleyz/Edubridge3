// Authenticated AI helper Edge Function (lesson plans & timetable planning/suggestions).
// Uses Gemini generateContent REST API with GEMINI_API_KEY stored as a Supabase secret.
import { ADMIN_ROLES, adminClient, authenticate, corsHeaders, isUuid, json } from '../_shared/http.ts';

const PRIMARY_MODEL = 'gemini-helium';
const BACKUP_MODEL = 'gemini-3.5-flash-lite';
const PRIMARY_TIMEOUT_MS = 60_000;
const BACKUP_TIMEOUT_MS = 45_000;

type AiAction = 'lesson-plan' | 'timetable-suggestions' | 'timetable-plan';
const VALID_ACTIONS = new Set<AiAction>(['lesson-plan', 'timetable-suggestions', 'timetable-plan']);
const VALID_SECTIONS = new Set(['objectives', 'content', 'resources', 'assessment']);

function cleanText(value: unknown, maxLen = 400): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\0/g, '').trim().slice(0, maxLen);
}

/** Converts a JSON Schema object into Gemini generateContent responseSchema format. */
function toGeminiSchema(node: unknown): Record<string, unknown> {
  if (!node || typeof node !== 'object') return {};
  const src = node as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(src)) {
    if (k === 'additionalProperties') continue;
    if (k === 'type' && typeof v === 'string') {
      out.type = v.toUpperCase();
    } else if (k === 'properties' && v && typeof v === 'object') {
      const props: Record<string, unknown> = {};
      for (const [pk, pv] of Object.entries(v as Record<string, unknown>)) {
        props[pk] = toGeminiSchema(pv);
      }
      out.properties = props;
    } else if (k === 'items' && v && typeof v === 'object') {
      out.items = toGeminiSchema(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

class GeminiCallError extends Error {
  status: number;
  shouldFallback: boolean;
  userMessage: string;
  constructor(message: string, opts: { status: number; shouldFallback: boolean; userMessage: string }) {
    super(message);
    this.status = opts.status;
    this.shouldFallback = opts.shouldFallback;
    this.userMessage = opts.userMessage;
  }
}

function isBadApiKeyResponse(status: number, bodyText: string): boolean {
  if (status === 401 || status === 403) return true;
  if (status === 400 && /api[_ ]?key.*(not valid|invalid|expired|missing)|API_KEY_INVALID/i.test(bodyText)) {
    return true;
  }
  return false;
}

function sanitizeLogText(text: string, apiKey: string): string {
  const scrubbed = apiKey ? text.split(apiKey).join('[REDACTED]') : text;
  return scrubbed.slice(0, 600);
}

async function callSingleModel<T>(opts: {
  model: string;
  apiKey: string;
  action: AiAction;
  systemInstruction: string;
  prompt: string;
  schema: Record<string, unknown>;
  timeoutMs: number;
}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs);

  const generationConfig: Record<string, unknown> = {
    responseMimeType: 'application/json',
    responseSchema: toGeminiSchema(opts.schema),
  };

  if (opts.model === PRIMARY_MODEL) {
    generationConfig.thinkingConfig = {
      thinkingLevel: opts.action === 'timetable-plan' ? 'medium' : 'low',
    };
  } else if (opts.action === 'timetable-plan') {
    generationConfig.thinkingConfig = {
      thinkingLevel: 'medium',
    };
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(opts.model)}:generateContent`;

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': opts.apiKey,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: opts.systemInstruction }],
        },
        contents: [
          {
            role: 'user',
            parts: [{ text: opts.prompt }],
          },
        ],
        generationConfig,
      }),
      signal: controller.signal,
    });

    const rawBody = await res.text();
    if (!res.ok) {
      const safeErr = sanitizeLogText(rawBody, opts.apiKey);
      if (isBadApiKeyResponse(res.status, rawBody)) {
        throw new GeminiCallError(`Gemini key rejected (${res.status}): ${safeErr}`, {
          status: 502,
          shouldFallback: false,
          userMessage: 'The AI service API key is invalid or unauthorized. Please ask the administrator to check GEMINI_API_KEY in Supabase secrets.',
        });
      }
      if (res.status === 404) {
        throw new GeminiCallError(`Gemini model not found (${opts.model}, 404): ${safeErr}`, {
          status: 502,
          shouldFallback: true,
          userMessage: 'The requested AI model was not found. Please try again later.',
        });
      }
      if (res.status === 429) {
        throw new GeminiCallError(`Gemini quota exceeded (${opts.model}, 429): ${safeErr}`, {
          status: 429,
          shouldFallback: true,
          userMessage: 'AI usage quota is temporarily exceeded. Please wait a moment and try again.',
        });
      }
      if (res.status >= 500) {
        throw new GeminiCallError(`Gemini server error (${opts.model}, ${res.status}): ${safeErr}`, {
          status: 502,
          shouldFallback: true,
          userMessage: 'The AI service is temporarily unavailable. Please try again shortly.',
        });
      }
      throw new GeminiCallError(`Gemini error (${opts.model}, ${res.status}): ${safeErr}`, {
        status: 502,
        shouldFallback: false,
        userMessage: 'The AI service could not complete this request. Please try again.',
      });
    }

    let envelope: {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };
    try {
      envelope = JSON.parse(rawBody);
    } catch {
      throw new GeminiCallError(`Gemini returned invalid JSON envelope (${opts.model})`, {
        status: 502,
        shouldFallback: true,
        userMessage: 'The AI service returned an unreadable response. Please try again.',
      });
    }

    const parts = envelope.candidates?.[0]?.content?.parts ?? [];
    const text = parts
      .map((p) => (typeof p?.text === 'string' ? p.text : ''))
      .join('')
      .trim();

    if (!text) {
      throw new GeminiCallError(`Gemini returned empty output (${opts.model})`, {
        status: 502,
        shouldFallback: true,
        userMessage: 'The AI service returned an empty response. Please try again.',
      });
    }

    try {
      return JSON.parse(text) as T;
    } catch {
      throw new GeminiCallError(`Gemini output was not valid JSON (${opts.model})`, {
        status: 502,
        shouldFallback: true,
        userMessage: 'The AI service returned an invalid format. Please try again.',
      });
    }
  } catch (err) {
    if (err instanceof GeminiCallError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new GeminiCallError(`Gemini timeout after ${opts.timeoutMs}ms (${opts.model})`, {
        status: 504,
        shouldFallback: true,
        userMessage: 'The AI service took too long to respond. Please try again.',
      });
    }
    const msg = err instanceof Error ? err.message : String(err);
    throw new GeminiCallError(`Gemini network error (${opts.model}): ${sanitizeLogText(msg, opts.apiKey)}`, {
      status: 502,
      shouldFallback: true,
      userMessage: 'Could not reach the AI service right now. Please try again.',
    });
  } finally {
    clearTimeout(timer);
  }
}

async function generateJsonWithFallback<T>(opts: {
  apiKey: string;
  action: AiAction;
  systemInstruction: string;
  prompt: string;
  schema: Record<string, unknown>;
}): Promise<T> {
  try {
    const result = await callSingleModel<T>({
      ...opts,
      model: PRIMARY_MODEL,
      timeoutMs: PRIMARY_TIMEOUT_MS,
    });
    console.info(`[ai-assist] action=${opts.action} model=${PRIMARY_MODEL} fallback=false`);
    return result;
  } catch (primaryErr) {
    const pErr =
      primaryErr instanceof GeminiCallError
        ? primaryErr
        : new GeminiCallError(String(primaryErr), {
            status: 502,
            shouldFallback: true,
            userMessage: 'The AI service is unavailable right now. Please try again.',
          });

    if (!pErr.shouldFallback) {
      console.error(`[ai-assist] action=${opts.action} model=${PRIMARY_MODEL} fatal: ${pErr.message}`);
      throw pErr;
    }

    console.warn(`[ai-assist] action=${opts.action} primary=${PRIMARY_MODEL} failed, falling back to ${BACKUP_MODEL}: ${pErr.message}`);
    try {
      const backupResult = await callSingleModel<T>({
        ...opts,
        model: BACKUP_MODEL,
        timeoutMs: BACKUP_TIMEOUT_MS,
      });
      console.info(`[ai-assist] action=${opts.action} model=${BACKUP_MODEL} fallback=true`);
      return backupResult;
    } catch (backupErr) {
      const bErr =
        backupErr instanceof GeminiCallError
          ? backupErr
          : new GeminiCallError(String(backupErr), {
              status: 502,
              shouldFallback: false,
              userMessage: 'The AI service is unavailable right now. Please try again.',
            });
      console.error(`[ai-assist] action=${opts.action} backup=${BACKUP_MODEL} failed: ${bErr.message}`);
      throw bErr;
    }
  }
}

async function checkSchoolCanWrite(
  admin: ReturnType<typeof adminClient>,
  schoolId: string
): Promise<{ ok: true; canWrite: boolean } | { ok: false; error: string }> {
  const { data: rpcData, error: rpcErr } = await admin.rpc('school_can_write', {
    p_school_id: schoolId,
  });
  if (!rpcErr && typeof rpcData === 'boolean') {
    return { ok: true, canWrite: rpcData };
  }

  if (rpcErr) {
    console.error('[ai-assist] school_can_write RPC failed:', {
      code: rpcErr.code,
      message: rpcErr.message,
      details: rpcErr.details,
      hint: rpcErr.hint,
    });
  } else {
    console.error('[ai-assist] school_can_write RPC returned unexpected value:', rpcData);
  }

  // Safe fallback: read school_subscriptions directly via service_role using the exact same rules
  // as SQL subscription_status() + school_can_write(). Grace and suspended schools stay blocked.
  const { data: sub, error: subErr } = await admin
    .from('school_subscriptions')
    .select('plan_status, trial_ends_at, expires_at, manual_override')
    .eq('school_id', schoolId)
    .maybeSingle();

  if (subErr) {
    console.error('[ai-assist] school_subscriptions fallback query failed:', {
      code: subErr.code,
      message: subErr.message,
      details: subErr.details,
      hint: subErr.hint,
    });
    if (subErr.code === '42P01' || subErr.code === 'PGRST205') {
      return {
        ok: false,
        error: 'School subscription tables are missing. Please run the latest database setup SQL.',
      };
    }
    const detail = subErr.code || rpcErr?.code ? ` (${subErr.code || rpcErr?.code})` : '';
    return {
      ok: false,
      error: `Could not verify school subscription status${detail}. Please try again or re-run the database setup SQL.`,
    };
  }

  // Matches SQL subscription_status(): no row yet counts as trial.
  if (!sub) {
    return { ok: true, canWrite: true };
  }
  if (sub.manual_override === 'suspended') {
    return { ok: true, canWrite: false };
  }
  if (sub.manual_override === 'active') {
    return { ok: true, canWrite: true };
  }

  const nowMs = Date.now();
  if (sub.plan_status === 'trial') {
    if (!sub.trial_ends_at) return { ok: true, canWrite: true };
    const endMs = Date.parse(String(sub.trial_ends_at));
    return { ok: true, canWrite: Number.isFinite(endMs) && nowMs <= endMs };
  }
  if (sub.plan_status === 'paid') {
    if (!sub.expires_at) return { ok: true, canWrite: true };
    const endMs = Date.parse(String(sub.expires_at));
    return { ok: true, canWrite: Number.isFinite(endMs) && nowMs <= endMs };
  }

  return { ok: true, canWrite: false };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405);

  try {
    const admin = adminClient();
    const user = await authenticate(req, admin);
    if (!user) {
      return json(req, { error: 'Authentication required. Please sign in and try again.' }, 401);
    }

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      return json(req, { error: 'Invalid request body.' }, 400);
    }

    const action = cleanText(body.action, 40) as AiAction;
    if (!VALID_ACTIONS.has(action)) {
      return json(req, { error: 'Invalid AI action requested.' }, 400);
    }

    const schoolId = cleanText(body.school_id, 80);
    if (!isUuid(schoolId)) {
      return json(req, { error: 'A valid school_id is required.' }, 400);
    }

    // Require active membership in the school.
    const { data: membership, error: memberErr } = await admin
      .from('school_memberships')
      .select('role, status')
      .eq('school_id', schoolId)
      .eq('user_id', user.id)
      .eq('status', 'active')
      .maybeSingle();

    if (memberErr) {
      console.error('[ai-assist] membership lookup failed:', memberErr.message);
      return json(req, { error: 'Could not verify your school permissions.' }, 500);
    }
    if (!membership) {
      return json(req, { error: 'Forbidden: you are not an active member of this school.' }, 403);
    }

    const isAdmin = ADMIN_ROLES.includes(membership.role);
    const isTeacher = membership.role === 'teacher';
    if (action === 'lesson-plan') {
      if (!isAdmin && !isTeacher) {
        return json(req, { error: 'Forbidden: only teachers and school admins can generate lesson plans.' }, 403);
      }
    } else if (!isAdmin) {
      return json(req, { error: 'Forbidden: only school admins can use timetable AI planning.' }, 403);
    }

    // Require write-enabled subscription (blocks grace and suspended schools).
    const writeCheck = await checkSchoolCanWrite(admin, schoolId);
    if (!writeCheck.ok) {
      return json(req, { error: writeCheck.error }, 500);
    }
    if (!writeCheck.canWrite) {
      return json(req, { error: 'Read-only until renewed. Renew your school subscription to use AI tools.' }, 403);
    }

    const apiKey = (Deno.env.get('GEMINI_API_KEY') ?? '').trim();
    if (!apiKey) {
      console.error('[ai-assist] GEMINI_API_KEY secret is not configured.');
      return json(
        req,
        { error: 'AI is not configured yet. Please add the GEMINI_API_KEY secret in Supabase Edge Function secrets.' },
        503
      );
    }

    if (action === 'lesson-plan') {
      const className = cleanText(body.className, 120);
      const subject = cleanText(body.subject, 120);
      const topic = cleanText(body.topic, 240);
      const durationMinutes = Math.max(15, Math.min(240, Number(body.durationMinutes) || 40));
      const weekNumber = Math.max(1, Math.min(20, Number(body.weekNumber) || 1));
      const section = cleanText(body.section, 40);
      const existingPlan = (body.existingPlan && typeof body.existingPlan === 'object'
        ? body.existingPlan
        : {}) as Record<string, unknown>;

      if (!className || !subject || !topic) {
        return json(req, { error: 'Please provide class, subject, and topic.' }, 400);
      }
      if (section && !VALID_SECTIONS.has(section)) {
        return json(req, { error: 'Invalid lesson plan section requested.' }, 400);
      }

      const systemInstruction =
        'You are an experienced Nigerian curriculum specialist familiar with the NERDC (Nigerian Educational Research and Development Council) scheme of work for Nursery, Primary, JSS, and SSS classes. ' +
        'Write practical, classroom-ready lesson plans using plain, clear English and locally accessible Nigerian classroom examples and materials. ' +
        'Avoid filler or meta commentary. Return strictly the requested JSON schema.';

      if (section) {
        const sectionLabels: Record<string, string> = {
          objectives: 'Learning Objectives (3-5 measurable behavioural objectives starting with action verbs, beginning with "By the end of the lesson, pupils/students should be able to:")',
          content: 'Lesson Content & Activities (step-by-step teaching flow with time allocations summing to the lesson duration: Introduction/Previous Knowledge, Step 1-3 Presentation, Guided Practice, Independent Activity, Conclusion)',
          resources: 'Teaching & Learning Resources (locally accessible instructional materials, chalkboard/chart items, textbooks, or everyday objects in Nigerian classrooms)',
          assessment: 'Evaluation / Assessment (short oral/written questions, classwork exercise, and a brief take-home assignment aligned to the objectives)',
        };

        const prompt = [
          `Regenerate ONLY the "${section}" section of this lesson plan.`,
          `Class: ${className}`,
          `Subject: ${subject}`,
          `Topic: ${topic}`,
          `Week: ${weekNumber}`,
          `Duration: ${durationMinutes} minutes`,
          existingPlan.objectives ? `Current Objectives:\n${cleanText(existingPlan.objectives, 1200)}` : '',
          existingPlan.content ? `Current Content:\n${cleanText(existingPlan.content, 2400)}` : '',
          existingPlan.resources ? `Current Resources:\n${cleanText(existingPlan.resources, 800)}` : '',
          existingPlan.assessment ? `Current Assessment:\n${cleanText(existingPlan.assessment, 1000)}` : '',
          `Instructions: Write a fresh, improved version for ${sectionLabels[section]}.`,
        ]
          .filter(Boolean)
          .join('\n\n');

        const parsed = await generateJsonWithFallback<{ text?: string }>({
          apiKey,
          action,
          systemInstruction,
          prompt,
          schema: {
            type: 'object',
            properties: {
              text: {
                type: 'string',
                description: `Freshly written content for the ${section} section.`,
              },
            },
            required: ['text'],
            additionalProperties: false,
          },
        });
        if (!parsed?.text) {
          return json(req, { error: 'The AI response did not include the requested section text.' }, 502);
        }
        return json(req, { section, text: String(parsed.text).trim() });
      }

      const prompt = [
        'Create a complete Nigerian curriculum-aligned (NERDC) lesson plan draft with the following details:',
        `Class: ${className}`,
        `Subject: ${subject}`,
        `Topic: ${topic}`,
        `Week: ${weekNumber}`,
        `Duration: ${durationMinutes} minutes`,
        'Include clear measurable objectives, step-by-step timed content and activities summing to the duration, practical instructional resources, and evaluation/assessment questions plus a short homework prompt.',
      ].join('\n');

      const parsed = await generateJsonWithFallback<{
        objectives?: string;
        content?: string;
        resources?: string;
        assessment?: string;
      }>({
        apiKey,
        action,
        systemInstruction,
        prompt,
        schema: {
          type: 'object',
          properties: {
            objectives: {
              type: 'string',
              description: 'Measurable learning objectives written as plain bullet lines.',
            },
            content: {
              type: 'string',
              description: 'Timed lesson steps: Introduction, Presentation, Guided Practice, Activity, and Conclusion.',
            },
            resources: {
              type: 'string',
              description: 'Practical teaching and learning materials accessible in Nigerian schools.',
            },
            assessment: {
              type: 'string',
              description: 'Evaluation questions, classwork check, and a brief homework prompt.',
            },
          },
          required: ['objectives', 'content', 'resources', 'assessment'],
          additionalProperties: false,
        },
      });

      return json(req, {
        objectives: String(parsed.objectives || '').trim(),
        content: String(parsed.content || '').trim(),
        resources: String(parsed.resources || '').trim(),
        assessment: String(parsed.assessment || '').trim(),
      });
    }

    if (action === 'timetable-suggestions') {
      const summary = cleanText(body.summary, 4000);
      if (!summary) {
        return json(req, { error: 'Please include timetable summary or conflict details.' }, 400);
      }

      const parsed = await generateJsonWithFallback<{ suggestions?: string[] }>({
        apiKey,
        action,
        systemInstruction:
          'You are a school timetabling advisor for Nigerian primary and secondary schools. Give concise, practical suggestions to resolve unplaced lessons, teacher clashes, or balance core subjects across the week.',
        prompt: `Review this draft timetable report and give 3-5 concrete, actionable fixes:\n\n${summary}`,
        schema: {
          type: 'object',
          properties: {
            suggestions: {
              type: 'array',
              items: { type: 'string' },
              description: '3 to 5 short, concrete actions the school admin can take to improve the timetable.',
            },
          },
          required: ['suggestions'],
          additionalProperties: false,
        },
      });

      return json(req, {
        suggestions: Array.isArray(parsed.suggestions)
          ? parsed.suggestions.map((s) => String(s).trim()).filter(Boolean).slice(0, 6)
          : [],
      });
    }

    // timetable-plan
    const context = cleanText(body.context, 14000);
    if (!context) {
      return json(req, { error: 'Please include the subject plan to review.' }, 400);
    }
    const mode = body.mode === 'fix' ? 'fix' : 'review';
    const maxAdjustments = mode === 'fix' ? 12 : 8;

    // Only changes to class/subject pairs and teachers the client actually sent are ever returned.
    const allowedPairs = new Set<string>();
    if (Array.isArray(body.allowed)) {
      for (const item of body.allowed.slice(0, 800)) {
        const rec = item as Record<string, unknown>;
        const classId = cleanText(rec?.class_id, 80);
        const subjectId = cleanText(rec?.subject_id, 80);
        if (classId && subjectId) allowedPairs.add(`${classId}|${subjectId}`);
      }
    }
    const allowedTeachers = new Set<string>();
    if (Array.isArray(body.allowed_teachers)) {
      for (const tid of body.allowed_teachers.slice(0, 300)) {
        const cleanTid = cleanText(tid, 80);
        if (cleanTid) allowedTeachers.add(cleanTid);
      }
    }

    const promptText =
      mode === 'fix'
        ? `Fix the errors, teacher overloads, and scheduling issues in this plan so the timetable generator can place every lesson cleanly. Return up to ${maxAdjustments} concrete, ready-to-apply adjustments${allowedTeachers.size > 0 ? ' (you may reassign overloaded teachers using teacher_id values from the provided teacher list)' : ''}, and raise teacher_max only if needed. Never invent ids.\n\n${context}`
        : `Review this plan and tell the admin whether it will generate cleanly. Suggest at most ${maxAdjustments} adjustments.\n\n${context}`;

    const adjustmentProps: Record<string, unknown> = {
      class_id: { type: 'string' },
      subject_id: { type: 'string' },
      per_week: { type: 'integer', description: 'New lessons per week (1 to 10).' },
      morning: { type: 'boolean' },
      double: { type: 'boolean' },
      reason: { type: 'string', description: 'One short sentence a school admin understands.' },
    };
    if (allowedTeachers.size > 0) {
      adjustmentProps.teacher_id = {
        type: 'string',
        description: 'Optional teacher_id from the provided teacher list to reassign this subject to.',
      };
    }

    const parsed = await generateJsonWithFallback<{
      summary?: string;
      teacher_max?: number;
      adjustments?: Array<Record<string, unknown>>;
      notes?: string[];
    }>({
      apiKey,
      action,
      systemInstruction:
        'You are a school timetabling planner for Nigerian primary and secondary schools. You review and fix the weekly lesson plan so the generator can place every lesson without teacher clashes. Prefer few, high-impact changes. Core, demanding subjects (Mathematics, English, sciences) belong in the morning. Never invent class_id, subject_id, or teacher_id values: use only the ids given.',
      prompt: promptText,
      schema: {
        type: 'object',
        properties: {
          summary: {
            type: 'string',
            description: 'Two short sentences: what you found or fixed, and any remaining risk.',
          },
          teacher_max: {
            type: 'integer',
            description: 'Optional new max lessons per teacher per day (1 to 12) if teachers are overloaded.',
          },
          adjustments: {
            type: 'array',
            description: 'Concrete changes to a subject in one class. Omit fields you do not want to change.',
            items: {
              type: 'object',
              properties: adjustmentProps,
              required: ['class_id', 'subject_id', 'reason'],
              additionalProperties: false,
            },
          },
          notes: {
            type: 'array',
            items: { type: 'string' },
            description: 'Up to 3 short extra tips that need a manual decision (for example hiring or splitting a teacher load).',
          },
        },
        required: ['summary', 'adjustments', 'notes'],
        additionalProperties: false,
      },
    });

    const adjustments = (Array.isArray(parsed.adjustments) ? parsed.adjustments : [])
      .map((a) => {
        const class_id = cleanText(a.class_id, 80);
        const subject_id = cleanText(a.subject_id, 80);
        const out: Record<string, unknown> = { class_id, subject_id, reason: cleanText(a.reason, 220) };
        if (typeof a.per_week === 'number' && Number.isFinite(a.per_week)) {
          out.per_week = Math.max(1, Math.min(10, Math.round(a.per_week)));
        }
        if (typeof a.morning === 'boolean') out.morning = a.morning;
        if (typeof a.double === 'boolean') out.double = a.double;
        if (allowedTeachers.size > 0 && typeof a.teacher_id === 'string') {
          const tid = cleanText(a.teacher_id, 80);
          if (tid && allowedTeachers.has(tid)) out.teacher_id = tid;
        }
        return out;
      })
      .filter((a) => {
        const hasChange =
          typeof a.per_week === 'number' ||
          typeof a.morning === 'boolean' ||
          typeof a.double === 'boolean' ||
          typeof a.teacher_id === 'string';
        return allowedPairs.has(`${a.class_id}|${a.subject_id}`) && a.reason && hasChange;
      })
      .slice(0, maxAdjustments);

    const outPayload: Record<string, unknown> = {
      summary: cleanText(parsed.summary, 400),
      adjustments,
      notes: Array.isArray(parsed.notes)
        ? parsed.notes.map((n) => cleanText(n, 240)).filter(Boolean).slice(0, 3)
        : [],
    };
    if (typeof parsed.teacher_max === 'number' && Number.isFinite(parsed.teacher_max)) {
      const safeMax = Math.round(parsed.teacher_max);
      if (safeMax >= 1 && safeMax <= 20) outPayload.teacher_max = safeMax;
    }

    return json(req, outPayload);
  } catch (err) {
    if (err instanceof GeminiCallError) {
      return json(req, { error: err.userMessage }, err.status);
    }
    const msg = err instanceof Error ? err.message : 'Unable to reach AI service right now.';
    console.error('[ai-assist] unexpected error:', msg);
    return json(req, { error: 'Something went wrong while running AI assistance. Please try again.' }, 500);
  }
});
