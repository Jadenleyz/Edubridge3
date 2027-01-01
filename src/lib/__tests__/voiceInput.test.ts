import { describe, expect, it } from 'vitest';
import {
  appendDictation,
  digitsFromSpeech,
  numbersFromSpeech,
  scoresFromSpeech,
  voiceFieldKind,
} from '../voiceInput';

describe('numbersFromSpeech', () => {
  it.each([
    ['fifteen eighteen fifty two', [15, 18, 52]],
    ['15, 18 and 52', [15, 18, 52]],
    ['twenty twenty sixty', [20, 20, 60]],
    ['fifty thousand', [50000]],
    ['₦25,000', [25000]],
    ['1,250,000', [1250000]],
    ['two hundred and fifty thousand five hundred', [250500]],
    ['50 thousand', [50000]],
    ['fifteen point five', [15.5]],
    ['15.5', [15.5]],
    ['twelve and a half', [12.5]],
    ['zero', [0]],
    ['ten and twelve', [10, 12]],
    ['good morning', []],
  ])('%s', (text, expected) => expect(numbersFromSpeech(text)).toEqual(expected));
});

describe('scoresFromSpeech', () => {
  const all = [20, 20, 60];
  it('reads three scores, also when the phone joins them up', () => {
    expect(scoresFromSpeech('15 18 52', all)).toEqual([15, 18, 52]);
    expect(scoresFromSpeech('151852', all)).toEqual([15, 18, 52]);
    expect(scoresFromSpeech('1518 52', all)).toEqual([15, 18, 52]);
  });
  it('asks again instead of guessing', () => {
    expect(scoresFromSpeech('25 40', all)).toBeNull();
    expect(scoresFromSpeech('15 18', all)).toBeNull();
    expect(scoresFromSpeech('21', [20])).toBeNull();
    expect(scoresFromSpeech('2540', all)).toBeNull();
    expect(scoresFromSpeech('Ada', [20])).toBeNull();
  });
  it('accepts common mishearings of a single score', () => {
    expect(scoresFromSpeech('for', [20])).toEqual([4]);
    expect(scoresFromSpeech('ate', [20])).toEqual([8]);
  });
});

describe('digitsFromSpeech', () => {
  it('reads phone numbers', () => {
    expect(digitsFromSpeech('0803 555 1234')).toBe('08035551234');
    expect(digitsFromSpeech('oh eight oh three double five one')).toBe('0803551');
    expect(digitsFromSpeech('+234 803')).toBe('+234803');
  });
});

describe('appendDictation', () => {
  it('adds to what is there', () => {
    expect(appendDictation('', 'a good term')).toBe('A good term');
    expect(appendDictation('Works hard', 'and is polite')).toBe('Works hard and is polite');
    expect(appendDictation('Works hard. ', 'very polite')).toBe('Works hard. Very polite');
    expect(appendDictation('Kept', '  ')).toBe('Kept');
  });
});

describe('voiceFieldKind', () => {
  it('never offers voice on private or typed-only fields', () => {
    expect(voiceFieldKind({ tagName: 'INPUT', type: 'password' })).toBeNull();
    expect(voiceFieldKind({ tagName: 'INPUT', type: 'text', autocomplete: 'current-password' })).toBeNull();
    for (const type of ['email', 'date', 'search', 'url', 'file', 'checkbox']) {
      expect(voiceFieldKind({ tagName: 'INPUT', type })).toBeNull();
    }
  });
  it('picks how to read the speech', () => {
    expect(voiceFieldKind({ tagName: 'TEXTAREA', type: 'textarea' })).toBe('text');
    expect(voiceFieldKind({ tagName: 'INPUT', type: 'number' })).toBe('number');
    expect(voiceFieldKind({ tagName: 'INPUT', type: 'tel' })).toBe('digits');
    expect(voiceFieldKind({ tagName: 'INPUT', type: 'text' })).toBe('text');
  });
});
