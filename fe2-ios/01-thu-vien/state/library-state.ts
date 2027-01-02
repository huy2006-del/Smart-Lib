
import { useMemo, useState } from 'react';

import {
  getBookById,
  searchBooks,
  type Book,
} from '../services/mock-library';

export function useLibraryState() {
  const [keyword, setKeyword] = useState('');
  const [selectedBookId, setSelectedBookId] = useState<string | null>(null);

  const books = useMemo(() => searchBooks(keyword), [keyword]);

  const selectedBook: Book | undefined = selectedBookId
    ? getBookById(selectedBookId)
    : undefined;

  function selectBook(id: string) {
    setSelectedBookId(id);
  }

  function closeBookDetail() {
    setSelectedBookId(null);
  }

  function clearSearch() {
    setKeyword('');
  }

  return {
    keyword,
    setKeyword,
    books,
    selectedBook,
    selectedBookId,
    selectBook,
    closeBookDetail,
    clearSearch,
  };
}
