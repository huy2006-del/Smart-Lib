import { FineItem } from '../types';

export const mockFines: FineItem[] = [
  { id: 'fine-201', amount: 15000, reason: 'Tre han muon 3 ngay', status: 'UNPAID', createdAt: '2026-12-20T08:00:00+07:00' },
  { id: 'fine-202', amount: 5000, reason: 'Tre han muon 1 ngay', status: 'PAID', createdAt: '2026-11-12T10:30:00+07:00' },
  { id: 'fine-203', amount: 10000, reason: 'Mien theo quyet dinh', status: 'WAIVED', createdAt: '2026-10-05T15:00:00+07:00' },
];
