import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { HubConnectionBuilder, LogLevel } from '@microsoft/signalr';
import type { Lang } from '../i18n';
import { useLang } from '../i18n';
import { getBaseUrl, getToken, onConnectionChange } from '../config';
import { allJobs } from '../api/endpoints';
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
  const [transport, setTransport] = useState<'signalr' | 'poll'>('poll');
  const [reachable, setReachable] = useState(false); // did the last fetch succeed?
  const [epoch, setEpoch] = useState(0); // bumped when the server address or token is saved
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
      const next = await allJobs();
      setJobs(next);
      setError(null);
      setReachable(true);
      AsyncStorage.setItem(CACHE_KEY, JSON.stringify(next)).catch(() => {});
      if (primedRef.current) {
        void emitTransitions(next, prevRef.current, seenRef.current, langRef.current);
      }
      prevRef.current = new Map(next.map((j) => [j.id, j.status ?? '']));
      primedRef.current = true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Lỗi tải danh sách job');
      setReachable(false);
    }
  }, []);

  // A different server has different jobs: start from a clean baseline so its history is not
  // announced as news, then reconnect.
  const baseRef = useRef<string | null>(null);
  useEffect(
    () =>
      onConnectionChange(() => {
        void getBaseUrl().then((base) => {
          if (base !== baseRef.current) {
            primedRef.current = false;
            prevRef.current = new Map();
            seenRef.current = new Set();
            setJobs([]);
            AsyncStorage.removeItem(CACHE_KEY).catch(() => {});
          }
          setEpoch((n) => n + 1);
        });
      }),
    [],
  );

  useEffect(() => {
    let hub: ReturnType<typeof HubConnectionBuilder.prototype.build> | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let active = true;

    const startPolling = () => {
      if (!active) return;
      setTransport('poll');
      timer ??= setInterval(() => void refresh(), POLL_MS);
    };
    const live = () => {
      if (!active) return;
      setTransport('signalr');
      if (timer) clearInterval(timer);
      timer = null;
      void refresh();
    };

    (async () => {
      const base = await getBaseUrl();
      const token = await getToken();
      if (!active) return;
      baseRef.current = base;
      void refresh();
      try {
        hub = new HubConnectionBuilder()
          .withUrl(`${base}/hubs/jobs`, { accessTokenFactory: () => token })
          // Never give up: a phone loses its network all the time. Polling covers the gaps.
          .withAutomaticReconnect({
            nextRetryDelayInMilliseconds: (c) => Math.min(30000, 2000 * 2 ** Math.min(c.previousRetryCount, 4)),
          })
          .configureLogging(LogLevel.Error)
          .build();
        hub.on('jobsChanged', () => {
          if (active) void refresh();
        });
        hub.onreconnecting(startPolling);
        hub.onreconnected(live);
        hub.onclose(startPolling);
        await hub.start();
        live();
      } catch {
        startPolling();
      }
    })();

    // Timers and sockets sleep with the app, so catch up the moment it is opened again.
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refresh();
    });

    return () => {
      active = false;
      appState.remove();
      if (hub) void hub.stop().catch(() => {});
      if (timer) clearInterval(timer);
    };
  }, [refresh, epoch]);

  // Seed from the last-good snapshot on launch so the list renders immediately.
  useEffect(() => {
    AsyncStorage.getItem(CACHE_KEY)
      .then((s) => {
        try {
          // A live answer may already be in; never overwrite it with the older snapshot.
          if (s && !primedRef.current) setJobs(JSON.parse(s) as Job[]);
        } catch {
          /* cache unusable — drop it */
        }
      })
      .catch(() => {});
  }, []);

  const mode: ConnMode = reachable ? transport : 'off';
  const offline = !reachable && error !== null; // not while the first fetch is still on its way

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
  const name = (j: Job) => `#${j.id} — ${(j.relativePath ?? '').slice(0, 110)}`;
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
