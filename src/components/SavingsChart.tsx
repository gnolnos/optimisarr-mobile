import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { DailySaving } from '../api/types';
import { fill, useLang, type Lang } from '../i18n';
import { C } from '../theme';
import { bytes } from '../ui';

const RANGES = [7, 30] as const;
const HEIGHT = 110;
const MIN_BAR = 3; // a quiet day beside a huge one must still read as "something happened"

const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// The server sends plain local dates (YYYY-MM-DD); going through Date would shift them by timezone.
function dayLabel(date: string, lang: Lang): string {
  const [, m, d] = date.split('-').map(Number);
  return lang === 'vi' ? `${d}/${m}` : `${EN_MONTHS[m - 1]} ${d}`;
}

/** Space saved per day. Tapping a bar shows that day; tapping it again returns to the total. */
export default function SavingsChart({ days }: { days: DailySaving[] }) {
  const { t, lang } = useLang();
  const [range, setRange] = useState<(typeof RANGES)[number]>(7);
  const [picked, setPicked] = useState<string | null>(null);

  const shown = days.slice(-range);
  if (!shown.length) return null;

  const peak = Math.max(0, ...shown.map((d) => d.bytesSaved));
  const day = shown.find((d) => d.date === picked);
  const saved = day ? day.bytesSaved : shown.reduce((sum, d) => sum + d.bytesSaved, 0);
  const files = day ? day.files : shown.reduce((sum, d) => sum + d.files, 0);

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Text style={styles.title}>{t('ch_title')}</Text>
        <View style={styles.ranges}>
          {RANGES.map((r) => (
            <Pressable
              key={r}
              onPress={() => {
                setRange(r);
                setPicked(null);
              }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityState={{ selected: r === range }}
              style={[styles.chip, r === range && styles.chipActive]}
            >
              <Text style={[styles.chipText, r === range && styles.chipTextActive]}>{fill(t, 'ch_days', { n: r })}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      <Text style={styles.value}>{signedBytes(saved)}</Text>
      <Text style={styles.sub}>
        {day ? dayLabel(day.date, lang) : fill(t, 'ch_total', { n: range })} · {fill(t, 'lib_files', { n: files })}
      </Text>

      <View style={styles.plot}>
        {shown.map((d) => (
          <Pressable
            key={d.date}
            style={styles.column}
            onPress={() => setPicked((p) => (p === d.date ? null : d.date))}
            accessibilityRole="button"
            accessibilityLabel={`${dayLabel(d.date, lang)}: ${signedBytes(d.bytesSaved)}`}
          >
            <View
              style={[
                styles.bar,
                d.bytesSaved > 0
                  ? { height: Math.max(MIN_BAR, (d.bytesSaved / peak) * HEIGHT), backgroundColor: C.good }
                  : styles.barEmpty,
                day && day.date !== d.date && styles.barDim,
              ]}
            />
          </Pressable>
        ))}
      </View>
      <View style={styles.axis}>
        <Text style={styles.axisText}>{dayLabel(shown[0].date, lang)}</Text>
        <Text style={styles.axisText}>{dayLabel(shown[shown.length - 1].date, lang)}</Text>
      </View>
    </View>
  );
}

// An encode can come out larger than its source, so a day may be negative.
function signedBytes(n: number): string {
  return n < 0 ? `−${bytes(-n)}` : bytes(n);
}

const styles = StyleSheet.create({
  card: { backgroundColor: C.card, borderColor: C.border, borderWidth: 1, borderRadius: 12, padding: 14 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { color: C.muted, fontSize: 12.5, flexShrink: 1 },
  ranges: { flexDirection: 'row', gap: 6 },
  chip: { borderWidth: 1, borderColor: C.border, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  chipActive: { borderColor: C.accent, backgroundColor: C.accent + '18' },
  chipText: { color: C.muted, fontSize: 12, fontWeight: '600' },
  chipTextActive: { color: C.accent },
  value: { color: C.text, fontSize: 26, fontWeight: '700', marginTop: 6 },
  sub: { color: C.muted, fontSize: 12.5, marginTop: 2 },
  plot: { flexDirection: 'row', height: HEIGHT, marginTop: 14 },
  column: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
  bar: { width: '70%', maxWidth: 28, borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  barEmpty: { height: 1, backgroundColor: C.border },
  barDim: { opacity: 0.35 },
  axis: { flexDirection: 'row', justifyContent: 'space-between', borderTopColor: C.border, borderTopWidth: 1, paddingTop: 6 },
  axisText: { color: C.muted, fontSize: 11.5 },
});
