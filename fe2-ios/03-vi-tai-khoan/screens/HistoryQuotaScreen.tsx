import React from 'react';
import { View, Text, FlatList, Button } from 'react-native';
import { useHistoryQuotaStore } from '../state/historyQuotaStore';
import { TransactionRow } from '../components/TransactionRow';

export function HistoryQuotaScreen() {
  const { transactions, quota, loading, reload } = useHistoryQuotaStore();

  return (
    <View style={{ flex: 1, padding: 16 }}>
      <Text>Lich su giao dich & Quota ({quota?.remaining ?? 0}/{quota?.granted ?? 0})</Text>
      <Button title={loading ? 'Dang tai...' : 'Lam moi'} disabled={loading} onPress={reload} />
      <FlatList data={transactions} keyExtractor={(i) => i.id} renderItem={({ item }) => <TransactionRow item={item} />} />
    </View>
  );
}
