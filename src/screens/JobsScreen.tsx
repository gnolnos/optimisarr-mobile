import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View, RefreshControl } from 'react-native';
import { useJobs } from '../state/JobsContext';
import type { Job, JobStatus } from '../api/types';
import type { JobsScreenProps } from '../nav';
import { C } from '../theme';
import { bytes, PROCESSING } from '../ui';
import { useLang, type K, type T } from '../i18n';
import ScreenHeader from '../components/ScreenHeader';

export default function JobsScreen({ navigation }: JobsScreenProps) {
  const { t } = useLang();
  const { jobs, refresh, mode, error, offline } = useJobs();
  const [filter, setFilter] = useState<FilterKey>('all');
  const filtered = useMemo(() => jobs.filter((j) => matchesFilter(filter, j.status)), [jobs, filter]);

  return (
    <View style={styles.page}>
      <ScreenHeader title={t('t_jobs')} />
      {error && jobs.length === 0 ?<Text style={styles.error}>{error}</Text> : null}
      {offline && jobs.length > 0 ? <Text style={styles.offline}>⚠︎ {t('offline_banner')}</Text> : null}
      <View style={styles.chipRow}>
        {FILTERS.map((f) => {
          const active = filter === f.key;
          return (
            <Pressable
              key={f.key}
              onPress={() => setFilter(f.key)}
              style={[styles.chip, active && styles.chipActive]}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{t(f.label)}</Text>
            </Pressable>
          );
        })}
      </View>
      <FlatList
        data={filtered}
        keyExtractor={(j) => String(j.id)}
        contentContainerStyle={{ padding: 12, gap: 10 }}
        refreshControl={<RefreshControl refreshing={false} onRefresh={refresh} tintColor={C.muted} />}
        ListEmptyComponent={<Text style={styles.empty}>{t('jobs_empty')}</Text>}
        renderItem={({ item }) => (
          <JobRow job={item} t={t} onPress={() => navigation.navigate('JobDetail', { jobId: item.id, job: item })} />
        )}
      />
      <Text style={styles.banner}>{mode === 'signalr' ? '● live' : mode === 'poll' ? '◌ poll' : 'off'}</Text>
    </View>
  );
}

// Status chips above the job list: tapping one filters to the corresponding jobs. "Đang xử lý"
// groups every stage where a worker is actively holding work; the other chips are single states.
type FilterKey = 'all' | 'processing' | 'queued' | 'review' | 'ready' | 'optimized' | 'failed';

const FILTERS: { key: FilterKey; label: K }[] = [
  { key: 'all', label: 'jobs_f_all' },
  { key: 'processing', label: 'jobs_f_processing' },
  { key: 'queued', label: 'jobs_f_queued' },
  { key: 'review', label: 'jobs_f_review' },
  { key: 'ready', label: 'jobs_f_ready' },
  { key: 'optimized', label: 'jobs_f_optimized' },
  { key: 'failed', label: 'jobs_f_failed' },
];

function matchesFilter(key: FilterKey, status: JobStatus): boolean {
  switch (key) {
    case 'all':
      return true;
    case 'processing':
      return PROCESSING.includes(status);
    case 'queued':
      return status === 'Queued';
    case 'review':
      return status === 'AwaitingSizeReview';
    case 'ready':
      return status === 'ReadyToReplace';
    case 'optimized':
      return status === 'Completed';
    case 'failed':
      return status === 'Failed';
  }
}

function JobRow({ job, onPress, t }: { job: Job; onPress: () => void; t: T }) {
  // Pressable (not View onTouchEnd): a scroll release must not count as a tap, and onPress is the
  // only handler React Native fires for a genuine touch that ends where it started.
  return (
    <Pressable style={({ pressed }) => [styles.card, pressed && styles.cardPressed]} onPress={onPress}>
      <View style={styles.cardRow}>
        <Badge tone={jobTone(job.status)} text={t(`js_${job.status}`)} />
        <Text style={styles.id}>#{job.id}</Text>
        {job.workerName ? <Text style={styles.worker}>@{job.workerName}</Text> : null}
      </View>
      <Text style={styles.title} numberOfLines={2}>
        {job.relativePath ?? t('untitled')}
      </Text>
      <Text style={styles.meta} numberOfLines={3}>
        {[job.videoEncoder, stageOf(job)].filter(Boolean).join(' · ') || '—'}
      </Text>
      {typeof job.progress === 'number' && PROCESSING.includes(job.status) ? (
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${Math.round(job.progress * 100)}%` }]} />
        </View>
      ) : null}
      <Text style={styles.meta2}>
        {bytes(job.sourceSizeBytes)} → {bytes(job.outputSizeBytes)}
      </Text>
    </Pressable>
  );
}

// What the badge does not already say: why it stopped, or where a remote worker has got to.
function stageOf(job: Job): string | null | undefined {
  if (job.status === 'Failed' || job.status === 'AwaitingSizeReview') return job.errorMessage;
  return job.status === 'Leased' ? job.remoteStage : null;
}

function jobTone(status?: string): 'error' | 'success' | 'active' {
  if (status === 'Failed') return 'error';
  if (status === 'Completed') return 'success';
  return 'active';
}

function Badge({ text, tone }: { text: string; tone: 'error' | 'success' | 'active' }) {
  const color = tone === 'error' ? C.bad : tone === 'success' ? C.good : C.accent;
  return (
    <View style={[styles.badge, { backgroundColor: color + '22', borderColor: color }]}>
      <Text style={[styles.badgeText, { color }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg },
  error: { color: C.bad, paddingHorizontal: 16, paddingBottom: 4 },
  offline: { color: C.warn, paddingHorizontal: 16, paddingBottom: 4, fontSize: 12.5 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 12, paddingTop: 2, paddingBottom: 4 },
  chip: { borderWidth: 1, borderColor: C.border, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5, backgroundColor: C.card },
  chipActive: { borderColor: C.accent, backgroundColor: C.accent + '18' },
  chipText: { color: C.muted, fontSize: 13, fontWeight: '600' },
  chipTextActive: { color: C.accent },
  banner: { color: C.muted, fontSize: 12, textAlign: 'center', paddingVertical: 4 },
  empty: { color: C.muted, textAlign: 'center', marginTop: 40 },
  card: { backgroundColor: C.card, borderColor: C.border, borderWidth: 1, borderRadius: 12, padding: 12 },
  cardPressed: { opacity: 0.7, backgroundColor: C.accent + '12' },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  id: { color: C.muted, fontSize: 13 },
  worker: { color: C.accent, fontSize: 13 },
  title: { color: C.text, fontSize: 15, fontWeight: '600', marginTop: 6 },
  meta: { color: C.muted, fontSize: 12.5, marginTop: 4 },
  meta2: { color: C.muted, fontSize: 12.5, marginTop: 6 },
  badge: { borderWidth: 1, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  badgeText: { fontSize: 11.5, fontWeight: '700' },
  progressTrack: { height: 4, backgroundColor: C.border, borderRadius: 2, marginTop: 8, overflow: 'hidden' },
  progressFill: { height: 4, backgroundColor: C.good, borderRadius: 2 },
});
