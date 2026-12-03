import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { HubConnectionBuilder, LogLevel } from '@microsoft/signalr';
import type { Lang } from '../i18n';
import { useLang } from '../i18n';
import { getBaseUrl, getToken } from '../config';
import { liveJobs } from '../api/endpoints';
import type { Job } from '../api/types';
import { isNotifyEnabled, notify } from '../notify';

export type ConnMode = 'signalr' | 'poll' | 'off';

const CACHE_KEY = 'opti.jobs.cache';
const POLL_MS = 5000;

interface JobsContextValue {
  jobs: Job[];
  refresh: () => Promise<void>;
  mode: ConnMode; // how we are currently fed
  error: string | null; // last fetch error (non-fatal when we still serve the cache)
  offline: boolean; // true while serving the cached snapshot without a live feed
}

const JobsCtx = createContext<JobsContextValue>({
  jobs: [],
  refresh: async () => {},
  mode: 'off',
  error: null,
  offline: true,
});

export const useJobs = () => useContext(JobsCtx);

// One app-wide feed shared by every screen (was a per-screen useJobsConnection hook). Besides
// de-duplicating the SignalR/poll connection, the provider diffs each snapshot to fire a local
// notification when a job transitions to Failed/Completed, and seeds lazy launch/reconnect from the
// last-good snapshot persisted in AsyncStorage so the list is never a blank flash.
export function JobsProvider({ children }: { children: React.ReactNode }) {
  const { lang } = useLang();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [mode, setMode] = useState<ConnMode>('off');
  const [error, setError] = useState<string | null>(null);

  const langRef = useRef<Lang>(lang);
  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  const prevRef = useRef<Map<number, string>>(new Map()); // jobId -> last observed status
  const seenRef = useRef<Set<string>>(new Set()); // notification keys already fired this session
  const primedRef = useRef(false); // first snapshot just populates prevRef; no notifications yet

  const refresh = useCallback(async () => {
    try {
      const next = await liveJobs();
      setJobs(next);
      setError(null);
      AsyncStorage.setItem(CACHE_KEY, JSON.stringify(next)).catch(() => {});
      if (primedRef.current) {
        void emitTransitions(next, prevRef.current, seenRef.current, langRef.current);
      }
      prevRef.current = new Map(next.map((j) => [j.id, j.status ?? '']));
      primedRef.current = true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Lỗi tải danh sách job');
      setMode((m) => (m === 'signalr' ? m : 'off'));
    }
  }, []);

  useEffect(() => {
    let hub: ReturnType<typeof HubConnectionBuilder.prototype.build> | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let active = true;

    (async () => {
      try {
        const base = await getBaseUrl();
        const token = await getToken();
        hub = new HubConnectionBuilder()
          .withUrl(`${base}/hubs/jobs`, { accessTokenFactory: () => token })
          .withAutomaticReconnect()
          .configureLogging(LogLevel.Error)
          .build();
        hub.on('jobsChanged', () => {
          if (active) void refresh();
        });
        await hub.start();
        if (!active) return;
        setMode('signalr');
        void refresh();
      } catch {
        if (!active) return;
        setMode('poll');
        void refresh();
        timer = setInterval(() => {
          if (active) void refresh();
        }, POLL_MS);
      }
    })();

    return () => {
      active = false;
      if (hub) void hub.stop().catch(() => {});
      if (timer) clearInterval(timer);
    };
  }, [refresh]);

  // Seed from the last-good snapshot on launch so the list renders immediately.
  useEffect(() => {
    AsyncStorage.getItem(CACHE_KEY)
      .then((s) => {
        try {
          if (s) setJobs(JSON.parse(s) as Job[]);
        } catch {
          /* cache unusable — drop it */
        }
      })
      .catch(() => {});
  }, []);

  const offline = mode !== 'signalr' && mode !== 'poll';

  return (
    <JobsCtx.Provider value={{ jobs, refresh, mode, error, offline }}>{children}</JobsCtx.Provider>
  );
}

// Emit local notifications for jobs that just landed on a terminal state. The first snapshot a
// session sees is treated as the baseline (primedRef) so restarts do not spam "finished" for jobs
// that completed while the app was closed.
async function emitTransitions(
  next: Job[],
  prev: Map<number, string>,
  seen: Set<string>,
  lang: Lang,
) {
  try {
    if (!(await isNotifyEnabled())) return;
  } catch {
    return;
  }
  const lines: { title: string; body: string }[] = [];
  const name = (j: Job) => `#${j.id} — ${(j.relativePath ?? j.title ?? '').slice(0, 110)}`;
  for (const j of next) {
    const before = prev.get(j.id);
    if (j.status === 'Completed' && before !== 'Completed') {
      const k = `c:${j.id}`;
      if (seen.has(k)) continue;
      seen.add(k);
      lines.push({ title: lang === 'vi' ? '✅ Job hoàn tất' : '✅ Job finished', body: name(j) });
    } else if (j.status === 'Failed' && before !== 'Failed') {
      const k = `f:${j.id}`;
      if (seen.has(k)) continue;
      seen.add(k);
      lines.push({ title: lang === 'vi' ? '⚠️ Job thất bại' : '⚠️ Job failed', body: name(j) });
    }
  }
  for (const l of lines) await notify(l.title, l.body);
}
