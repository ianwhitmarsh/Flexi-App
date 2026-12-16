/**
 * Writing a module from the back office.
 *
 * Laid out for a desktop browser like the rest of `/admin`, and shaped by two
 * things BIG-93 settled:
 *
 * The pass mark is a mastery threshold, so it is capped at the number of
 * questions and never expressed as a percentage — and retakes are unlimited,
 * which is why there is no field for them.
 *
 * Every question requires an explanation. A wrong answer that only says
 * "wrong" teaches nothing, and this quiz exists to make someone competent
 * rather than to sort them, so the form will not save without one.
 */

import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { showAlert } from '@/components/AlertHost';
import { Button, Card, Screen } from '@/components/ui';
import { palette, radius } from '@/constants/theme';
import { KIND } from '@/features/trainingVisuals';
import { useSession } from '@/lib/session';
import type { CredentialKind, ModuleSection, QuizQuestion } from '@/lib/types';

const KINDS: { value: CredentialKind; label: string }[] = [
  { value: 'safety', label: 'Safety' },
  { value: 'allergen', label: 'Allergens' },
  { value: 'alcohol', label: 'Alcohol' },
  { value: 'foodHandler', label: 'Food handling' },
  { value: 'equipment', label: 'Equipment' },
  { value: 'service', label: 'Service' },
  { value: 'cash', label: 'Cash' },
];

type DraftSection = Omit<ModuleSection, 'id'>;
type DraftQuestion = Omit<QuizQuestion, 'id'>;

const blankSection = (): DraftSection => ({ title: '', body: '', note: '' });
const blankQuestion = (): DraftQuestion => ({
  prompt: '',
  options: ['', '', '', ''],
  correctIndex: 0,
  explanation: '',
});

