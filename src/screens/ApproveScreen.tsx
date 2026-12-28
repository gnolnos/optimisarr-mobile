import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  approveReplacement,
  allJobs,
  replaceJob,
  replacements,
  rollbackReplacement,
  replacementStreamSource,
  jobOriginalSource,
  jobEncodedSource,
  nativePlayable,
  probeStream,
  type StreamProbe,
  type StreamSource,
} from '../api/endpoints';
import type { Job, Replacement } from '../api/types';
import { C } from '../theme';
import { bytes } from '../ui';
import { baseName } from './_fmt';
import { fill, useLang, type T } from '../i18n';
import ScreenHeader from '../components/ScreenHeader';
import ABCompare from '../components/ABCompare';

type Row =
  | { kind: 'head'; id: string; text: string }
  | { kind: 'job'; job: Job }
  | { kind: 'replacement'; rep: Replacement };

const keyOf = (row: Row) =>
  row.kind === 'head' ? `head-${row.id}` : row.kind === 'job' ? `job-${row.job.id}` : `rep-${row.rep.id}`;

export default function ApproveScreen() {
  const { t } = useLang();
  const [ready, setReady] = useState<Job[]>([]);
  const [quarantined, setQuarantined] = useState<Replacement[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  // Only one A/B panel is open at a time, so opening another stops (unmounts) the previous one and
  // releases its player — a bookmark that guards LAN bandwidth when several items await a decision.
  const [compareId, setCompareId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [jobs, reps] = await Promise.all([allJobs(), replacements()]);
      setReady(jobs.filter((j) => j.status === 'ReadyToReplace').sort((a, b) => a.id - b.id));
      // Rolled back and purged records are history: there is no original left to decide about.
      setQuarantined(reps.filter((r) => r.status === 'Replaced'));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void load().finally(() => setLoading(false));
    const timer = setInterval(() => void load(), 8000);
    return () => clearInterval(timer);
  }, [load]);

  const list: Row[] = [];
  if (ready.length) list.push({ kind: 'head', id: 'ready', text: `${t('ap_sec_ready')} (${ready.length})` });
  for (const job of ready) list.push({ kind: 'job', job });
  if (quarantined.length) {
    list.push({ kind: 'head', id: 'quarantine', text: `${t('ap_sec_quar')} (${quarantined.length})` });
  }
  for (const rep of quarantined) list.push({ kind: 'replacement', rep });

  const act = (
    keyId: string,
    fn: () => Promise<unknown>,
    msg: string,
    danger?: { title: string; button: string },
  ) => {
    Alert.alert(danger?.title ?? t('c_confirm'), msg, [
      { text: t('c_cancel'), style: 'cancel' },
      {
        text: danger?.button ?? t('c_ok'),
        style: danger ? 'destructive' : 'default',
        onPress: () => void actRun(keyId, fn),
      },
    ]);
  };

  const actRun = async (keyId: string, fn: () => Promise<unknown>) => {
    setBusy(keyId);
    try {
      await fn();
      await load();
    } catch (e) {
      Alert.alert(t('c_error'), e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  if (loading) return <ActivityIndicator style={{ marginTop: 80 }} color={C.accent} />;

  const renderRow = (row: Row) => {
    if (row.kind === 'head') return <Text style={styles.section}>{row.text}</Text>;
    const key = keyOf(row);
    const shared = {
      t,
      busy: busy === key,
      open: compareId === key,
      onToggleCompare: () => setCompareId((v) => (v === key ? null : key)),
    };

    // READY-TO-REPLACE: the encode is staged and nothing has been swapped yet. After "replace" the
    // item comes back below as a replacement record.
    if (row.kind === 'job') {
      const { job } = row;
      return (
        <DecisionCard
          {...shared}
          title={baseName(job.relativePath) || `Job #${job.id}`}
          before={job.sourceSizeBytes}
          after={job.outputSizeBytes}
          loadSources={() => Promise.all([jobOriginalSource(job.mediaFileId ?? 0), jobEncodedSource(job.id)])}
          actions={[
            {
              label: t('jd_replace'),
              tone: 'primary',
              onPress: () => act(key, () => replaceJob(job.id), t('jd_replace_q')),
            },
          ]}
        />
      );
    }

    // Already swapped: the original waits in quarantine. Restoring it undoes the swap; deleting it
    // (the server calls this "approve") frees the space and is final.
    const { rep } = row;
    return (
      <DecisionCard
        {...shared}
        title={baseName(rep.originalPath) || `Job #${rep.jobId ?? rep.id}`}
        before={rep.originalSizeBytes}
        after={rep.newSizeBytes}
        loadSources={() =>
          Promise.all([replacementStreamSource(rep.id, 'original'), replacementStreamSource(rep.id, 'replacement')])
        }
        actions={[
          {
            label: t('ap_restore'),
            tone: 'plain',
            onPress: () => act(key, () => rollbackReplacement(rep.id), t('ap_restore_q')),
          },
          {
            label: t('ap_purge'),
            tone: 'danger',
            onPress: () =>
              act(
                key,
                () => approveReplacement(rep.id),
                fill(t, 'ap_purge_q', { size: bytes(rep.originalSizeBytes) }),
                { title: t('ap_purge_t'), button: t('ap_purge') },
              ),
          },
        ]}
      />
    );
  };

  return (
    <View style={styles.page}>
      <ScreenHeader title={t('t_approve')} />
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <FlatList
        data={list}
        keyExtractor={keyOf}
        contentContainerStyle={{ padding: 12, gap: 10 }}
        ListEmptyComponent={error ? undefined : <Text style={styles.empty}>{t('ap_none')}</Text>}
        renderItem={({ item }) => renderRow(item)}
      />
    </View>
  );
}

interface CardAction {
  label: string;
  tone: 'primary' | 'plain' | 'danger';
  onPress: () => void;
}

function DecisionCard({
  t,
  title,
  before,
  after,
  actions,
  loadSources,
  busy,
  open,
  onToggleCompare,
}: {
  t: T;
  title: string;
  before?: number | null;
  after?: number | null;
  actions: CardAction[];
  loadSources: () => Promise<[StreamSource, StreamSource]>; // [original, encoded]
  busy: boolean;
  open: boolean;
  onToggleCompare: () => void;
}) {
  const saving = before && after ? Math.round((1 - after / before) * 100) : null;
  return (
    <View style={styles.card}>
      <Text style={styles.title} numberOfLines={2}>{title}</Text>
      <Text style={styles.meta}>
        {bytes(before)} → {bytes(after)}
        {saving !== null && saving >= 0 ? `  (−${saving}%)` : ''}
      </Text>
      <View style={styles.row3}>
        {actions.map((a) => (
          <Pressable
            key={a.label}
            style={[styles.btn, styles[a.tone], busy && { opacity: 0.5 }]}
            disabled={busy}
            onPress={a.onPress}
          >
            <Text style={[styles.btnText, a.tone === 'primary' && styles.primaryText, a.tone === 'danger' && styles.dangerText]}>
              {a.label}
            </Text>
          </Pressable>
        ))}
        <Pressable style={[styles.btn, styles.ghostBtn, open && styles.ghostActive]} onPress={onToggleCompare}>
          <Text style={[styles.btnText, open && styles.ghostActiveText]}>{t('ap_compare')}</Text>
        </Pressable>
      </View>
      {open ? <ComparePanel t={t} loadSources={loadSources} before={before} after={after} /> : null}
    </View>
  );
}

// Mounted only while its card is the open one, so closing it drops the URLs and releases the
// players instead of keeping a socket open per pending item.
function ComparePanel({
  t,
  loadSources,
  before,
  after,
}: {
  t: T;
  loadSources: () => Promise<[StreamSource, StreamSource]>;
  before?: number | null;
  after?: number | null;
}) {
  const [sources, setSources] = useState<[StreamSource, StreamSource] | null>(null);
  const [probes, setProbes] = useState<[StreamProbe, StreamProbe] | null>(null);
  const [srcErr, setSrcErr] = useState<string | null>(null);
  const [tryAnyway, setTryAnyway] = useState(false);
  const [load] = useState(() => loadSources); // the list re-renders on every poll; sign the URLs once

  useEffect(() => {
    let alive = true;
    load()
      .then((s) => {
        if (alive) setSources(s);
      })
      .catch((e) => {
        if (alive) setSrcErr(e instanceof Error ? e.message : String(e));
      });
    return () => {
      alive = false;
    };
  }, [load]);

  // Ask the server what it will actually send before mounting a player. One byte per side.
  useEffect(() => {
    if (!sources) return;
    let alive = true;
    Promise.all([probeStream(sources[0]), probeStream(sources[1])])
      .then((p) => {
        if (alive) setProbes(p as [StreamProbe, StreamProbe]);
      })
      .catch(() => {
        if (alive) setProbes(null);
      });
    return () => {
      alive = false;
    };
  }, [sources]);

  if (srcErr) return <Text style={styles.srcErr}>{t('ab_err')}: {srcErr}</Text>;
  if (!sources) return <ActivityIndicator style={{ marginTop: 26 }} color={C.accent} />;
  if (!probes) return <Text style={styles.probe}>{t('ab_check')}</Text>;

  const unreachable = probes.some((p) => !p.reachable);
  // iOS cannot demux Matroska; if the server sent the raw `.mkv` a player would sit on a black
  // rectangle. Say so, and keep a way to try regardless (Android opens MKV natively, so this is
  // iOS-only; a container we can't name is left to the player to judge).
  const blocked = Platform.OS === 'ios' && !tryAnyway && probes.some((p) => !nativePlayable(p));

  if (blocked) {
    return (
      <View style={styles.note}>
        <Text style={styles.noteTitle}>⚠ {t(unreachable ? 'ab_unreach' : 'ab_mkv_blocked')}</Text>
        <Pressable style={styles.noteBtn} onPress={() => setTryAnyway(true)}>
          <Text style={styles.noteBtnText}>{t('ab_try')}</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <ABCompare
      top={{ label: t('ab_encoded'), src: sources[1], sizeBytes: after }}
      bottom={{ label: t('ab_original'), src: sources[0], sizeBytes: before }}
      keepTime={!probes.some((p) => p.remuxed)}
    />
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg },
  error: { color: C.bad, paddingHorizontal: 16, paddingBottom: 4 },
  empty: { color: C.muted, textAlign: 'center', marginTop: 40 },
  section: { color: C.muted, fontSize: 13, fontWeight: '700', marginTop: 4 },
  card: { backgroundColor: C.card, borderColor: C.border, borderWidth: 1, borderRadius: 12, padding: 12 },
  title: { color: C.text, fontSize: 15, fontWeight: '600' },
  meta: { color: C.muted, fontSize: 12.5, marginTop: 6 },
  srcErr: { color: C.bad, fontSize: 12.5, textAlign: 'center', marginTop: 18 },
  probe: { color: C.muted, fontSize: 12.5, textAlign: 'center', marginTop: 18 },
  note: { backgroundColor: C.card, borderColor: C.warn, borderWidth: 1, borderRadius: 10, padding: 12, marginTop: 12, gap: 8 },
  noteTitle: { color: C.text, fontSize: 12.5, lineHeight: 18 },
  noteBtn: { alignSelf: 'flex-start', borderColor: C.border, borderWidth: 1, borderRadius: 8, paddingVertical: 8, paddingHorizontal: 12 },
  noteBtnText: { color: C.muted, fontSize: 12.5, fontWeight: '700' },
  row3: { flexDirection: 'row', gap: 8, marginTop: 12, flexWrap: 'wrap' },
  btn: { paddingVertical: 11, paddingHorizontal: 12, borderRadius: 10, alignItems: 'center' },
  primary: { backgroundColor: C.good, flexGrow: 1 },
  plain: { backgroundColor: C.card, borderColor: C.border, borderWidth: 1, flexGrow: 1 },
  danger: { backgroundColor: C.card, borderColor: C.bad, borderWidth: 1, flexGrow: 1 },
  ghostBtn: { backgroundColor: C.card, borderColor: C.accent, borderWidth: 1, flexGrow: 1 },
  ghostActive: { backgroundColor: C.accent + '22' },
  ghostActiveText: { color: C.accent },
  btnText: { color: C.text, fontWeight: '700', fontSize: 13 },
  primaryText: { color: '#10131a' },
  dangerText: { color: C.bad },
});
