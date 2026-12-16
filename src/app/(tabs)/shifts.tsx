import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button, Card, EmptyState, Screen } from '@/components/ui';
import { refreshControl, useRefresh } from '@/components/Refresh';
import { palette, radius } from '@/constants/theme';
import { useSession } from '@/lib/session';
import type { Booking, Shift, ShiftStatus } from '@/lib/types';
import { formatDate, formatRate, formatTimeRange, hasShiftEnded, shiftStartsAt } from '@/lib/util';

function EmployerShifts() {
  const router = useRouter();
  const { backend } = useSession();
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      setShifts(await backend.myShifts());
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

  const close = async (id: string) => {
    await backend.closeShift(id);
    load();
  };

  return (
    <Screen edges={['top']}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>My Shifts</Text>
          <Text style={styles.subtitle}>Manage your open postings</Text>
        </View>
        <Pressable style={styles.addBtn} onPress={() => router.push('/shift/new')}>
          <Ionicons name="add" size={24} color={palette.onPrimary} />
        </Pressable>
      </View>

      {loading ? (
        <View style={styles.loading}>
          <ActivityIndicator size="large" color={palette.primary} />
        </View>
      ) : shifts.length === 0 ? (
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <EmptyState
            icon="briefcase-outline"
            title="No shifts yet"
            subtitle="Post your first open shift and start hearing from local workers."
          />
          <Button title="Post a shift" icon="add-circle" onPress={() => router.push('/shift/new')} style={styles.cta} />
        </View>
      ) : (
        <ScrollView
          refreshControl={refreshControl(refresh)}
          contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>
          {shifts.map((s) => (
            <Card key={s.id} style={styles.shiftCard}>
              <View style={styles.shiftTop}>
                <Text style={styles.shiftTitle} numberOfLines={1}>
                  {s.title}
                </Text>
                <View style={[styles.status, STATUS_CHIP[s.status]]}>
                  <Text style={[styles.statusText, STATUS_TEXT[s.status]]}>{s.status}</Text>
                </View>
              </View>
              <Text style={styles.pay}>
                {formatRate(s.payRateCents)}/{s.payType} · {s.role}
              </Text>
              {s.fillMode === 'race' && (
                <View style={styles.raceBadge}>
                  <Ionicons name="flash" size={12} color={palette.primaryDeep} />
                  <Text style={styles.raceText}>Fastest fill</Text>
                </View>
              )}
              <View style={styles.metaRow}>
                <Ionicons name="calendar" size={14} color={palette.textMuted} />
                <Text style={styles.meta}>{formatDate(s.date)}</Text>
                <Ionicons name="time" size={14} color={palette.textMuted} style={{ marginLeft: 10 }} />
                <Text style={styles.meta}>{formatTimeRange(s.startTime, s.endTime)}</Text>
              </View>
              {/* Hidden once the shift is over: the queue behind it is empty
                  by then, so the link would lead nowhere. The card itself
                  stays — an employer keeps seeing their own history. */}
              {s.status === 'open' && s.fillMode === 'race' && !hasShiftEnded(s) && (
                <Pressable
                  onPress={() =>
                    router.push({ pathname: '/shift/[id]/interested', params: { id: s.id } })
                  }
                  style={styles.interestedBtn}
                >
                  <Ionicons name="people" size={15} color={palette.primary} />
                  <Text style={styles.interestedText}>Interested workers</Text>
                  <Ionicons name="chevron-forward" size={15} color={palette.primary} />
                </Pressable>
              )}
              {s.status === 'open' && (
                <Pressable onPress={() => close(s.id)} style={styles.closeBtn}>
                  <Ionicons name="lock-closed-outline" size={15} color={palette.textMuted} />
                  <Text style={styles.closeText}>Close shift</Text>
                </Pressable>
              )}
            </Card>
          ))}
        </ScrollView>
      )}
    </Screen>
  );
}


/**
 * The worker's side of My Shifts: work they have been booked on and have not
 * done yet.
 *
 * Deliberately upcoming-only. Finished shifts belong to Earnings, where the
 * question is what you were paid; here the question is where you have to be.
 */
