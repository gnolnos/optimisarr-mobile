import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { candidateSummary, enqueueLibrary, libraries, scanLibrary } from '../api/endpoints';
import { ApiError } from '../api/client';
import type { CandidateSummary, Library } from '../api/types';
import type { RootStackParamList } from '../nav';
import { C } from '../theme';
import { fill, useLang } from '../i18n';
import { useJobs } from '../state/JobsContext';

type Props = NativeStackScreenProps<RootStackParamList, 'Libraries'>;

export default function LibrariesScreen({ navigation }: Props) {
  const { t } = useLang();
  const { refresh: refreshJobs } = useJobs();
  const [list, setList] = useState<Library[] | null>(null);
  const [tallies, setTallies] = useState<Map<number, CandidateSummary>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [pulling, setPulling] = useState(false);
  const [busy, setBusy] = useState<{ id: number; what: 'scan' | 'enqueue' } | null>(null);

  const load = useCallback(async () => {
    // The tallies evaluate every file on the server, so the list never waits for them.
    void candidateSummary()
      .then((rows) => setTallies(new Map(rows.map((r) => [r.libraryId, r]))))
      .catch(() => {});
    try {
      setList(await libraries());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const scan = async (lib: Library) => {
    setBusy({ id: lib.id, what: 'scan' });
    try {
      const s = await scanLibrary(lib.id);
      const lines = [fill(t, 'lib_scan_msg', { d: s.discovered, a: s.added, u: s.updated })];
      if (s.unavailableFolders?.length) lines.push(fill(t, 'lib_scan_unavail', { n: s.unavailableFolders.length }));
      Alert.alert(t('lib_scan_done'), lines.join('\n'));
    } catch (e) {
      // Status 0 is a dropped connection: a long scan can outlive the phone's request timeout.
      const lost = e instanceof ApiError && e.status === 0;
      Alert.alert(t('c_error'), lost ? t('lib_scan_lost') : e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
      void load();
    }
  };

  const enqueue = async (lib: Library) => {
    setBusy({ id: lib.id, what: 'enqueue' });
    try {
      const r = await enqueueLibrary(lib.id);
      const lines = [fill(t, 'lib_enq_msg', { n: r.enqueued, a: r.alreadyQueued })];
      if (r.importing) lines.push(fill(t, 'lib_enq_importing', { n: r.importing }));
      Alert.alert(t('lib_enq_done'), lines.join('\n'));
      void refreshJobs();
    } catch (e) {
      Alert.alert(t('c_error'), e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
      void load();
    }
  };

  const confirmEnqueue = (lib: Library) =>
    Alert.alert(t('c_confirm'), fill(t, 'lib_enq_q', { name: lib.name }), [
      { text: t('c_cancel'), style: 'cancel' },
      { text: t('c_ok'), onPress: () => void enqueue(lib) },
    ]);

  const onPull = async () => {
    setPulling(true);
    await load();
    setPulling(false);
  };

  if (!list && !error) return <ActivityIndicator style={{ marginTop: 80 }} color={C.accent} />;

  return (
    <FlatList
      style={styles.page}
      data={list ?? []}
      keyExtractor={(l) => String(l.id)}
      contentContainerStyle={{ padding: 12, gap: 10 }}
      refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void onPull()} tintColor={C.muted} />}
      ListHeaderComponent={error ? <Text style={styles.error}>{error}</Text> : undefined}
      ListEmptyComponent={error ? undefined :<Text style={styles.empty}>{t('lib_none')}</Text>}
      renderItem={({ item }) => {
        const eligible = tallies.get(item.id)?.eligible;
        const mine = busy?.id === item.id ? busy.what : null;
        return (
          <View style={styles.card}>
            <Pressable
              style={({ pressed }) => [styles.head, pressed && { opacity: 0.7 }]}
              onPress={() => navigation.navigate('Library', { libraryId: item.id, name: item.name })}
              accessibilityRole="button"
              accessibilityLabel={`${item.name}, ${t('lib_browse')}`}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>
                  {item.name}
                  {item.enabled ? '' : `  (${t('lib_disabled')})`}
                </Text>
                <Text style={styles.meta} numberOfLines={1}>{item.path}</Text>
                <Text style={styles.meta}>
                  {fill(t, 'lib_files', { n: item.fileCount })}
                  {eligible !== undefined ? (
                    <Text style={eligible > 0 ? styles.eligible : undefined}>
                      {' · '}
                      {fill(t, 'lib_eligible', { n: eligible })}
                    </Text>
                  ) : null}
                </Text>
              </View>
              <Text style={styles.chevron}>›</Text>
            </Pressable>
            <View style={styles.row}>
              <Pressable
                style={[styles.btn, busy && styles.dim]}
                disabled={!!busy}
                onPress={() => void scan(item)}
              >
                <Text style={styles.btnText}>{mine === 'scan' ? t('lib_scanning') : t('lib_scan')}</Text>
              </Pressable>
              {eligible ? (
                <Pressable
                  style={[styles.btn, styles.primary, busy && styles.dim]}
                  disabled={!!busy}
                  onPress={() => confirmEnqueue(item)}
                >
                  <Text style={[styles.btnText, styles.primaryText]}>
                    {mine === 'enqueue' ? t('lib_enqueueing') : fill(t, 'lib_enqueue_all', { n: eligible })}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg },
  error: { color: C.bad, paddingHorizontal: 4 },
  empty: { color: C.muted, textAlign: 'center', marginTop: 40, paddingHorizontal: 24, lineHeight: 20 },
  card: { backgroundColor: C.card, borderColor: C.border, borderWidth: 1, borderRadius: 12, padding: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  name: { color: C.text, fontSize: 16, fontWeight: '700' },
  meta: { color: C.muted, fontSize: 12.5, marginTop: 4 },
  eligible: { color: C.good },
  chevron: { color: C.accent, fontSize: 24, fontWeight: '700' },
  row: { flexDirection: 'row', gap: 10, marginTop: 12 },
  btn: {
    flex: 1,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: C.border,
  },
  primary: { backgroundColor: C.good, borderColor: C.good },
  dim: { opacity: 0.5 },
  btnText: { color: C.text, fontWeight: '700', fontSize: 13.5 },
  primaryText: { color: '#10131a' },
});
