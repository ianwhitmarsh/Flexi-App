/**
 * Back office: the whole marketplace, one section at a time.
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
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { Avatar, Card, Screen } from '@/components/ui';
import { palette, radius } from '@/constants/theme';
import { useSession } from '@/lib/session';
import {
  EMPLOYER_BURDEN_RATE,
  RATES,
  totals as payoutTotals,
  type Payout,
  type PayoutStatus,
} from '@/lib/payouts';
import type { AdminSnapshot, Impersonation, TrainingModule } from '@/lib/types';
import { formatDate, formatRate, formatTimeRange } from '@/lib/util';

const money = (cents: number) =>
  `$${(cents / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const SECTIONS = ['Overview', 'Workers', 'Employers', 'Shifts', 'Offers', 'Bookings', 'Messages', 'Training', 'Payouts', 'Access log'] as const;
type Section = (typeof SECTIONS)[number];

const GOOD = new Set(['ready', 'completed', 'accepted', 'filled']);
const WARN = new Set(['confirmed', 'sent', 'in_progress', 'open']);

/** Colour a status by what it means, not by its exact spelling. */
function Pill({ value }: { value: string }) {
  const good = GOOD.has(value);
  const warn = WARN.has(value);
  return (
    <View style={[styles.pill, good ? styles.pillGood : warn ? styles.pillWarn : styles.pillMuted]}>
      <Text
        style={[
          styles.pillText,
          { color: good ? palette.likeDeep : warn ? palette.flareTint : palette.textMuted },
        ]}
      >
        {value.replace(/_/g, ' ')}
      </Text>
    </View>
  );
}

