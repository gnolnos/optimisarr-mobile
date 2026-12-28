import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { enqueueFile, inventory, retryJob } from '../api/endpoints';
import type { InventoryFilter, InventoryPage, InventoryRow, JobStatus } from '../api/types';
import type { RootStackParamList } from '../nav';
import { C } from '../theme';
import { ACTIVE, bytes } from '../ui';
import { useLang, type K, type T } from '../i18n';
import { useJobs } from '../state/JobsContext';
import { baseName } from './_fmt';

type Props = NativeStackScreenProps<RootStackParamList, 'Library'>;

const PAGE_SIZE = 40;

const FILTERS: { key: InventoryFilter; label: K }[] = [
  { key: 'eligible', label: 'lib_f_eligible' },
  { key: 'all', label: 'lib_f_all' },
  { key: 'skipped', label: 'lib_f_skipped' },
  { key: 'unprobed', label: 'lib_f_unprobed' },
];

export default function LibraryScreen({ route }: Props) {
  const { libraryId } = route.params;
  const { t } = useLang();
  const { jobs, refresh: refreshJobs } = useJobs();
  const [show, setShow] = useState<InventoryFilter>('eligible');
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<InventoryRow[]>([]);
  const [info, setInfo] = useState<Pick<InventoryPage, 'total' | 'counts'> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const page = useRef(1);
  const latest = useRef(0); // only the newest request may write, so a slow old answer cannot win

  const fetchPage = useCallback(
    async (n: number) => {
      const ticket = ++latest.current;
      setLoading(true);
      try {
        const res = await inventory({ libraryId, show, search, page: n, pageSize: PAGE_SIZE });
        if (ticket !== latest.current) return;
        page.current = n;
        setInfo({ total: res.total, counts: res.counts });
        setRows((prev) => {
          if (n === 1) return res.items;
          // Files can shift between pages while the server scans; never list one twice.
          const have = new Set(prev.map((r) => r.file.id));
          return [...prev, ...res.items.filter((r) => !have.has(r.file.id))];
        });
        setError(null);
      } catch (e) {
        if (ticket === latest.current) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (ticket === latest.current) setLoading(false);
      }
    },
    [libraryId, show, search],
  );

  useEffect(() => {
    void fetchPage(1);
  }, [fetchPage]);

  // Search once typing pauses instead of asking the server on every key.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), 350);
    return () => clearTimeout(timer);
  }, [typed]);

  // A file with a job in flight cannot be queued again; show that job's state instead of a button.
  const activeByFile = useMemo(() => {
    const m = new Map<number, JobStatus>();
    for (const j of jobs) if (j.mediaFileId && ACTIVE.includes(j.status)) m.set(j.mediaFileId, j.status);
    return m;
  }, [jobs]);

  const queue = async (row: InventoryRow) => {
    setBusy(row.file.id);
    try {
      if (row.retryJobId) await retryJob(row.retryJobId);
      else await enqueueFile(row.file.id);
      await refreshJobs();
    } catch (e) {
      Alert.alert(t('c_error'), e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const more = () => {
    if (!loading && !error && info && page.current * PAGE_SIZE < info.total) void fetchPage(page.current + 1);
  };

  const pick = (key: InventoryFilter) => {
    if (key === show) return;
    setRows([]);
    setShow(key);
  };

  return (
    <View style={styles.page}>
      <TextInput
        style={styles.search}
        value={typed}
        onChangeText={setTyped}
        placeholder={t('lib_search')}
        placeholderTextColor={C.muted}
        autoCapitalize="none"
        autoCorrect={false}
        clearButtonMode="while-editing"
        returnKeyType="search"
      />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.chipBar}
        contentContainerStyle={styles.chipRow}
        keyboardShouldPersistTaps="handled"
      >
        {FILTERS.map((f) => {
          const active = show === f.key;
          return (
            <Pressable
              key={f.key}
              onPress={() => pick(f.key)}
              hitSlop={6}
              style={[styles.chip, active && styles.chipActive]}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>
                {t(f.label)}
                {info ? ` ${info.counts[f.key]}` : ''}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <FlatList
        data={rows}
        keyExtractor={(r) => String(r.file.id)}
        contentContainerStyle={{ padding: 12, gap: 10 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={false} onRefresh={() => void fetchPage(1)} tintColor={C.muted} />}
        onEndReached={more}
        onEndReachedThreshold={0.6}
        ListEmptyComponent={loading || error ? undefined : <Text style={styles.empty}>{t('lib_empty')}</Text>}
        ListFooterComponent={loading ? <ActivityIndicator style={{ margin: 20 }} color={C.accent} /> : undefined}
        renderItem={({ item }) => (
          <FileRow
            row={item}
            t={t}
            active={activeByFile.get(item.file.id)}
            busy={busy === item.file.id}
            onQueue={() => void queue(item)}
          />
        )}
      />
    </View>
  );
}

function FileRow({
  row,
  t,
  active,
  busy,
  onQueue,
}: {
  row: InventoryRow;
  t: T;
  active?: JobStatus;
  busy: boolean;
  onQueue: () => void;
}) {
  const { file } = row;
  const facts = [bytes(file.sizeBytes), file.videoCodec ?? file.audioCodecs, file.height ? `${file.height}p` : null];
  const why = file.probeError ?? row.reason;
  return (
    <View style={styles.card}>
      <View style={{ flex: 1 }}>
        <Text style={styles.title} numberOfLines={2}>{baseName(file.relativePath)}</Text>
        <Text style={styles.meta}>{facts.filter(Boolean).join(' · ')}</Text>
        {why ? <Text style={styles.meta} numberOfLines={3}>{why}</Text> : null}
      </View>
      {active ? (
        <Text style={styles.state}>{t(`js_${active}`)}</Text>
      ) : row.eligible || row.retryJobId ? (
        <Pressable style={[styles.btn, busy && { opacity: 0.5 }]} disabled={busy} onPress={onQueue}>
          <Text style={styles.btnText}>{row.retryJobId ? t('lib_retry') : t('lib_enqueue')}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg },
  search: {
    backgroundColor: C.card,
    borderColor: C.border,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    color: C.text,
    fontSize: 15,
    marginHorizontal: 12,
    marginTop: 12,
  },
  chipBar: { flexGrow: 0, flexShrink: 0, marginTop: 10 }, // the list below must not squeeze it flat
  chipRow: { gap: 8, paddingHorizontal: 12 },
  chip: { borderWidth: 1, borderColor: C.border, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6, backgroundColor: C.card },
  chipActive: { borderColor: C.accent, backgroundColor: C.accent + '18' },
  chipText: { color: C.muted, fontSize: 13, fontWeight: '600' },
  chipTextActive: { color: C.accent },
  error: { color: C.bad, paddingHorizontal: 16, paddingTop: 8 },
  empty: { color: C.muted, textAlign: 'center', marginTop: 40 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: C.card,
    borderColor: C.border,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  title: { color: C.text, fontSize: 14.5, fontWeight: '600' },
  meta: { color: C.muted, fontSize: 12.5, marginTop: 4 },
  state: { color: C.accent, fontSize: 12.5, fontWeight: '700', maxWidth: 96, textAlign: 'right' },
  btn: { backgroundColor: C.good, borderRadius: 10, minHeight: 44, paddingHorizontal: 14, justifyContent: 'center' },
  btnText: { color: '#10131a', fontWeight: '700', fontSize: 13 },
});
