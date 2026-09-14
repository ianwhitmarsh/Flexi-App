/**
 * Early-interest capture for the public site.
 *
 * A visitor who is not ready to create an account leaves a name, email and
 * phone here and the lead lands in GoHighLevel. Reachable signed out — the
 * gate in `_layout.tsx` allows this route through the same way it allows the
 * legal documents — and it is a real URL, `/interest`, so campaigns can point
 * straight at it and keep their UTM tags.
 */

import { Ionicons } from '@expo/vector-icons';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { Button, Chip, Field, IconButton, Screen } from '@/components/ui';
import { palette } from '@/constants/theme';
import {
  buildLead,
  flushPendingLeads,
  looksLikeSpam,
  submitInterest,
  type InterestRole,
  type LeadContext,
} from '@/lib/leads';

const ATTRIBUTION_KEYS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_content',
  'utm_term',
  'gclid',
  'fbclid',
] as const;

/**
 * Field errors use the same alert row as sign-in rather than `Field`'s `hint`,
 * which renders muted grey — a validation failure that looks like a tip is one
 * a person scrolls straight past.
 */
function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <View style={styles.errorRow}>
      <Ionicons name="alert-circle" size={16} color={palette.pass} />
      <Text style={styles.errorText}>{message}</Text>
    </View>
  );
}

export default function Interest() {
  const router = useRouter();
  const params = useLocalSearchParams();

  const [role, setRole] = useState<InterestRole>('worker');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  // Set in an effect rather than `useRef(Date.now())`: the argument to
  // useRef is evaluated on every render, and React Compiler — enabled for
  // this app — rejects an impure call there. Zero until the effect runs,
  // which reads as a very old page and so fails open rather than
  // accusing a real person of being a bot.
  const openedAt = useRef(0);

  // Anything a previous visit could not deliver goes out now.
  useEffect(() => {
    openedAt.current = Date.now();
    void flushPendingLeads();
  }, []);

  /** Campaign tags off the URL, so a paid click stays attributable in the CRM. */
  const attribution = useMemo<LeadContext>(() => {
    const out: Record<string, string> = {};
    for (const key of ATTRIBUTION_KEYS) {
      const raw = params[key];
      const value = Array.isArray(raw) ? raw[0] : raw;
      if (typeof value === 'string' && value.trim()) out[key] = value.trim().slice(0, 200);
    }
    return out;
  }, [params]);

  const submit = async () => {
    setErrors({});

    // Silent success. Telling a bot which check it failed only helps it.
    if (looksLikeSpam({ honeypot, elapsedMs: Date.now() - openedAt.current })) {
      setDone(true);
      return;
    }

    const result = buildLead({ fullName, email, phone, role }, attribution);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }

    setBusy(true);
    try {
      // 'sent' and 'queued' look the same here on purpose — a queued lead is
      // stored and retried, so there is nothing for the visitor to redo.
      await submitInterest(result.payload);
      setDone(true);
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <Screen>
        <View style={styles.header}>
          <IconButton icon="chevron-back" onPress={() => router.replace('/(auth)/welcome')} />
        </View>
        <View style={styles.doneBody}>
          <Text style={styles.doneTitle}>You&apos;re on the list.</Text>
          <Text style={styles.subtitle}>
            {role === 'worker'
              ? 'We&apos;ll text you the moment Flexi opens shifts in your area.'
              : 'Someone from Flexi will call you to talk through covering your shifts.'}
          </Text>
          <Button
            title="Back to Flexi"
            variant="secondary"
            onPress={() => router.replace('/(auth)/welcome')}
            style={{ marginTop: 24 }}
          />
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.header}>
          <IconButton icon="chevron-back" onPress={() => router.replace('/(auth)/welcome')} />
        </View>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <Text style={styles.title}>Get early access</Text>
          <Text style={styles.subtitle}>
            Flexi is opening in Austin first. Leave your details and we&apos;ll reach out before
            anyone else.
          </Text>

          <Text style={styles.legend}>I&apos;m interested as</Text>
          <View style={styles.roles}>
            <Chip
              label="Someone looking for shifts"
              selected={role === 'worker'}
              onPress={() => setRole('worker')}
            />
            <Chip
              label="A business that needs staff"
              selected={role === 'business'}
              onPress={() => setRole('business')}
            />
          </View>

          <View style={styles.form}>
            <Field
              label="Full name"
              placeholder="Dana Reyes"
              value={fullName}
              onChangeText={setFullName}
              autoCapitalize="words"
              autoComplete="name"
              textContentType="name"
              returnKeyType="next"
            />
            <FieldError message={errors.fullName} />
            <Field
              label="Email"
              placeholder="you@example.com"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              autoComplete="email"
              textContentType="emailAddress"
              returnKeyType="next"
            />
            <FieldError message={errors.email} />
            <Field
              label="Mobile number"
              placeholder="(512) 555-0148"
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              autoComplete="tel"
              textContentType="telephoneNumber"
              returnKeyType="done"
              onSubmitEditing={submit}
            />
            <FieldError message={errors.phone} />

            {/* Offered to bots, hidden from people. Web only — there is no
                drive-by form filling inside a native app. */}
            {Platform.OS === 'web' && (
              <View style={styles.honeypot} aria-hidden accessibilityElementsHidden>
                <TextInput
                  value={honeypot}
                  onChangeText={setHoneypot}
                  autoComplete="off"
                  tabIndex={-1}
                  placeholder="Company website"
                />
              </View>
            )}

            <Button title="Request early access" onPress={submit} loading={busy} />
            <Text style={styles.fine}>
              We&apos;ll only use this to contact you about Flexi. No spam, and you can ask us to
              delete it at any time.
            </Text>
            <Pressable onPress={() => router.push('/legal')} hitSlop={8}>
              <Text style={styles.legalLink}>Terms, privacy and agreements</Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: 8, paddingTop: 4 },
  body: { paddingHorizontal: 24, paddingBottom: 48 },
  doneBody: { flex: 1, justifyContent: 'center', paddingHorizontal: 24, paddingBottom: 60 },
  title: { fontSize: 30, fontWeight: '800', color: palette.text, marginBottom: 8 },
  doneTitle: { fontSize: 30, fontWeight: '800', color: palette.text, marginBottom: 10 },
  subtitle: { fontSize: 15, color: palette.textSecondary, lineHeight: 22 },
  legend: {
    marginTop: 26,
    marginBottom: 10,
    fontSize: 13,
    fontWeight: '700',
    color: palette.textMuted,
  },
  roles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  form: { marginTop: 22, gap: 14 },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: -8 },
  errorText: { color: palette.pass, fontSize: 13, flex: 1 },
  fine: { fontSize: 12.5, color: palette.textMuted, lineHeight: 18, marginTop: 2 },
  legalLink: {
    color: palette.textSecondary,
    fontSize: 13,
    fontWeight: '700',
    textDecorationLine: 'underline',
    marginTop: 6,
  },
  // Off-canvas rather than display:none — a bot that respects visibility still
  // fills what it can reach in the DOM.
  honeypot: { position: 'absolute', left: -9999, width: 1, height: 1, opacity: 0 },
});
