/**
 * The hiring side of training: an employer's modules and who is cleared.
 *
 * Built to answer one question — can I book this person tomorrow — and
 * deliberately unable to answer any other. There is no score, no attempt
 * count, no time-to-pass, and no ordering that implies one worker is better
 * than another. Passed, and until when. See BIG-93.
 *
 * Cost is shown because it is real: training is paid working time, and an
 * employer writing a 40-minute module should see the bill before they publish
 * it rather than after.
 */

import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Pressable } from 'react-native';

import { Avatar, Card, Screen } from '@/components/ui';
import { palette, radius } from '@/constants/theme';
import { KIND } from '@/features/trainingVisuals';
import { clearanceUntil, type ClearanceState } from '@/lib/credentials';
import { useSession } from '@/lib/session';
import type { EmployerTrainingModule, TrainingCompletion } from '@/lib/types';

/**
 * Month and year, not a weekday.
 *
 * Clearances run one to two years out, so a date without a year is actively
 * misleading here — "Aug 15" cleared and "Aug 17" lapsed sit next to each
 * other and look like a bug until you notice they are different years.
 */
function until(iso: string): string {
  const d = new Date(iso);
  return `${d.toLocaleDateString(undefined, { month: 'short' })} ${d.getFullYear()}`;
}

const STATE_LABEL: Record<ClearanceState, string> = {
  permanent: 'Cleared',
  current: 'Cleared',
  expiring: 'Lapsing soon',
  lapsed: 'Lapsed',
};

const STATE_STYLE: Record<ClearanceState, { bg: string; fg: string }> = {
  permanent: { bg: palette.tintLike, fg: palette.likeDeep },
  current: { bg: palette.tintLike, fg: palette.likeDeep },
  expiring: { bg: 'rgba(255,160,60,0.16)', fg: palette.flareTint },
  lapsed: { bg: 'rgba(241,65,78,0.14)', fg: palette.passDeep },
};

export default function EmployerTraining() {
  const router = useRouter();
  const { backend } = useSession();
  const [data, setData] = useState<EmployerTrainingModule[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const rows = await backend.listEmployerTraining();
      setData(rows);
      setOpen((cur) => cur ?? rows[0]?.module.id ?? null);
    } catch {
      setData([]);
    } finally {
      setLoading(false);
    }
  }, [backend]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const now = new Date();

  const totals = useMemo(() => {
    const everyone = new Map<string, ClearanceState>();
    let minutes = 0;
    for (const row of data) {
      for (const c of row.completions) {
        minutes += c.minutes;
        const state = clearanceUntil(c.clearsUntil, now);
        // A worker counts as cleared if any of their credentials is current;
        // the roster below is where a specific gap gets chased.
        const prev = everyone.get(c.workerId);
        if (!prev || prev === 'lapsed') everyone.set(c.workerId, state);
      }
    }
    return {
      modules: data.length,
      people: everyone.size,
      cleared: [...everyone.values()].filter((s) => s !== 'lapsed').length,
      minutes,
    };
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Screen edges={['top']}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={10} style={styles.back}>
          <Ionicons name="chevron-back" size={22} color={palette.primary} />
          <Text style={styles.backText}>Profile</Text>
        </Pressable>
      </View>

      {loading ? (
        <View style={styles.centre}>
          <ActivityIndicator size="large" color={palette.primary} />
        </View>
      ) : data.length === 0 ? (
        <ScrollView contentContainerStyle={styles.body}>
          <Text style={styles.title}>Training</Text>
          <Card style={{ gap: 8 }}>
            <Text style={styles.prose}>
              You haven&apos;t published any modules yet. A module is what someone has to finish
              before they clock in — and because Flexi employs them, that time is paid and lands on
              your invoice.
            </Text>
          </Card>
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
          <View style={{ gap: 4 }}>
            <Text style={styles.title}>Training</Text>
            <Text style={styles.subtitle}>Who can clock in, and what it cost to get them there</Text>
          </View>

          <View style={styles.kpis}>
            <Kpi label="Modules" value={String(totals.modules)} />
            <Kpi label="Cleared" value={String(totals.cleared)} tone="good" />
            <Kpi label="Paid training" value={`${totals.minutes} min`} tone="warn" />
          </View>

          {data.map((row) => {
            const tint = KIND[row.module.kind];
            const expanded = open === row.module.id;
            return (
              <Card key={row.module.id} style={{ gap: 12 }}>
                <Pressable
                  onPress={() => setOpen(expanded ? null : row.module.id)}
                  style={styles.moduleTop}
                >
                  <View style={[styles.icon, { backgroundColor: tint.wash }]}>
                    <Ionicons name={tint.icon} size={20} color={tint.tint} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.moduleName}>{row.module.name}</Text>
                    <Text style={styles.moduleMeta}>
                      {row.module.sections} sections · {row.module.questions} questions ·{' '}
                      {row.module.minutes} min
                    </Text>
                  </View>
                  <Ionicons
                    name={expanded ? 'chevron-up' : 'chevron-down'}
                    size={18}
                    color={palette.textFaint}
                  />
                </Pressable>

                <View style={styles.factRow}>
                  <Fact label="Required" value="Before shift" />
                  <Fact
                    label="Valid for"
                    value={row.module.clearanceMonths ? `${row.module.clearanceMonths} months` : 'No expiry'}
                  />
                  <Fact label="Passed by" value={`${row.completions.length}`} />
                </View>

                {expanded && (
                  <View style={{ gap: 8 }}>
                    <View style={styles.hr} />
                    {row.completions.length === 0 ? (
                      <Text style={styles.prose}>Nobody has finished this one yet.</Text>
                    ) : (
                      row.completions.map((c) => <Row key={c.workerId} c={c} now={now} />)
                    )}
                  </View>
                )}
              </Card>
            );
          })}

          <Card style={styles.footnote}>
            <View style={styles.noteTop}>
              <Ionicons name="information-circle" size={17} color={palette.fluxTint} />
              <Text style={styles.noteLabel}>Passed or not passed — that&apos;s the whole record</Text>
            </View>
            <Text style={styles.noteText}>
              Scores and retake counts aren&apos;t stored against a worker and aren&apos;t shown
              here. A quiz that fed into who gets offered a shift would be an employment test, and
              Flexi doesn&apos;t score, rank or filter people.
            </Text>
          </Card>
        </ScrollView>
      )}
    </Screen>
  );
}

