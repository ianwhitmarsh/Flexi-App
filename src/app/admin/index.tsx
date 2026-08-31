/**
 * Back office: one screen over the whole marketplace.
 *
 * Lives inside the app rather than as a separate project so it shares the
 * backend and the brand, but it is laid out for a desktop browser, not a
 * phone, and is deliberately not in the tab bar. Reach it at /admin.
 *
 * It reads every account, so it runs against the demo backend only — the
 * Supabase implementation of `adminSnapshot` refuses. See the comment there
 * for why a real one needs a server-side admin role.
 */

import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Avatar, Card, Screen } from '@/components/ui';
import { palette, radius } from '@/constants/theme';
import { useSession } from '@/lib/session';
import type { AdminSnapshot } from '@/lib/types';
import { formatDate } from '@/lib/util';

const money = (cents: number) =>
  `$${(cents / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const PAYROLL_LABEL: Record<string, string> = {
  ready: 'Ready',
  in_progress: 'In progress',
  not_started: 'Not started',
};

export default function AdminDashboard() {
  const { backend } = useSession();
  const [data, setData] = useState<AdminSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await backend.adminSnapshot());
    } catch (e: any) {
      setError(e?.message ?? 'Could not load the dashboard.');
    } finally {
      setLoading(false);
    }
  }, [backend]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  if (loading) {
    return (
      <Screen>
        <View style={styles.centre}>
          <ActivityIndicator size="large" color={palette.primary} />
        </View>
      </Screen>
    );
  }

  if (error || !data) {
    return (
      <Screen>
        <View style={styles.centre}>
          <Ionicons name="lock-closed" size={34} color={palette.textFaint} />
          <Text style={styles.errorTitle}>Back office unavailable</Text>
          <Text style={styles.errorBody}>{error}</Text>
        </View>
      </Screen>
    );
  }

  const t = data.totals;

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.page} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <View>
            <Text style={styles.title}>Flexi Back Office</Text>
            <Text style={styles.subtitle}>
              Marketplace overview · generated {new Date(data.generatedAt).toLocaleTimeString()}
            </Text>
          </View>
          <View style={styles.demoPill}>
            <Text style={styles.demoText}>Demo data</Text>
          </View>
        </View>

        <View style={styles.kpiRow}>
          <Kpi label="Gross paid" value={money(t.grossPaidCents)} tone="good" />
          <Kpi label="Awaiting approval" value={money(t.pendingApprovalCents)} tone="warn" />
          <Kpi label="Workers" value={String(t.workers)} />
          <Kpi label="Businesses" value={String(t.businesses)} />
          <Kpi label="Shifts posted" value={String(t.shiftsPosted)} />
          <Kpi label="Open" value={String(t.shiftsOpen)} />
          <Kpi label="Filled" value={String(t.shiftsFilled)} />
          <Kpi label="Bookings" value={String(t.bookings)} />
        </View>

        <Text style={styles.section}>Workers</Text>
        <Card style={styles.tableCard}>
          <View style={[styles.tr, styles.thead]}>
            <Text style={[styles.th, styles.colName]}>Name</Text>
            <Text style={[styles.th, styles.colWide]}>Location</Text>
            <Text style={[styles.th, styles.colMed]}>Payroll</Text>
            <Text style={[styles.th, styles.colNum]}>Shifts</Text>
            <Text style={[styles.th, styles.colNum]}>Earned</Text>
          </View>
          {data.workers.map((w) => (
            <View key={w.id} style={styles.tr}>
              <View style={[styles.colName, styles.nameCell]}>
                <Avatar name={w.fullName} size={28} url={w.avatarUrl} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.td} numberOfLines={1}>
                    {w.fullName}
                  </Text>
                  <Text style={styles.tdMuted} numberOfLines={1}>
                    {w.headline}
                  </Text>
                </View>
              </View>
              <Text style={[styles.tdMuted, styles.colWide]} numberOfLines={1}>
                {w.city}
              </Text>
              <View style={styles.colMed}>
                <View style={[styles.pill, w.payrollStatus === 'ready' ? styles.pillGood : styles.pillWarn]}>
                  <Text
                    style={[
                      styles.pillText,
                      { color: w.payrollStatus === 'ready' ? palette.likeDeep : palette.flareTint },
                    ]}
                  >
                    {PAYROLL_LABEL[w.payrollStatus] ?? w.payrollStatus}
                  </Text>
                </View>
              </View>
              <Text style={[styles.td, styles.colNum]}>{w.shiftsWorked}</Text>
              <Text style={[styles.td, styles.colNum]}>{money(w.grossEarnedCents)}</Text>
            </View>
          ))}
        </Card>

        <Text style={styles.section}>Businesses</Text>
        <Card style={styles.tableCard}>
          <View style={[styles.tr, styles.thead]}>
            <Text style={[styles.th, styles.colName]}>Company</Text>
            <Text style={[styles.th, styles.colWide]}>Category</Text>
            <Text style={[styles.th, styles.colMed]}>Location</Text>
            <Text style={[styles.th, styles.colNum]}>Posted</Text>
            <Text style={[styles.th, styles.colNum]}>Spend</Text>
          </View>
          {data.businesses.map((b) => (
            <View key={b.id} style={styles.tr}>
              <Text style={[styles.td, styles.colName]} numberOfLines={1}>
                {b.companyName}
              </Text>
              <Text style={[styles.tdMuted, styles.colWide]} numberOfLines={1}>
                {b.category}
              </Text>
              <Text style={[styles.tdMuted, styles.colMed]} numberOfLines={1}>
                {b.city}
              </Text>
              <Text style={[styles.td, styles.colNum]}>{b.shiftsPosted}</Text>
              <Text style={[styles.td, styles.colNum]}>{money(b.grossSpendCents)}</Text>
            </View>
          ))}
        </Card>

        <Text style={styles.section}>Recent bookings</Text>
        <Card style={styles.tableCard}>
          <View style={[styles.tr, styles.thead]}>
            <Text style={[styles.th, styles.colName]}>Worker</Text>
            <Text style={[styles.th, styles.colWide]}>Shift</Text>
            <Text style={[styles.th, styles.colWide]}>Employer</Text>
            <Text style={[styles.th, styles.colMed]}>Date</Text>
            <Text style={[styles.th, styles.colMed]}>Status</Text>
            <Text style={[styles.th, styles.colNum]}>Gross</Text>
          </View>
          {data.recentBookings.map((b) => (
            <View key={b.id} style={styles.tr}>
              <Text style={[styles.td, styles.colName]} numberOfLines={1}>
                {b.workerName}
              </Text>
              <Text style={[styles.tdMuted, styles.colWide]} numberOfLines={1}>
                {b.shiftTitle}
              </Text>
              <Text style={[styles.tdMuted, styles.colWide]} numberOfLines={1}>
                {b.companyName}
              </Text>
              <Text style={[styles.tdMuted, styles.colMed]}>{formatDate(b.date)}</Text>
              <View style={styles.colMed}>
                <View
                  style={[
                    styles.pill,
                    b.status === 'completed' ? styles.pillGood : styles.pillWarn,
                  ]}
                >
                  <Text
                    style={[
                      styles.pillText,
                      { color: b.status === 'completed' ? palette.likeDeep : palette.flareTint },
                    ]}
                  >
                    {b.status.replace(/_/g, ' ')}
                  </Text>
                </View>
              </View>
              <Text style={[styles.td, styles.colNum]}>{money(b.grossCents)}</Text>
            </View>
          ))}
        </Card>

        <Text style={styles.footnote}>
          Every figure is gross wages before withholding. Flexi is the W-2 employer of record, so
          taxes, employer burden and markup are not represented here yet.
        </Text>
      </ScrollView>
    </Screen>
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

const styles = StyleSheet.create({
  page: { padding: 24, gap: 14, maxWidth: 1180, width: '100%', alignSelf: 'center' },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 32 },
  errorTitle: { fontSize: 18, fontWeight: '900', color: palette.text },
  errorBody: { fontSize: 14, color: palette.textMuted, textAlign: 'center', maxWidth: 420, lineHeight: 20 },

  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  title: { fontSize: 30, fontWeight: '900', color: palette.text, letterSpacing: -0.8 },
  subtitle: { fontSize: 13.5, color: palette.textMuted, marginTop: 2 },
  demoPill: {
    backgroundColor: palette.tintPrimary,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
  },
  demoText: { color: palette.primaryDeep, fontWeight: '800', fontSize: 12 },

  kpiRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  kpi: { minWidth: 132, flexGrow: 1, flexBasis: 132, gap: 4, paddingVertical: 14 },
  kpiLabel: { fontSize: 11.5, color: palette.textMuted, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },
  kpiValue: { fontSize: 20, fontWeight: '900', color: palette.text },

  section: {
    fontSize: 12,
    fontWeight: '900',
    color: palette.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginTop: 10,
    marginLeft: 2,
  },
  tableCard: { padding: 0, overflow: 'hidden' },
  tr: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: palette.border,
  },
  thead: { backgroundColor: palette.cardAlt },
  th: { fontSize: 11, fontWeight: '800', color: palette.textFaint, textTransform: 'uppercase', letterSpacing: 0.4 },
  td: { fontSize: 13.5, color: palette.text, fontWeight: '600' },
  tdMuted: { fontSize: 13, color: palette.textMuted },
  nameCell: { flexDirection: 'row', alignItems: 'center', gap: 10 },

  colName: { flex: 2.2 },
  colWide: { flex: 1.6 },
  colMed: { flex: 1.1 },
  colNum: { flex: 0.9, textAlign: 'right' },

  pill: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill },
  pillGood: { backgroundColor: palette.tintLike },
  pillWarn: { backgroundColor: 'rgba(255,160,60,0.16)' },
  pillText: { fontSize: 11, fontWeight: '800', textTransform: 'capitalize' },

  footnote: { fontSize: 12, color: palette.textFaint, lineHeight: 18, marginTop: 8 },
});
