import { TransactionItem } from '../types';

export const mockTransactions: TransactionItem[] = [
  { id: 'tx-01', type: 'PRINT_JOB', refId: 'job-101', title: 'Lenh in (3 mien phi, 5 tinh phi)', amount: 4000, status: 'PENDING', createdAt: '2026-12-25T00:15:00+07:00' },
  { id: 'tx-02', type: 'FINE', refId: 'fine-201', title: 'Phi phat tre han sach', amount: 15000, status: 'SUCCESS', createdAt: '2026-12-24T14:20:00+07:00' },
  { id: 'tx-03', type: 'REFUND', refId: 'refund-301', title: 'Hoan tien ket giay (PARTIAL)', amount: 2000, status: 'AUTO_APPROVED', createdAt: '2026-12-22T09:40:00+07:00' },
];
