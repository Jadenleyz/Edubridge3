import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Mic, Square } from 'lucide-react';
import {
  VOICE_NOTICE,
  appendDictation,
  digitsFromSpeech,
  listenOnce,
  markVoiceNoticeSeen,
  numbersFromSpeech,
  voiceErrorMessage,
  voiceFieldKind,
  voiceNoticeSeen,
  voiceSupported,
  type Listening,
} from '../../lib/voiceInput';
import { useToast } from './Toast';

type Field = HTMLInputElement | HTMLTextAreaElement;

const BUTTON = 36;
/** Narrower boxes, such as score cells, have no room for a button. */
const MIN_WIDTH = 130;

function kindOf(field: Field) {
  return voiceFieldKind({
    tagName: field.tagName,
    type: field.type,
    inputMode: field.inputMode,
    autocomplete: field.autocomplete,
  });
}

function usableField(el: EventTarget | null): Field | null {
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return null;
  if (el.disabled || el.readOnly || el.offsetWidth < MIN_WIDTH || el.closest('[data-no-voice]')) return null;
  return kindOf(el) ? el : null;
}

/** Sets the value the way typing does, so React's own change handler runs. */
function typeInto(field: Field, value: string) {
  const proto = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(field, value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

/** A microphone inside whichever field is being filled in. Mounted once, it covers every form. */
export function VoiceFieldButton() {
  const { notify } = useToast();
  const [field, setField] = useState<Field | null>(null);
  const [listening, setListening] = useState(false);
  const [hearing, setHearing] = useState('');
  const [askFirst, setAskFirst] = useState(false);
  const [box, setBox] = useState<{ top: number; left: number; bottom: number } | null>(null);
  const session = useRef<Listening | null>(null);

  const insert = useCallback(
    (target: Field, guesses: string[]) => {
      if (!target.isConnected || target.disabled) return;
      const kind = kindOf(target);
      let value: string;
      if (kind === 'number') {
        const heard = guesses.map(numbersFromSpeech).find((list) => list.length === 1);
        if (!heard) {
          notify('info', 'Say one number', `Heard “${guesses[0]}”.`);
          return;
        }
        value = String(heard[0]);
      } else if (kind === 'digits') {
        value = digitsFromSpeech(guesses[0]);
        if (!value) {
          notify('info', 'Say the digits one by one', `Heard “${guesses[0]}”.`);
          return;
        }
      } else {
        value = appendDictation(target.value, guesses[0]);
      }
      if (target.maxLength > 0 && value.length > target.maxLength) {
        notify('info', 'That was too long for this box', 'Nothing was added. Say a shorter version.');
        return;
      }
      typeInto(target, value);
    },
    [notify]
  );

  const start = useCallback(
    (target: Field) => {
      setAskFirst(false);
      setHearing('');
      setListening(true);
      const finish = () => {
        session.current = null;
        setListening(false);
      };
      session.current = listenOnce({
        onHearing: setHearing,
        onDone: (guesses) => {
          finish();
          insert(target, guesses);
        },
        onError: (code) => {
          finish();
          if (code !== 'aborted') notify('info', voiceErrorMessage(code));
          if (!voiceSupported()) setField(null);
        },
      });
    },
    [insert, notify]
  );

  const toggle = useCallback(() => {
    if (!field) return;
    if (session.current) session.current.stop();
    else if (voiceNoticeSeen()) start(field);
    else setAskFirst((open) => !open);
  }, [field, start]);

  // Follow the field being filled in. The button never takes focus, so the keyboard stays open.
  useEffect(() => {
    const onFocusIn = (e: FocusEvent) => {
      const next = voiceSupported() ? usableField(e.target) : null;
      setField((prev) => {
        if (prev !== next) {
          session.current?.stop();
          setAskFirst(false);
        }
        return next;
      });
    };
    const onFocusOut = (e: FocusEvent) => {
      if (e.relatedTarget) return;
      // Switching to another app also blurs the field, but it is still the active one then.
      setTimeout(() => {
        if (document.activeElement === document.body) {
          session.current?.stop();
          setAskFirst(false);
          setField(null);
        }
      }, 0);
    };
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      session.current?.cancel();
      session.current = null;
    };
  }, []);

  useEffect(() => {
    if (!field) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.code === 'KeyM') {
        e.preventDefault();
        toggle();
      }
    };
    field.addEventListener('keydown', onKeyDown as EventListener);
    return () => field.removeEventListener('keydown', onKeyDown as EventListener);
  }, [field, toggle]);

  // Keep the button on the field while the page or a dialog scrolls, and keep text clear of it.
  useLayoutEffect(() => {
    if (!field) {
      setBox(null);
      return;
    }
    const padding = field.style.paddingRight;
    field.style.paddingRight = `${BUTTON + 8}px`;
    const place = () => {
      const r = field.getBoundingClientRect();
      if (!field.isConnected || r.width === 0) {
        setField(null);
        return;
      }
      const middle = field instanceof HTMLTextAreaElement ? r.bottom - BUTTON - 4 : r.top + (r.height - BUTTON) / 2;
      const next = { top: middle, left: r.right - BUTTON - 4, bottom: r.bottom };
      setBox((prev) =>
        prev && prev.top === next.top && prev.left === next.left && prev.bottom === next.bottom ? prev : next
      );
    };
    place();
    const timer = setInterval(place, 300);
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      field.style.paddingRight = padding;
      clearInterval(timer);
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [field]);

  if (!field || !box) return null;

  const keepFocus = (e: React.SyntheticEvent) => e.preventDefault();
  const bubble = askFirst || listening;

  return createPortal(
    <div className="no-print" data-voice-input>
      <button
        type="button"
        tabIndex={-1}
        onMouseDown={keepFocus}
        onClick={toggle}
        aria-label={listening ? 'Stop voice input' : 'Speak instead of typing (Alt+M)'}
        aria-pressed={listening}
        title={listening ? 'Stop' : 'Speak instead of typing (Alt+M)'}
        style={{ top: box.top, left: box.left, width: BUTTON, height: BUTTON }}
        className={`fixed z-[60] flex items-center justify-center rounded-lg transition-colors ${
          listening ? 'animate-pulse bg-red-600 text-white' : 'bg-slate-100 text-brand hover:bg-slate-200'
        }`}
      >
        {listening ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
      </button>
      {bubble && (
        <div
          role="status"
          onMouseDown={keepFocus}
          style={{ top: box.bottom + 6, right: Math.max(8, window.innerWidth - box.left - BUTTON - 4) }}
          className="fixed z-[60] max-w-[min(20rem,calc(100vw-1rem))] rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-700 shadow-lg"
        >
          {listening ? (
            <p>{hearing || (kindOf(field) === 'text' ? 'Listening. Speak now.' : 'Listening. Say the number.')}</p>
          ) : (
            <>
              <p>{VOICE_NOTICE}</p>
              <button
                type="button"
                onMouseDown={keepFocus}
                onClick={() => {
                  markVoiceNoticeSeen();
                  start(field);
                }}
                className="btn-main mt-3 w-full"
              >
                Continue and speak
              </button>
            </>
          )}
        </div>
      )}
    </div>,
    document.body
  );
}
