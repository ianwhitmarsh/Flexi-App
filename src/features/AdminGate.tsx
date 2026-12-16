/**
 * The back office lock: Flexi staff only.
 *
 * Staff are rows in `public.staff`, written only from the Supabase SQL editor
 * or with the service role. Every back-office read and write is enforced by
 * RLS (`is_staff()`), so this screen is just the friendly front of a door the
 * database already keeps locked — a non-staff account that got past it would
 * see its own rows and nothing else.
 *
 * Renders as an OVERLAY rather than wrapping the navigator: unmounting the
 * Stack resets it to its anchor route, which once made leaving a support
 * session land on the welcome screen. A gate must not be able to move you.
 */

import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { Button, Card } from '@/components/ui';
import { palette } from '@/constants/theme';
import { useSession } from '@/lib/session';

export function AdminGate() {
  const { account, backend, actingAs } = useSession();
  const router = useRouter();
  const [staff, setStaff] = useState<boolean | null>(null);

  const userId = account?.session.userId;
  useEffect(() => {
    let live = true;
    setStaff(null);
    (userId ? backend.isStaff() : Promise.resolve(false)).then((v) => live && setStaff(v));
    return () => {
      live = false;
    };
  }, [backend, userId]);

  // Inside someone's account the session is theirs, not staff's; the banner's
  // Leave is the way back, so the record screen stays visible meanwhile.
  if (staff || actingAs) return null;

  return (
    <View style={styles.overlay}>
      <View style={styles.centre}>
        {staff === null ? (
          <ActivityIndicator size="large" color={palette.primary} />
        ) : (
          <Card style={styles.card}>
            <View style={styles.icon}>
              <Ionicons name="lock-closed" size={22} color={palette.primaryDeep} />
            </View>
            <Text style={styles.title}>Flexi back office</Text>
            <Text style={styles.body}>
              {userId
                ? 'This account is not Flexi staff. Sign in with your staff account to continue.'
                : 'Staff only. Sign in with your Flexi staff account to continue.'}
            </Text>
            <Button
              title={userId ? 'Back to the app' : 'Sign in'}
              onPress={() => router.replace(userId ? '/(tabs)' : '/(auth)/sign-in')}
            />
          </Card>
        )}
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
});
