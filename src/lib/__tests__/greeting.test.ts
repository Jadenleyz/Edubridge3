import { describe, expect, it } from 'vitest';
import { greetingFor, greetingName, initialsOf, todayLine } from '../greeting';

describe('greeting', () => {
  it('uses the first name, or the title with the surname', () => {
    expect(greetingName('Grace Okoro')).toBe('Grace');
    expect(greetingName('Mrs Ngozi Obi')).toBe('Mrs Obi');
    expect(greetingName('Dr. Ade')).toBe('Dr. Ade');
    expect(greetingName('')).toBe('');
  });

  it('leaves titles out of initials', () => {
    expect(initialsOf('Mrs Ngozi Obi')).toBe('NO');
    expect(initialsOf('Ada')).toBe('A');
  });

  it('follows the time of day and works without a name', () => {
    expect(greetingFor('Grace Okoro', new Date(2027, 0, 12, 8))).toBe('Good morning, Grace');
    expect(greetingFor('Grace Okoro', new Date(2027, 0, 12, 13))).toBe('Good afternoon, Grace');
    expect(greetingFor(null, new Date(2027, 0, 12, 19))).toBe('Good evening');
  });

  it('shows the date with the term when there is one', () => {
    const day = new Date(2027, 0, 12, 8);
    expect(todayLine('Second Term', day)).toBe('Tuesday 12 January, Second Term');
    expect(todayLine(null, day)).toBe('Tuesday 12 January');
  });
});
