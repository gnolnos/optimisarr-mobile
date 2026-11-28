import { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  activePairingCode,
  cancelPairingCode,
  drainWorker,
  issuePairingCode,
  resumeWorker,
  revokeWorker,
  systemMetrics,
  workers,
} from '../api/endpoints';
import type { SystemMetrics, Worker, WorkerPairingCode } from '../api/types';
import { C } from '../theme';
import { baseName } from './_fmt';
import { useLang } from '../i18n';
import ScreenHeader from '../components/ScreenHeader';

export default function WorkersScreen() {
  const { t } = useLang();
  const [list, setList] = useState<Worker[]>([]);
  const [pair, setPair] = useState<WorkerPairingCode | null>(null);
  const [host, setHost] = useState<SystemMetrics | null>(null);

  const load = useCallback(async () => {
    try {
      const [ws, pc] = await Promise.all([workers(), activePairingCode()]);
      setList(ws);
      setPair(pc);
    } catch {
      /* retry on next poll */
    }
  }, []);

  // The server's own card is fetched separately from the worker list so an older server that
  // lacks /api/system/metrics simply hides it instead of blocking the whole screen with a 404.
  const loadHost = useCallback(async () => {
    try {
      setHost(await systemMetrics());
    } catch {
      setHost(null);
    }
  }, []);

  useEffect(() => {
    void load();
    void loadHost();
    const t = setInterval(() => {
      void load();
      void loadHost();
    }, 8000);
    return () => clearInterval(t);
  }, [load, loadHost]);

  const genCode = async () => {
    try {
      setPair(await issuePairingCode());
    } catch (e) {
      Alert.alert(t('c_error'), e instanceof Error ? e.message : String(e));
    }
  };

  const cancelCode = async () => {
    try {
      await cancelPairingCode();
      setPair(null);
    } catch (e) {
      Alert.alert(t('c_error'), e instanceof Error ? e.message : String(e));
    }
  };

  const setDrain = (w: Worker) => {
    const msg = !w.drainRequestedAt
      ? t('wk_drain_q').replace('{name}', `"${w.name}"`)
      : t('wk_resume_q').replace('{name}', `"${w.name}"`);
    Alert.alert(t('c_confirm'), msg, [
      { text: t('c_cancel'), style: 'cancel' },
      {
        text: t('c_ok'),
        onPress: async () => {
          try {
            await (w.drainRequestedAt ? resumeWorker(w.id) : drainWorker(w.id));
            void load();
          } catch (e) {
            Alert.alert(t('c_error'), e instanceof Error ? e.message : String(e));
          }
        },
      },
    ]);
  };

  const revoke = (w: Worker) => {
    Alert.alert(t('c_confirm'), t('wk_lock_q').replace('{name}', `"${w.name}"`) + '?', [
      { text: t('c_cancel'), style: 'cancel' },
      {
        text: t('c_lock'),
        onPress: async () => {
          try {
            await revokeWorker(w.id);
            void load();
          } catch (e) {
            Alert.alert(t('c_error'), e instanceof Error ? e.message : String(e));
          }
        },
      },
    ]);
  };

  return (
    <View style={styles.page}>
      <ScreenHeader title={t('t_workers')} />
      <FlatList
        data={list}
        keyExtractor={(w) => String(w.id)}
        ListHeaderComponent={
          <View style={{ gap: 10 }}>
            {host ? <ServerCard host={host} /> : null}
            <PairingCard pair={pair} onGen={genCode} onCancel={cancelCode} />
          </View>
        }
        contentContainerStyle={{ padding: 12, gap: 10 }}
        renderItem={({ item }) => (
          <View style={styles.card}>
            <View style={styles.rowH}>
              <Text style={styles.name}>{item.name ?? `#${item.id}`}</Text>
              <Badge online={item.online} revoked={!!item.revokedAt} drain={!!item.drainRequestedAt} />
            </View>
            <Text style={styles.meta}>
              {item.operatingSystem} · {item.architecture ?? '?'} {item.sidecarVersion ? `· v${item.sidecarVersion}` : ''}
            </Text>
            {item.videoEncoders?.length ? (
              <Text style={styles.meta2}>{t('wk_encoders')} {item.videoEncoders.join(', ')}</Text>
            ) : null}
            {item.activeJobs?.length ? (
              <Text style={styles.meta}>
                {t('wk_busy')} {item.activeJobs.map((a) => baseName(a.relativePath)).join(', ')}
              </Text>
            ) : null}
            {(item.cpuBusyFraction != null || item.gpuBusyFraction != null) && (
              <View style={styles.loadBox}>
                <LoadMeter label="CPU" value={item.cpuBusyFraction} color={C.accent} />
                <LoadMeter label="GPU" value={item.gpuBusyFraction} color={C.muted} />
              </View>
            )}
            <View style={styles.row2}>
              <Pressable style={[styles.btn, styles.warnBtn]} onPress={() => setDrain(item)}>
                <Text style={styles.btnTextDark}>{item.drainRequestedAt ? t('wk_resume') : t('wk_drain')}</Text>
              </Pressable>
              <Pressable style={[styles.btn, styles.dangerBtn]} onPress={() => revoke(item)}>
                <Text style={styles.btnText}>{t('wk_lock')}</Text>
              </Pressable>
            </View>
          </View>
        )}
      />
    </View>
  );
}

