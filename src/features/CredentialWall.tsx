/**
 * The worker's training wall: every badge they have earned, and where each
 * one's clearance stands.
 *
 * The badge and the clearance are drawn as two different things on purpose.
 * The tile itself never dims — earning it happened, and that does not stop
 * being true. Only the dot underneath changes colour, because only the
 * clearance expires. See BIG-94.
 */

import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { Card } from '@/components/ui';
import { palette, radius } from '@/constants/theme';
import { summarise, type CredentialSummary, type CredentialView } from '@/lib/credentials';
import { useSession } from '@/lib/session';
import { DOT, KIND } from './trainingVisuals';

/** Split into fixed rows of three so the grid never depends on percentage widths. */
function rowsOf3<T>(items: T[]): (T | null)[][] {
  const rows: (T | null)[][] = [];
  for (let i = 0; i < items.length; i += 3) {
    const row: (T | null)[] = items.slice(i, i + 3);
    while (row.length < 3) row.push(null);
    rows.push(row);
  }
  return rows;
}

function attentionCopy(c: CredentialView): { title: string; body: string } {
  if (c.clearance === 'lapsed') {
    return {
      title: `${c.name} needs renewing`,
      body: 'The badge stays yours and keeps counting. Clearance to work this one has lapsed — renewing is a short paid re-check, not the whole course again.',
    };
  }
  return {
    title: `${c.name} lapses in ${c.daysLeft} days`,
    body: 'The badge is yours permanently. Clearance is what expires, and for state-issued cards that date is set by the state, not by us. Renewing is short and paid.',
  };
}

/**
 * The way out of the wall and into the catalogue.
 *
 * Leads with the pay rather than the learning, because that is the part
 * workers do not expect: training on Flexi is working time, not homework.
 */
function GetPaidToTrain() {
  const router = useRouter();
  return (
    <Pressable onPress={() => router.push('/training')} style={styles.cta}>
      <View style={styles.ctaIcon}>
        <Ionicons name="cash" size={17} color={palette.primaryDeep} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.ctaTitle}>Get paid to train</Text>
        <Text style={styles.ctaSub}>Find the modules that open up more shifts</Text>
      </View>
      <Ionicons name="chevron-forward" size={17} color={palette.primary} />
    </Pressable>
  );
}

export function CredentialWall() {
  const { backend } = useSession();
  const [data, setData] = useState<CredentialSummary | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      setData(summarise(await backend.listMyCredentials(), new Date()));
    } catch {
      // The tab bar stays mounted while the back office is open, so this can
      // render with no session and the backend will refuse. Nothing to show
      // and nothing to say — fall through to the empty wall rather than
      // throwing out of an effect.
      setData(null);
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
      <Card style={styles.card}>
        <ActivityIndicator color={palette.primary} />
      </Card>
    );
  }

  // No training yet is an ordinary state, not an error — but an empty card
  // teaches nothing, so say what the wall is for.
  if (!data || data.badgeCount === 0) {
    return (
      <Card style={styles.card}>
        <Text style={styles.heading}>Training</Text>
        <Text style={styles.empty}>
          Modules you finish show up here as badges. They&apos;re yours for good, they follow you
          between employers, and the time you spend on them is paid.
        </Text>
        <GetPaidToTrain />
      </Card>
    );
  }

  const attention = data.needsAttention[0];

  return (
    <Card style={styles.card}>
      <View style={styles.top}>
        <Text style={styles.heading}>Training</Text>
        <Text style={styles.count}>
          {data.badgeCount} {data.badgeCount === 1 ? 'badge' : 'badges'} · {data.totalMinutes} min paid
        </Text>
      </View>

      <View style={styles.grid}>
        {rowsOf3(data.credentials).map((row, r) => (
          <View key={r} style={styles.row}>
            {row.map((c, i) =>
              c ? (
                <View key={c.id} style={styles.tile}>
                  <View style={[styles.tileIcon, { backgroundColor: KIND[c.kind].wash }]}>
                    <Ionicons name={KIND[c.kind].icon} size={20} color={KIND[c.kind].tint} />
                  </View>
                  <Text style={styles.tileName} numberOfLines={2}>
                    {c.name}
                  </Text>
                  <View style={[styles.dot, { backgroundColor: DOT[c.clearance] }]} />
                </View>
              ) : (
                // Keeps the last row's tiles the same width as every other row.
                <View key={`gap-${i}`} style={styles.tileGap} />
              ),
            )}
          </View>
        ))}
      </View>

      {attention ? (
        <View style={styles.notice}>
          <View style={styles.noticeTop}>
            <View style={[styles.dot, { backgroundColor: DOT[attention.clearance] }]} />
            <Text
              style={[
                styles.noticeTitle,
                { color: attention.clearance === 'lapsed' ? palette.passDeep : palette.flareTint },
              ]}
            >
              {attentionCopy(attention).title}
            </Text>
          </View>
          <Text style={styles.noticeBody}>{attentionCopy(attention).body}</Text>
        </View>
      ) : (
        <Text style={styles.noticeBody}>
          Badges are yours permanently and count wherever you work. Clearance to work a role can
          expire — we&apos;ll tell you a month before it does.
        </Text>
      )}

      <GetPaidToTrain />
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: 12 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  heading: { fontSize: 15.5, fontWeight: '800', color: palette.text },
  count: { fontSize: 12.5, color: palette.textFaint, fontWeight: '600' },
  empty: { fontSize: 13.5, color: palette.textMuted, lineHeight: 19 },
  grid: { gap: 10 },
  row: { flexDirection: 'row', gap: 10 },
  tile: {
    flex: 1,
    alignItems: 'center',
    gap: 7,
    backgroundColor: palette.cardAlt,
    borderRadius: radius.md,
    paddingVertical: 12,
    paddingHorizontal: 8,
  },
  tileGap: { flex: 1 },
  tileIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileName: {
    fontSize: 11.5,
    fontWeight: '700',
    color: palette.text,
    textAlign: 'center',
    lineHeight: 14,
  },
  dot: { width: 7, height: 7, borderRadius: 4 },
  notice: { gap: 6 },
  noticeTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  noticeTitle: { fontSize: 13.5, fontWeight: '800', flex: 1 },
  noticeBody: { fontSize: 12.5, color: palette.textFaint, lineHeight: 18 },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 2,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: palette.border,
  },
  ctaIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: palette.tintPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaTitle: { fontSize: 14.5, fontWeight: '800', color: palette.primaryDeep },
  ctaSub: { fontSize: 12.5, color: palette.textMuted, marginTop: 1 },
});
