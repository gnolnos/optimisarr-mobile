import type { JobStatus } from './api/types';

export function bytes(n?: number | null): string {
  if (n === null || n === undefined) return '—';
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n;
  let i = -1;
  do {
    v /= 1024;
    i += 1;
  } while (v >= 1024 && i < units.length - 1);
  return `${v.toFixed(v >= 10 ? 0 : 1)} ${units[i]}`;
}

// A worker or the server is actively holding the job (the same set the server counts as "running").
export const PROCESSING: JobStatus[] = ['Probing', 'Transcoding', 'Verifying', 'Leased', 'AwaitingVerification'];

// Still in flight: these can be cancelled, and the same file cannot be queued a second time.
export const ACTIVE: JobStatus[] = [...PROCESSING, 'Queued', 'AwaitingSizeReview', 'ReadyToReplace'];