export default function AdminDashboard() {
  const { backend } = useSession();
  const router = useRouter();
  const [data, setData] = useState<AdminSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [section, setSection] = useState<Section>('Overview');
  const [modules, setModules] = useState<TrainingModule[]>([]);
  const [access, setAccess] = useState<Impersonation[]>([]);
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [snapshot, catalog, log, money] = await Promise.all([
        backend.adminSnapshot(),
        backend.listTrainingCatalog(),
        backend.adminAccessLog(),
        backend.adminPayouts(),
      ]);
      setData(snapshot);
      setModules(catalog);
      setAccess(log);
      setPayouts(money);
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

  // One filter box drives every table; each section says which fields it
  // searches by building its own haystack.
  const match = useCallback(
    (...fields: (string | undefined)[]) =>
      !query.trim() ||
      fields.filter(Boolean).join(' ').toLowerCase().includes(query.trim().toLowerCase()),
    [query],
  );

  const rows = useMemo(() => {
    if (!data) return null;
    return {
      workers: data.workers.filter((w) => match(w.fullName, w.email, w.city, w.headline, w.skills.join(' '))),
      businesses: data.businesses.filter((b) => match(b.companyName, b.email, b.city, b.category, b.contactName)),
      shifts: data.shifts.filter((s) => match(s.title, s.companyName, s.role, s.location, s.status)),
      offers: data.offers.filter((o) => match(o.shiftTitle, o.companyName, o.workerName, o.status)),
      bookings: data.bookings.filter((b) => match(b.workerName, b.companyName, b.shiftTitle, b.status)),
      threads: data.threads.filter((t) => match(t.workerName, t.companyName, t.shiftTitle)),
      modules: modules.filter((m) => match(m.name, m.issuerName, m.summary, m.unlocksRoles.join(' '))),
      access: access.filter((a) => match(a.userLabel, a.reason, a.role)),
      payouts: payouts.filter((p) => match(p.workerName, p.companyName, p.shiftTitle, p.status)),
    };
  }, [data, match, modules, access, payouts]);

  if (loading) {
    return (
      <Screen>
        <View style={styles.centre}>
          <ActivityIndicator size="large" color={palette.primary} />
        </View>
      </Screen>
    );
  }

  if (error || !data || !rows) {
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
  const money$ = payoutTotals(rows.payouts);
  const counts: Record<Section, number> = {
    Overview: 0,
    Workers: rows.workers.length,
    Employers: rows.businesses.length,
    Shifts: rows.shifts.length,
    Offers: rows.offers.length,
    Bookings: rows.bookings.length,
    Messages: rows.threads.length,
    Training: rows.modules.length,
    Payouts: rows.payouts.length,
    'Access log': rows.access.length,
  };

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.page} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <View>
            <Text style={styles.title}>Flexi Back Office</Text>
            <Text style={styles.subtitle}>
              Everything in the marketplace · generated{' '}
              {new Date(data.generatedAt).toLocaleTimeString()}
            </Text>
          </View>
          <View style={styles.demoPill}>
            <Text style={styles.demoText}>Demo data</Text>
          </View>
        </View>

        <Text style={styles.hint}>
          Every row opens a record. Offers, bookings and conversations open the shift they concern, where the whole exchange is on one trail.
        </Text>

        <View style={styles.nav}>
          {SECTIONS.map((s) => (
            <Pressable
              key={s}
              onPress={() => setSection(s)}
              accessibilityRole="tab"
              accessibilityState={{ selected: section === s }}
              style={({ pressed }) => [
                styles.navItem,
                section === s && styles.navItemOn,
                pressed && { opacity: 0.8 },
              ]}
            >
              <Text style={[styles.navText, section === s && styles.navTextOn]}>{s}</Text>
              {s !== 'Overview' && (
                <Text style={[styles.navCount, section === s && styles.navCountOn]}>{counts[s]}</Text>
              )}
            </Pressable>
          ))}
        </View>

        {section !== 'Overview' && (
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={`Filter ${section.toLowerCase()}…`}
            placeholderTextColor={palette.textFaint}
            style={styles.search}
          />
        )}

        {section === 'Overview' && (
          <>
            <Group title="Money" note="Estimated. Real withholding is computed by the payroll provider.">
              <Kpi label="Employers charged" value={money(money$.employerChargeCents)} />
              <Kpi label="Wages" value={money(money$.grossCents)} sub="before withholding" />
              <Kpi
                label="Employer burden"
                value={money(money$.employerBurdenCents)}
                sub={`${(EMPLOYER_BURDEN_RATE * 100).toFixed(1)}% of wages`}
                tone="warn"
              />
              <Kpi
                label="Flexi margin"
                value={money(money$.marginCents)}
                sub={`${(money$.marginRate * 100).toFixed(1)}% of charge`}
                tone={money$.marginCents >= 0 ? 'good' : 'bad'}
              />
            </Group>

            <Group title="Marketplace">
              <Kpi label="Workers" value={`${t.payrollReady}/${t.workers}`} sub="payroll ready" />
              <Kpi label="Employers" value={String(t.businesses)} />
              <Kpi
                label="Shifts"
                value={String(t.shiftsPosted)}
                sub={`${t.shiftsOpen} open · ${t.shiftsFilled} filled · ${t.shiftsClosed} closed`}
              />
              <Kpi label="Bookings" value={String(t.bookings)} sub={`${money$.count} payouts`} />
            </Group>

            <Group title="Activity">
              <Kpi label="Interest" value={String(t.interestSignals)} sub="right-swipes" />
              <Kpi label="Offers" value={`${t.offersAccepted}/${t.offersSent}`} sub="accepted / sent" />
              <Kpi label="Conversations" value={String(t.threads)} sub={`${t.messages} messages`} />
              <Kpi label="Modules" value={String(modules.length)} sub="published" />
            </Group>

            <Group title="Needs attention">
              <Kpi
                label="Awaiting approval"
                value={money(t.pendingApprovalCents)}
                sub="worked, unapproved"
                tone="warn"
              />
              <Kpi
                label="Blocked payouts"
                value={String(money$.blockedCount)}
                sub="worker not payroll ready"
                tone={money$.blockedCount > 0 ? 'bad' : undefined}
              />
              <Kpi
                label="Support sessions open"
                value={String(access.filter((a) => !a.endedAt).length)}
                sub="never closed"
                tone={access.some((a) => !a.endedAt) ? 'warn' : undefined}
              />
              <Kpi label="In escrow" value={money(money$.heldCents)} sub="shift not worked yet" />
            </Group>
          </>
        )}

        {section === 'Workers' && (
          <Table cols={[['Worker', 2.2], ['Contact', 1.8], ['Skills', 1.8], ['Payroll', 1], ['Interest', 0.7], ['Offers', 0.7], ['Shifts', 0.7], ['Hours', 0.7], ['Earned', 1]]}>
            {rows.workers.map((w) => (
              <Row key={w.id} onPress={() => router.push(`/admin/worker/${w.id}`)}>
                <Cell flex={2.2}>
                  <View style={styles.nameCell}>
                    <Avatar name={w.fullName} size={30} url={w.avatarUrl} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.td} numberOfLines={1}>{w.fullName}</Text>
                      <Text style={styles.tdMuted} numberOfLines={1}>{w.headline}</Text>
                    </View>
                  </View>
                </Cell>
                <Cell flex={1.8}>
                  <Text style={styles.tdMuted} numberOfLines={1}>{w.email}</Text>
                  <Text style={styles.tdMuted} numberOfLines={1}>
                    {w.city} · {w.yearsExperience} yrs
                    {w.desiredRateCents ? ` · wants ${formatRate(w.desiredRateCents)}/hr` : ''}
                  </Text>
                </Cell>
                <Cell flex={1.8}>
                  <Text style={styles.tdMuted} numberOfLines={2}>{w.skills.join(', ') || '—'}</Text>
                </Cell>
                <Cell flex={1}><Pill value={w.payrollStatus} /></Cell>
                <Cell flex={0.7} num>{String(w.interestCount)}</Cell>
                <Cell flex={0.7} num>{String(w.offersReceived)}</Cell>
                <Cell flex={0.7} num>{String(w.shiftsWorked)}</Cell>
                <Cell flex={0.7} num>{String(w.hoursWorked)}</Cell>
                <Cell flex={1} num>{money(w.grossEarnedCents)}</Cell>
              </Row>
            ))}
          </Table>
        )}

        {section === 'Employers' && (
          <Table cols={[['Employer', 1.8], ['Contact', 1.6], ['About', 2.4], ['Posted', 0.7], ['Open', 0.7], ['Filled', 0.7], ['Interest', 0.8], ['Offers', 0.7], ['Spend', 1.1]]}>
            {rows.businesses.map((b) => (
              <Row key={b.id} onPress={() => router.push(`/admin/business/${b.id}`)}>
                <Cell flex={1.8}>
                  <Text style={styles.td} numberOfLines={1}>{b.companyName}</Text>
                  <Text style={styles.tdMuted} numberOfLines={1}>{b.category} · {b.city}</Text>
                </Cell>
                <Cell flex={1.6}>
                  <Text style={styles.tdMuted} numberOfLines={1}>{b.contactName || '—'}</Text>
                  <Text style={styles.tdMuted} numberOfLines={1}>{b.email}</Text>
                </Cell>
                <Cell flex={2.4}>
                  <Text style={styles.tdMuted} numberOfLines={2}>{b.about || '—'}</Text>
                  {b.hasVoiceProfile && <Text style={styles.tag}>voice profile set</Text>}
                </Cell>
                <Cell flex={0.7} num>{String(b.shiftsPosted)}</Cell>
                <Cell flex={0.7} num>{String(b.shiftsOpen)}</Cell>
                <Cell flex={0.7} num>{String(b.shiftsFilled)}</Cell>
                <Cell flex={0.8} num>{String(b.interestReceived)}</Cell>
                <Cell flex={0.7} num>{String(b.offersSent)}</Cell>
                <Cell flex={1.1} num>{money(b.grossSpendCents)}</Cell>
              </Row>
            ))}
          </Table>
        )}

        {section === 'Shifts' && (
          <Table cols={[['Shift', 2], ['Employer', 1.4], ['When', 1.6], ['Pay', 0.9], ['Mode', 0.8], ['Status', 0.9], ['Interest', 0.7], ['Offers', 0.7], ['Booked', 1.2]]}>
            {rows.shifts.map((s) => (
              <Row key={s.id} onPress={() => router.push(`/admin/shift/${s.id}`)}>
                <Cell flex={2}>
                  <Text style={styles.td} numberOfLines={1}>{s.title}</Text>
                  <Text style={styles.tdMuted} numberOfLines={1}>{s.role} · {s.location}</Text>
                </Cell>
                <Cell flex={1.4}><Text style={styles.tdMuted} numberOfLines={1}>{s.companyName}</Text></Cell>
                <Cell flex={1.6}>
                  <Text style={styles.tdMuted} numberOfLines={1}>{formatDate(s.date)}</Text>
                  <Text style={styles.tdMuted} numberOfLines={1}>{formatTimeRange(s.startTime, s.endTime)}</Text>
                </Cell>
                <Cell flex={0.9} num>{`${formatRate(s.payRateCents)}/${s.payType}`}</Cell>
                <Cell flex={0.8}><Pill value={s.fillMode} /></Cell>
                <Cell flex={0.9}><Pill value={s.status} /></Cell>
                <Cell flex={0.7} num>{String(s.interested)}</Cell>
                <Cell flex={0.7} num>{String(s.offers)}</Cell>
                <Cell flex={1.2}><Text style={styles.tdMuted} numberOfLines={1}>{s.bookedWorker ?? '—'}</Text></Cell>
              </Row>
            ))}
          </Table>
        )}

        {section === 'Offers' && (
          <Table cols={[['Worker', 1.4], ['Shift', 1.6], ['Employer', 1.4], ['Status', 0.9], ['Sent', 1.1], ['Responded', 1.1], ['Batch', 1]]}>
            {rows.offers.map((o) => (
              <Row key={o.id} onPress={() => router.push(`/admin/shift/${o.shiftId}`)}>
                <Cell flex={1.4}><Text style={styles.td} numberOfLines={1}>{o.workerName}</Text></Cell>
                <Cell flex={1.6}><Text style={styles.tdMuted} numberOfLines={1}>{o.shiftTitle}</Text></Cell>
                <Cell flex={1.4}><Text style={styles.tdMuted} numberOfLines={1}>{o.companyName}</Text></Cell>
                <Cell flex={0.9}><Pill value={o.status} /></Cell>
                <Cell flex={1.1}><Text style={styles.tdMuted}>{new Date(o.createdAt).toLocaleString()}</Text></Cell>
                <Cell flex={1.1}><Text style={styles.tdMuted}>{o.respondedAt ? new Date(o.respondedAt).toLocaleString() : '—'}</Text></Cell>
                <Cell flex={1}><Text style={styles.tdFaint} numberOfLines={1}>{o.batchId}</Text></Cell>
              </Row>
            ))}
          </Table>
        )}

        {section === 'Bookings' && (
          <Table cols={[['Worker', 1.4], ['Shift', 1.6], ['Employer', 1.4], ['Date', 1], ['Status', 1.1], ['Hours', 0.7], ['Gross', 1]]}>
            {rows.bookings.map((b) => (
              <Row key={b.id} onPress={() => router.push(`/admin/shift/${b.shiftId}`)}>
                <Cell flex={1.4}><Text style={styles.td} numberOfLines={1}>{b.workerName}</Text></Cell>
                <Cell flex={1.6}><Text style={styles.tdMuted} numberOfLines={1}>{b.shiftTitle}</Text></Cell>
                <Cell flex={1.4}><Text style={styles.tdMuted} numberOfLines={1}>{b.companyName}</Text></Cell>
                <Cell flex={1}><Text style={styles.tdMuted}>{formatDate(b.date)}</Text></Cell>
                <Cell flex={1.1}><Pill value={b.status} /></Cell>
                <Cell flex={0.7} num>{String(b.hours)}</Cell>
                <Cell flex={1} num>{money(b.grossCents)}</Cell>
              </Row>
            ))}
          </Table>
        )}

        {section === 'Messages' && (
          <Table cols={[['Worker', 1.3], ['Employer', 1.3], ['Shift', 1.5], ['Messages', 0.8], ['Last message', 2.4]]}>
            {rows.threads.map((th) => (
              <Row key={th.id} onPress={() => router.push(`/admin/shift/${th.shiftId}`)}>
                <Cell flex={1.3}><Text style={styles.td} numberOfLines={1}>{th.workerName}</Text></Cell>
                <Cell flex={1.3}><Text style={styles.tdMuted} numberOfLines={1}>{th.companyName}</Text></Cell>
                <Cell flex={1.5}><Text style={styles.tdMuted} numberOfLines={1}>{th.shiftTitle}</Text></Cell>
                <Cell flex={0.8} num>{String(th.messages)}</Cell>
                <Cell flex={2.4}>
                  <Text style={styles.tdMuted} numberOfLines={1}>{th.lastMessage ?? '— no messages yet —'}</Text>
                </Cell>
              </Row>
            ))}
          </Table>
        )}
        {section === 'Training' && (
          <>
            <Pressable
              onPress={() => router.push('/admin/module/new')}
              style={({ pressed }) => [styles.newModule, pressed && { opacity: 0.85 }]}
            >
              <Ionicons name="add-circle" size={18} color={palette.primaryDeep} />
              <Text style={styles.newModuleText}>New module</Text>
            </Pressable>
            <Table
              cols={[['Module', 1.8], ['Employer', 1.4], ['Opens up', 1.6], ['Length', 0.8], ['Sections', 0.7], ['Questions', 0.8], ['Clearance', 0.9]]}
            >
              {rows.modules.map((m) => (
                <Row key={m.id}>
                  <Cell flex={1.8}><Text style={styles.td} numberOfLines={1}>{m.name}</Text></Cell>
                  <Cell flex={1.4}>
                    <Text style={styles.tdMuted} numberOfLines={1}>{m.issuerName ?? 'State-issued'}</Text>
                  </Cell>
                  <Cell flex={1.6}>
                    <Text style={styles.tdMuted} numberOfLines={1}>{m.unlocksRoles.join(', ')}</Text>
                  </Cell>
                  <Cell flex={0.8} num>{`${m.minutes} min`}</Cell>
                  <Cell flex={0.7} num>{String(m.sections)}</Cell>
                  <Cell flex={0.8} num>{String(m.questions)}</Cell>
                  <Cell flex={0.9} num>{m.clearanceMonths ? `${m.clearanceMonths} mo` : 'never'}</Cell>
                </Row>
              ))}
            </Table>
          </>
        )}
        {section === 'Payouts' && (
          <>
            <View style={styles.flowRow}>
              <Flow label="Employer charged" value={money(money$.employerChargeCents)} />
              <FlowArrow />
              <Flow label="To the worker" value={money(money$.grossCents - money$.employeeTaxCents)} tone="good" />
              <FlowArrow />
              <Flow label="Withheld" value={money(money$.employeeTaxCents)} />
              <FlowArrow />
              <Flow label="Employer burden" value={money(money$.employerBurdenCents)} tone="warn" />
              <FlowArrow />
              <Flow label="Processing" value={money(money$.processingCents)} />
              <FlowArrow />
              <Flow label="Flexi keeps" value={money(money$.marginCents)} tone={money$.marginCents >= 0 ? 'good' : 'bad'} />
            </View>

            <Text style={styles.footnote}>
              Markup is {(RATES.markup * 100).toFixed(0)}% of wages, and employer burden is{' '}
              {(EMPLOYER_BURDEN_RATE * 100).toFixed(1)}% — so the margin left is{' '}
              {(money$.marginRate * 100).toFixed(1)}% of what an employer pays, not{' '}
              {(RATES.markup * 100).toFixed(0)}%. Every rate here is an estimate for operating the
              business; what a worker is actually paid is computed by the payroll provider.
            </Text>

            <Table
              cols={[['Worker', 1.5], ['Shift', 1.7], ['Employer', 1.3], ['Date', 0.9], ['Status', 1], ['Gross', 0.9], ['Net', 0.9], ['Charged', 0.9], ['Margin', 0.9]]}
            >
              {rows.payouts.map((p) => (
                <Row key={p.bookingId} onPress={() => router.push(`/admin/worker/${p.workerId}`)}>
                  <Cell flex={1.5}><Text style={styles.td} numberOfLines={1}>{p.workerName}</Text></Cell>
                  <Cell flex={1.7}><Text style={styles.tdMuted} numberOfLines={1}>{p.shiftTitle}</Text></Cell>
                  <Cell flex={1.3}><Text style={styles.tdMuted} numberOfLines={1}>{p.companyName}</Text></Cell>
                  <Cell flex={0.9}><Text style={styles.tdMuted}>{formatDate(p.date)}</Text></Cell>
                  <Cell flex={1}><PayoutPill status={p.status} /></Cell>
                  <Cell flex={0.9} num>{money(p.grossCents)}</Cell>
                  <Cell flex={0.9} num>{money(p.netCents)}</Cell>
                  <Cell flex={0.9} num>{money(p.employerChargeCents)}</Cell>
                  <Cell flex={0.9} num>{money(p.marginCents)}</Cell>
                </Row>
              ))}
            </Table>
          </>
        )}

        {section === 'Access log' && (
          <>
            <Text style={styles.hint}>
              Every time Flexi staff opened someone&apos;s account, and why. Append-only — a session
              that was never closed shows as still open rather than disappearing.
            </Text>
            <Table cols={[['Account', 1.4], ['Role', 0.7], ['Opened', 1.2], ['Left', 1.2], ['Reason', 2.6]]}>
              {rows.access.map((a) => (
                <Row key={a.id} onPress={() => router.push(`/admin/${a.role === 'worker' ? 'worker' : 'business'}/${a.userId}`)}>
                  <Cell flex={1.4}><Text style={styles.td} numberOfLines={1}>{a.userLabel}</Text></Cell>
                  <Cell flex={0.7}><Pill value={a.role} /></Cell>
                  <Cell flex={1.2}>
                    <Text style={styles.tdMuted}>{new Date(a.startedAt).toLocaleString()}</Text>
                  </Cell>
                  <Cell flex={1.2}>
                    {a.endedAt ? (
                      <Text style={styles.tdMuted}>{new Date(a.endedAt).toLocaleString()}</Text>
                    ) : (
                      <Pill value="still open" />
                    )}
                  </Cell>
                  <Cell flex={2.6}><Text style={styles.tdMuted} numberOfLines={1}>{a.reason}</Text></Cell>
                </Row>
              ))}
            </Table>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

/**
 * A labelled band of KPIs.
 *
 * The overview used to be one ragged wrap of ten cards, which made every
 * number look equally important and none of them findable. Grouping is the
 * whole fix: money, marketplace, activity, and the things somebody has to go
 * and deal with.
 */
function Group({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <View style={styles.group}>
      <View style={styles.groupHead}>
        <Text style={styles.groupTitle}>{title}</Text>
        {note ? <Text style={styles.groupNote}>{note}</Text> : null}
      </View>
      <View style={styles.kpiRow}>{children}</View>
    </View>
  );
}

const PAYOUT_PILL: Record<PayoutStatus, { label: string; bg: string; fg: string }> = {
  held: { label: 'in escrow', bg: palette.chipBg, fg: palette.textSecondary },
  pending_approval: { label: 'to approve', bg: 'rgba(255,160,60,0.16)', fg: palette.flareTint },
  paid: { label: 'paid', bg: palette.tintLike, fg: palette.likeDeep },
  blocked: { label: 'blocked', bg: 'rgba(241,65,78,0.14)', fg: palette.passDeep },
};

function PayoutPill({ status }: { status: PayoutStatus }) {
  const s = PAYOUT_PILL[status];
  return (
    <View style={[styles.pill, { backgroundColor: s.bg }]}>
      <Text style={[styles.pillText, { color: s.fg }]} numberOfLines={1}>
        {s.label}
      </Text>
    </View>
  );
}

function Flow({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'warn' | 'bad' }) {
  return (
    <Card style={styles.flow}>
      <Text style={styles.kpiLabel}>{label}</Text>
      <Text
        style={[
          styles.flowValue,
          tone === 'good' && { color: palette.likeDeep },
          tone === 'warn' && { color: palette.flareTint },
          tone === 'bad' && { color: palette.passDeep },
        ]}
      >
        {value}
      </Text>
    </Card>
  );
}

function FlowArrow() {
  return <Ionicons name="chevron-forward" size={16} color={palette.textFaint} />;
}

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'good' | 'warn' | 'bad' }) {
  return (
    <Card style={styles.kpi}>
      <Text style={styles.kpiLabel}>{label}</Text>
      <Text
        style={[
          styles.kpiValue,
          tone === 'good' && { color: palette.likeDeep },
          tone === 'warn' && { color: palette.flareTint },
          tone === 'bad' && { color: palette.passDeep },
        ]}
      >
        {value}
      </Text>
      {sub ? <Text style={styles.kpiSub}>{sub}</Text> : null}
    </Card>
  );
}

