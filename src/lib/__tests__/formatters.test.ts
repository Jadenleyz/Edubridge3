import { describe, expect, it } from 'vitest';
import {
  calculateGrade,
  displayHomeworkTitle,
  formatDate,
  formatDateTime,
  formatNaira,
  parseCsvText,
} from '../formatters';

describe('formatNaira', () => {
  it('formats numbers and numeric strings with the default Naira symbol', () => {
    expect(formatNaira(65000)).toBe('₦65,000');
    expect(formatNaira('15000.5')).toBe('₦15,000.5');
    expect(formatNaira(1234.567)).toBe('₦1,234.57');
  });

  it('handles null, undefined, and non-finite inputs safely', () => {
    expect(formatNaira(null)).toBe('₦0');
    expect(formatNaira(undefined)).toBe('₦0');
    expect(formatNaira(Number.NaN)).toBe('₦0');
    expect(formatNaira(Number.POSITIVE_INFINITY)).toBe('₦0');
  });

  it('supports custom currency symbols', () => {
    expect(formatNaira(2500, 'NGN ')).toBe('NGN 2,500');
    expect(formatNaira(99.5, '$')).toBe('$99.5');
  });
});

describe('formatDate & formatDateTime', () => {
  it('returns an em dash for empty inputs', () => {
    expect(formatDate(null)).toBe('—');
    expect(formatDate(undefined)).toBe('—');
    expect(formatDate('')).toBe('—');
    expect(formatDateTime(null)).toBe('—');
    expect(formatDateTime(undefined)).toBe('—');
    expect(formatDateTime('')).toBe('—');
  });

  it('returns the original string for invalid dates', () => {
    expect(formatDate('not-a-date')).toBe('not-a-date');
    expect(formatDateTime('invalid-timestamp')).toBe('invalid-timestamp');
  });

  it('formats valid ISO dates and timestamps', () => {
    const formattedDate = formatDate('2026-09-15T10:30:00Z');
    expect(formattedDate).toContain('2026');
    expect(formattedDate).toMatch(/Sep/);

    const formattedDateTime = formatDateTime('2026-09-15T10:30:00Z');
    expect(formattedDateTime).toContain('2026');
    expect(formattedDateTime).toMatch(/Sep/);
  });
});

describe('calculateGrade', () => {
  it('applies the default WAEC grading scale boundaries', () => {
    expect(calculateGrade(100)).toEqual({ grade: 'A1', remark: 'Excellent' });
    expect(calculateGrade(75)).toEqual({ grade: 'A1', remark: 'Excellent' });
    expect(calculateGrade(70)).toEqual({ grade: 'B2', remark: 'Very Good' });
    expect(calculateGrade(65)).toEqual({ grade: 'B3', remark: 'Good' });
    expect(calculateGrade(60)).toEqual({ grade: 'C4', remark: 'Credit' });
    expect(calculateGrade(55)).toEqual({ grade: 'C5', remark: 'Credit' });
    expect(calculateGrade(50)).toEqual({ grade: 'C6', remark: 'Credit' });
    expect(calculateGrade(45)).toEqual({ grade: 'D7', remark: 'Pass' });
    expect(calculateGrade(40)).toEqual({ grade: 'E8', remark: 'Pass' });
    expect(calculateGrade(39.99)).toEqual({ grade: 'F9', remark: 'Fail' });
    expect(calculateGrade(0)).toEqual({ grade: 'F9', remark: 'Fail' });
    expect(calculateGrade(-5)).toEqual({ grade: 'F9', remark: 'Fail' });
  });

  it('supports a custom grading scale', () => {
    const custom = [
      { grade: 'A', min: 80, max: 100, remark: 'Distinction' },
      { grade: 'B', min: 60, max: 79.99, remark: 'Merit' },
    ];
    expect(calculateGrade(85, custom)).toEqual({ grade: 'A', remark: 'Distinction' });
    expect(calculateGrade(65, custom)).toEqual({ grade: 'B', remark: 'Merit' });
    expect(calculateGrade(50, custom)).toEqual({ grade: 'F9', remark: 'Fail' });
  });
});

describe('parseCsvText', () => {
  it('returns an empty array when fewer than two non-empty lines exist', () => {
    expect(parseCsvText('')).toEqual([]);
    expect(parseCsvText('First Name,Last Name\n   \n')).toEqual([]);
  });

  it('normalizes headers and parses CRLF, quoted commas, and escaped quotes', () => {
    const csv = [
      'First Name,Last Name,Guardian Notes',
      'Ada,"Okafor, Jr.","Said ""hello"""',
      'Chidi,Nwosu,',
    ].join('\r\n');

    expect(parseCsvText(csv)).toEqual([
      {
        first_name: 'Ada',
        last_name: 'Okafor, Jr.',
        guardian_notes: 'Said "hello"',
      },
      {
        first_name: 'Chidi',
        last_name: 'Nwosu',
        guardian_notes: '',
      },
    ]);
  });
});

describe('displayHomeworkTitle', () => {
  it('strips a repeated leading subject name', () => {
    expect(displayHomeworkTitle('Mathematics - Fractions', 'Mathematics')).toBe('Fractions');
    expect(displayHomeworkTitle('English: Essay Draft', 'english')).toBe('Essay Draft');
  });

  it('strips a trailing " · {subject}" suffix case-insensitively', () => {
    expect(displayHomeworkTitle('Class homework · Mathematics', 'Mathematics')).toBe('Class homework');
    expect(displayHomeworkTitle('Homework · basic science', 'Basic Science')).toBe('Homework');
    expect(displayHomeworkTitle('Class homework·English', 'English')).toBe('Class homework');
  });

  it('leaves unrelated titles and subject-only titles intact', () => {
    expect(displayHomeworkTitle('Class homework · Physics', 'Mathematics')).toBe('Class homework · Physics');
    expect(displayHomeworkTitle('Mathematics', 'Mathematics')).toBe('Mathematics');
    expect(displayHomeworkTitle('Revision Sheet', null)).toBe('Revision Sheet');
  });
});
