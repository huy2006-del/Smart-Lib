import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { PaymentProvider } from '../services/types';

export function PaymentMethodPicker({ value, disabled, onChange }: {
  value: PaymentProvider; disabled?: boolean; onChange: (p: PaymentProvider) => void;
}) {
  return (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      {(['MOMO', 'VIETQR'] as PaymentProvider[]).map((p) => (
        <TouchableOpacity key={p} disabled={disabled} onPress={() => onChange(p)} style={{ flex: 1, padding: 12, borderWidth: 1, borderRadius: 8 }}>
          <Text>{p === 'MOMO' ? 'MoMo' : 'VietQR'}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}
