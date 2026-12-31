
export interface CampusInventory {
  campusId: string;
  campusName: string;
  totalCopies: number;
  availableCopies: number;
  inLibraryOnly: boolean;
}

export interface Book {
  id: string;
  title: string;
  author: string;
  publisher: string;
  publishYear: number;
  description: string;
  inventories: CampusInventory[];
}

export const mockBooks: Book[] = [
  {
    id: 'BOOK001',
    title: 'Lập trình C++ cơ bản',
    author: 'Nguyễn Thanh Bình',
    publisher: 'Giáo dục',
    publishYear: 2024,
    description: 'Giáo trình nhập môn lập trình C++.',
    inventories: [
      {
        campusId: 'CS1',
        campusName: 'Cơ sở 1',
        totalCopies: 10,
        availableCopies: 5,
        inLibraryOnly: false,
      },
    ],
  },
  {
    id: 'BOOK002',
    title: 'Cấu trúc dữ liệu và giải thuật',
    author: 'Lê Minh Hoàng',
    publisher: 'Khoa học',
    publishYear: 2023,
    description: 'Kiến thức về cấu trúc dữ liệu và giải thuật.',
    inventories: [
      {
        campusId: 'CS1',
        campusName: 'Cơ sở 1',
        totalCopies: 5,
        availableCopies: 0,
        inLibraryOnly: false,
      },
    ],
  },
  {
    id: 'BOOK003',
    title: 'Cơ sở dữ liệu',
    author: 'Trần Văn Nam',
    publisher: 'Đại học Quốc gia',
    publishYear: 2024,
    description: 'Giới thiệu hệ quản trị cơ sở dữ liệu.',
    inventories: [
      {
        campusId: 'CS1',
        campusName: 'Cơ sở 1',
        totalCopies: 8,
        availableCopies: 3,
        inLibraryOnly: true,
      },
      {
        campusId: 'CS2',
        campusName: 'Cơ sở 2',
        totalCopies: 6,
        availableCopies: 2,
        inLibraryOnly: false,
      },
    ],
  },
  {
    id: 'BOOK004',
    title: 'Lập trình Python',
    author: 'Phạm Minh Tuấn',
    publisher: 'Thông tin và Truyền thông',
    publishYear: 2025,
    description: 'Hướng dẫn lập trình Python cơ bản.',
    inventories: [
      {
        campusId: 'CS2',
        campusName: 'Cơ sở 2',
        totalCopies: 7,
        availableCopies: 4,
        inLibraryOnly: false,
      },
    ],
  },
];

// Cập nhật số lượng sách còn tại một cơ sở
export function updateAvailableCopies(
  bookId: string,
  campusId: string,
  change: number,
): boolean {
  const book = mockBooks.find((item) => item.id === bookId);

  if (!book) {
    return false;
  }

  const inventory = book.inventories.find(
    (item) => item.campusId === campusId,
  );

  if (!inventory) {
    return false;
  }

  const nextValue = inventory.availableCopies + change;

  if (nextValue < 0 || nextValue > inventory.totalCopies) {
    return false;
  }

  inventory.availableCopies = nextValue;

  return true;
}

export function normalizeVietnamese(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .trim();
}

export function searchBooks(keyword: string): Book[] {
  const query = normalizeVietnamese(keyword);

  if (!query) {
    return [...mockBooks];
  }

  return mockBooks.filter((book) => {
    const searchableText = normalizeVietnamese(
      `${book.title} ${book.author} ${book.publisher}`,
    );

    return searchableText.includes(query);
  });
}

export function getBookById(id: string): Book | undefined {
  return mockBooks.find((book) => book.id === id);
}
