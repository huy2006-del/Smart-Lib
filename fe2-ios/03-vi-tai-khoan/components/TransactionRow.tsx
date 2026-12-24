import React from 'react';
import { View, Text } from 'react-native';
import { TransactionItem } from '../services/types';

export function TransactionRow({ item }: { item: TransactionItem }) {
  return (
    <View style={{ paddingVertical: 10, borderBottomWidth: 1 }}>
      <Text>{item.title}</Text>
      <Text>{item.type} · {item.refId} · {item.status} · {item.amount}d</Text>
    </View>
  );
}
