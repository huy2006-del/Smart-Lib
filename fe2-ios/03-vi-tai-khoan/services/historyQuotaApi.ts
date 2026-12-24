import { FreeQuota, TransactionItem } from './types';
import { mockTransactions } from './mocks/historyMocks';
import { mockQuotaNormal } from './mocks/quotaMocks';

const USE_MOCK = true;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function fetchTransactions(): Promise<TransactionItem[]> {
  if (USE_MOCK) { await wait(350); return mockTransactions; }
  throw new Error('Connect BE 2 payment history API');
}

export async function fetchFreeQuota(): Promise<FreeQuota> {
  if (USE_MOCK) { await wait(250); return mockQuotaNormal; }
  throw new Error('Connect GET /me/free-quota');
}
