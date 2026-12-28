import type { PlaybackHold, QueueStatus } from './api/types';
import { fill, type T } from './i18n';

// ---- Time windows ------------------------------------------------------------------------------
// A library says when it may pull new files as two "HH:mm" strings in the server's local time.
// Equal start and end means "all day"; end earlier than start means the window runs overnight.

export interface WindowState {
  allDay: boolean;
  overnight: boolean;
  // True when the phone's own clock currently sits inside the window.
  open: boolean;
  start: string;
  end: string;
}

function clockMinutes(hhmm: string | undefined): number | null {
  if (!hhmm) return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

export function windowState(
  start: string | undefined,
  end: string | undefined,
  now: Date = new Date(),
): WindowState | null {
  const s = clockMinutes(start);
  const e = clockMinutes(end);
  if (s === null || e === null) return null;
  const nowMin = now.getHours() * 60 + now.getMinutes();
  // A zero-length window is the server's way of saying "no time limit".
  if (s === e) return { allDay: true, overnight: false, open: true, start: start!, end: end! };
  const overnight = s > e;
  const open = overnight ? nowMin >= s || nowMin < e : nowMin >= s && nowMin < e;
  return { allDay: false, overnight, open, start: start!, end: end! };
}

// ---- How many jobs may run at once -------------------------------------------------------------
// Newer servers split the budget into lanes; the headline figure is their sum, not maxConcurrentJobs.
// Older servers report no lanes at all, so fall back to the flat limit.
export function workloadCapacity(q: QueueStatus | null): number {
  if (!q) return 0;
  const lanes = q.workloadLanes;
  if (!lanes?.length) return q.maxConcurrentJobs ?? 0;
  const counted = lanes.filter((l) => l.lane === 'Video' || l.lane === 'NonVideo' || l.lane === 'Evidence');
  if (!counted.length) return q.maxConcurrentJobs ?? 0;
  return counted.reduce((total, l) => total + l.capacity, 0);
}

// ---- What is playing ---------------------------------------------------------------------------
// Mirrors the web UI's wording: "Show · S2E5 · Title", "Film (1999)", "Song — Artist".

function episodeNumber(season?: number | null, episode?: number | null): string | null {
  if (season == null || episode == null) return null;
  return `S${season}E${episode}`;
}

export function playbackTitle(hold: PlaybackHold, t: T): string {
  if (hold.kind === 'Episode') {
    const parts = [hold.series, episodeNumber(hold.season, hold.episode), hold.title].filter(
      (p): p is string => !!p,
    );
    if (parts.length) return parts.join(' · ');
  }
  if (hold.kind === 'Track' && hold.title && hold.artist) {
    return fill(t, 'sch_track', { title: hold.title, artist: hold.artist });
  }
  if (hold.kind === 'Movie' && hold.title && hold.year != null) {
    return fill(t, 'sch_year_title', { title: hold.title, year: hold.year });
  }
  return hold.title ?? t('sch_unknown_title');
}

// Who is watching and where, or null when the server hides the viewer.
export function playbackViewer(hold: PlaybackHold, t: T): string | null {
  if (hold.user && hold.device) return fill(t, 'sch_user_device', { user: hold.user, device: hold.device });
  if (hold.user) return hold.user;
  if (hold.device) return fill(t, 'sch_on_device', { device: hold.device });
  return null;
}

// One line for the compact Status card: the first stream and who, plus how many more.
export function playbackSummary(holds: PlaybackHold[] | undefined, t: T): string | null {
  const first = holds?.[0];
  if (!first) return null;
  const head = playbackTitle(first, t) + (first.user ? ` · ${first.user}` : '');
  return holds && holds.length > 1 ? `${head} ${fill(t, 'sch_playback_more', { n: holds.length - 1 })}` : head;
}
