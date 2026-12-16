/**
 * The employer's half of "paid today": shifts that have been worked and are
 * waiting on approval.
 *
 * Approving is the moment money is released, so it is the one action here.
 * Nothing is actually moved — escrow and payroll are not built (BIG-49,
 * BIG-41) — but the sequence and the auto-approve deadline are real, and the
 * worker's Earnings tab reflects an approval immediately.
 */

import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { showAlert } from '@/components/AlertHost';
import { Avatar, Button, Card, EmptyState, Screen } from '@/components/ui';
import { refreshControl, useRefresh } from '@/components/Refresh';
import { palette, radius } from '@/constants/theme';
import { shiftHours } from '@/lib/earnings';
import { useSession } from '@/lib/session';
import type { Booking } from '@/lib/types';
import { formatDate, formatRate, formatTimeRange } from '@/lib/util';

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

export default function Timesheets() {
  const { backend } = useSession();
  const [rows, setRows] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRows(await backend.listTimesheets());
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

  const total = useMemo(
    () =>
      rows.reduce(
        (sum, b) => sum + (b.shift ? Math.round(shiftHours(b.shift) * b.shift.payRateCents) : 0),
        0,
      ),
    [rows],
  );

  const approve = async (b: Booking) => {
    setBusyId(b.id);
    try {
      await backend.approveTimesheet(b.id);
      showAlert(
        'Timesheet approved',
        `${b.shift?.title ?? 'The shift'} is approved. The worker is paid today.`,
      );
    } catch (e: any) {
      showAlert('Could not approve', e?.message ?? 'Something went wrong.');
    } finally {
      setBusyId(null);
      await load();
    }
  };

  return (
    <Screen edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.title}>Timesheets</Text>
        <Text style={styles.subtitle}>Approve worked shifts so your crew gets paid</Text>
      </View>

      {loading ? (
        <View style={styles.loading}>
          <ActivityIndicator size="large" color={palette.primary} />
        </View>
      ) : rows.length === 0 ? (
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <EmptyState
            icon="checkmark-done-outline"
            title="Nothing to approve"
            subtitle="When a shift you booked finishes, its timesheet lands here for approval."
          />
        </View>
      ) : (
        <ScrollView
          refreshControl={refreshControl(refresh)}
          contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
          <View style={styles.banner}>
            <Ionicons name="time" size={16} color={palette.flare} />
            <Text style={styles.bannerText}>
              {rows.length} awaiting approval · {money(total)}. Anything you don&apos;t action
              auto-approves at 8pm, so nobody waits on you to get paid.
            </Text>
          </View>

          {rows.map((b) => {
            const s = b.shift;
            const hours = s ? shiftHours(s) : 0;
            const gross = s ? Math.round(hours * s.payRateCents) : 0;
            return (
              <Card key={b.id} style={styles.row}>
                <View style={styles.rowTop}>
                  <Avatar name={b.worker?.fullName ?? 'Worker'} size={40} url={b.worker?.avatarUrl} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name} numberOfLines={1}>
                      {b.worker?.fullName ?? 'Worker'}
                    </Text>
                    <Text style={styles.shiftTitle} numberOfLines={1}>
                      {s?.title ?? 'Shift'}
                    </Text>
                  </View>
                  <Text style={styles.amount}>{money(gross)}</Text>
                </View>

                {s && (
                  <View style={styles.metaRow}>
                    <Ionicons name="calendar" size={13} color={palette.textFaint} />
                    <Text style={styles.meta}>{formatDate(s.date)}</Text>
                    <Ionicons name="time" size={13} color={palette.textFaint} style={{ marginLeft: 6 }} />
                    <Text style={styles.meta}>{formatTimeRange(s.startTime, s.endTime)}</Text>
                  </View>
                )}
                {s && (
                  <Text style={styles.calc}>
                    {hours} hrs at {formatRate(s.payRateCents)}/hr
                  </Text>
                )}

                <Button
                  title="Approve and pay"
                  icon="checkmark-circle"
                  onPress={() => approve(b)}
                  loading={busyId === b.id}
                  style={{ marginTop: 10 }}
                />
              </Card>
            );
          })}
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

  banner: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: 'rgba(255,160,60,0.14)',
    borderRadius: radius.md,
    padding: 14,
  },
  bannerText: { flex: 1, fontSize: 13, color: palette.flareTint, lineHeight: 18, fontWeight: '600' },

  row: { gap: 3 },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { fontSize: 16, fontWeight: '800', color: palette.text },
  shiftTitle: { fontSize: 13.5, color: palette.textMuted, fontWeight: '600' },
  amount: { fontSize: 18, fontWeight: '900', color: palette.text },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 8 },
  meta: { fontSize: 12.5, color: palette.textFaint, fontWeight: '600' },
  calc: { fontSize: 12.5, color: palette.textFaint, marginTop: 2 },
});
