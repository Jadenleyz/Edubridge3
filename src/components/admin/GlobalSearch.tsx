import React from 'react';
import { CommandLauncher } from '../shared/CommandLauncher';

/** Backwards-compatible wrapper for admin search using the unified CommandLauncher. */
export function GlobalSearch({ onNavigate }: { onNavigate: (tab: string) => void }) {
  return <CommandLauncher role="admin" onNavigate={onNavigate} />;
}
