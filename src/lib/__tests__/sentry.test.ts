import type { ErrorEvent } from '@sentry/react';
import { describe, expect, it } from 'vitest';
import { scrubSentryEvent } from '../sentry';

describe('scrubSentryEvent', () => {
  it('strips user email, username, ip_address, and request bodies', () => {
    const event: ErrorEvent = {
      type: undefined,
      message: 'Failed login for parent@example.com',
      user: {
        id: 'user-123',
        email: 'parent@example.com',
        username: 'Ada Okafor',
        ip_address: '102.89.1.2',
      },
      request: {
        url: 'https://proj.supabase.co/rest/v1/payments',
        method: 'POST',
        data: { amount: 45000, student_name: 'Chidi Okafor', email: 'parent@example.com' },
        cookies: { sb: 'secret-cookie' },
        headers: {
          Authorization: 'Bearer secret-jwt',
          'Content-Type': 'application/json',
        },
      },
      extra: {
        student_name: 'Chidi Okafor',
        phone: '08012345678',
        amount: 45000,
        schoolId: 'school-1',
      },
      breadcrumbs: [
        {
          category: 'fetch',
          data: {
            url: 'https://api.flutterwave.com/v3/charges',
            body: '{"amount": 45000}',
            status_code: 500,
          },
        },
      ],
    };

    const scrubbed = scrubSentryEvent(event);

    expect(scrubbed.user).toEqual({ id: 'user-123' });
    expect(scrubbed.request?.data).toBeUndefined();
    expect(scrubbed.request?.cookies).toBeUndefined();
    expect(scrubbed.request?.headers?.Authorization).toBeUndefined();
    expect(scrubbed.request?.headers?.['Content-Type']).toBe('application/json');
    expect(scrubbed.extra).toEqual({
      student_name: '[redacted]',
      phone: '[redacted]',
      amount: '[redacted]',
      schoolId: 'school-1',
    });
    expect(scrubbed.breadcrumbs?.[0].data?.body).toBeUndefined();
    expect(scrubbed.breadcrumbs?.[0].data?.status_code).toBe(500);
    expect(scrubbed.message).toBe('Failed login for [redacted-email]');
  });

  it('clears user completely when only PII keys were present', () => {
    const event: ErrorEvent = {
      type: undefined,
      user: { email: 'admin@school.edu.ng' },
    };
    const scrubbed = scrubSentryEvent(event);
    expect(scrubbed.user).toBeUndefined();
  });
});
