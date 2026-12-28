import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { libraries, queueStatus, serverSettings } from '../api/endpoints';
import type { Library, PlaybackHold, QueueStatus } from '../api/types';
import type { RootStackParamList } from '../nav';
import { C } from '../theme';
import { fill, useLang } from '../i18n';
import { bytes } from '../ui';
import { playbackTitle, playbackViewer, windowState, workloadCapacity } from '../schedule';

type Props = NativeStackScreenProps<RootStackParamList, 'Schedule'>;

// Shown as a stack screen (native header) rather than a sixth tab: five tabs is already the most a
// phone row fits comfortably, and this answers a question, it is not a place you live in.
export default function ScheduleScreen(_props: Props) {
  const { t } = useLang();
  const [q, setQ] = useState<QueueStatus | null>(null);
  const [libs, setLibs] = useState<Library[] | null>(null);
  const [scanHours, setScanHours] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pulling, setPulling] = useState(false);
  // The windows are judged against the phone's clock, so it has to tick along with the data.
  const [now, setNow] = useState(new Date());

  const load = useCallback(async () => {
    try {
      const [queued, nextLibs] = await Promise.all([queueStatus(), libraries()]);
      setQ(queued);
      setLibs(nextLibs);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('sch_err'));
    }
    setNow(new Date());
    // A read of the settings; a server that refuses or predates it just has no scan interval to show.
    serverSettings()
      .then((s) => setScanHours(s.libraryScanIntervalHours ?? null))
      .catch(() => {});
  }, [t]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 15000);
    return () => clearInterval(timer);
  }, [load]);

  const onPull = async () => {
    setPulling(true);
    await load();
    setPulling(false);
  };

  if (!q && !error) return <ActivityIndicator style={{ marginTop: 80 }} color={C.accent} />;

  const holds = q?.playbackHolds ?? [];
  const capacity = workloadCapacity(q);
  const stateLabel = !q
    ? '—'
    : q.manuallyPaused
      ? t('sch_state_paused')
      : q.canStart
        ? t('sch_state_ready')
        : t('sch_state_blocked');
  const reason = q?.blockedReason ?? q?.waitingReason ?? (q?.canStart ? t('sch_reason_ready') : null);
  const lowDisk =
    q?.freeDiskBytes != null && q?.minFreeDiskBytes != null && q.freeDiskBytes < q.minFreeDiskBytes;
  const scheduled = (libs ?? []).filter((l) => l.autoEnqueueEnabled);

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.body}
      refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void onPull()} tintColor={C.muted} />}
    >
      {error ? <Text style={styles.error}>{error}</Text> : null}

      <View style={styles.card}>
        <Text style={styles.eyebrow}>{t('sch_dispatch')}</Text>
        <Text style={[styles.state, q?.canStart && !q?.manuallyPaused ? styles.stateOk : styles.stateHold]}>
          {stateLabel}
        </Text>
        {reason ? (
          <Text style={[styles.reason, q && !q.canStart ? styles.reasonBlocked : null]}>{reason}</Text>
        ) : null}

        <View style={styles.metrics}>
          <Metric
            label={t('sch_running')}
            value={fill(t, 'sch_run_of', { r: q?.runningJobs ?? 0, m: capacity })}
          />
          <Metric
            label={t('sch_scan')}
            value={scanHours != null ? fill(t, 'sch_every', { n: scanHours }) : '—'}
          />
          <Metric
            label={t('sch_disk')}
            value={bytes(q?.freeDiskBytes ?? null)}
            note={lowDisk ? fill(t, 'sch_disk_low', { n: bytes(q?.minFreeDiskBytes) }) : undefined}
          />
        </View>
      </View>

      {holds.length ? (
        <View style={styles.card}>
          <Text style={styles.eyebrow}>{t('sch_playback')}</Text>
          <Text style={styles.hint}>{t('sch_playback_hint')}</Text>
          {holds.slice(0, 5).map((h, i) => (
            <HoldRow key={`${h.watcher}-${i}`} hold={h} />
          ))}
          {holds.length > 5 ? (
            <Text style={styles.more}>{fill(t, 'sch_playback_more', { n: holds.length - 5 })}</Text>
          ) : null}
        </View>
      ) : null}

      <View style={styles.sectionHead}>
        <Text style={styles.sectionTitle}>{t('sch_windows')}</Text>
        <Text style={styles.sectionSub}>{t('sch_windows_sub')}</Text>
      </View>

      {scheduled.length === 0 ? (
        <Text style={styles.empty}>{t('sch_none_windows')}</Text>
      ) : (
        scheduled.map((lib) => <WindowCard key={lib.id} lib={lib} now={now} />)
      )}

      <Text style={styles.foot}>{t('sch_edit_hint')}</Text>
    </ScrollView>
  );
}

function Metric({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue}>{value}</Text>
      {note ? <Text style={styles.metricNote}>{note}</Text> : null}
    </View>
  );
}