export default function NewModule() {
  const router = useRouter();
  const { backend } = useSession();

  const [name, setName] = useState('');
  const [issuer, setIssuer] = useState('');
  const [kind, setKind] = useState<CredentialKind>('safety');
  const [summary, setSummary] = useState('');
  const [minutes, setMinutes] = useState('15');
  const [clearance, setClearance] = useState('12');
  const [roles, setRoles] = useState('');
  const [employerCount, setEmployerCount] = useState('1');
  const [passMark, setPassMark] = useState('');

  const [sections, setSections] = useState<DraftSection[]>([blankSection()]);
  const [questions, setQuestions] = useState<DraftQuestion[]>([blankQuestion()]);
  const [saving, setSaving] = useState(false);

  // Default the pass mark to three quarters, rounded up, and keep it inside
  // the number of questions as they are added and removed — a threshold you
  // cannot reach would block the module forever.
  useEffect(() => {
    const suggested = Math.max(1, Math.ceil(questions.length * 0.75));
    setPassMark((cur) => {
      const n = Number(cur);
      if (!cur || !Number.isFinite(n)) return String(suggested);
      return String(Math.min(Math.max(1, n), questions.length));
    });
  }, [questions.length]);

  const patchSection = (i: number, patch: Partial<DraftSection>) =>
    setSections((cur) => cur.map((s, n) => (n === i ? { ...s, ...patch } : s)));

  const patchQuestion = (i: number, patch: Partial<DraftQuestion>) =>
    setQuestions((cur) => cur.map((q, n) => (n === i ? { ...q, ...patch } : q)));

  const patchOption = (qi: number, oi: number, value: string) =>
    setQuestions((cur) =>
      cur.map((q, n) =>
        n === qi ? { ...q, options: q.options.map((o, m) => (m === oi ? value : o)) } : q,
      ),
    );

  const save = async () => {
    const cleanSections = sections
      .filter((s) => s.title.trim() && s.body.trim())
      .map((s) => ({ title: s.title.trim(), body: s.body.trim(), note: s.note?.trim() || undefined }));

    const cleanQuestions = questions
      .filter((q) => q.prompt.trim())
      .map((q) => ({ ...q, options: q.options.map((o) => o.trim()).filter(Boolean) }));

    if (!name.trim()) return showAlert('Give it a name', 'A module needs a name workers will recognise.');
    if (!summary.trim())
      return showAlert('Add a summary', 'This is the line a worker reads in the catalogue.');
    if (Number(minutes) <= 0)
      return showAlert('How long does it take?', 'The minutes are paid, so they have to be real.');

    const short = cleanQuestions.find((q) => q.options.length < 2);
    if (short) return showAlert('Not enough answers', `"${short.prompt}" needs at least two options.`);

    const unexplained = cleanQuestions.find((q) => !q.explanation.trim());
    if (unexplained)
      return showAlert(
        'Every question needs an explanation',
        `"${unexplained.prompt}" has none. A wrong answer that only says "wrong" teaches nothing.`,
      );

    const outOfRange = cleanQuestions.find((q) => q.correctIndex >= q.options.length);
    if (outOfRange)
      return showAlert(
        'Pick the right answer',
        `"${outOfRange.prompt}" is marked correct on an answer you removed.`,
      );

    setSaving(true);
    try {
      const module = await backend.adminCreateModule({
        name,
        kind,
        issuerName: issuer,
        summary,
        minutes: Number(minutes),
        clearanceMonths: Number(clearance) > 0 ? Number(clearance) : undefined,
        unlocksRoles: roles.split(',').map((r) => r.trim()).filter(Boolean),
        employerCount: Math.max(1, Number(employerCount) || 1),
        passMark: Math.min(Math.max(1, Number(passMark) || 1), cleanQuestions.length || 1),
        sections: cleanSections,
        questions: cleanQuestions,
      });
      showAlert(
        'Published',
        `"${module.name}" is in the catalogue now. Workers will see it under Get paid to train.`,
      );
      router.back();
    } catch (e: any) {
      showAlert('Could not publish', e?.message ?? 'Something went wrong.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.page} showsVerticalScrollIndicator={false}>
        <Pressable onPress={() => router.back()} hitSlop={10} style={styles.back}>
          <Ionicons name="chevron-back" size={20} color={palette.primary} />
          <Text style={styles.backText}>Back office</Text>
        </Pressable>

        <Text style={styles.title}>New training module</Text>
        <Text style={styles.subtitle}>
          Published straight to the catalogue. Workers are paid for the time they spend in it, so
          length is a cost as well as a number.
        </Text>

        <Card style={styles.card}>
          <Text style={styles.legend}>The listing</Text>
          <View style={styles.row}>
            <Field label="Name" value={name} onChange={setName} placeholder="Kitchen Safety Basics" flex={2} />
            <Field
              label="Employer"
              value={issuer}
              onChange={setIssuer}
              placeholder="Leave blank for a state-issued card"
              flex={2}
            />
          </View>

          <View style={{ gap: 6 }}>
            <Text style={styles.label}>Subject</Text>
            <View style={styles.chips}>
              {KINDS.map((k) => (
                <Pressable
                  key={k.value}
                  onPress={() => setKind(k.value)}
                  style={[styles.chip, kind === k.value && styles.chipOn]}
                >
                  <Ionicons
                    name={KIND[k.value].icon}
                    size={14}
                    color={kind === k.value ? palette.primaryDeep : palette.textMuted}
                  />
                  <Text style={[styles.chipText, kind === k.value && styles.chipTextOn]}>
                    {k.label}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>

          <Field
            label="Summary"
            value={summary}
            onChange={setSummary}
            placeholder="One line a worker reads before deciding to take it."
            multiline
          />

          <View style={styles.row}>
            <Field label="Minutes (paid)" value={minutes} onChange={setMinutes} keyboard flex={1} />
            <Field
              label="Clearance lasts (months)"
              value={clearance}
              onChange={setClearance}
              placeholder="0 for no expiry"
              keyboard
              flex={1}
            />
            <Field
              label="Employers asking for it"
              value={employerCount}
              onChange={setEmployerCount}
              keyboard
              flex={1}
            />
          </View>

          <Field
            label="Opens up which roles"
            value={roles}
            onChange={setRoles}
            placeholder="Line Cook, Prep Cook"
            hint="Comma separated. This is what makes a worker take it."
          />
        </Card>

        <Card style={styles.card}>
          <View style={styles.legendRow}>
            <Text style={styles.legend}>Sections · {sections.length}</Text>
            <Pressable onPress={() => setSections([...sections, blankSection()])} style={styles.add}>
              <Ionicons name="add" size={15} color={palette.primaryDeep} />
              <Text style={styles.addText}>Add section</Text>
            </Pressable>
          </View>

          {sections.map((sec, i) => (
            <View key={i} style={styles.item}>
              <View style={styles.itemTop}>
                <Text style={styles.itemNum}>Section {i + 1}</Text>
                {sections.length > 1 && (
                  <Pressable onPress={() => setSections(sections.filter((_, n) => n !== i))}>
                    <Text style={styles.remove}>Remove</Text>
                  </Pressable>
                )}
              </View>
              <Field label="Title" value={sec.title} onChange={(v) => patchSection(i, { title: v })} />
              <Field
                label="Body"
                value={sec.body}
                onChange={(v) => patchSection(i, { body: v })}
                multiline
              />
              <Field
                label="On this job (optional)"
                value={sec.note ?? ''}
                onChange={(v) => patchSection(i, { note: v })}
                placeholder="The site-specific bit — where the thermometers live."
              />
            </View>
          ))}
        </Card>

        <Card style={styles.card}>
          <View style={styles.legendRow}>
            <Text style={styles.legend}>Questions · {questions.length}</Text>
            <Pressable onPress={() => setQuestions([...questions, blankQuestion()])} style={styles.add}>
              <Ionicons name="add" size={15} color={palette.primaryDeep} />
              <Text style={styles.addText}>Add question</Text>
            </Pressable>
          </View>

          <View style={styles.passRow}>
            <Field label="Pass mark" value={passMark} onChange={setPassMark} keyboard flex={0} width={90} />
            <Text style={styles.passHint}>
              out of {questions.length} · retakes are unlimited and the score is never stored
            </Text>
          </View>

          {questions.map((q, i) => (
            <View key={i} style={styles.item}>
              <View style={styles.itemTop}>
                <Text style={styles.itemNum}>Question {i + 1}</Text>
                {questions.length > 1 && (
                  <Pressable onPress={() => setQuestions(questions.filter((_, n) => n !== i))}>
                    <Text style={styles.remove}>Remove</Text>
                  </Pressable>
                )}
              </View>
              <Field
                label="Question"
                value={q.prompt}
                onChange={(v) => patchQuestion(i, { prompt: v })}
                multiline
              />
              <Text style={styles.label}>Answers · tap the circle to mark the right one</Text>
              {q.options.map((opt, oi) => (
                <View key={oi} style={styles.optionRow}>
                  <Pressable
                    onPress={() => patchQuestion(i, { correctIndex: oi })}
                    hitSlop={8}
                    style={[styles.radio, q.correctIndex === oi && styles.radioOn]}
                  >
                    {q.correctIndex === oi && (
                      <Ionicons name="checkmark" size={12} color={palette.bg} />
                    )}
                  </Pressable>
                  <TextInput
                    value={opt}
                    onChangeText={(v) => patchOption(i, oi, v)}
                    placeholder={`Answer ${oi + 1}${oi > 1 ? ' (leave blank to skip)' : ''}`}
                    placeholderTextColor={palette.textFaint}
                    style={[styles.input, { flex: 1 }]}
                  />
                </View>
              ))}
              <Field
                label="Shown when they get it wrong"
                value={q.explanation}
                onChange={(v) => patchQuestion(i, { explanation: v })}
                placeholder="Explain why the right answer is right."
                multiline
              />
            </View>
          ))}
        </Card>

        <View style={styles.actions}>
          <Button title="Cancel" variant="secondary" onPress={() => router.back()} style={{ width: 140 }} />
          <Button title="Publish module" onPress={save} loading={saving} style={{ flex: 1 }} />
        </View>
      </ScrollView>
    </Screen>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  hint,
  multiline,
  keyboard,
  flex,
  width,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  hint?: string;
  multiline?: boolean;
  keyboard?: boolean;
  flex?: number;
  width?: number;
}) {
  return (
    <View style={[{ gap: 6 }, flex ? { flex } : null, width ? { width } : null]}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={palette.textFaint}
        multiline={multiline}
        keyboardType={keyboard ? 'number-pad' : 'default'}
        style={[styles.input, multiline && styles.inputMulti]}
      />
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: 24, gap: 16, maxWidth: 1100, width: '100%', alignSelf: 'center' },
  back: { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start' },
  backText: { color: palette.primary, fontSize: 15, fontWeight: '700' },
  title: { fontSize: 28, fontWeight: '900', color: palette.text, letterSpacing: -0.6 },
  subtitle: { fontSize: 14, color: palette.textMuted, lineHeight: 20, maxWidth: 640, marginTop: -8 },
  card: { gap: 14 },
  legend: {
    fontSize: 12,
    fontWeight: '800',
    color: palette.textFaint,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  legendRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  row: { flexDirection: 'row', gap: 12, flexWrap: 'wrap' },
  label: { fontSize: 12.5, fontWeight: '700', color: palette.textMuted },
  hint: { fontSize: 11.5, color: palette.textFaint },
  input: {
    backgroundColor: palette.bg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: palette.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14.5,
    color: palette.text,
  },
  inputMulti: { minHeight: 74, textAlignVertical: 'top' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: palette.chipBg,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
  },
  chipOn: { backgroundColor: palette.tintPrimary },
  chipText: { fontSize: 13, fontWeight: '600', color: palette.chipText },
  chipTextOn: { color: palette.primaryDeep, fontWeight: '800' },
  add: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: palette.tintPrimary,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: radius.pill,
  },
  addText: { fontSize: 12.5, fontWeight: '800', color: palette.primaryDeep },
  item: {
    gap: 10,
    backgroundColor: palette.cardAlt,
    borderRadius: radius.md,
    padding: 14,
    borderWidth: 1,
    borderColor: palette.border,
  },
  itemTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  itemNum: { fontSize: 13, fontWeight: '800', color: palette.textSecondary },
  remove: { fontSize: 12.5, fontWeight: '700', color: palette.passDeep },
  passRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
  passHint: { flex: 1, fontSize: 12.5, color: palette.textFaint, paddingBottom: 11 },
  optionRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: palette.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOn: { backgroundColor: palette.like, borderColor: palette.like },
  actions: { flexDirection: 'row', gap: 12, marginTop: 4 },
});
