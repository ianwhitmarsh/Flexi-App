/**
 * A themed alert that actually appears on every platform.
 *
 * React Native's `Alert` is a no-op on react-native-web: calls succeed and
 * nothing renders. That made the web build look broken in exactly the moments
 * feedback matters most — an employer sent an offer and saw nothing happen,
 * a worker accepted one and got no confirmation.
 *
 * This replaces it with one in-app dialog used on all platforms, so behaviour
 * is identical everywhere and the dialog matches the dark brand rather than
 * being an OS box.
 */

import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { hairline, palette, radius, shadow } from '@/constants/theme';

export interface AlertButton {
  text: string;
  onPress?: () => void;
  style?: 'default' | 'cancel' | 'destructive';
}

interface AlertPayload {
  title: string;
  message?: string;
  buttons: AlertButton[];
}

type Listener = (p: AlertPayload) => void;
let listener: Listener | null = null;
/** Queued while the host has not mounted yet — an alert fired during boot. */
let pending: AlertPayload | null = null;

/** Drop-in replacement for `Alert.alert`. */
export function showAlert(title: string, message?: string, buttons?: AlertButton[]): void {
  const payload: AlertPayload = {
    title,
    message,
    buttons: buttons?.length ? buttons : [{ text: 'OK' }],
  };
  if (listener) listener(payload);
  else pending = payload;
}

export function AlertHost() {
  const [alert, setAlert] = useState<AlertPayload | null>(null);

  useEffect(() => {
    listener = setAlert;
    if (pending) {
      setAlert(pending);
      pending = null;
    }
    return () => {
      listener = null;
    };
  }, []);

  const dismiss = (button?: AlertButton) => {
    setAlert(null);
    button?.onPress?.();
  };

  return (
    <Modal
      visible={!!alert}
      transparent
      animationType="fade"
      onRequestClose={() => dismiss()}
    >
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={styles.title}>{alert?.title}</Text>
          {alert?.message ? <Text style={styles.message}>{alert.message}</Text> : null}
          <View style={styles.actions}>
            {alert?.buttons.map((b, i) => (
              <Pressable
                key={`${b.text}-${i}`}
                onPress={() => dismiss(b)}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.button,
                  b.style === 'cancel' && styles.buttonCancel,
                  pressed && styles.buttonPressed,
                ]}
              >
                <Text
                  style={[
                    styles.buttonText,
                    b.style === 'cancel' && styles.buttonTextCancel,
                    b.style === 'destructive' && styles.buttonTextDestructive,
                  ]}
                >
                  {b.text}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: palette.overlayDark,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: palette.card,
    borderRadius: radius.lg,
    padding: 22,
    gap: 8,
    ...hairline,
    ...shadow.card,
  },
  title: { fontSize: 18, fontWeight: '900', color: palette.text, letterSpacing: -0.3 },
  message: { fontSize: 14.5, color: palette.textSecondary, lineHeight: 21 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 10 },
  button: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: radius.pill,
    backgroundColor: palette.tintPrimary,
  },
  buttonCancel: { backgroundColor: 'transparent' },
  buttonPressed: { opacity: 0.7 },
  buttonText: { fontSize: 15, fontWeight: '800', color: palette.primaryDeep },
  buttonTextCancel: { color: palette.textMuted },
  buttonTextDestructive: { color: palette.pass },
});
