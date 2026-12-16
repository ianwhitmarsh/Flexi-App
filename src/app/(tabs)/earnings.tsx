/**
 * The worker's Earnings tab — the screen that makes "Work today. Paid today."
 * something you can point at rather than a slogan.
 *
 * Amounts are gross, derived from the shift's posted rate and hours. Payroll is
 * not wired up yet (BIG-41), so no deduction is shown: an invented net figure
 * would be worse than none.
 */

import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Card, EmptyState, Screen } from '@/components/ui';
import { refreshControl, useRefresh } from '@/components/Refresh';
import { palette, radius } from '@/constants/theme';
import { report, summarise } from '@/lib/earnings';
import { useSession } from '@/lib/session';
import type { Booking } from '@/lib/types';
import { formatDate, formatRate } from '@/lib/util';

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/**
 * Bar heights are pixels, not percentages. A percentage height inside a flex
 * parent does not resolve on react-native-web, which rendered every bar as a
 * 3px sliver regardless of value.
 */
const CHART_HEIGHT = 104;

/**
 * One period against the one before it. A missing ratio renders as "no
 * comparison yet" rather than a percentage against zero.
 */
function Delta({
  label,
  change,
  caption,
}: {
  label: string;
  change: { currentCents: number; changeRatio: number | null };
  caption: string;
}) {
  const up = (change.changeRatio ?? 0) >= 0;
  return (
    <Card style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{money(change.currentCents)}</Text>
      {change.changeRatio === null ? (
        <Text style={styles.deltaFlat}>No comparison yet</Text>
      ) : (
        <View style={styles.deltaRow}>
          <Ionicons
            name={up ? 'trending-up' : 'trending-down'}
            size={13}
            color={up ? palette.likeDeep : palette.pass}
          />
          <Text style={[styles.deltaText, { color: up ? palette.likeDeep : palette.pass }]}>
            {up ? '+' : ''}
            {Math.round(change.changeRatio * 100)}%
          </Text>
          <Text style={styles.deltaCaption}>{caption}</Text>
        </View>
      )}
    </Card>
  );
}

