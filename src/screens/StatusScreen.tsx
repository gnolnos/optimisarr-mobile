import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { dailySavings, queueStatus, queuePause, queueResume, stats } from '../api/endpoints';
import { ApiError } from '../api/client';
import type { StatusScreenProps } from '../nav';
import type { DailySaving, QueueStatus, Stats } from '../api/types';
import { C } from '../theme';
import { fill, useLang } from '../i18n';
import { playbackSummary, workloadCapacity } from '../schedule';
import ScreenHeader from '../components/ScreenHeader';
import SavingsChart from '../components/SavingsChart';

export default function StatusScreen({ navigation }: StatusScreenProps) {
  const { t } = useLang();
  const [q, setQ] = useState<QueueStatus | null>(null);
  const [s, setS] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [queued, st] = await Promise.all([queueStatus(), stats()]);
      setQ(queued);
      setS(st);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 8000);
    return () => clearInterval(t);
  }, [load]);

  // The server reads its whole job history for this, so ask only when the figures could have moved:
  // another file finished, or a new day began. A server without the endpoint just has no chart.
  const [days, setDays] = useState<DailySaving[]>([]);
  const today = new Date().toDateString();
  const haveStats = s !== null;
  useEffect(() => {
    if (!haveStats) return;
    let alive = true;
    dailySavings(30)
      .then((d) => {
        if (alive) setDays(d);
      })
      .catch((e) => {
        if (alive && e instanceof ApiError && e.status === 404) setDays([]);
      });
    return () => {
      alive = false;
    };
  }, [haveStats, s?.filesOptimised, s?.bytesSaved, today]);

  const togglePause = async () => {
    try {
      const next = q?.manuallyPaused ? await queueResume() : await queuePause();
      setQ(next);
    } catch (e) {
      Alert.alert(t('c_error'), e instanceof Error ? e.message : String(e));
    }
  };

  // One line that answers "is anything going to start?" without opening the schedule screen. The
  // long server reason stays on the warning line below, so this stays a state label plus numbers.
  const scheduleLine = (() => {
    if (!q) return t('sch_link_sub');
    const run = fill(t, 'sch_run_of', { r: q.runningJobs ?? 0, m: workloadCapacity(q) });
    if (q.manuallyPaused) return t('sch_state_paused');
    if (!q.canStart) return `${t('sch_state_blocked')} · ${run}`;
    const watching = playbackSummary(q.playbackHolds, t);
    if (watching) return watching;
    return `${t('sch_state_ready')} · ${run}`;
  })();

  return (
    <View style={styles.page}>
      <ScreenHeader title={t('t_status')} />
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {error ? <Text style={styles.error}>{error}</Text> : null}

        <View style={styles.row}>
          <Card label={t('st_running')} value={String(s?.running ?? '—')} onPress={() => navigation.navigate('Jobs')} />
          <Card label={t('st_queued')} value={String(s?.queued ?? '—')} onPress={() => navigation.navigate('Jobs')} />
          <Card label={t('st_ready')} value={String(s?.readyToReplace ?? '—')} onPress={() => navigation.navigate('Approve')} />
        </View>

        <Card label={t('st_optimised')} value={String(s?.filesOptimised ?? '—')} />
        <Card label={t('st_saved')} value={fmtBytes(s?.bytesSaved)} big />
        <Card label={t('st_avg')} value={`${(s?.averageSavingPercent ?? 0).toFixed(1)}%`} />

        <Pressable
          style={({ pressed }) => [styles.card, styles.linkCard, pressed && styles.cardPressed]}
          onPress={() => navigation.navigate('Libraries')}
          accessibilityRole="button"
        >
          <View style={{ flex: 1 }}>
            <Text style={styles.linkTitle}>{t('lib_title')}</Text>
            <Text style={styles.cardLabel}>{t('lib_sub')}</Text>
          </View>
          <Text style={styles.linkChevron}>›</Text>
        </Pressable>

        <Pressable
          style={({ pressed }) => [styles.card, styles.linkCard, pressed && styles.cardPressed]}
          onPress={() => navigation.navigate('Schedule')}
          accessibilityRole="button"
          accessibilityLabel={`${t('sch_title')}: ${scheduleLine}`}
        >
          <View style={{ flex: 1 }}>
            <Text style={styles.linkTitle}>{t('sch_title')}</Text>
            <Text style={styles.cardLabel} numberOfLines={2}>{scheduleLine}</Text>
          </View>
          <Text style={styles.linkChevron}>›</Text>
        </Pressable>

        {q?.blockedReason ? (
          <Text style={styles.warn}>{t('st_blocked')} {q.blockedReason}</Text>
        ) : q?.waitingReason ? (
          <Text style={styles.warn}>{q.waitingReason}</Text>
        ) : null}

        <Pressable
          style={[styles.btn, q?.manuallyPaused ? styles.resume : styles.pause, !q && { opacity: 0.4 }]}
          disabled={!q}
          onPress={togglePause}
        >
          <Text style={styles.btnText}>{q?.manuallyPaused ? t('st_resume') : t('st_pause')}</Text>
        </Pressable>

        <SavingsChart days={days} />
      </ScrollView>
    </View>
  );
}

function Card({
  label,
  value,
  big,
  onPress,
}: {
  label: string;
  value: string;
  big?: boolean;
  onPress?: () => void;
}) {
  const inner = (
    <>
      <Text style={styles.cardLabel}>{label}</Text>
      <View style={styles.cardValueRow}>
        <Text style={[styles.cardValue, big && styles.cardValueBig]}>{value}</Text>
        {onPress ? <Text style={styles.cardChevron}>›</Text> : null}
      </View>
    </>
  );
  if (!onPress) return <View style={styles.card}>{inner}</View>;
  return (
    <Pressable
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}`}
    >
      {inner}
    </Pressable>
  );
}

function fmtBytes(n?: number): string {
  if (n === undefined || n === null) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v.toFixed(1)} ${units[i]}`;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg },
  body: { padding: 16, gap: 12, paddingTop: 4 },
  error: { color: C.bad, marginBottom: 8 },
  warn: { color: C.warn, fontSize: 12.5, marginBottom: 4 },
  row: { flexDirection: 'row', gap: 10 },
  card: {
    flex: 1,
    backgroundColor: C.card,
    borderColor: C.border,
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
  },
  cardLabel: { color: C.muted, fontSize: 12.5 },
  cardPressed: { opacity: 0.7, transform: [{ scale: 0.98 }] },
  cardValueRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardValue: { color: C.text, fontSize: 26, fontWeight: '700', marginTop: 6 },
  cardValueBig: { fontSize: 34 },
  cardChevron: { color: C.accent, fontSize: 24, fontWeight: '700', marginTop: 8 },
  linkCard: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  linkTitle: { color: C.text, fontSize: 16, fontWeight: '700', marginBottom: 3 },
  linkChevron: { color: C.accent, fontSize: 24, fontWeight: '700' },
  btn: { paddingVertical: 14, borderRadius: 12, alignItems: 'center', marginTop: 6 },
  pause: { backgroundColor: C.warn },
  resume: { backgroundColor: C.good },
  btnText: { color: '#10131a', fontWeight: '700', fontSize: 16 },
});
