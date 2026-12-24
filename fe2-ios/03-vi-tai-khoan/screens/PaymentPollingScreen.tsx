import React, { useState } from 'react';
import { View, Text, Button } from 'react-native';
import { PaymentProvider } from '../services/types';
import { PaymentMethodPicker } from '../components/PaymentMethodPicker';
import { usePaymentStore } from '../state/paymentStore';

export function PaymentPollingScreen() {
  const [provider, setProvider] = useState<PaymentProvider>('MOMO');
  const { intent, status, isLocking, payTarget } = usePaymentStore();

  return (
    <View style={{ flex: 1, padding: 16 }}>
      <Text>Thanh toan lenh in / Phat</Text>
      <PaymentMethodPicker value={provider} disabled={isLocking || status === 'PENDING'} onChange={setProvider} />
      <Button
        title={status === 'PENDING' ? 'Dang cho IPN...' : 'Thanh toan 4.000d'}
        disabled={isLocking || status === 'PENDING'}
        onPress={() => payTarget({ targetType: 'PRINT_JOB', targetId: 'job-101', amount: 4000, provider })}
      />
      <Text>Trang thai: {status}</Text>
      {intent && <Text>Ma GD: {intent.id}</Text>}
    </View>
  );
}
