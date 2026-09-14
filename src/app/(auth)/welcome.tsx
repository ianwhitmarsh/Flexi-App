import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button, Screen } from '@/components/ui';
import { palette } from '@/constants/theme';
import { useSession } from '@/lib/session';

export default function Welcome() {
  const router = useRouter();
  const { isLive } = useSession();

  return (
    <Screen style={styles.screen}>
      <View style={styles.hero}>
        <Image
          source={require('@/../assets/images/flexi-lockup.webp')}
          style={styles.lockup}
          contentFit="contain"
          accessibilityLabel="Flexi"
        />
        <Text style={styles.tagline}>Swipe into your next shift.</Text>
        <Text style={styles.sub}>
          Local gigs and open shifts, picked for your skills. Swipe right on the ones you want —
          the employer sees your interest and can offer you the shift.
        </Text>
      </View>

      <View style={styles.actions}>
        <Button title="Create account" onPress={() => router.push('/(auth)/sign-up')} />
        <Button
          title="I already have an account"
          variant="secondary"
          onPress={() => router.push('/(auth)/sign-in')}
        />
        <Pressable onPress={() => router.push('/interest')} hitSlop={8}>
          <Text style={styles.earlyAccess}>Not ready to sign up? Get early access &rsaquo;</Text>
        </Pressable>
        {/* Outside the demo-mode conditional on purpose: the agreements have
            to be reachable without an account in every build. */}
        <Pressable onPress={() => router.push('/legal')} hitSlop={8}>
          <Text style={styles.legalLink}>Terms, privacy and agreements</Text>
        </Pressable>
        {!isLive && (
          <Text style={styles.demoNote}>
            Demo mode — sign up with any email & password to explore.
          </Text>
        )}
      </View>
    </Screen>
  );
}

/**
 * The lockup's baked-in background, sampled from the asset itself: #0C0F19.
 *
 * `--ink` is #0D0F1D, and this is four steps darker in the blue channel. The
 * asset is lossy webp, which shifts a large flat fill slightly, so the drift is
 * almost certainly the encoder rather than a second brand value.
 *
 * Four steps is invisible as a colour and obvious as an edge: against
 * `palette.bg` the opaque rectangle reads as a faint seam around the mark. This
 * screen is the only place the lockup is shown at size, so it matches the asset
 * rather than the token, and the mark sits on the page with no visible boundary.
 *
 * The real fix is re-exporting the lockup losslessly at `--ink` (or with an
 * alpha channel), which belongs with BIG-67 — the issue for getting a proper
 * high-resolution source mark. When that lands, this becomes `palette.bg`.
 */
const LOCKUP_INK = '#0C0F19';

const styles = StyleSheet.create({
  screen: { paddingHorizontal: 0, backgroundColor: LOCKUP_INK },
  hero: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 32, gap: 12 },
  /**
   * No rounded-card treatment, and that is the point: the lockup ships without
   * an alpha channel and its baked-in background is `--ink`, the same value as
   * `palette.bg`. On the old full-bleed gradient that opaque block had to be
   * dressed up as a chip to stop it reading as a cut-out; against ink it is
   * invisible, so the mark sits directly on the screen the way it does on the
   * marketing site.
   */
  lockup: {
    width: 232,
    height: 102,
    marginBottom: 12,
  },
  tagline: { fontSize: 19, fontWeight: '700', color: palette.text },
  sub: {
    fontSize: 15,
    color: palette.textSecondary,
    textAlign: 'center',
    lineHeight: 22,
    marginTop: 6,
  },
  actions: { paddingHorizontal: 24, paddingBottom: 16, gap: 12 },
  earlyAccess: {
    color: palette.primaryDeep,
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
    marginTop: 2,
  },
  legalLink: {
    color: palette.textSecondary,
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
    textDecorationLine: 'underline',
    marginTop: 4,
  },
  demoNote: { color: palette.textMuted, fontSize: 13, textAlign: 'center', marginTop: 4 },
});