function Row({ c, now }: { c: TrainingCompletion; now: Date }) {
  const state = clearanceUntil(c.clearsUntil, now);
  const style = STATE_STYLE[state];
  return (
    <View style={styles.row}>
      <Avatar name={c.workerName} size={34} url={c.avatarUrl} />
      <View style={{ flex: 1 }}>
        <Text style={styles.rowName}>{c.workerName}</Text>
        <Text style={styles.rowMeta}>
          {c.clearsUntil ? `Until ${until(c.clearsUntil)}` : 'No expiry'}
          {c.viaIssuer ? ` · earned at ${c.viaIssuer}` : ''}
        </Text>
      </View>
      <View style={[styles.pill, { backgroundColor: style.bg }]}>
        <Text style={[styles.pillText, { color: style.fg }]}>{STATE_LABEL[state]}</Text>
      </View>
    </View>
  );
}

function Kpi({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'warn' }) {
  return (
    <Card style={styles.kpi}>
      <Text style={styles.kpiLabel}>{label}</Text>
      <Text
        style={[
          styles.kpiValue,
          tone === 'good' && { color: palette.likeDeep },
          tone === 'warn' && { color: palette.flareTint },
        ]}
      >
        {value}
      </Text>
    </Card>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1, gap: 3 }}>
      <Text style={styles.factLabel}>{label}</Text>
      <Text style={styles.factValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: 16, paddingTop: 6, paddingBottom: 2 },
  back: { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start' },
  backText: { color: palette.primary, fontSize: 16, fontWeight: '700' },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  body: { padding: 16, paddingBottom: 48, gap: 12 },
  title: { fontSize: 28, fontWeight: '900', color: palette.text, letterSpacing: -0.6 },
  subtitle: { fontSize: 14, color: palette.textMuted },
  prose: { fontSize: 14, color: palette.textMuted, lineHeight: 21 },
  kpis: { flexDirection: 'row', gap: 10 },
  kpi: { flex: 1, gap: 4, padding: 14 },
  kpiLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    color: palette.textFaint,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  kpiValue: { fontSize: 21, fontWeight: '900', color: palette.text, letterSpacing: -0.5 },
  moduleTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  moduleName: { fontSize: 16, fontWeight: '800', color: palette.text },
  moduleMeta: { fontSize: 12.5, color: palette.textFaint, marginTop: 2 },
  factRow: { flexDirection: 'row', gap: 10 },
  factLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    color: palette.textFaint,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  factValue: { fontSize: 13.5, color: palette.textSecondary, fontWeight: '600' },
  hr: { height: 1, backgroundColor: palette.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowName: { fontSize: 14.5, fontWeight: '700', color: palette.text },
  rowMeta: { fontSize: 12, color: palette.textFaint, marginTop: 1 },
  pill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill },
  pillText: { fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.3 },
  footnote: { gap: 8, backgroundColor: palette.cardAlt },
  noteTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  noteLabel: { fontSize: 13.5, fontWeight: '800', color: palette.textSecondary, flex: 1 },
  noteText: { fontSize: 12.5, color: palette.textMuted, lineHeight: 18 },
});
