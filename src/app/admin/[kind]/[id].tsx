/**
 * One record in the back office: the entity's fields, its headline numbers,
 * and everything that happened to it in order.
 *
 * One screen serves workers, employers and shifts. They differ in which facts
 * they carry, not in how an operator reads them, so `adminRecord` normalises
 * all three into the same shape rather than this branching on kind.
 */

import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { showAlert } from '@/components/AlertHost';
import { Avatar, Button, Card, Screen } from '@/components/ui';
import { palette, radius } from '@/constants/theme';
import { useSession } from '@/lib/session';
import type { PayrollStatus } from '@/lib/payroll';
import type { AdminEvent, AdminRecord, AdminRecordKind } from '@/lib/types';

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/** Icon and tint per event kind, so a trail is scannable without reading it. */
const EVENT_STYLE: Record<AdminEvent['kind'], { icon: keyof typeof Ionicons.glyphMap; color: string }> = {
  shift_posted: { icon: 'megaphone', color: palette.flux },
  interest: { icon: 'heart', color: palette.primary },
  offer_sent: { icon: 'paper-plane', color: palette.flare },
  offer_accepted: { icon: 'checkmark-circle', color: palette.likeDeep },
  offer_declined: { icon: 'close-circle', color: palette.pass },
  offer_filled: { icon: 'lock-closed', color: palette.textFaint },
  booked: { icon: 'calendar', color: palette.current },
  completed: { icon: 'cash', color: palette.likeDeep },
  message: { icon: 'chatbubble', color: palette.textMuted },
  shift_closed: { icon: 'archive', color: palette.textFaint },
};

const KINDS: AdminRecordKind[] = ['worker', 'business', 'shift'];

