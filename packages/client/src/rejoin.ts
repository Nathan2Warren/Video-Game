/**
 * The room (and resume token) this tab should go back to after a reload: a deploy, a new build, or iOS discarding
 * a backgrounded tab. Session storage, so it is per tab and never in a URL. Taking it clears it, so a page that
 * fails to rejoin falls back to the home screen instead of looping.
 */
import { isFreeRoam, isGameMode, modeOfRoomId } from '@game/shared';

export interface Rejoin {
  room: string;
  resume?: string;
  /** A deploy interrupted a fresh join before its first usable Hello. */
  start?: 'miami';
  /** A mode-specific quick join interrupted before the server assigned a room. */
  mode?: 'night' | 'gungame';
}

/**
 * A socket can close before its first Hello (e.g. slow shader compilation).
 * Until the server gives us a resume token we still need the requested spawn.
 * Once we have a character, reconnect at its current position: the token alone.
 *
 * `starting` (the first load is still on screen) sends the place with the token. A slow first render can outlast the
 * server's resume grace, as a Miami start's first frames did on software rendering: the socket dropped, the retry came
 * after the 30 s, and the replacement character began at the room's spawn instead of the linked place. A valid token
 * still wins on the server; only a character replaced before play began takes the place again.
 */
export function joinTarget(resume: string, at?: string, starting = false): { resume: string; at?: string } {
  return at && (!resume || starting) ? { resume, at } : { resume };
}

const KEY = 'rejoin';
/** A saved rejoin older than this is stale (the server's grace and any deploy are long over). */
const MAX_AGE_MS = 10 * 60_000;

export function saveRejoin(rejoin: Rejoin): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...rejoin, at: Date.now() }));
  } catch {
    // Private mode or storage off: a reload just goes to the home screen.
  }
}

export function clearRejoin(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // As above.
  }
}

/** Reads and clears the saved rejoin; null if none, stale, or malformed. */
export function takeRejoin(now = Date.now()): Rejoin | null {
  let raw: string | null;
  try {
    raw = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as { room?: unknown; resume?: unknown; start?: unknown; mode?: unknown; at?: unknown };
    if (typeof value.room !== 'string' || typeof value.at !== 'number' || now - value.at > MAX_AGE_MS) return null;
    if (value.room !== '' && !/^[a-z0-9-]{1,32}$/.test(value.room)) return null;
    const resume = typeof value.resume === 'string' && /^[0-9a-f]{32}$/.test(value.resume) ? value.resume : undefined;
    if (resume) return { room: value.room, resume };
    const retry: Rejoin = { room: value.room };
    if (!value.room && (value.mode === 'night' || value.mode === 'gungame')) retry.mode = value.mode;
    if (value.start === 'miami' && isFreeRoam(retry.mode ?? modeOfRoomId(value.room))) retry.start = 'miami';
    return retry;
  } catch {
    return null;
  }
}

/**
 * The saved rejoin, unless the link asks for somewhere else: `?room=` another room, or `?play=<mode>` a room of
 * another mode. A link that matches the saved room (a reload of it) still resumes the character. `?military` is free
 * roam (it only picks where a fresh character starts), so a reload of it resumes the character wherever it is.
 * `?at=<place>` never resumes: it starts a fresh character at the place.
 */
export function rejoinFor(rejoin: Rejoin | null, params: URLSearchParams): Rejoin | null {
  if (!rejoin) return null;
  // A place link (?at=) always starts a fresh character there: following one link after another in the same tab must
  // land at each place, not resume the last one's character. (`?at=list` only lists them.)
  const at = params.get('at');
  if (at !== null && at !== '' && at.trim().toLowerCase() !== 'list') return null;
  const room = params.get('room');
  if (room !== null) return room === rejoin.room ? rejoin : null;
  const play = params.get('play');
  const mode = params.has('military') ? 'free' : play !== null ? (isGameMode(play) ? play : 'free') : null;
  if (mode !== null && (rejoin.mode ?? (rejoin.room ? modeOfRoomId(rejoin.room) : null)) !== mode) return null;
  return rejoin;
}
