import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Clock, WifiOff } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useNet, useWaiting } from '../../hooks/useOffline';
import { checkNow, lastOnlineAt, noteMissing } from '../../lib/offline/net';
import { dropSheet, needsLook, preferMine, sendWaiting, type WaitingSheet } from '../../lib/offline/outbox';
import { useIsDesktop } from '../layout/Band';
import { Modal } from './Primitives';
import { useToast } from './Toast';
import { btnMain, btnPlain } from './buttons';

const SEND_EVERY_MS = 60_000;
const things = (n: number) => (n === 1 ? '1 saved page' : `${n} saved pages`);

function lastSeen(at: number | null): string {
  if (!at) return '';
  const then = new Date(at);
  const time = then.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (then.toDateString() === new Date().toDateString()) return ` from ${time} today`;
  return ` from ${then.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}`;
}

/** Says when there is no internet, and sends what was saved meanwhile once it is back. */
export function OfflineStrip({ page }: { page: string }) {
  const { user, activeMembership } = useAuth();
  const { notify } = useToast();
  const { online, slow, missing } = useNet();
  const waiting = useWaiting(user?.id);
  const device = useIsDesktop() ? 'computer' : 'phone';
  const [open, setOpen] = useState(false);
  const [checking, setChecking] = useState(false);

  const userId = user?.id;
  const look = waiting.filter(needsLook);
  const queued = waiting.length - look.length;

  const send = useCallback(async () => {
    if (!userId) return;
    const { sent, needLook } = await sendWaiting(userId).catch(() => ({ sent: [], needLook: 0 }));
    if (sent.length > 0) {
      notify('success', 'Sent to the school', sent.length === 1 ? sent[0].label : `${sent.length} saved pages have been sent.`);
      window.dispatchEvent(new Event('edubridge:data-changed'));
    }
    if (needLook > 0) notify('info', 'Something needs you', 'Part of what you saved without internet was not sent. See the top of the page.');
  }, [notify, userId]);

  // Changes with every save, so that a page saved while online is sent straight away.
  const saves = waiting.map((e) => e.rev).join();
  useEffect(() => {
    if (!online || queued === 0) return;
    void send();
    const every = window.setInterval(() => void send(), SEND_EVERY_MS);
    return () => window.clearInterval(every);
  }, [online, queued, saves, send]);

  const wasOnline = useRef(online);
  useEffect(() => {
    if (online && !wasOnline.current) window.dispatchEvent(new Event('edubridge:data-changed'));
    wasOnline.current = online;
  }, [online]);

  useEffect(() => noteMissing(false), [page]);

  const calm = online && !slow;
  if (calm && waiting.length === 0) return null;

  const tryAgain = async () => {
    setChecking(true);
    const back = await checkNow();
    setChecking(false);
    if (!back) notify('info', 'Still no internet', 'You can carry on. The app keeps checking.');
  };

  return (
    <div className="no-print mb-5 space-y-3">
      {(!calm || queued > 0) && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-x-4 rounded-xl bg-amber-50 px-4 py-2.5 text-sm text-amber-950">
          <div className="flex min-w-0 flex-1 basis-56 items-start gap-3">
            {calm ? <Clock className="mt-0.5 h-5 w-5 shrink-0" /> : <WifiOff className="mt-0.5 h-5 w-5 shrink-0" />}
            <div>
              {!calm && (
                <p>
                  <strong>{online ? 'Slow internet.' : 'No internet.'}</strong>{' '}
                  {missing
                    ? `Some of this page is not on this ${device} yet. Open it once with internet and it will show here next time.`
                    : `You are seeing the copy on this ${device}${online ? '' : lastSeen(lastOnlineAt())}.`}
                </p>
              )}
              {queued > 0 && (
                <p>
                  {things(queued)} {online ? 'on the way to the school.' : 'waiting to be sent.'}
                </p>
              )}
            </div>
          </div>
          {!online && (
            <button
              type="button"
              disabled={checking}
              onClick={() => void tryAgain()}
              className="min-h-[44px] shrink-0 font-bold underline underline-offset-4"
            >
              {checking ? 'Checking...' : 'Check again'}
            </button>
          )}
        </div>
      )}
      {look.length > 0 && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-x-4 rounded-xl bg-red-50 px-4 py-2 text-sm text-red-900">
          <p className="flex min-w-0 flex-1 basis-56 items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
            <span>
              <strong>{things(look.length)}</strong> could not be sent in full.
            </span>
          </p>
          <button type="button" onClick={() => setOpen(true)} className="min-h-[44px] shrink-0 font-bold underline underline-offset-4">
            See why
          </button>
        </div>
      )}
      <Modal open={open && look.length > 0} onClose={() => setOpen(false)} title="Not sent yet" size="md">
        <div className="space-y-6">
          {look.map((entry) => (
            <Problem key={entry.id} entry={entry} device={device} canOverrule={activeMembership?.role !== 'teacher'} />
          ))}
        </div>
      </Modal>
    </div>
  );
}

function Problem({ entry, device, canOverrule }: { entry: WaitingSheet; device: string; canOverrule: boolean }) {
  const clashes = entry.clashes || [];
  const clashing = new Set(clashes.map((c) => c.studentId));
  const closed = !canOverrule && clashes.length > 0 && clashes.every((c) => c.final);
  const others = entry.rows.filter((r) => !clashing.has(r.student_id));
  return (
    <section>
      <h3 className="text-base font-bold">{entry.label}</h3>
      {clashes.length > 0 && (
        <>
          <p className="mt-1 text-sm text-slate-600">
            Someone else saved {clashes.length === 1 ? 'this student' : 'these students'} while you had no internet. Nothing of theirs was changed.
            {closed && ' If it is wrong, ask the school office to correct it.'}
          </p>
          <ul className="mt-2 divide-y divide-slate-200">
            {clashes.map((c) => (
              <li key={c.studentId} className="py-2.5">
                <p className="font-bold">{entry.names[c.studentId] || 'Student'}</p>
                <p className="text-sm">In the school’s records: {c.theirs}</p>
                <p className="text-sm">Yours: {c.mine}</p>
              </li>
            ))}
          </ul>
        </>
      )}
      {entry.refused && (
        <p className="mt-2 text-sm text-slate-700">
          {entry.refused} {others.length > 0 && `Not sent: ${others.map((r) => entry.names[r.student_id] || 'Student').join(', ')}.`}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-3">
        <button type="button" onClick={() => dropSheet(entry)} className={btnMain}>
          {clashes.length > 0 ? 'Keep the school’s' : `Remove from this ${device}`}
        </button>
        {!closed && (
          <button type="button" onClick={() => preferMine(entry)} className={btnPlain}>
            {clashes.length > 0 ? 'Use mine' : 'Try again'}
          </button>
        )}
      </div>
    </section>
  );
}
