import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  approveSizePreflight,
  cancelJob,
  job,
  jobLog,
  replaceJob,
  retryJob,
  acceptBelowTarget,
} from '../api/endpoints';
import type { Job } from '../api/types';
import type { RootStackParamList } from '../nav';
import { C } from '../theme';
import { ACTIVE, bytes, PROCESSING } from '../ui';
import { baseName } from './_fmt';
import { useLang } from '../i18n';

type Props = NativeStackScreenProps<RootStackParamList, 'JobDetail'>;

export default function JobDetailScreen({ route }: Props) {
  const { t } = useLang();
  const { jobId, job: seeded } = route.params;
  const [j, setJ] = useState<Job | null>(seeded ?? null);
  const [err, setErr] = useState<string | null>(null);
  const [log, setLog] = useState<string | null>(null);
  const [busy, setBusy] = useState<'replace' | 'retry' | 'cancel' | 'preflight' | 'accept' | null>(null);

  // Seed the screen from the job object we already had on the list, then keep polling the server
  // detail endpoint to live-update. If that endpoint is unavailable (or the job is gone), we keep
  // the last-known state instead of hiding behind an endless spinner.
  const load = useCallback(async () => {
    try {
      setJ(await job(jobId));
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }, [jobId]);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 5000);
    return () => clearInterval(t);
  }, [load]);

  const run = async (kind: NonNullable<typeof busy>, fn: () => Promise<unknown>, confirmMsg?: string) => {
    const doIt = async () => {
      setBusy(kind);
      try {
        await fn();
        await load();
        Alert.alert(t('c_done'), t('c_success'));
      } catch (e) {
        Alert.alert(t('c_error'), e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(null);
      }
    };
    if (confirmMsg) Alert.alert(t('c_confirm'), confirmMsg, [
      { text: t('c_cancel'), style: 'cancel' },
      { text: t('c_ok'), onPress: () => void doIt() },
    ]);
    else void doIt();
  };

  const showLog = async () => {
    try {
      setLog((await jobLog(jobId)) || t('jd_log_empty'));
    } catch (e) {
      Alert.alert(t('c_error'), e instanceof Error ? e.message : String(e));
    }
  };

  if (!j) {
    if (err) return <Text style={styles.err}>{t('jd_load_err')}: {err}</Text>;
    return <ActivityIndicator style={{ marginTop: 80 }} color={C.accent} />;
  }

  return (
    <View style={styles.page}>
      <ScrollView contentContainerStyle={styles.body}>
        <Text style={styles.id}>Job #{j.id} · {t(`js_${j.status}`)}</Text>
        <Text style={styles.title}>{baseName(j.relativePath) || t('untitled')}</Text>
        <Text style={styles.meta}>{t('jd_encoder')} {j.videoEncoder ?? '—'} · {t('jd_worker')} {j.workerName ?? 'server'}</Text>
        <Text style={styles.meta}>
          {bytes(j.sourceSizeBytes)} → {bytes(j.outputSizeBytes)}
        </Text>
        {typeof j.progress === 'number' && PROCESSING.includes(j.status) ? (
          <Text style={styles.meta}>{t('jd_progress')} {Math.round(j.progress * 100)}%</Text>
        ) : null}
        {j.errorMessage ? <Text style={styles.reason}>{t('jd_note')}: {j.errorMessage}</Text> : null}
        {err ? <Text style={styles.stale}>{t('jd_load_err')}: {err}</Text> : null}

        {/* Only what the server accepts for this state: anything else is refused with an error. */}
        <View style={styles.btnGrid}>
          {j.status === 'ReadyToReplace' && !j.finalizing ? (
            <ActionButton label={t('jd_replace')} primary disabled={busy !== null} onPress={() => run('replace', () => replaceJob(j.id), t('jd_replace_q'))} />
          ) : null}
          {j.status === 'AwaitingSizeReview' ? (
            <ActionButton label={t('jd_preflight')} primary disabled={busy !== null} onPress={() => run('preflight', () => approveSizePreflight(j.id))} />
          ) : null}
          {j.status === 'Failed' && j.belowTarget?.eligible && j.executionAttempt != null ? (
            <ActionButton label={t('jd_accept')} disabled={busy !== null} onPress={() => run('accept', () => acceptBelowTarget(j.id, j.executionAttempt!), t('jd_accept_q'))} />
          ) : null}
          {j.status === 'Failed' || j.status === 'Cancelled' ? (
            <ActionButton label={t('jd_retry')} disabled={busy !== null} onPress={() => run('retry', () => retryJob(j.id, false))} />
          ) : null}
          {ACTIVE.includes(j.status) && !j.finalizing ? (
            <ActionButton label={t('jd_cancel')} disabled={busy !== null} onPress={() => run('cancel', () => cancelJob(j.id), t('jd_cancel') + '?')} />
          ) : null}
          <ActionButton label={t('jd_log')} onPress={showLog} />
        </View>

        {log ? (
          <View style={styles.logBox}>
            <Text style={styles.logTitle}>{t('log_ffmpeg')}</Text>
            <Text style={styles.logText} selectable>{log}</Text>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

function ActionButton({
  label,
  onPress,
  primary,
  disabled,
}: {
  label: string;
  onPress: () => void;
  primary?: boolean;
  disabled?: boolean;
}) {
  const bg = primary ? C.accent : C.card;
  return (
    <Pressable
      style={[styles.btn, { backgroundColor: bg, opacity: disabled ? 0.4 : 1 }]}
      onPress={onPress}
      disabled={disabled}
    >
      <Text style={[styles.btnText, primary && { color: '#fff' }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg },
  err: { color: C.bad, fontSize: 13.5, marginTop: 80, paddingHorizontal: 24, textAlign: 'center' },
  stale: { color: C.bad, fontSize: 12.5, marginTop: 8 },
  body: { padding: 16 },
  id: { color: C.accent, fontSize: 13, fontWeight: '700' },
  title: { color: C.text, fontSize: 18, fontWeight: '700', marginTop: 4 },
  meta: { color: C.muted, fontSize: 13.5, marginTop: 6 },
  reason: { color: C.warn, fontSize: 13.5, marginTop: 8 },
  btnGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 20 },
  btn: { paddingHorizontal: 16, paddingVertical: 12, borderRadius: 10, borderWidth: 1, borderColor: C.border },
  btnText: { color: C.text, fontWeight: '600' },
  logBox: { backgroundColor: C.card, borderColor: C.border, borderWidth: 1, borderRadius: 12, padding: 12, marginTop: 20 },
  logTitle: { color: C.muted, fontSize: 12, fontWeight: '700', marginBottom: 6 },
  logText: { color: C.muted, fontSize: 12, fontFamily: 'monospace' },
});
