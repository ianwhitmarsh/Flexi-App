/**
 * The bar that sits over everything while Flexi support is inside someone's
 * account.
 *
 * Loud on purpose. The failure mode this prevents is a staff member forgetting
 * whose account they are in and editing the wrong person's shifts or
 * timesheets — so it names the account, never blends into the page, and keeps
 * the way out one tap away. See BIG-97.
 */

import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { palette } from '@/constants/theme';
import { useSession } from '@/lib/session';

export function SupportBanner() {
  const { actingAs, stopActingAs } = useSession();
  const insets = useSafeAreaInsets();

  if (!actingAs) return null;


  return (
    <View style={[styles.bar, { paddingTop: insets.top + 8 }]}>
      <Ionicons name="eye" size={16} color={palette.onGradientText} />
      <Text style={styles.text} numberOfLines={1}>
        Flexi support · you are in {actingAs.userLabel}&apos;s account
      </Text>
      <Pressable onPress={stopActingAs} hitSlop={8} style={styles.exit}>
        <Text style={styles.exitText}>Leave</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingBottom: 8,
    backgroundColor: palette.flare,
  },
  text: { flex: 1, fontSize: 13, fontWeight: '800', color: palette.onGradientText },
  exit: {
    backgroundColor: palette.onGradientStrong,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
  },
  exitText: { fontSize: 12.5, fontWeight: '800', color: palette.onGradientText },
});
