/**
 * Ephemeral in-memory store for Power Dialer sessions. The lead list for a session
 * can be in the hundreds, so we avoid stuffing it into the URL; the caller stashes
 * the list here, navigates to /power-dialer, and the page reads it back by id.
 *
 * Nothing persists across reloads — a reload during a session ends it, which matches
 * the mock-CRM demo behaviour.
 */

export interface PowerDialerSessionSeed {
  listTitle: string;
  listKey: string;
  leadIds: string[];
  startedAt: string;
}

const sessions = new Map<string, PowerDialerSessionSeed>();

function nid(): string {
  return `pds_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function createSession(seed: Omit<PowerDialerSessionSeed, "startedAt">): string {
  const id = nid();
  sessions.set(id, { ...seed, startedAt: new Date().toISOString() });
  return id;
}

export function readSession(id: string): PowerDialerSessionSeed | undefined {
  return sessions.get(id);
}

export function clearSession(id: string): void {
  sessions.delete(id);
}
