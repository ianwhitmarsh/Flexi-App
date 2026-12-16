/**
 * The module player: read the sections, then answer the quiz.
 *
 * Three things here are deliberate, and all three come from BIG-93.
 *
 * The clock is visible and says "paid", because training is working time and
 * a worker should be able to see that it is being counted.
 *
 * The quiz is mastery, not assessment: retakes are unlimited, a wrong answer
 * explains itself rather than just marking you down, and the score is not
 * stored anywhere or shown to any employer.
 *
 * Failing costs nothing. The shift is still theirs; the retry screen says so.
 */

import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { showAlert } from '@/components/AlertHost';
import { Button, Card, Screen } from '@/components/ui';
import { palette, radius } from '@/constants/theme';
import { KIND } from '@/features/trainingVisuals';
import { useSession } from '@/lib/session';
import type { ModuleContent, TrainingModule } from '@/lib/types';

type Stage = 'reading' | 'quiz' | 'passed' | 'failed';

/** Elapsed minutes, rounded up, never zero — a minute of work is a minute. */
const minutesSince = (startedAt: number) =>
  Math.max(1, Math.ceil((Date.now() - startedAt) / 60000));

function clock(startedAt: number, now: number): string {
  const s = Math.max(0, Math.floor((now - startedAt) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export default function ModulePlayer() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { backend } = useSession();

  const [module, setModule] = useState<TrainingModule | null>(null);
  const [content, setContent] = useState<ModuleContent | null>(null);
  const [loading, setLoading] = useState(true);

  const [stage, setStage] = useState<Stage>('reading');
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<(number | null)[]>([]);
  const [picked, setPicked] = useState<number | null>(null);
  const [revealed, setRevealed] = useState(false);

  // One clock for the whole attempt, including retries: every minute in here
  // is paid, and a retake is not unpaid practice.
  const [startedAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const [catalog, body] = await Promise.all([
          backend.listTrainingCatalog(),
          backend.getModuleContent(id),
        ]);
        if (!live) return;
        setModule(catalog.find((m) => m.id === id) ?? null);
        setContent(body);
        setAnswers(body ? body.questions.map(() => null) : []);
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [backend, id]);

  const correctCount = useMemo(
    () =>
      content
        ? answers.filter((a, i) => a !== null && a === content.questions[i].correctIndex).length
        : 0,
    [answers, content],
  );

  const retake = useCallback(() => {
    if (!content) return;
    setAnswers(content.questions.map(() => null));
    setPicked(null);
    setRevealed(false);
    setStep(0);
    setStage('quiz');
  }, [content]);

  /**
   * Hand the attempt to the backend, which grades it. On the live backend that
   * is the database: the phone's own tally is never what mints a badge.
   */
  const [grading, setGrading] = useState(false);
  const submitAttempt = useCallback(
    async (final: (number | null)[]) => {
      if (!module) return;
      setGrading(true);
      try {
        const result = await backend.completeModule(
          module.id,
          final.map((a) => (a === null ? -1 : a)),
          minutesSince(startedAt),
        );
        setStage(result.passed ? 'passed' : 'failed');
      } catch (e: any) {
        showAlert("Couldn't save your result", e?.message ?? 'Check your connection and try again.');
      } finally {
        setGrading(false);
      }
    },
    [backend, module, startedAt],
  );

  const finish = useCallback(() => router.back(), [router]);

  if (loading) {
    return (
      <Screen>
        <View style={styles.centre}>
          <ActivityIndicator size="large" color={palette.primary} />
        </View>
      </Screen>
    );
  }

  if (!module || !content) {
    return (
      <Screen edges={['top']}>
        <Header onBack={() => router.back()} elapsed={null} />
        <View style={styles.centre}>
          <Text style={styles.notWritten}>This module has not been written yet.</Text>
        </View>
      </Screen>
    );
  }

  const tint = KIND[module.kind];

  // ---- reading ----
  if (stage === 'reading') {
    const section = content.sections[step];
    const last = step === content.sections.length - 1;
    return (
      <Screen edges={['top']}>
        <Header onBack={() => router.back()} elapsed={clock(startedAt, now)} />
        <Progress total={content.sections.length + 1} done={step} />
        <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
          <Text style={styles.eyebrow}>
            Section {step + 1} of {content.sections.length}
          </Text>
          <View style={[styles.hero, { backgroundColor: tint.wash }]}>
            <Ionicons name={tint.icon} size={46} color={tint.tint} />
          </View>
          <Text style={styles.sectionTitle}>{section.title}</Text>
          <Text style={styles.prose}>{section.body}</Text>
          {section.note ? (
            <Card style={styles.note}>
              <View style={styles.noteTop}>
                <Ionicons name="alert-circle" size={16} color={palette.flareTint} />
                <Text style={styles.noteLabel}>On this job</Text>
              </View>
              <Text style={styles.noteText}>{section.note}</Text>
            </Card>
          ) : null}
        </ScrollView>
        <View style={styles.footer}>
          {step > 0 && (
            <Button title="Back" variant="secondary" onPress={() => setStep(step - 1)} style={styles.backBtn} />
          )}
          <Button
            title={last ? 'Start the quiz' : 'Next'}
            // `step` is shared by both stages, so the quiz has to start it over
            // — otherwise finishing four sections opens the quiz at question 5.
            onPress={() => {
              if (!last) return setStep(step + 1);
              setStep(0);
              setStage('quiz');
            }}
            style={{ flex: 1 }}
          />
        </View>
      </Screen>
    );
  }

  // ---- quiz ----
  if (stage === 'quiz') {
    const q = content.questions[step];
    const right = picked === q.correctIndex;
    const lastQ = step === content.questions.length - 1;

    const submit = () => {
      if (picked === null) return;
      const next = [...answers];
      next[step] = picked;
      setAnswers(next);
      setRevealed(true);
    };

    const advance = () => {
      setPicked(null);
      setRevealed(false);
      if (lastQ) {
        submitAttempt(answers);
      } else {
        setStep(step + 1);
      }
    };

    return (
      <Screen edges={['top']}>
        <Header onBack={() => router.back()} elapsed={clock(startedAt, now)} />
        <Progress total={content.questions.length} done={step} />
        <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
          <Text style={styles.eyebrow}>
            Question {step + 1} of {content.questions.length}
          </Text>
          <Text style={styles.prompt}>{q.prompt}</Text>

          <View style={{ gap: 10 }}>
            {q.options.map((opt, i) => {
              const chosen = picked === i;
              const isAnswer = i === q.correctIndex;
              const showRight = revealed && isAnswer;
              const showWrong = revealed && chosen && !isAnswer;
              return (
                <Pressable
                  key={i}
                  disabled={revealed}
                  onPress={() => setPicked(i)}
                  style={[
                    styles.option,
                    chosen && !revealed && styles.optionChosen,
                    showRight && styles.optionRight,
                    showWrong && styles.optionWrong,
                  ]}
                >
                  <View
                    style={[
                      styles.bullet,
                      chosen && !revealed && styles.bulletChosen,
                      showRight && styles.bulletRight,
                      showWrong && styles.bulletWrong,
                    ]}
                  >
                    {(chosen || showRight) && (
                      <Ionicons
                        name={showWrong ? 'close' : 'checkmark'}
                        size={13}
                        color={palette.onPrimary}
                      />
                    )}
                  </View>
                  <Text style={styles.optionText}>{opt}</Text>
                </Pressable>
              );
            })}
          </View>

          {revealed && (
            <Card style={[styles.explain, right ? styles.explainRight : styles.explainWrong]}>
              <Text style={[styles.explainTitle, { color: right ? palette.likeDeep : palette.flareTint }]}>
                {right ? 'That’s it' : 'Not this time'}
              </Text>
              <Text style={styles.noteText}>{q.explanation}</Text>
            </Card>
          )}

          <Text style={styles.mastery}>
            {content.passMark} of {content.questions.length} to pass · retake it as many times as you
            need · your score is never shown to the employer
          </Text>
        </ScrollView>
        <View style={styles.footer}>
          {revealed ? (
            <Button
              title={lastQ ? 'See how you did' : 'Next question'}
              onPress={advance}
              loading={grading}
              style={{ flex: 1 }}
            />
          ) : (
            <Button title="Submit answer" onPress={submit} disabled={picked === null} style={{ flex: 1 }} />
          )}
        </View>
      </Screen>
    );
  }

  // ---- passed ----
  if (stage === 'passed') {
    return (
      <Screen edges={['top']}>
        <Header onBack={() => router.back()} elapsed={clock(startedAt, now)} />
        <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
          <View style={styles.passIcon}>
            <Ionicons name="checkmark" size={38} color={palette.likeDeep} />
          </View>
          <Text style={styles.bigTitle}>You’re cleared</Text>
          <Text style={styles.prose}>
            {module.name} is done{module.issuerName ? ` for ${module.issuerName}` : ''}. The badge is
            yours permanently — it stays on your profile and follows you between employers.
          </Text>

          <Card style={{ gap: 10 }}>
            <Text style={styles.eyebrow}>Added to your timesheet</Text>
            <Text style={styles.minutes}>{minutesSince(startedAt)} min of paid training</Text>
            <View style={styles.hr} />
            <Text style={styles.noteText}>
              Training is working time, so it goes on your timesheet and pays out with your next
              shift.
            </Text>
          </Card>

          {module.clearanceMonths ? (
            <Card style={{ gap: 8, backgroundColor: palette.cardAlt }}>
              <View style={styles.noteTop}>
                <Ionicons name="ribbon" size={16} color={palette.fluxTint} />
                <Text style={styles.noteLabel}>
                  Clearance good for {module.clearanceMonths} months
                </Text>
              </View>
              <Text style={styles.noteText}>
                The badge doesn’t expire — only clearance to work this role does. We’ll tell you a
                month before it lapses, and renewing is short and paid.
              </Text>
            </Card>
          ) : null}
        </ScrollView>
        <View style={styles.footer}>
          <Button title="Done" onPress={finish} style={{ flex: 1 }} />
        </View>
      </Screen>
    );
  }

  // ---- failed ----
  const missed = content.questions.filter((q, i) => answers[i] !== q.correctIndex);
  return (
    <Screen edges={['top']}>
      <Header onBack={() => router.back()} elapsed={clock(startedAt, now)} />
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <Text style={styles.bigTitle}>Not quite yet</Text>
        <Text style={styles.prose}>
          You got {correctCount} of {content.questions.length}, and the pass mark is{' '}
          {content.passMark}.
        </Text>

        <Card style={[styles.note, { borderColor: 'rgba(255,160,60,0.30)' }]}>
          <View style={styles.noteTop}>
            <Ionicons name="refresh" size={16} color={palette.flareTint} />
            <Text style={styles.noteLabel}>Nothing is riding on this</Text>
          </View>
          <Text style={styles.noteText}>
            Your shift is still yours. There’s no limit on retakes, the time still counts as paid,
            and {module.issuerName ?? 'the employer'} only ever sees whether you passed.
          </Text>
        </Card>

        {missed.length > 0 && (
          <>
            <Text style={styles.eyebrow}>Worth another look</Text>
            {missed.slice(0, 4).map((q) => (
              <Card key={q.id} style={{ gap: 6 }}>
                <Text style={styles.missedPrompt}>{q.prompt}</Text>
                <Text style={styles.noteText}>{q.explanation}</Text>
              </Card>
            ))}
          </>
        )}
      </ScrollView>
      <View style={styles.footer}>
        <Button title="Read it again" variant="secondary" onPress={() => { setStep(0); setStage('reading'); }} style={styles.backBtn} />
        <Button title="Take it again" onPress={retake} style={{ flex: 1 }} />
      </View>
    </Screen>
  );
}

function Header({ onBack, elapsed }: { onBack: () => void; elapsed: string | null }) {
  return (
    <View style={styles.header}>
      <Pressable onPress={onBack} hitSlop={10}>
        <Ionicons name="chevron-back" size={24} color={palette.text} />
      </Pressable>
      {elapsed ? (
        <View style={styles.clock}>
          <Ionicons name="time" size={13} color={palette.flareTint} />
          <Text style={styles.clockText}>Paid · {elapsed}</Text>
        </View>
      ) : null}
    </View>
  );
}

function Progress({ total, done }: { total: number; done: number }) {
  return (
    <View style={styles.progress}>
      {Array.from({ length: total }, (_, i) => (
        <View key={i} style={[styles.pip, i <= done && styles.pipDone]} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  notWritten: { fontSize: 15, color: palette.textMuted, textAlign: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 10,
  },
  clock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255,160,60,0.16)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  clockText: { fontSize: 12, fontWeight: '800', color: palette.flareTint },
  progress: { flexDirection: 'row', gap: 5, paddingHorizontal: 16, paddingBottom: 6 },
  pip: { flex: 1, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.10)' },
  pipDone: { backgroundColor: palette.primary },
  body: { padding: 16, paddingBottom: 32, gap: 14 },
  eyebrow: {
    fontSize: 12,
    fontWeight: '800',
    color: palette.textFaint,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  hero: { height: 150, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center' },
  sectionTitle: { fontSize: 21, fontWeight: '800', color: palette.text, letterSpacing: -0.3, lineHeight: 27 },
  bigTitle: { fontSize: 27, fontWeight: '900', color: palette.text, letterSpacing: -0.6 },
  prose: { fontSize: 15.5, color: palette.textSecondary, lineHeight: 23 },
  prompt: { fontSize: 19, fontWeight: '800', color: palette.text, lineHeight: 26, letterSpacing: -0.2 },
  note: { gap: 6, backgroundColor: palette.cardAlt },
  noteTop: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  noteLabel: { fontSize: 13.5, fontWeight: '800', color: palette.textSecondary },
  noteText: { fontSize: 13.5, color: palette.textMuted, lineHeight: 20 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: palette.card,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radius.lg,
    padding: 15,
  },
  optionChosen: { borderColor: palette.primary, backgroundColor: palette.tintPrimarySoft },
  optionRight: { borderColor: palette.like, backgroundColor: palette.tintLike },
  optionWrong: { borderColor: palette.pass, backgroundColor: 'rgba(241,65,78,0.10)' },
  bullet: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: palette.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bulletChosen: { backgroundColor: palette.primary, borderColor: palette.primary },
  bulletRight: { backgroundColor: palette.like, borderColor: palette.like },
  bulletWrong: { backgroundColor: palette.pass, borderColor: palette.pass },
  optionText: { flex: 1, fontSize: 15, color: palette.textSecondary, lineHeight: 21 },
  explain: { gap: 6 },
  explainRight: { borderColor: 'rgba(45,211,111,0.35)' },
  explainWrong: { borderColor: 'rgba(255,160,60,0.35)' },
  explainTitle: { fontSize: 14.5, fontWeight: '800' },
  mastery: { fontSize: 12.5, color: palette.textFaint, lineHeight: 18 },
  missedPrompt: { fontSize: 14.5, fontWeight: '700', color: palette.text, lineHeight: 20 },
  passIcon: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: palette.tintLike,
    alignItems: 'center',
    justifyContent: 'center',
  },
  minutes: { fontSize: 26, fontWeight: '900', color: palette.likeDeep, letterSpacing: -0.6 },
  hr: { height: 1, backgroundColor: palette.border },
  footer: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingBottom: 24, paddingTop: 8 },
  backBtn: { width: 108 },
});
