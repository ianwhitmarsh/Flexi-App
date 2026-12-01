import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { Platform } from 'react-native';

import { palette } from '@/constants/theme';
import { useSession } from '@/lib/session';

// React Native 0.88 types the tab bar's icon colour as `ColorValue`, which
// admits null; @expo/vector-icons still asks for a string. React Navigation
// always passes a resolved string here, so the narrowing is safe.
export default function TabsLayout() {
  const { account } = useSession();
  const isBusiness = account?.role === 'business';

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: palette.primary,
        tabBarInactiveTintColor: palette.textFaint,
        tabBarShowLabel: true,
        tabBarLabelStyle: { fontSize: 11, fontWeight: '700' },
        tabBarStyle: {
          backgroundColor: palette.card,
          borderTopColor: palette.border,
          height: Platform.select({ ios: 86, default: 64 }),
          paddingTop: 6,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: isBusiness ? 'Interested' : 'Discover',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name={isBusiness ? 'people' : 'flame'} size={size} color={color as string} />
          ),
        }}
      />
      <Tabs.Screen
        name="shifts"
        options={{
          title: 'My Shifts',
          // Both roles have shifts, they just differ: an employer manages
          // postings, a worker sees the work they are booked on.
          href: '/shifts',
          tabBarIcon: ({ color, size }) => <Ionicons name="briefcase" size={size} color={color as string} />,
        }}
      />
      <Tabs.Screen
        name="timesheets"
        options={{
          title: 'Timesheets',
          // Employer-only, mirroring Earnings on the worker side.
          href: isBusiness ? '/timesheets' : null,
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="document-text" size={size} color={color as string} />
          ),
        }}
      />
      <Tabs.Screen
        name="earnings"
        options={{
          title: 'Earnings',
          // Mirror of My Shifts: the employer has no earnings, the worker has
          // no postings, so each tab is hidden for the other role.
          href: isBusiness ? null : '/earnings',
          tabBarIcon: ({ color, size }) => <Ionicons name="cash" size={size} color={color as string} />,
        }}
      />
      <Tabs.Screen
        name="matches"
        options={{
          title: 'Messages',
          tabBarIcon: ({ color, size }) => <Ionicons name="chatbubbles" size={size} color={color as string} />,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
          tabBarIcon: ({ color, size }) => <Ionicons name="person" size={size} color={color as string} />,
        }}
      />
    </Tabs>
  );
}
