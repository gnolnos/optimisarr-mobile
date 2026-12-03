import { api, ApiOptions } from './client';
import { getBaseUrl } from '../config';
import type {
  Job,
  QueueStatus,
  Replacement,
  ReplacementDetail,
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

// ---- Jobs
export const job = (id: number) => api<Job>(`/api/jobs/${id}`);
export const allJobs = () => api<Job[]>('/api/jobs');
export const jobLog = (id: number) => api<string>(`/api/jobs/${id}/log`);
export const cancelJob = (id: number) => api<{ id: number; status: string }>(`/api/jobs/${id}/cancel`, { method: 'POST' });
export const approveSizePreflight = (id: number) =>
  api<{ id: number; status: string }>(`/api/jobs/${id}/approve-size-preflight`, { method: 'POST' });
export const retryJob = (id: number, higherQuality = false) =>
  api<{ id: number; status: string }>(`/api/jobs/${id}/retry?higherQuality=${higherQuality}`, { method: 'POST' });
export const replaceJob = (id: number) => api<Replacement>(`/api/jobs/${id}/replace`, { method: 'POST' });
export const acceptBelowTarget = (id: number, executionAttempt: number) =>
  api<Replacement>(`/api/jobs/${id}/accept-below-target`, { method: 'POST', body: { executionAttempt } });

// ---- Replacements (things awaiting your approve / rollback)
export const replacements = () => api<Replacement[]>('/api/replacements');
export const replacement = (id: number) => api<ReplacementDetail>(`/api/replacements/${id}`);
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

// Ask the server for a short-lived, single-file signed URL to a media /content path. The native
// player (iOS/Android AVPlayer) cannot attach an Authorization header, so the app authenticates the
// sign request with the normal api client (fetch → Bearer works fine on every platform) and hands
// the bounded URL straight to the player — no header needed, and never the admin token in a URL.
export const streamSign = (relativePath: string) =>
  api<{ url: string }>(`/api/stream/sign?path=${encodeURIComponent(relativePath)}`);

export const replacementStreamSource = async (
  id: number,
  which: 'original' | 'replacement',
): Promise<StreamSource> => {
  const relative = `/api/replacements/${id}/${which}/content`;
  const { url } = await streamSign(relative); // url is relative; prefix the base for the player.
  const base = await getBaseUrl();
  return { uri: `${trimSlash(base)}${url.startsWith('/') ? url : `/${url}`}` };
};

// Stream sources for a READY-TO-REPLACE job's A/B compare: original = the source media file,
// encoded = this job's staged output. Both go through the same signed `/content` route (server
// remuxes a `.mkv` copy-codec to fMP4 so iOS AVPlayer can open the original side too).
export const jobOriginalSource = async (mediaFileId: number): Promise<StreamSource> => {
  const { url } = await streamSign(`/api/media/${mediaFileId}/content`);
  const base = await getBaseUrl();
  return { uri: `${trimSlash(base)}${url.startsWith('/') ? url : `/${url}`}` };
};

export const jobEncodedSource = async (jobId: number): Promise<StreamSource> => {
  const { url } = await streamSign(`/api/jobs/${jobId}/output/content`);
  const base = await getBaseUrl();
  return { uri: `${trimSlash(base)}${url.startsWith('/') ? url : `/${url}`}` };
};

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