/**
 * `cols` carries the flex weight per column so the heading sits over its own
 * data. Passing only labels let the header space evenly while the cells did
 * not, which put every heading over the wrong column.
 */
function Table({ cols, children }: { cols: [string, number][]; children: React.ReactNode }) {
  const count = Array.isArray(children) ? children.length : children ? 1 : 0;
  return (
    <Card style={styles.tableCard}>
      <View style={[styles.tr, styles.thead]}>
        {cols.map(([label, flex]) => (
          <Text key={label} style={[styles.th, { flex }]}>
            {label}
          </Text>
        ))}
      </View>
      {count === 0 ? <Text style={styles.empty}>Nothing matches that filter.</Text> : children}
    </Card>
  );
}

/** A row is a link when it has somewhere to go, and inert when it does not. */
function Row({ children, onPress }: { children: React.ReactNode; onPress?: () => void }) {
  if (!onPress) return <View style={styles.tr}>{children}</View>;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="link"
      style={({ pressed }) => [styles.tr, styles.trLink, pressed && styles.trPressed]}
    >
      {children}
    </Pressable>
  );
}

const Cell = ({
  children,
  flex = 1,
  num,
}: {
  children: React.ReactNode;
  flex?: number;
  num?: boolean;
}) => (
  <View style={{ flex }}>
    {/* A bare string, or several adjacent ones, must be wrapped: react-native
        renders text only inside <Text>, and loose nodes raise "Unexpected text
        node" on web. Checking for any string child rather than exactly one
        means a caller writing {a}/{b} cannot reintroduce that. */}
    {typeof children === 'string' ||
    (Array.isArray(children) && children.some((c) => typeof c === 'string')) ? (
      <Text style={[styles.td, num && styles.numeric]}>{children}</Text>
    ) : (
      children
    )}
  </View>
);