export default function AdminRecordScreen() {
  const { kind, id } = useLocalSearchParams<{ kind: string; id: string }>();
  const router = useRouter();
  const { backend, refresh } = useSession();
  const [record, setRecord] = useState<AdminRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [openingAccount, setOpeningAccount] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (!KINDS.includes(kind as AdminRecordKind)) throw new Error(`Unknown record type "${kind}".`);
      const found = await backend.adminRecord(kind as AdminRecordKind, id);
      if (!found) throw new Error('That record no longer exists.');
      setRecord(found);
    } catch (e: any) {
      setError(e?.message ?? 'Could not load that record.');
    } finally {
      setLoading(false);
    }
  }, [backend, kind, id]);

  useEffect(() => {
    load();
  }, [load]);

  /**
   * Support access is never one click. The reason is typed first and stored on
   * the audit row, because "someone opened this account" is only useful to
   * whoever reads the log later if it also says why.
   */
  const setPayroll = async (status: PayrollStatus) => {
    try {
      await backend.adminSetPayrollStatus(id, status);
      showAlert('Saved', status === 'ready' ? 'They can now accept shifts.' : 'They can no longer accept shifts.');
      load();
    } catch (e: any) {
      showAlert('Could not save', e?.message ?? 'Something went wrong.');
    }
  };

  const openAccount = async () => {
    setBusy(true);
    try {
      await backend.adminActAs(id, reason);
      await refresh();
      router.replace('/(tabs)');
    } catch (e: any) {
      showAlert('Could not open that account', e?.message ?? 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.page} showsVerticalScrollIndicator={false}>
        <Pressable onPress={() => router.push('/admin')} style={styles.back}>
          <Ionicons name="chevron-back" size={16} color={palette.primary} />
          <Text style={styles.backText}>Back office</Text>
        </Pressable>

        {loading ? (
          <View style={styles.centre}>
            <ActivityIndicator size="large" color={palette.primary} />
          </View>
        ) : error || !record ? (
          <View style={styles.centre}>
            <Ionicons name="alert-circle" size={30} color={palette.textFaint} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : (
          <>
            <View style={styles.head}>
              {record.kind === 'worker' && <Avatar name={record.title} size={64} url={record.avatarUrl} />}
              <View style={{ flex: 1 }}>
                <Text style={styles.title}>{record.title}</Text>
                <Text style={styles.subtitle}>{record.subtitle}</Text>
              </View>
              <View style={styles.kindPill}>
                <Text style={styles.kindText}>{record.kind}</Text>
              </View>
            </View>

            {record.kind !== 'shift' && (
              <Card style={styles.support}>
                {!openingAccount ? (
                  <Pressable onPress={() => setOpeningAccount(true)} style={styles.supportRow}>
                    <Ionicons name="eye" size={17} color={palette.flareTint} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.supportTitle}>Open their account</Text>
                      <Text style={styles.supportSub}>
                        See exactly what they see, to help them from the inside
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color={palette.textFaint} />
                  </Pressable>
                ) : (
                  <>
                    <Text style={styles.supportTitle}>Why are you opening this account?</Text>
                    <Text style={styles.supportSub}>
                      Recorded against your name in the access log, along with when you opened it
                      and when you left. Anything you change here is a change to a real person&apos;s
                      records.
                    </Text>
                    <TextInput
                      value={reason}
                      onChangeText={setReason}
                      placeholder="Reported their timesheet is missing Tuesday's shift"
                      placeholderTextColor={palette.textFaint}
                      style={styles.reason}
                    />
                    <View style={styles.supportActions}>
                      <Button
                        title="Cancel"
                        variant="secondary"
                        onPress={() => {
                          setOpeningAccount(false);
                          setReason('');
                        }}
                        style={{ width: 120 }}
                      />
                      <Button
                        title="Open account"
                        onPress={openAccount}
                        loading={busy}
                        disabled={!reason.trim()}
                        style={{ flex: 1 }}
                      />
                    </View>
                  </>
                )}
              </Card>
            )}

            {record.kind === 'worker' && (
              <Card style={styles.support}>
                <View style={styles.supportRow}>
                  <Ionicons name="shield-checkmark" size={17} color={palette.likeDeep} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.supportTitle}>Payroll onboarding</Text>
                    <Text style={styles.supportSub}>
                      Until the payroll provider is connected (BIG-41), confirm here once their W-4,
                      I-9 and direct deposit are done. Nobody can be booked before this.
                    </Text>
                  </View>
                </View>
                <View style={styles.supportActions}>
                  <Button
                    title="Not ready"
                    variant="secondary"
                    onPress={() => setPayroll('not_started')}
                    style={{ flex: 1 }}
                  />
                  <Button title="Mark ready" onPress={() => setPayroll('ready')} style={{ flex: 1 }} />
                </View>
              </Card>
            )}

            <View style={styles.statRow}>
              {record.stats.map((s) => (
                <Card key={s.label} style={styles.stat}>
                  <Text style={styles.statLabel}>{s.label}</Text>
                  <Text style={styles.statValue}>{s.value}</Text>
                </Card>
              ))}
            </View>

            <View style={styles.columns}>
              <View style={styles.colLeft}>
                <Text style={styles.section}>Details</Text>
                <Card style={styles.factCard}>
                  {record.facts.map((f) => (
                    <View key={f.label} style={styles.factRow}>
                      <Text style={styles.factLabel}>{f.label}</Text>
                      <Text style={styles.factValue}>{f.value}</Text>
                    </View>
                  ))}
                </Card>
                {record.notes ? (
                  <>
                    <Text style={styles.section}>Notes</Text>
                    <Card>
                      <Text style={styles.notes}>{record.notes}</Text>
                    </Card>
                  </>
                ) : null}
              </View>

              <View style={styles.colRight}>
                <Text style={styles.section}>Activity · {record.timeline.length} events</Text>
                <Card style={styles.timelineCard}>
                  {record.timeline.length === 0 ? (
                    <Text style={styles.empty}>Nothing has happened yet.</Text>
                  ) : (
                    record.timeline.map((e, i) => {
                      const style = EVENT_STYLE[e.kind];
                      return (
                        <View key={`${e.at}-${i}`} style={styles.event}>
                          <View style={styles.rail}>
                            <View style={[styles.dot, { backgroundColor: style.color }]}>
                              <Ionicons name={style.icon} size={11} color={palette.bg} />
                            </View>
                            {i < record.timeline.length - 1 && <View style={styles.line} />}
                          </View>
                          <View style={styles.eventBody}>
                            <View style={styles.eventTop}>
                              <Text style={styles.eventSummary}>{e.summary}</Text>
                              {e.amountCents ? (
                                <Text
                                  style={[
                                    styles.eventAmount,
                                    e.kind !== 'completed' && styles.eventAmountScheduled,
                                  ]}
                                >
                                  {e.kind === 'completed' ? '' : 'scheduled '}
                                  {money(e.amountCents)}
                                </Text>
                              ) : null}
                            </View>
                            {e.detail ? (
                              <Text style={styles.eventDetail} numberOfLines={2}>
                                {e.detail}
                              </Text>
                            ) : null}
                            <Text style={styles.eventTime}>{new Date(e.at).toLocaleString()}</Text>
                          </View>
                        </View>
                      );
                    })
                  )}
                </Card>
              </View>
            </View>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { padding: 24, gap: 14, maxWidth: 1320, width: '100%', alignSelf: 'center' },
  centre: { paddingVertical: 60, alignItems: 'center', gap: 10 },
  errorText: { fontSize: 14, color: palette.textMuted },

  back: { flexDirection: 'row', alignItems: 'center', gap: 3, alignSelf: 'flex-start' },
  backText: { color: palette.primary, fontWeight: '800', fontSize: 13.5 },

  head: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  title: { fontSize: 28, fontWeight: '900', color: palette.text, letterSpacing: -0.7 },
  subtitle: { fontSize: 14, color: palette.textMuted, marginTop: 2 },
  kindPill: { backgroundColor: palette.chipBg, paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill },
  kindText: { fontSize: 11, fontWeight: '800', color: palette.textMuted, textTransform: 'uppercase' },

  statRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  stat: { minWidth: 130, flexGrow: 1, flexBasis: 130, gap: 3, paddingVertical: 13 },
  statLabel: { fontSize: 11, color: palette.textMuted, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },
  statValue: { fontSize: 19, fontWeight: '900', color: palette.text },

  columns: { flexDirection: 'row', gap: 14, flexWrap: 'wrap' },
  colLeft: { flexGrow: 1, flexBasis: 320, gap: 8 },
  colRight: { flexGrow: 2, flexBasis: 460, gap: 8 },

  section: {
    fontSize: 11.5,
    fontWeight: '900',
    color: palette.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginTop: 6,
    marginLeft: 2,
  },
  factCard: { padding: 0, overflow: 'hidden' },
  factRow: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: palette.border,
  },
  factLabel: { flex: 1, fontSize: 12.5, color: palette.textMuted, fontWeight: '700' },
  factValue: { flex: 1.6, fontSize: 13, color: palette.text, fontWeight: '600' },
  notes: { fontSize: 13.5, color: palette.textSecondary, lineHeight: 20 },

  timelineCard: { gap: 0 },
  empty: { fontSize: 13, color: palette.textFaint, padding: 6 },
  event: { flexDirection: 'row', gap: 12 },
  rail: { alignItems: 'center', width: 22 },
  dot: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  line: { flex: 1, width: 2, backgroundColor: palette.border, marginVertical: 2 },
  eventBody: { flex: 1, paddingBottom: 16, gap: 2 },
  eventTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  eventSummary: { flex: 1, fontSize: 13.5, color: palette.text, fontWeight: '700' },
  support: { gap: 10, borderColor: 'rgba(255,160,60,0.30)' },
  supportRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  supportTitle: { fontSize: 14.5, fontWeight: '800', color: palette.text },
  supportSub: { fontSize: 12.5, color: palette.textMuted, lineHeight: 18, marginTop: 2 },
  reason: {
    backgroundColor: palette.bg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: palette.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: palette.text,
  },
  supportActions: { flexDirection: 'row', gap: 10 },
  eventAmount: { fontSize: 13.5, fontWeight: '900', color: palette.likeDeep },
  /**
   * Only `completed` is money that moved. Everything else carries the shift's
   * gross as a *commitment* — the value pre-funded into escrow at booking —
   * so it must not wear the same green as a payout, or a booking made an hour
   * ago reads as earnings.
   */
  eventAmountScheduled: { fontWeight: '700', color: palette.textMuted },
  eventDetail: { fontSize: 12.5, color: palette.textMuted },
  eventTime: { fontSize: 11.5, color: palette.textFaint },
});
