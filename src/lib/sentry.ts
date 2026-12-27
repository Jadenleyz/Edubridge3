import type { ErrorEvent, EventHint } from '@sentry/react';

const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const SENSITIVE_KEY_RE =
  /^(email|user_?email|parent_?email|guardian_?email|phone|phone_?number|mobile|whatsapp|student_?name|full_?name|first_?name|last_?name|guardian_?name|parent_?name|card|cvv|pin|account_?number|bank_?account|amount|tx_?ref|authorization|cookie|token|password|body|request_?body)$/i;

function scrubValue(value: unknown): unknown {
  if (typeof value === 'string') {
    return value.replace(EMAIL_RE, '[redacted-email]');
  }
  if (Array.isArray(value)) {
    return value.map(scrubValue);
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      out[key] = SENSITIVE_KEY_RE.test(key) ? '[redacted]' : scrubValue(val);
    }
    return out;
  }
  return value;
}

/**
 * Strips request bodies, user emails, and school/payment PII before events leave the browser.
 */
export function scrubSentryEvent(event: ErrorEvent, _hint?: EventHint): ErrorEvent {
  if (event.user) {
    const { email: _email, username: _username, ip_address: _ip, ...rest } = event.user;
    event.user = Object.keys(rest).length > 0 ? rest : undefined;
  }

  if (event.request) {
    delete event.request.data;
    delete event.request.cookies;
    if (event.request.headers) {
      const headers = { ...event.request.headers };
      delete headers.authorization;
      delete headers.Authorization;
      delete headers.cookie;
      delete headers.Cookie;
      event.request.headers = headers;
    }
  }

  if (event.extra) {
    event.extra = scrubValue(event.extra) as Record<string, unknown>;
  }

  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs.map((crumb) => {
      if (!crumb.data) return crumb;
      const data = { ...crumb.data };
      delete data.body;
      delete data.requestBody;
      return { ...crumb, data: scrubValue(data) as Record<string, unknown> };
    });
  }

  if (event.message) {
    event.message = event.message.replace(EMAIL_RE, '[redacted-email]');
  }

  return event;
}
