import { api } from './client';
import { getBaseUrl, getToken } from '../config';
import type {
  CandidateSummary,
  DailySaving,
  EnqueueResult,
  InventoryFilter,
  InventoryPage,
  Job,
  Library,
  QueueStatus,
  Replacement,
  ScanSummary,
  ServerSettings,
  Stats,
  SystemMetrics,
  Worker,
  WorkerPairingCode,
} from './types';

// ---- Queue / Status
export const queueStatus = () => api<QueueStatus>('/api/queue/status');
export const queuePause = () => api<QueueStatus>('/api/queue/pause', { method: 'POST' });
export const queueResume = () => api<QueueStatus>('/api/queue/resume', { method: 'POST' });

// ---- Stats
export const stats = () => api<Stats>('/api/stats');
// Read-only slice of the server settings the schedule screen needs (scan interval, disk floor).
export const serverSettings = () => api<ServerSettings>('/api/settings');
// The phone's own offset, so a file finished just after local midnight counts on the right day.
export const dailySavings = (days: number) =>
  api<DailySaving[]>(`/api/results/daily?days=${days}&utcOffsetMinutes=${-new Date().getTimezoneOffset()}`);

// ---- Jobs
export const job = (id: number) => api<Job>(`/api/jobs/${id}`);
export const allJobs = () => api<Job[]>('/api/jobs');
export const jobLog = (id: number) => api<string>(`/api/jobs/${id}/log`, { as: 'text' });
export const cancelJob = (id: number) => api<{ id: number; status: string }>(`/api/jobs/${id}/cancel`, { method: 'POST' });
export const approveSizePreflight = (id: number) =>
  api<{ id: number; status: string }>(`/api/jobs/${id}/approve-size-preflight`, { method: 'POST' });
export const retryJob = (id: number, higherQuality = false) =>
  api<{ id: number; status: string }>(`/api/jobs/${id}/retry?higherQuality=${higherQuality}`, { method: 'POST' });
export const replaceJob = (id: number) => api<Replacement>(`/api/jobs/${id}/replace`, { method: 'POST' });
export const acceptBelowTarget = (id: number, executionAttempt: number) =>
  api<Replacement>(`/api/jobs/${id}/accept-below-target`, { method: 'POST', body: { executionAttempt } });

// ---- Libraries
export const libraries = () => api<Library[]>('/api/libraries');
export const candidateSummary = () => api<CandidateSummary[]>('/api/candidates/summary');
export const scanLibrary = (id: number) => api<ScanSummary>(`/api/libraries/${id}/scan`, { method: 'POST' });
export const enqueueLibrary = (id: number) =>
  api<EnqueueResult>(`/api/libraries/${id}/enqueue`, { method: 'POST' });
export const enqueueFile = (id: number) =>
  api<{ jobId: number; alreadyQueued: boolean }>(`/api/media/${id}/enqueue`, { method: 'POST' });
export const inventory = (p: {
  libraryId: number;
  show: InventoryFilter;
  search: string;
  page: number;
  pageSize: number;
}) =>
  api<InventoryPage>(
    `/api/inventory?libraryId=${p.libraryId}&show=${p.show}&page=${p.page}&pageSize=${p.pageSize}` +
      (p.search ? `&search=${encodeURIComponent(p.search)}` : ''),
  );

// ---- Replacements (things awaiting your approve / rollback)
export const replacements = () => api<Replacement[]>('/api/replacements');
// "Approve" on the server DELETES the quarantined original for good; only the new file remains.
export const approveReplacement = (id: number) =>
  api<Replacement>(`/api/replacements/${id}/approve`, { method: 'POST' });
export const rollbackReplacement = (id: number) =>
  api<Replacement>(`/api/replacements/${id}/rollback`, { method: 'POST' });

// ---- Raw streaming for the A/B comparison players ---------------------------------------------
// The video player cannot go through the fetch-based `api` client; it needs a URL plus headers, so
// these hand it an expo-video source directly. Range-enabled on the server, seekable on the device.
export interface StreamSource {
  uri: string;
  headers?: Record<string, string>;
}

const trimSlash = (s: string) => s.replace(/\/+$/, '');

// PLAY SAFETY NET (the stream's container): a native player opens MP4/MOV and HLS itself, but iOS
// AVPlayer cannot demux Matroska at all. The server remuxes a `.mkv` copy-codec to fragmented MP4
// on the `/content` route, so the compare panel asks what it actually got back before mounting a
// player — otherwise an unplayable file is just a black rectangle with no explanation.
export interface StreamProbe {
  contentType: string;
  // The server produced a fresh MP4 for us (ffmpeg copy-remux), so seeking is unreliable.
  remuxed: boolean;
  reachable: boolean;
}