function WorkerShifts() {
  const router = useRouter();
  const { backend } = useSession();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const rows = await backend.listMyBookings();
      setBookings(
        rows
          .filter((b) => b.shift && !hasShiftEnded(b.shift))
          .sort((a, b) => shiftStartsAt(a.shift!).getTime() - shiftStartsAt(b.shift!).getTime()),
      );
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

  return (
    <Screen edges={['top']}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>My Shifts</Text>
          <Text style={styles.subtitle}>Work you&apos;re booked on</Text>
        </View>
      </View>

      {loading ? (
        <View style={styles.loading}>
          <ActivityIndicator size="large" color={palette.primary} />
        </View>
      ) : bookings.length === 0 ? (
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <EmptyState
            icon="calendar-outline"
            title="Nothing booked yet"
            subtitle="Accept an offer and the shift shows up here with the time and address."
          />
          <Button
            title="Find shifts"
            icon="flame"
            onPress={() => router.push('/')}
            style={styles.cta}
          />
        </View>
      ) : (
        <ScrollView
          refreshControl={refreshControl(refresh)}
          contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>
          {bookings.map((b) => {
            const s = b.shift!;
            return (
              <Card key={b.id} style={styles.shiftCard}>
                <View style={styles.shiftTop}>
                  <Text style={styles.shiftTitle} numberOfLines={1}>
                    {s.title}
                  </Text>
                  <View style={styles.bookedPill}>
                    <Ionicons name="checkmark-circle" size={12} color={palette.likeDeep} />
                    <Text style={styles.bookedPillText}>Booked</Text>
                  </View>
                </View>
                <Text style={styles.pay}>
                  {formatRate(s.payRateCents)}/{s.payType} · {s.business?.companyName ?? s.role}
                </Text>
                <View style={styles.metaRow}>
                  <Ionicons name="calendar" size={14} color={palette.textMuted} />
                  <Text style={styles.meta}>{formatDate(s.date)}</Text>
                  <Ionicons name="time" size={14} color={palette.textMuted} style={{ marginLeft: 8 }} />
                  <Text style={styles.meta}>{formatTimeRange(s.startTime, s.endTime)}</Text>
                </View>
                {s.location ? (
                  <View style={styles.metaRow}>
                    <Ionicons name="location" size={14} color={palette.textMuted} />
                    <Text style={styles.meta} numberOfLines={1}>
                      {s.location}
                    </Text>
                  </View>
                ) : null}
              </Card>
            );
          })}
        </ScrollView>
      )}
    </Screen>
  );
}

/**
 * One tab, two meanings: an employer manages postings, a worker sees the work
 * they are committed to. Split into two components so neither carries the
 * other's hooks.
 */
export default function MyShifts() {
  const { account } = useSession();
  return account?.role === 'business' ? <EmployerShifts /> : <WorkerShifts />;
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 10,
  },
  title: { fontSize: 28, fontWeight: '900', color: palette.text, letterSpacing: -0.6 },
  subtitle: { fontSize: 14, color: palette.textMuted, marginTop: 2 },
  addBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: palette.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  cta: { marginHorizontal: 40, marginTop: 8 },
  list: { padding: 16, gap: 12 },
  shiftCard: { gap: 6 },
  shiftTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  shiftTitle: { fontSize: 17, fontWeight: '800', color: palette.text, flex: 1 },
  status: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill },
  statusOpen: { backgroundColor: palette.tintLike },
  statusFilled: { backgroundColor: palette.tintPrimary },
  statusClosed: { backgroundColor: palette.chipBg },
  statusText: { fontSize: 11, fontWeight: '800', textTransform: 'uppercase' },
  statusTextOpen: { color: palette.likeDeep },
  statusTextFilled: { color: palette.primaryDeep },
  statusTextClosed: { color: palette.textMuted },
  pay: { fontSize: 14.5, fontWeight: '700', color: palette.primaryDeep },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 },
  meta: { fontSize: 13, color: palette.textMuted, fontWeight: '600' },
  raceBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    backgroundColor: palette.tintPrimary,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  raceText: { fontSize: 11.5, fontWeight: '800', color: palette.primaryDeep },
  interestedBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 },
  interestedText: { fontSize: 13.5, color: palette.primary, fontWeight: '800', flex: 1 },
  bookedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: palette.tintLike,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  bookedPillText: { fontSize: 11.5, fontWeight: '800', color: palette.likeDeep },
  closeBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 },
  closeText: { fontSize: 13.5, color: palette.textMuted, fontWeight: '700' },
});

/**
 * One chip per shift state. `filled` reads as an achievement — the brand tint,
 * same family as the Fastest fill badge — while `closed` stays neutral grey,
 * so a staffed shift never looks like one that was called off.
 */
const STATUS_CHIP: Record<ShiftStatus, object> = {
  open: styles.statusOpen,
  filled: styles.statusFilled,
  closed: styles.statusClosed,
};

const STATUS_TEXT: Record<ShiftStatus, object> = {
  open: styles.statusTextOpen,
  filled: styles.statusTextFilled,
  closed: styles.statusTextClosed,
};
