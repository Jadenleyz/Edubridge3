/** Speech-to-text helpers. Audio is handled by the browser's own speech service, never by us. */

const UNITS: Record<string, number> = {
  zero: 0, nought: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const SCALES: Record<string, number> = { thousand: 1_000, million: 1_000_000 };
/** Words a recogniser often writes when a number was said. Only safe where nothing but numbers is expected. */
const SOUND_ALIKES: Record<string, string> = {
  to: 'two', too: 'two', for: 'four', fore: 'four', ate: 'eight', tree: 'three', won: 'one', oh: 'zero', o: 'zero',
};

/** Every number said, in order: "fifteen, 18 and fifty two" gives [15, 18, 52]. */
export function numbersFromSpeech(text: string): number[] {
  const tokens =
    text
      .toLowerCase()
      .replace(/(\d),(?=\d{3}(?!\d))/g, '$1')
      .match(/\d+\.\d(?!\d)|\d+|[a-z]+/g) || [];
  const out: number[] = [];
  let total = 0;
  let group = 0;
  // What the last word was, which decides whether the next one continues the same number.
  let last: 'none' | 'unit' | 'tens' | 'digits' | 'hundred' | 'scale' = 'none';

  const flush = () => {
    if (last !== 'none') out.push(total + group);
    total = 0;
    group = 0;
    last = 'none';
  };

  for (let i = 0; i < tokens.length; i += 1) {
    const word = SOUND_ALIKES[tokens[i]] ?? tokens[i];
    if (/^\d/.test(word)) {
      if (last !== 'scale' && last !== 'hundred') flush();
      group += Number(word);
      last = 'digits';
    } else if (word in UNITS) {
      const value = UNITS[word];
      const continues = last === 'hundred' || last === 'scale' || (last === 'tens' && value > 0 && value < 10);
      if (!continues) flush();
      group += value;
      last = 'unit';
    } else if (word in TENS) {
      if (last !== 'hundred' && last !== 'scale') flush();
      group += TENS[word];
      last = 'tens';
    } else if (word === 'hundred' && last !== 'hundred' && last !== 'scale') {
      group = (last === 'none' ? 1 : group) * 100;
      last = 'hundred';
    } else if (word in SCALES && last !== 'scale') {
      total += (last === 'none' ? 1 : group) * SCALES[word];
      group = 0;
      last = 'scale';
    } else if (word === 'point' && last !== 'none') {
      const next = SOUND_ALIKES[tokens[i + 1]] ?? tokens[i + 1];
      const digit = next in UNITS ? UNITS[next] : Number(next);
      if (Number.isInteger(digit) && digit >= 0 && digit < 10) {
        group += digit / 10;
        i += 1;
      }
      flush();
    } else if (word === 'half' && last !== 'none') {
      group += 0.5;
      flush();
    } else if (word === 'and' && (last === 'hundred' || last === 'scale' || tokens[i + 1] === 'half' || tokens[i + 1] === 'a')) {
      // "one hundred and five", "fifteen and a half": still the same number.
    } else if (word === 'a' && tokens[i + 1] === 'half') {
      // Part of "and a half".
    } else {
      flush();
    }
  }
  flush();
  return out;
}

/** Digits for a phone or account number: "oh eight oh three, double five" gives "080355". */
export function digitsFromSpeech(text: string): string {
  let out = text.trim().startsWith('+') ? '+' : '';
  let repeat = 1;
  for (const token of text.toLowerCase().match(/\d+|[a-z]+/g) || []) {
    const word = SOUND_ALIKES[token] ?? token;
    if (word === 'double' || word === 'triple') {
      repeat = word === 'double' ? 2 : 3;
      continue;
    }
    if (/^\d/.test(word)) out += word[0].repeat(repeat - 1) + word;
    else if (word in UNITS) out += String(UNITS[word]).repeat(repeat);
    else if (word in TENS) out += String(TENS[word]);
    repeat = 1;
  }
  return out;
}

/**
 * Scores for one student, or null when what was heard does not fit the boxes exactly.
 * Nothing is rounded, clamped or guessed: a wrong mark is worse than asking again.
 */
export function scoresFromSpeech(text: string, maxes: number[]): number[] | null {
  const heard = numbersFromSpeech(text);
  const fits = (list: number[]) =>
    list.length === maxes.length && list.every((n, i) => n >= 0 && n <= maxes[i]);
  if (fits(heard)) return heard;
  // Phones sometimes run scores together: "15 18 52" arrives as "151852".
  const pairs = heard.flatMap((n) => {
    const s = String(n);
    return /^\d{4,}$/.test(s) && s.length % 2 === 0 ? (s.match(/\d\d/g) || []).map(Number) : [n];
  });
  return fits(pairs) && pairs.length !== heard.length && pairs.every((n) => n >= 10) ? pairs : null;
}

/** Adds dictated words after what is already in a field, with sensible spacing and capitals. */
export function appendDictation(current: string, spoken: string): string {
  const words = spoken.trim().replace(/\s+/g, ' ');
  if (!words) return current;
  const before = current.replace(/[ \t]+$/, '');
  const startsSentence = before === '' || /[.!?\n]$/.test(before);
  const next = startsSentence ? words[0].toUpperCase() + words.slice(1) : words;
  return before === '' || before.endsWith('\n') ? before + next : `${before} ${next}`;
}

export type VoiceFieldKind = 'text' | 'number' | 'digits';

/** How a field takes speech, or null for fields that should be typed (passwords, emails, dates, search). */
export function voiceFieldKind(field: {
  tagName: string;
  type: string;
  inputMode?: string;
  autocomplete?: string;
}): VoiceFieldKind | null {
  if (field.tagName === 'TEXTAREA') return 'text';
  if (field.tagName !== 'INPUT') return null;
  if (/password|one-time-code|email|username|url/.test(field.autocomplete || '')) return null;
  if (field.type === 'number') return 'number';
  if (field.type === 'tel') return 'digits';
  if (field.type !== 'text') return null;
  if (field.inputMode === 'numeric' || field.inputMode === 'tel') return 'digits';
  if (field.inputMode === 'decimal') return 'number';
  return field.inputMode === 'email' || field.inputMode === 'url' ? null : 'text';
}

// ---- Browser speech service ----

interface RecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}