// Straight at the media URL, with the bearer attached for the player. Every server version serves
// `/api/…/content`; only the signing route is newer.
const directSource = async (relativePath: string): Promise<StreamSource> => {
  const base = await getBaseUrl();
  const token = await getToken();
  return {
    uri: `${trimSlash(base)}${relativePath}`,
    ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
  };
};

// Ask the server for a short-lived, single-file signed URL to a media /content path. Preferred: the
// URL carries no token, so it can't leak in a log or a shared screenshot, and it expires.
// A server that predates `/api/stream/sign` answers that route with the web page's HTML (HTTP 200,
// not JSON) instead of a 404, so any failure here falls back to the direct URL + header instead of
// breaking A/B.
export const streamSource = async (relativePath: string): Promise<StreamSource> => {
  try {
    const signed = await api<{ url?: string }>(
      `/api/stream/sign?path=${encodeURIComponent(relativePath)}`,
    );
    if (typeof signed?.url !== 'string' || !signed.url) return directSource(relativePath);
    const base = await getBaseUrl();
    return { uri: `${trimSlash(base)}${signed.url.startsWith('/') ? signed.url : `/${signed.url}`}` };
  } catch {
    return directSource(relativePath);
  }
};

// One byte of the stream, read for its Content-Type only, then dropped. `Range: bytes=0-0` keeps a
// range-served file at one byte; a remuxing server ignores ranges and starts ffmpeg, which is killed
// when we cancel the body — the same cost as opening the player would have paid anyway.
export const probeStream = async (src: StreamSource): Promise<StreamProbe> => {
  try {
    const res = await fetch(src.uri, {
      headers: { ...(src.headers ?? {}), Range: 'bytes=0-0' },
    });
    const type = (res.headers.get('content-type') ?? '').toLowerCase().split(';')[0].trim();
    const ok = res.ok || res.status === 206;
    try {
      await res.body?.cancel();
    } catch {
      /* body already consumed */
    }
    return { contentType: type, remuxed: ok && type === 'video/mp4', reachable: ok };
  } catch {
    return { contentType: '', remuxed: false, reachable: false };
  }
};

// Containers the phone's own player opens without help. An empty type is treated as playable: a
// server that answers without a header may still play, and we would rather try than refuse.
export const nativePlayable = (probe: StreamProbe): boolean => {
  const t = probe.contentType;
  if (!probe.reachable) return false;
  if (t === '') return true;
  return (
    t === 'video/mp4' ||
    t === 'video/quicktime' ||
    t === 'video/m4v' ||
    t === 'application/vnd.apple.mpegurl' ||
    t === 'application/x-mpegurl'
  );
};

export const replacementStreamSource = (id: number, which: 'original' | 'replacement') =>
  streamSource(`/api/replacements/${id}/${which}/content`);

// Stream sources for a READY-TO-REPLACE job's A/B compare: original = the source media file,
// encoded = this job's staged output. Both go through the same signed `/content` route (server
// remuxes a `.mkv` copy-codec to fMP4 so iOS AVPlayer can open the original side too).
export const jobOriginalSource = (mediaFileId: number) =>
  streamSource(`/api/media/${mediaFileId}/content`);

export const jobEncodedSource = (jobId: number) => streamSource(`/api/jobs/${jobId}/output/content`);

// ---- Workers / pairing
export const systemMetrics = () => api<SystemMetrics>('/api/system/metrics');
export const workers = () => api<Worker[]>('/api/workers');
export const drainWorker = (id: number) => api<Worker>(`/api/workers/${id}/drain`, { method: 'POST' });
export const resumeWorker = (id: number) => api<Worker>(`/api/workers/${id}/drain`, { method: 'DELETE' });
export const revokeWorker = (id: number) => api<void>(`/api/workers/${id}`, { method: 'DELETE' });
export const forgetWorker = (id: number) => api<void>(`/api/workers/${id}/forget`, { method: 'POST' });
export const issuePairingCode = () => api<WorkerPairingCode>('/api/workers/pairing-code', { method: 'POST' });
export const activePairingCode = () => api<WorkerPairingCode | null>('/api/workers/pairing-code');
export const cancelPairingCode = () => api<void>('/api/workers/pairing-code', { method: 'DELETE' });
