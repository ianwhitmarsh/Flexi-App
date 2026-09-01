/**
 * A lock on the back office.
 *
 * Be clear about what this is. The passcode is checked in the client, in a
 * bundle anybody can read, so it stops a stranger who finds the demo URL and
 * nothing more. It is NOT access control, and it must not be the thing
 * standing between the public and real people's records.
 *
 * The real gate is server-side: an admin role on the account, enforced by RLS,
 * with `adminSnapshot` and friends refusing anyone who lacks it. That is why
 * the Supabase backend refuses those calls outright today rather than shipping
 * a service-role key into the app. See BIG-96.
 *
 * It exists now because the back office stopped being read-only: it can write
 * modules and open people's accounts, and leaving that on an unauthenticated
 * route while the demo is on a public tunnel was the wrong trade.
 *
 * Renders as an OVERLAY rather than wrapping the navigator. Swapping the Stack
 * out for this screen unmounts the navigator, which resets it to its anchor
 * route — so leaving a support session landed on the welcome screen instead of
 * the back office. A gate must not be able to move you.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { Button, Card } from '@/components/ui';
import { palette, radius } from '@/constants/theme';

const UNLOCK_KEY = 'flexi.admin.v1';

/** Overridable per deployment; the default is for the demo only. */
const PASSCODE = process.env.EXPO_PUBLIC_ADMIN_PASSCODE || 'flexi';

export function AdminGate() {
  const [unlocked, setUnlocked] = useState<boolean | null>(null);
  const [entry, setEntry] = useState('');
  const [wrong, setWrong] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(UNLOCK_KEY).then((v) => setUnlocked(v === 'true'));
  }, []);

  const submit = useCallback(async () => {
    if (entry.trim() !== PASSCODE) {
      setWrong(true);
      setEntry('');
      return;
    }
    await AsyncStorage.setItem(UNLOCK_KEY, 'true');
    setUnlocked(true);
  }, [entry]);

  // `null` is "still reading storage" — draw the plain backdrop rather than a
  // spinner, so an unlock that resolves immediately does not flash.
  if (unlocked) return null;

  return (
    <View style={styles.overlay}>
      <View style={styles.centre}>
        <Card style={styles.card}>
          <View style={styles.icon}>
            <Ionicons name="lock-closed" size={22} color={palette.primaryDeep} />
          </View>
          <Text style={styles.title}>Flexi back office</Text>
          <Text style={styles.body}>
            Staff only. Everything past here is real people&apos;s records, and opening someone&apos;s
            account is written to the access log.
          </Text>
          <TextInput
            value={entry}
            onChangeText={(v) => {
              setEntry(v);
              setWrong(false);
            }}
            onSubmitEditing={submit}
            placeholder="Passcode"
            placeholderTextColor={palette.textFaint}
            secureTextEntry
            autoFocus
            style={[styles.input, wrong && styles.inputWrong]}
          />
          {wrong ? <Text style={styles.error}>That&apos;s not it.</Text> : null}
          {unlocked === false ? (
            <Button title="Unlock" onPress={submit} disabled={!entry.trim()} />
          ) : null}
        </Card>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: palette.bg,
    zIndex: 20,
  },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 380, gap: 12 },
  icon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: palette.tintPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 20, fontWeight: '900', color: palette.text, letterSpacing: -0.4 },
  body: { fontSize: 13.5, color: palette.textMuted, lineHeight: 20 },
  input: {
    backgroundColor: palette.bg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: palette.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: palette.text,
  },
  inputWrong: { borderColor: palette.pass },
  error: { fontSize: 12.5, color: palette.passDeep, fontWeight: '700', marginTop: -6 },
});