function recognitionClass(): (new () => RecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as Record<string, (new () => RecognitionLike) | undefined>;
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

let serviceMissing = false;

/** False on browsers with no speech service, and once this device has shown that it has none. */
export function voiceSupported(): boolean {
  return !serviceMissing && recognitionClass() !== null;
}

/** Nigerian English where the browser has it. Apple's service does not list it, so British English there. */
function preferredLanguage(): string {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || /^Apple/.test(navigator.vendor || '') ? 'en-GB' : 'en-NG';
}

let languageOverride: string | null = null;

export function voiceErrorMessage(code: string): string {
  switch (code) {
    case 'not-allowed':
      return 'The microphone is blocked. Allow it for this site in your browser settings, then try again.';
    case 'service-not-allowed':
      return 'Voice input is not available here. Tap the microphone on your phone’s keyboard instead.';
    case 'audio-capture':
      return 'No microphone was found on this device.';
    case 'network':
      return 'Voice input needs an internet connection. Check it and try again.';
    case 'no-speech':
      return 'Nothing was heard. Tap the microphone and try again.';
    default:
      return 'Voice input stopped. Tap the microphone to try again.';
  }
}

export interface ListenHandlers {
  onHearing?: (text: string) => void;
  /** Called once, with the best guess first and the other guesses after it. */
  onDone: (guesses: string[]) => void;
  onError: (code: string) => void;
}

export interface Listening {
  /** Finish now and use what was heard. */
  stop: () => void;
  /** Finish now and drop what was heard. */
  cancel: () => void;
}

/** Listens for one phrase. Exactly one of onDone and onError is called, unless it is cancelled. */
export function listenOnce({ onHearing, onDone, onError }: ListenHandlers): Listening {
  const Recognition = recognitionClass();
  if (!Recognition) {
    onError('service-not-allowed');
    return { stop: () => {}, cancel: () => {} };
  }
  let guesses: string[] = [];
  let settled = false;
  let stopTimer: ReturnType<typeof setTimeout> | undefined;
  let active: RecognitionLike;

  const settle = (errorCode?: string) => {
    if (settled) return;
    settled = true;
    clearTimeout(stopTimer);
    if (guesses.length > 0) onDone(guesses);
    else onError(errorCode || 'no-speech');
  };

  const begin = (lang: string) => {
    const rec = new Recognition();
    active = rec;
    rec.lang = lang;
    // One phrase at a time: Android repeats earlier words when it listens continuously.
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 5;
    rec.onresult = (e) => {
      if (settled) return;
      const results = Array.from(e.results);
      const best = results.map((r) => r[0]?.transcript || '').join(' ').trim();
      const others = results.length === 1 ? Array.from(results[0]).slice(1).map((a) => a.transcript.trim()) : [];
      guesses = [best, ...others].filter(Boolean);
      onHearing?.(best);
    };
    rec.onerror = (e) => {
      if (settled || rec !== active) return;
      if (e.error === 'language-not-supported' && lang !== 'en-GB') {
        languageOverride = 'en-GB';
        begin('en-GB');
        return;
      }
      if (e.error === 'service-not-allowed') serviceMissing = true;
      settle(e.error);
    };
    rec.onend = () => {
      if (rec === active) settle();
    };
    try {
      rec.start();
    } catch {
      settle('aborted');
    }
  };
  begin(languageOverride || preferredLanguage());

  return {
    stop: () => {
      if (settled) return;
      active.stop();
      // Some iPhones never report the end.
      stopTimer = setTimeout(() => settle(), 1500);
    },
    cancel: () => {
      if (settled) return;
      settled = true;
      clearTimeout(stopTimer);
      active.abort();
    },
  };
}

const NOTICE_KEY = 'edubridge:voice-notice-seen';

export function voiceNoticeSeen(): boolean {
  try {
    return localStorage.getItem(NOTICE_KEY) === '1';
  } catch {
    return false;
  }
}

export function markVoiceNoticeSeen(): void {
  try {
    localStorage.setItem(NOTICE_KEY, '1');
  } catch {
    // Private mode: the notice shows again next time.
  }
}

export const VOICE_NOTICE =
  'Your browser turns your speech into text, and its maker (such as Google or Apple) may process the sound to do it. EduBridge does not record or keep it.';
