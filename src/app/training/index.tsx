/**
 * The training catalogue: what a worker can learn, and what it gets them.
 *
 * Ordered by how much work a module opens up rather than by subject or
 * length, because the question this screen answers is "what should I do next
 * to get hired more". Modules already earned drop to the bottom — still
 * listed, since knowing you already hold something is part of the answer.
 *
 * Not every catalogue entry has been written yet. Those say so rather than
 * opening an empty player.
 */

import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { showAlert } from '@/components/AlertHost';
import { Card, Screen } from '@/components/ui';
import { palette, radius } from '@/constants/theme';
import { KIND } from '@/features/trainingVisuals';
import { useSession } from '@/lib/session';
import type { Credential, TrainingModule } from '@/lib/types';

/** "1 section", "5 sections" — a catalogue that says "1 sections" reads as broken. */
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Minutes as something a person would say out loud. */
function duration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}

export default function TrainingCatalog() {
  const router = useRouter();
  const { backend } = useSession();
  const [modules, setModules] = useState<TrainingModule[]>([]);
  const [held, setHeld] = useState<Credential[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const [catalog, mine] = await Promise.all([
        backend.listTrainingCatalog(),
        backend.listMyCredentials(),
      ]);
      setModules(catalog);
      setHeld(mine);
    } catch {
      setModules([]);
      setHeld([]);
    } finally {
      setLoading(false);
    }
  }, [backend]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // Modules and credentials are matched by name: a credential records that
  // this exact training was done, whoever ran it.
  const heldNames = useMemo(() => new Set(held.map((c) => c.name)), [held]);

  const { available, earned } = useMemo(() => {
    const open = modules.filter((m) => !heldNames.has(m.name));
    open.sort((a, b) => b.employerCount - a.employerCount || a.minutes - b.minutes);
    return { available: open, earned: modules.filter((m) => heldNames.has(m.name)) };
  }, [modules, heldNames]);

  // A published catalogue entry can outrun its content — say so rather than
  // opening an empty player.
  const open = async (m: TrainingModule) => {
    if (await backend.getModuleContent(m.id)) {
      router.push({ pathname: '/training/[id]', params: { id: m.id } });
      return;
    }
    showAlert(
      'Not written yet',
      `"${m.name}" is in the catalogue so you can see what it covers and what it opens up. The module itself is still being written.`,
    );
  };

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
      ) : (
        <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
          <View style={styles.intro}>
            <Text style={styles.title}>Get paid to train</Text>
            <Text style={styles.subtitle}>
              Training on Flexi is working time. The minutes go on your timesheet and pay out with
              your next shift.
            </Text>
          </View>

          <Card style={styles.pointsCard}>
            <Point
              icon="cash"
              text="You're paid for every minute — training is on the clock, not your own time."
            />
            <Point
              icon="ribbon"
              text="The badge is yours for good and follows you between employers."
            />
            <Point
              icon="briefcase"
              text="Most of these are what an employer asks for before they'll book you."
            />
          </Card>

          {available.length > 0 && (
            <>
              <Text style={styles.section}>Open to you</Text>
              {available.map((m) => (
                <Pressable key={m.id} onPress={() => open(m)}>
                  <Card style={styles.module}>
                    <View style={styles.moduleTop}>
                      <View style={[styles.icon, { backgroundColor: KIND[m.kind].wash }]}>
                        <Ionicons name={KIND[m.kind].icon} size={20} color={KIND[m.kind].tint} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.moduleName}>{m.name}</Text>
                        <Text style={styles.issuer}>
                          {m.issuerName ?? 'State of Texas · yours to keep'}
                        </Text>
                      </View>
                      <Ionicons name="chevron-forward" size={17} color={palette.textFaint} />
                    </View>

                    <Text style={styles.summary}>{m.summary}</Text>

                    <View style={styles.metaRow}>
                      <Meta icon="time" text={`${duration(m.minutes)} · paid`} />
                      <Meta icon="list" text={plural(m.sections, 'section')} />
                      <Meta icon="help-circle" text={plural(m.questions, 'question')} />
                    </View>

                    <View style={styles.unlock}>
                      <Ionicons name="lock-open" size={14} color={palette.likeDeep} />
                      <Text style={styles.unlockText}>
                        {plural(m.employerCount, 'employer')} near you{' '}
                        {m.employerCount === 1 ? 'asks' : 'ask'} for this ·{' '}
                        {m.unlocksRoles.join(', ')}
                      </Text>
                    </View>
                  </Card>
                </Pressable>
              ))}
            </>
          )}

          {earned.length > 0 && (
            <>
              <Text style={styles.section}>You already have these</Text>
              {earned.map((m) => (
                <Card key={m.id} style={styles.done}>
                  <View style={[styles.icon, { backgroundColor: KIND[m.kind].wash }]}>
                    <Ionicons name={KIND[m.kind].icon} size={18} color={KIND[m.kind].tint} />
                  </View>
                  <Text style={styles.doneName} numberOfLines={1}>
                    {m.name}
                  </Text>
                  <Ionicons name="checkmark-circle" size={18} color={palette.likeDeep} />
                </Card>
              ))}
            </>
          )}

          {available.length === 0 && earned.length === 0 && (
            <Card style={styles.module}>
              <Text style={styles.summary}>
                No modules are published yet. When an employer adds one, it shows up here with what
                it pays and what it opens up.
              </Text>
            </Card>
          )}
        </ScrollView>
      )}
    </Screen>
  );
}

function Point({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
  return (
    <View style={styles.point}>
      <Ionicons name={icon} size={17} color={palette.primary} />
      <Text style={styles.pointText}>{text}</Text>
    </View>
  );
}

function Meta({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
  return (
    <View style={styles.meta}>
      <Ionicons name={icon} size={13} color={palette.textMuted} />
      <Text style={styles.metaText}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: 16, paddingTop: 6, paddingBottom: 2 },
  back: { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start' },
  backText: { color: palette.primary, fontSize: 16, fontWeight: '700' },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  body: { padding: 16, paddingBottom: 48, gap: 12 },
  intro: { gap: 6, paddingHorizontal: 4, paddingTop: 4 },
  title: { fontSize: 28, fontWeight: '900', color: palette.text, letterSpacing: -0.6 },
  subtitle: { fontSize: 14.5, color: palette.textMuted, lineHeight: 21 },
  pointsCard: { gap: 10, backgroundColor: palette.cardAlt },
  point: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  pointText: { flex: 1, fontSize: 13.5, color: palette.textSecondary, lineHeight: 19 },
  section: {
    fontSize: 12,
    fontWeight: '800',
    color: palette.textFaint,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginTop: 8,
    marginLeft: 4,
  },
  module: { gap: 10 },
  moduleTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  moduleName: { fontSize: 16, fontWeight: '800', color: palette.text },
  issuer: { fontSize: 12.5, color: palette.textFaint, marginTop: 2 },
  summary: { fontSize: 13.5, color: palette.textMuted, lineHeight: 20 },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  metaText: { fontSize: 12.5, color: palette.textMuted, fontWeight: '600' },
  unlock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: palette.tintLike,
    borderRadius: radius.md,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  unlockText: { flex: 1, fontSize: 12.5, color: palette.likeDeep, fontWeight: '700', lineHeight: 17 },
  done: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  doneName: { flex: 1, fontSize: 14.5, fontWeight: '700', color: palette.textSecondary },
});
