import { describe, expect, it } from 'vitest';
import { buildWhatsAppUrl, normalizeWhatsAppPhone, pdfCurrencyPrefix } from '../sharePdf';

describe('sharePdf helpers', () => {
  it('normalizes Nigerian local and international phone numbers for WhatsApp', () => {
    expect(normalizeWhatsAppPhone('0803 123 4567')).toBe('2348031234567');
    expect(normalizeWhatsAppPhone('+234-803-123-4567')).toBe('2348031234567');
    expect(normalizeWhatsAppPhone('123')).toBeNull();
  });

  it('builds encoded WhatsApp share URLs with or without a recipient phone', () => {
    expect(buildWhatsAppUrl('Receipt verified', '08031234567')).toBe(
      'https://wa.me/2348031234567?text=Receipt%20verified'
    );
    expect(buildWhatsAppUrl('Receipt verified')).toBe(
      'https://wa.me/?text=Receipt%20verified'
    );
  });

  it('uses ASCII currency prefix for built-in jsPDF Helvetica Naira safety', () => {
    expect(pdfCurrencyPrefix('₦')).toBe('NGN ');
    expect(pdfCurrencyPrefix('$')).toBe('$ ');
  });
});