const styles = StyleSheet.create({
  page: { padding: 24, gap: 14, maxWidth: 1320, width: '100%', alignSelf: 'center' },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 32 },
  errorTitle: { fontSize: 18, fontWeight: '900', color: palette.text },
  errorBody: { fontSize: 14, color: palette.textMuted, textAlign: 'center', maxWidth: 460, lineHeight: 20 },

  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  title: { fontSize: 30, fontWeight: '900', color: palette.text, letterSpacing: -0.8 },
  subtitle: { fontSize: 13.5, color: palette.textMuted, marginTop: 2 },
  demoPill: { backgroundColor: palette.tintPrimary, paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill },
  demoText: { color: palette.primaryDeep, fontWeight: '800', fontSize: 12 },

  nav: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  navItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: radius.pill,
    backgroundColor: palette.card,
    borderWidth: 1,
    borderColor: palette.border,
  },
  navItemOn: { backgroundColor: palette.tintPrimary, borderColor: palette.primary },
  navText: { fontSize: 13.5, fontWeight: '700', color: palette.textMuted },
  navTextOn: { color: palette.primaryDeep },
  navCount: { fontSize: 11.5, fontWeight: '800', color: palette.textFaint },
  navCountOn: { color: palette.primaryDeep },

  search: {
    backgroundColor: palette.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: palette.border,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    color: palette.text,
  },

  group: { gap: 8 },
  groupHead: { flexDirection: 'row', alignItems: 'baseline', gap: 10, marginLeft: 2 },
  groupTitle: {
    fontSize: 11.5,
    fontWeight: '800',
    color: palette.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.7,
  },
  groupNote: { flex: 1, fontSize: 11.5, color: palette.textFaint },
  kpiRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  flowRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  flow: { flexGrow: 1, flexBasis: 130, gap: 4, paddingVertical: 14 },
  flowValue: { fontSize: 17, fontWeight: '900', color: palette.text },
  kpi: { minWidth: 170, flexGrow: 1, flexBasis: 0, gap: 3, paddingVertical: 14 },
  kpiLabel: { fontSize: 11, color: palette.textMuted, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },
  kpiValue: { fontSize: 20, fontWeight: '900', color: palette.text },
  kpiSub: { fontSize: 11, color: palette.textFaint },

  tableCard: { padding: 0, overflow: 'hidden' },
  tr: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: palette.border,
  },
  thead: { backgroundColor: palette.cardAlt },
  trLink: { cursor: 'pointer' } as any,
  trPressed: { backgroundColor: palette.cardAlt },
  th: { fontSize: 10.5, fontWeight: '800', color: palette.textFaint, textTransform: 'uppercase', letterSpacing: 0.4 },
  td: { fontSize: 13, color: palette.text, fontWeight: '600' },
  tdMuted: { fontSize: 12.5, color: palette.textMuted },
  tdFaint: { fontSize: 11, color: palette.textFaint },
  numeric: { textAlign: 'right' },
  // Amounts must not break across lines — "$3,652." over ".00" is unreadable.
  noWrap: { flexShrink: 0 },
  nameCell: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  tag: { fontSize: 10.5, color: palette.flux, fontWeight: '700', marginTop: 2 },
  newModule: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    alignSelf: 'flex-start',
    backgroundColor: palette.tintPrimary,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.pill,
  },
  newModuleText: { fontSize: 14, fontWeight: '800', color: palette.primaryDeep },
  empty: { padding: 20, fontSize: 13, color: palette.textFaint },

  pill: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill },
  pillGood: { backgroundColor: palette.tintLike },
  pillWarn: { backgroundColor: 'rgba(255,160,60,0.16)' },
  pillMuted: { backgroundColor: palette.chipBg },
  pillText: { fontSize: 10.5, fontWeight: '800', textTransform: 'capitalize' },

  hint: { fontSize: 12.5, color: palette.textFaint },
  footnote: { fontSize: 12, color: palette.textFaint, lineHeight: 18, marginTop: 4 },
});
