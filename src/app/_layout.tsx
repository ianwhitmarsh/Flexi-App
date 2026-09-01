import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AlertHost } from '@/components/AlertHost';
import { SupportBanner } from '@/components/SupportBanner';
import { AdminGate } from '@/features/AdminGate';
import { palette } from '@/constants/theme';
import { SessionProvider, useSession } from '@/lib/session';
import type { Account } from '@/lib/types';

export const unstable_settings = { anchor: '(tabs)' };

function isOnboarded(account: Account | null) {
  if (!account?.role) return false;
  return account.role === 'worker' ? !!account.worker : !!account.business;
}

/** Redirects between auth → onboarding → app based on session state. */
function AuthGate() {
  const { account, loading } = useSession();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    const root = segments[0] as string | undefined;
    const inAuth = root === '(auth)';
    const inOnboarding = root === 'onboarding';
    // The legal documents must be readable without an account — App Store
    // review reaches them from the signed-out state — so the gate lets this
    // one branch through in every direction.
    const inLegal = root === 'legal';
    if (inLegal) return;
    // The back office is an internal tool, not part of the worker/employer
    // app, so the sign-in-and-onboard gate does not apply to it. It is only
    // reachable against the demo backend — `adminSnapshot` refuses on the live
    // one — and a real deployment needs its own admin auth before this route
    // is exposed anywhere public. See BIG-93.
    if (root === 'admin') return;

    if (!account) {
      if (!inAuth) router.replace('/(auth)/welcome');
      return;
    }

    if (!isOnboarded(account)) {
      const target = !account.role
        ? '/onboarding/role'
        : account.role === 'worker'
          ? '/onboarding/worker'
          : '/onboarding/business';
      if (!inOnboarding) router.replace(target);
      return;
    }

    if (inAuth || inOnboarding || root === undefined) {
      router.replace('/(tabs)');
    }
  }, [account, loading, segments, router]);

  if (loading) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: palette.bg,
        }}
      >
        <ActivityIndicator size="large" color={palette.primary} />
      </View>
    );
  }

  const stack = (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: palette.bg } }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="(auth)" />
      <Stack.Screen name="onboarding" />
      <Stack.Screen name="match/[id]" />
      <Stack.Screen name="shift/new" options={{ presentation: 'modal' }} />
      <Stack.Screen name="shift/[id]/interested" />
      <Stack.Screen name="admin/index" />
      <Stack.Screen name="admin/[kind]/[id]" />
      <Stack.Screen name="admin/module/new" />
      <Stack.Screen name="worker/[id]" />
      <Stack.Screen name="training/index" />
      <Stack.Screen name="training/[id]" />
      <Stack.Screen name="employer/training" />
      <Stack.Screen name="legal/index" />
      <Stack.Screen name="legal/[doc]" />
    </Stack>
  );

  // The back office writes modules and opens people's accounts, so it does not
  // hang off an open route. `AdminGate` is a demo lock, not access control —
  // read its header before relying on it.
  return (
    <>
      <SupportBanner />
      {segments[0] === 'admin' ? <AdminGate>{stack}</AdminGate> : stack}
    </>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <SessionProvider>
          <StatusBar style="light" />
          <AuthGate />
          <AlertHost />
        </SessionProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
