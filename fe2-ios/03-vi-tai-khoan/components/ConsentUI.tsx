import type { PropsWithChildren } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

export function ConsentCard({ children }: PropsWithChildren) {
  return <View style={styles.card}>{children}</View>;
}
export function ConsentButton({ title, onPress, disabled = false, secondary = false }: {
  title: string; onPress: () => void; disabled?: boolean; secondary?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled}
    onPress={onPress} style={({ pressed }) => [styles.button, secondary && styles.secondary,
      disabled && styles.disabled, pressed && !disabled && styles.pressed]}>
    <Text style={[styles.text, secondary && styles.secondaryText]}>{title}</Text>
  </Pressable>;
}
const styles = StyleSheet.create({
  card: { backgroundColor: '#FFFFFF', borderRadius: 24, padding: 22, gap: 12,
    borderWidth: 1, borderColor: '#E6E8EC', boxShadow: '0 4px 16px rgba(30, 58, 95, 0.05)' },
  button: { minHeight: 52, paddingHorizontal: 20, paddingVertical: 15, justifyContent: 'center',
    alignItems: 'center', backgroundColor: '#1E3A5F', borderRadius: 16 },
  text: { color: '#FFFFFF', fontSize: 16, fontWeight: '700', textAlign: 'center' },
  secondary: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#A8B5C5' },
  secondaryText: { color: '#1E3A5F' }, disabled: { opacity: 0.45 }, pressed: { opacity: 0.8 },
});
