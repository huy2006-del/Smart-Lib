
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Book } from '../services/mock-library';

interface BookCardProps {
  book: Book;
  onPress: (id: string) => void;
}

export function BookCard({ book, onPress }: BookCardProps) {
  const totalAvailable = book.inventories.reduce(
    (sum, inventory) => sum + inventory.availableCopies,
    0,
  );

  return (
    <Pressable
      style={styles.card}
      onPress={() => onPress(book.id)}
      accessibilityRole="button"
      accessibilityLabel={`Xem chi tiết sách ${book.title}`}
    >
      <View style={styles.cover}>
        <Text style={styles.coverText}>BOOK</Text>
      </View>

      <View style={styles.content}>
        <Text style={styles.title}>{book.title}</Text>
        <Text style={styles.info}>Tác giả: {book.author}</Text>
        <Text style={styles.info}>Nhà xuất bản: {book.publisher}</Text>

        {book.inventories.map((inventory) => (
          <Text key={inventory.campusId} style={styles.info}>
            {inventory.campusName}: {inventory.availableCopies}/{inventory.totalCopies} bản
            {inventory.inLibraryOnly ? ' · Chỉ đọc tại thư viện' : ''}
          </Text>
        ))}

        <Text
          style={[
            styles.availability,
            totalAvailable > 0 ? styles.available : styles.unavailable,
          ]}
        >
          {totalAvailable > 0
            ? `Còn ${totalAvailable} bản`
            : 'Hết sách'}
        </Text>
      </View>

      <Text style={styles.arrow}>›</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#E5EAF0',
    gap: 14,
  },
  cover: {
    width: 58,
    height: 78,
    borderRadius: 9,
    backgroundColor: '#E4F0FC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  coverText: {
    color: '#1769AA',
    fontWeight: '700',
    fontSize: 12,
  },
  content: {
    flex: 1,
    gap: 5,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
    color: '#263445',
  },
  info: {
    fontSize: 13,
    color: '#778495',
  },
  availability: {
    fontSize: 13,
    fontWeight: '700',
    marginTop: 3,
  },
  available: {
    color: '#16834A',
  },
  unavailable: {
    color: '#D14343',
  },
  arrow: {
    fontSize: 25,
    color: '#8995A3',
  },
});