function HoldRow({ hold }: { hold: PlaybackHold }) {
  const { t } = useLang();
  const viewer = playbackViewer(hold, t);
  return (
    <View style={styles.hold}>
      <Text style={styles.holdTitle} numberOfLines={2}>
        {playbackTitle(hold, t)}
      </Text>
      <View style={styles.chipRow}>
        <Text style={styles.chip}>{hold.watcher}</Text>
        <Text style={[styles.chip, hold.paused ? null : styles.chipLive]}>
          {hold.paused ? t('sch_paused') : t('sch_playing')}
        </Text>
        {viewer ? <Text style={styles.chip}>{viewer}</Text> : null}
      </View>
    </View>
  );
}

function WindowCard({ lib, now }: { lib: Library; now: Date }) {
  const { t } = useLang();
  const win = windowState(lib.autoEnqueueWindowStart, lib.autoEnqueueWindowEnd, now);
  const open = !!lib.enabled && !!win?.open;
  return (
    <View style={styles.card}>
      <View style={styles.winHead}>
        <Text style={styles.winName} numberOfLines={1}>
          {lib.name}
        </Text>
        <Text style={[styles.badge, open ? styles.badgeOk : styles.badgeMuted]}>
          {!lib.enabled ? t('sch_lib_off') : open ? t('sch_in_window') : t('sch_out_window')}
        </Text>
      </View>

      <View style={styles.winLine}>
        <Text style={styles.eyebrow}>{t('sch_window')}</Text>
        <Text style={styles.winTime}>
          {!win ? '—' : win.allDay ? t('sch_all_day') : `${win.start} → ${win.end}`}
        </Text>
        {win?.overnight ? <Text style={styles.winTag}>{t('sch_overnight')}</Text> : null}
      </View>

      <View style={styles.facts}>
        <Fact label={t('sch_auto_replace')} value={lib.autoReplace ? t('sch_when_verified') : t('sch_off')} />
        <Fact label={t('sch_last_enq')} value={lib.lastAutoEnqueueAt ? whenLabel(lib.lastAutoEnqueueAt) : t('sch_never')} />
      </View>
    </View>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.factValue} numberOfLines={2}>
        {value}
      </Text>
    </View>
  );
}

// "14:05 21/12" — the day first, because these are days ago, not months.
function whenLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg },
  body: { padding: 16, gap: 12, paddingTop: 14, paddingBottom: 32 },
  error: { color: C.bad },
  card: { backgroundColor: C.card, borderColor: C.border, borderWidth: 1, borderRadius: 12, padding: 14 },
  eyebrow: { color: C.muted, fontSize: 12, fontWeight: '600' },
  state: { fontSize: 22, fontWeight: '700', marginTop: 4 },
  stateOk: { color: C.good },
  stateHold: { color: C.warn },
  reason: { color: C.text, fontSize: 13, lineHeight: 19, marginTop: 8 },
  reasonBlocked: { color: C.warn },
  metrics: { flexDirection: 'row', gap: 8, marginTop: 14 },
  metric: {
    flex: 1,
    minWidth: 0,
    backgroundColor: C.bg,
    borderColor: C.border,
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
  },
  metricLabel: { color: C.muted, fontSize: 11, lineHeight: 14, minHeight: 28 },
  metricValue: { color: C.text, fontSize: 15, fontWeight: '700', marginTop: 5 },
  metricNote: { color: C.warn, fontSize: 10.5, marginTop: 3 },
  hint: { color: C.muted, fontSize: 12.5, lineHeight: 18, marginTop: 4, marginBottom: 6 },
  hold: { borderTopColor: C.border, borderTopWidth: 1, paddingTop: 10, marginTop: 10 },
  holdTitle: { color: C.text, fontSize: 14, fontWeight: '600', lineHeight: 19 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  chip: {
    color: C.muted,
    fontSize: 11,
    fontWeight: '600',
    backgroundColor: C.bg,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
    overflow: 'hidden',
  },
  chipLive: { color: C.accent },
  more: { color: C.muted, fontSize: 12, marginTop: 10 },
  sectionHead: { marginTop: 6 },
  sectionTitle: { color: C.text, fontSize: 16, fontWeight: '700' },
  sectionSub: { color: C.muted, fontSize: 12.5, marginTop: 3, lineHeight: 18 },
  empty: { color: C.muted, fontSize: 13, lineHeight: 19, paddingVertical: 8 },
  winHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  winName: { color: C.text, fontSize: 15, fontWeight: '700', flexShrink: 1 },
  badge: { fontSize: 11, fontWeight: '600', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3, overflow: 'hidden' },
  badgeOk: { color: C.good, backgroundColor: '#12301f' },
  badgeMuted: { color: C.muted, backgroundColor: C.bg },
  winLine: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  winTime: { color: C.text, fontSize: 17, fontWeight: '700' },
  winTag: { color: C.muted, fontSize: 11 },
  facts: { flexDirection: 'row', gap: 12, borderTopColor: C.border, borderTopWidth: 1, marginTop: 12, paddingTop: 10 },
  factValue: { color: C.text, fontSize: 12.5, marginTop: 4, lineHeight: 17 },
  foot: { color: C.muted, fontSize: 11.5, lineHeight: 17, marginTop: 6 },
});
