// Subset of Optimisarr's API shapes that the MVP reads/writes.
// Field names mirror the server JSON exactly (see web/src/lib/api.ts).

export type JobStatus =
  | 'Queued'
  | 'Probing'
  | 'Transcoding'
  | 'Leased'
  | 'Verifying'
  | 'AwaitingVerification'
  | 'AwaitingSizeReview'
  | 'ReadyToReplace'
  | 'Cancelled'
  | 'Failed'
  | 'Completed';

export interface Job {
  id: number;
  status: JobStatus;
  executionAttempt?: number;
  mediaFileId?: number;
  relativePath?: string | null;
  workerName?: string | null;
  videoEncoder?: string | null;
  // Where a remote worker says it is (Claimed, FetchingSource, Encoding, Delivering); null for local work.
  remoteStage?: string | null;
  progress?: number | null;
  errorMessage?: string | null;
  retryReason?: string | null;
  // The verified output is being moved into place right now.
  finalizing?: boolean;
  // Set on a failed job whose only miss is picture quality: whether a person may accept it anyway.
  belowTarget?: { eligible: boolean; refusal: string } | null;
  outputSizeBytes?: number | null;
  sourceSizeBytes?: number | null;
  enqueuedAt?: string;
  startedAt?: string | null;
  finishedAt?: string | null;
}

export interface QueueStatus {
  // Only the operator's own pause; automatic holds (playback, low disk) show up in blockedReason.
  manuallyPaused?: boolean;
  encoderMode?: string;
  maxConcurrentJobs?: number;
  runningJobs?: number;
  canStart?: boolean;
  blockedReason?: string | null;
  // Why nothing starts although dispatch is ready, e.g. the library's time window is shut.
  waitingReason?: string | null;
  // The work disk's headroom, and the floor settings keep it above.
  freeDiskBytes?: number | null;
  minFreeDiskBytes?: number | null;
  workRoot?: string;
  hardwareAccelerated?: boolean;
  workloadLanes?: WorkloadLane[];
  // What is playing on the media server while playback holds the queue; [] otherwise.
  playbackHolds?: PlaybackHold[];
}

// One class of work the server dispatches in parallel (video, non-video, evidence, …).
export interface WorkloadLane {
  lane: 'Video' | 'NonVideo' | 'Evidence' | 'Finalization' | 'Workers' | string;
  active: number;
  capacity: number;
  waiting: number;
  reason?: string | null;
}

// A viewer whose stream keeps the queue from starting an encode. A watcher that hides viewers
// sends no user or device, so both are optional.
export interface PlaybackHold {
  watcher: string;
  kind: 'Episode' | 'Movie' | 'Track' | 'Other' | string;
  title?: string | null;
  series?: string | null;
  season?: number | null;
  episode?: number | null;
  year?: number | null;
  artist?: string | null;
  user?: string | null;
  device?: string | null;
  paused: boolean;
  artworkUrl?: string | null;
}

export interface Stats {
  filesOptimised?: number;
  bytesSaved?: number;
  originalBytes?: number;
  optimisedBytes?: number;
  averageSavingPercent?: number;
  queued?: number;
  running?: number;
  readyToReplace?: number;
  failed?: number;
  inQuarantine?: number;
}

// One local calendar day, oldest first; the server includes the days that saved nothing.
export interface DailySaving {
  date: string; // YYYY-MM-DD
  bytesSaved: number;
  files: number;
}

// Replaced: the new file is in place and the original waits in quarantine (still reversible).
// Purged: the original has been deleted for good.
export type ReplacementStatus = 'Pending' | 'RollbackPending' | 'Replaced' | 'RolledBack' | 'Purged';

export interface Replacement {
  id: number;
  status?: ReplacementStatus;
  jobId?: number;
  mediaFileId?: number;
  originalPath?: string;
  quarantinePath?: string;
  finalPath?: string;
  originalSizeBytes?: number;
  newSizeBytes?: number;
  replacedAt?: string;
  rolledBackAt?: string | null;
  purgedAt?: string | null;
}

// ---- Libraries
export interface Library {
  id: number;
  name: string;
  path: string;
  mediaType: string;
  ruleProfile?: string;
  enabled: boolean;
  fileCount: number;
  // The library's own time window: when it may pull new files on its own. Equal start/end = all day.
  autoEnqueueEnabled?: boolean;
  autoEnqueueWindowStart?: string; // "HH:mm", the server's local time
  autoEnqueueWindowEnd?: string; // "HH:mm"
  autoReplace?: boolean;
  lastAutoEnqueueAt?: string | null;
}

// Only the settings this app reads; the rest of the server's settings stay in the web UI.
export interface ServerSettings {
  libraryScanIntervalHours?: number;
  maxConcurrentJobs?: number;
  minFreeDiskBytes?: number;
}

export interface CandidateSummary {
  libraryId: number;
  eligible: number;
  skipped: number;
}

export interface ScanSummary {
  discovered: number;
  added: number;
  updated: number;
  skippedUnsettled: number;
  unavailableFolders?: string[];
}

export interface EnqueueResult {
  enqueued: number;
  alreadyQueued: number;
  ineligible: number;
  importing: number;
}

export type InventoryFilter = 'all' | 'eligible' | 'skipped' | 'unprobed';

export interface InventoryRow {
  file: {
    id: number;
    relativePath: string;
    sizeBytes: number;
    videoCodec: string | null;
    audioCodecs: string | null;
    height: number | null;
    probeError: string | null;
  };
  eligible: boolean | null; // null: not inspected yet, so there is no verdict
  reason: string | null;
  retryJobId?: number | null; // the earlier failed job that holds this file back
}

export interface InventoryPage {
  items: InventoryRow[];
  total: number;
  counts: Record<InventoryFilter, number>;
}

export type WorkerOs = 'windows' | 'macos' | 'linux';
export type WorkerStatus = 'online' | 'offline';

export interface Worker {
  id: number;
  name: string;
  operatingSystem: WorkerOs;
  architecture?: string;
  online: boolean;
  protocolVersion?: number;
  sidecarVersion?: string | null;
  videoEncoders?: string[];
  audioEncoders?: string[];
  hardwareDecoders?: string[];
  cpuBusyFraction?: number | null;
  gpuBusyFraction?: number | null;
  activeJobs?: { jobId: number; relativePath: string | null; stage: string; progress?: number }[];
  heldLeases?: number;
  drainRequestedAt?: string | null;
  revokedAt?: string | null;
  lastSeenAt?: string;
  lastProblem?: string | null;
  lastProblemAt?: string | null;
}

export interface WorkerPairingCode {
  code: string;
  expiresUtc?: string;
}

// The server's own host load, served by GET /api/system/metrics (HostMetricsService samples the
// machine continuously, independent of any encode). cpuPercent/gpuPercent are 0-100; a null means
// this machine reports none (e.g. an OS with no unprivileged GPU sensor) — show a blank, not "0".
export interface SystemMetrics {
  hostName: string;
  operatingSystem: string;
  architecture: string;
  cpuPercent: number | null;
  gpuSupported: boolean;
  gpuPercent: number | null;
  gpuEngine?: string | null;
}