export default function Earnings() {
  const { backend } = useSession();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      setBookings(await backend.listCompletedBookings());
    } catch {
      // The session can vanish under a mounted screen — signing out, or Flexi
      // support leaving an account. There is nothing to show and nobody to
      // tell; the gate is already redirecting.
    } finally {
      setLoading(false);
    }
  }, [backend]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  const refresh = useRefresh(load);

  const summary = useMemo(() => summarise(bookings), [bookings]);
  const stats = useMemo(() => report(bookings), [bookings]);
  // Twelve months is what fits across a phone without the bars becoming slivers.
  const chartMonths = useMemo(() => stats.months.slice(-12), [stats.months]);

  return (
    <Screen edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.title}>Earnings</Text>
        <Text style={styles.subtitle}>Work today. Paid today.</Text>
      </View>

      {loading ? (
        <View style={styles.loading}>
          <ActivityIndicator size="large" color={palette.primary} />
        </View>
      ) : summary.rows.length === 0 ? (
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <EmptyState
            icon="cash-outline"
            title="No earnings yet"
            subtitle="Once you finish your first shift it shows up here — and the money lands the same day."
          />
        </View>
      ) : (
        <ScrollView
          refreshControl={refreshControl(refresh)}
          contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
          <View style={styles.hero}>
            <Text style={styles.heroLabel}>Paid today</Text>
            <Text style={styles.heroAmount}>{money(summary.todayCents)}</Text>
            <View style={styles.heroNote}>
              <Ionicons name="flash" size={13} color={palette.likeDeep} />
              <Text style={styles.heroNoteText}>
                {summary.todayCents > 0
                  ? 'Sent to your account today'
                  : 'Nothing worked yet today'}
              </Text>
            </View>
          </View>

          <View style={styles.statRow}>
            <Card style={styles.stat}>
              <Text style={styles.statLabel}>Last 7 days</Text>
              <Text style={styles.statValue}>{money(summary.weekCents)}</Text>
            </Card>
            <Card style={styles.stat}>
              <Text style={styles.statLabel}>Hours</Text>
              <Text style={styles.statValue}>{summary.hoursThisWeek}</Text>
            </Card>
          </View>

          <Text style={styles.sectionHeading}>Lifetime</Text>
          <Card style={styles.lifetime}>
            <Text style={styles.lifetimeAmount}>{money(stats.lifetimeCents)}</Text>
            <Text style={styles.lifetimeMeta}>
              {stats.lifetimeShifts} shifts · {Math.round(stats.lifetimeHours)} hours
            </Text>
          </Card>

          <View style={styles.statRow}>
            <Delta label="This month" change={stats.monthOverMonth} caption="vs last month" />
            <Delta label="This year" change={stats.yearOverYear} caption="vs last year" />
          </View>

          {chartMonths.length > 1 && (
            <>
              <Text style={styles.sectionHeading}>By month</Text>
              <Card style={styles.chartCard}>
                <View style={styles.chart}>
                  {chartMonths.map((m) => {
                    const height = stats.bestMonthCents
                      ? Math.max(4, Math.round((m.grossCents / stats.bestMonthCents) * CHART_HEIGHT))
                      : 4;
                    return (
                      <View key={m.key} style={styles.barCol}>
                        <View style={styles.barTrack}>
                          <View style={[styles.bar, { height }]} />
                        </View>
                        <Text style={styles.barLabel}>{m.label}</Text>
                      </View>
                    );
                  })}
                </View>
                <Text style={styles.chartNote}>
                  Best month {money(stats.bestMonthCents)} · each bar is one month of gross pay
                </Text>
              </Card>
            </>
          )}

          {stats.byEmployer.length > 0 && (
            <>
              <Text style={styles.sectionHeading}>Where it came from</Text>
              {stats.byEmployer.slice(0, 5).map((e) => (
                <Card key={e.company} style={styles.employerRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.employerName} numberOfLines={1}>
                      {e.company}
                    </Text>
                    <Text style={styles.employerMeta}>
                      {e.shifts} shift{e.shifts === 1 ? '' : 's'}
                    </Text>
                  </View>
                  <Text style={styles.employerAmount}>{money(e.grossCents)}</Text>
                </Card>
              ))}
            </>
          )}

          <Text style={styles.sectionHeading}>Recent shifts</Text>

          {summary.rows.slice(0, 6).map((r) => (
            <Card key={r.bookingId} style={styles.row}>
              <View style={styles.rowTop}>
                <Text style={styles.rowTitle} numberOfLines={1}>
                  {r.title}
                </Text>
                <Text style={styles.rowAmount}>{money(r.grossCents)}</Text>
              </View>
              <Text style={styles.rowCompany} numberOfLines={1}>
                {r.company}
              </Text>
              <View style={styles.rowMeta}>
                <Text style={styles.rowMetaText}>{formatDate(r.date)}</Text>
                <Text style={styles.rowMetaDot}>·</Text>
                <Text style={styles.rowMetaText}>
                  {r.hours} hrs at {formatRate(r.rateCents)}/hr
                </Text>
                <View style={styles.paidPill}>
                  <Ionicons name="checkmark" size={11} color={palette.likeDeep} />
                  <Text style={styles.paidText}>Paid</Text>
                </View>
              </View>
            </Card>
          ))}

          <Text style={styles.footnote}>
            Amounts shown are gross, before tax withholding. Flexi is your W-2 employer, so taxes
            and deductions appear on your payslip.
          </Text>
        </ScrollView>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 10 },
  title: { fontSize: 28, fontWeight: '900', color: palette.text, letterSpacing: -0.6 },
  subtitle: { fontSize: 14, color: palette.textMuted, marginTop: 2 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  body: { paddingHorizontal: 16, paddingBottom: 32, gap: 12 },

  hero: {
    backgroundColor: palette.tintLike,
    borderRadius: radius.lg,
    paddingVertical: 22,
    paddingHorizontal: 20,
    alignItems: 'center',
    gap: 4,
  },
  heroLabel: {
    fontSize: 12,
    fontWeight: '900',
    color: palette.likeDeep,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  heroAmount: { fontSize: 44, fontWeight: '900', color: palette.text, letterSpacing: -1.5 },
  heroNote: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 },
  heroNoteText: { fontSize: 13, color: palette.likeDeep, fontWeight: '700' },

  statRow: { flexDirection: 'row', gap: 12 },
  stat: { flex: 1, gap: 4 },
  statLabel: { fontSize: 12, color: palette.textMuted, fontWeight: '700' },
  statValue: { fontSize: 22, fontWeight: '900', color: palette.text },

  sectionHeading: {
    fontSize: 12,
    fontWeight: '900',
    color: palette.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginTop: 6,
    marginLeft: 2,
  },

  lifetime: { alignItems: 'center', gap: 2, paddingVertical: 18 },
  lifetimeAmount: { fontSize: 32, fontWeight: '900', color: palette.text, letterSpacing: -1 },
  lifetimeMeta: { fontSize: 13, color: palette.textMuted, fontWeight: '600' },

  deltaRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 2, flexWrap: 'wrap' },
  deltaText: { fontSize: 12.5, fontWeight: '800' },
  deltaCaption: { fontSize: 11.5, color: palette.textFaint },
  deltaFlat: { fontSize: 11.5, color: palette.textFaint, marginTop: 2 },

  chartCard: { gap: 10 },
  chart: { flexDirection: 'row', alignItems: 'flex-end', gap: 6, height: CHART_HEIGHT + 20 },
  barCol: { flex: 1, alignItems: 'center', gap: 6 },
  barTrack: { height: CHART_HEIGHT, width: '100%', justifyContent: 'flex-end' },
  bar: { width: '100%', borderRadius: 4, backgroundColor: palette.primary, minHeight: 3 },
  barLabel: { fontSize: 10, color: palette.textFaint, fontWeight: '700' },
  chartNote: { fontSize: 11.5, color: palette.textFaint },

  employerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  employerName: { fontSize: 15, fontWeight: '800', color: palette.text },
  employerMeta: { fontSize: 12.5, color: palette.textMuted, marginTop: 1 },
  employerAmount: { fontSize: 16, fontWeight: '900', color: palette.text },

  row: { gap: 3 },
  rowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  rowTitle: { flex: 1, fontSize: 16, fontWeight: '800', color: palette.text },
  rowAmount: { fontSize: 17, fontWeight: '900', color: palette.text },
  rowCompany: { fontSize: 13.5, color: palette.textMuted, fontWeight: '600' },
  rowMeta: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  rowMetaText: { fontSize: 12.5, color: palette.textFaint, fontWeight: '600' },
  rowMetaDot: { color: palette.textFaint },
  paidPill: {
    marginLeft: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: palette.tintLike,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  paidText: { fontSize: 11, fontWeight: '800', color: palette.likeDeep },

  footnote: { fontSize: 12, color: palette.textFaint, lineHeight: 17, marginTop: 8, marginLeft: 2 },
});
