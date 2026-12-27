import { describe, expect, it, vi } from 'vitest';
import { isOnlinePaymentEnabled, resolveFlutterwavePublicKey } from '../paymentConfig';

vi.mock('../supabase', () => ({
  requireSupabase: () => {
    throw new Error('Supabase should not be queried when online payments are off');
  },
}));

describe('paymentConfig', () => {
  it('treats online payments as off unless explicitly enabled', () => {
    expect(isOnlinePaymentEnabled(null)).toBe(false);
    expect(isOnlinePaymentEnabled(undefined)).toBe(false);
    expect(isOnlinePaymentEnabled({})).toBe(false);
    expect(isOnlinePaymentEnabled({ online_payments_enabled: false })).toBe(false);
    expect(isOnlinePaymentEnabled({ online_payments_enabled: true })).toBe(true);
  });

  it('short-circuits resolveFlutterwavePublicKey without querying Supabase when disabled', async () => {
    const key = await resolveFlutterwavePublicKey('school-123', false);
    expect(key).toBeNull();
  });
});