// CPU/GPU load meters, mirroring the web WorkersPanel: a coloured bar plus the rounded percentage.
// The busier a worker gets the fuller the bar; a null value hides its meter (no sensor on that OS).
function LoadMeter({ label, value, color }: { label: string; value: number | null | undefined; color: string }) {
  if (value == null) return null;
  const pct = Math.round(value * 100);
  return (
    <View style={styles.meterRow}>
      <Text style={styles.meterLabel}>{label}</Text>
      <View style={styles.meterTrack}>
        <View style={[styles.meterFill, { width: `${Math.max(2, Math.min(100, pct))}%`, backgroundColor: color }]} />
      </View>
      <Text style={styles.meterVal}>{pct}%</Text>
    </View>
  );
}

// The server running this very screen. Pinned above the worker list with an accent border so it
// reads as "the host", distinct from the sidecars below. Load meters halve nothing: the API sends
// 0-100 percents and LoadMeter wants a 0-1 fraction.
function ServerCard({ host }: { host: SystemMetrics }) {
  const { t } = useLang();
  return (
    <View style={styles.serverCard}>
      <View style={styles.rowH}>
        <Text style={styles.serverTitle}>{t('wk_server')}</Text>
        <Text style={styles.serverSub}>{t('wk_this_host')}</Text>
      </View>
      <Text style={styles.meta}>
        {host.hostName || '?'} · {host.architecture || '?'}
      </Text>
      <Text style={styles.meta2} numberOfLines={1}>
        {host.operatingSystem}
      </Text>
      <View style={styles.loadBox}>
        <LoadMeter label="CPU" value={host.cpuPercent != null ? host.cpuPercent / 100 : null} color={C.accent} />
        <LoadMeter label="GPU" value={host.gpuPercent != null ? host.gpuPercent / 100 : null} color={C.muted} />
      </View>
    </View>
  );
}

function PairingCard({ pair, onGen, onCancel }: { pair: WorkerPairingCode | null; onGen: () => void; onCancel: () => void }) {
  const { t } = useLang();
  return (
    <View style={styles.pairCard}>
      <Text style={styles.pairTitle}>{t('wk_pair_title')}</Text>
      {pair ? (
        <>
          <Text style={styles.pairCode}>{pair.code}</Text>
          <Text style={styles.pairHint}>{t('wk_hint')}</Text>
          <Pressable style={[styles.btn, styles.dangerBtn, { alignSelf: 'center' }]} onPress={onCancel}>
            <Text style={styles.btnText}>{t('wk_cancel_code')}</Text>
          </Pressable>
        </>
      ) : (
        <Pressable style={[styles.btn, styles.approveBtn, { alignSelf: 'center' }]} onPress={onGen}>
          <Text style={styles.btnTextDark}>{t('wk_gen')}</Text>
        </Pressable>
      )}
    </View>
  );
}

function Badge({ online, revoked, drain }: { online: boolean; revoked: boolean; drain: boolean }) {
  const { t } = useLang();
  const color = revoked ? C.muted : drain ? C.warn : online ? C.good : C.muted;
  const label = revoked ? t('wk_revoked') : drain ? t('wk_draining') : online ? t('wk_online') : t('wk_offline');
  return (
    <View style={[styles.badge, { backgroundColor: color + '22', borderColor: color }]}>
      <Text style={[styles.badgeText, { color }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg },
  card: { backgroundColor: C.card, borderColor: C.border, borderWidth: 1, borderRadius: 12, padding: 12 },
  rowH: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  name: { color: C.text, fontSize: 15, fontWeight: '700', flex: 1 },
  meta: { color: C.muted, fontSize: 12.5, marginTop: 5 },
  meta2: { color: C.muted, fontSize: 12, marginTop: 4 },
  row2: { flexDirection: 'row', gap: 10, marginTop: 12 },
  loadBox: { marginTop: 8, gap: 4 },
  meterRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  meterLabel: { color: C.muted, fontSize: 11, fontWeight: '700', width: 34 },
  meterTrack: { flex: 1, height: 6, backgroundColor: C.border, borderRadius: 3, overflow: 'hidden' },
  meterFill: { height: 6, borderRadius: 3 },
  meterVal: { color: C.text, fontSize: 11.5, fontWeight: '700', width: 44, textAlign: 'right' },
  btn: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  approveBtn: { backgroundColor: C.good },
  warnBtn: { backgroundColor: C.warn, flex: 1 },
  dangerBtn: { backgroundColor: C.card, borderColor: C.border, borderWidth: 1 },
  btnText: { color: C.text, fontWeight: '700' },
  btnTextDark: { color: '#10131a', fontWeight: '700' },
  badge: { borderWidth: 1, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  badgeText: { fontSize: 11.5, fontWeight: '700' },
  pairCard: { backgroundColor: C.card, borderColor: C.accent, borderWidth: 1, borderRadius: 12, padding: 16, alignItems: 'center' },
  serverCard: { backgroundColor: C.card, borderColor: C.accent, borderWidth: 1.5, borderRadius: 12, padding: 12 },
  serverTitle: { color: C.accent, fontSize: 15, fontWeight: '700', flex: 1 },
  serverSub: { color: C.muted, fontSize: 11 },
  pairTitle: { color: C.text, fontWeight: '700', marginBottom: 8 },
  pairCode: { color: C.accent, fontSize: 34, fontWeight: '800', letterSpacing: 4, marginVertical: 6 },
  pairHint: { color: C.muted, fontSize: 12.5, marginBottom: 10, textAlign: 'center' },
});