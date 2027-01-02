import { useMemo, useSyncExternalStore } from 'react';
import { netState, subscribeNet } from '../lib/offline/net';
import { subscribeOutbox, waitingSheets } from '../lib/offline/outbox';

export const useNet = () => useSyncExternalStore(subscribeNet, netState, netState);

/** Attendance and scores this person saved that the school's records do not have yet. */
export function useWaiting(userId: string | undefined) {
  const list = useSyncExternalStore(subscribeOutbox, waitingSheets, waitingSheets);
  return useMemo(() => list.filter((e) => e.userId === userId), [list, userId]);
}
