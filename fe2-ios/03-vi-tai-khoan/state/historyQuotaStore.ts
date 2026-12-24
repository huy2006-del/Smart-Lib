import { useCallback, useEffect, useState } from 'react';
import { FineItem, FreeQuota, TransactionItem } from '../services/types';
import { fetchFines } from '../services/paymentsApi';
import { fetchFreeQuota, fetchTransactions } from '../services/historyQuotaApi';

export function useHistoryQuotaStore() {
  const [fines, setFines] = useState<FineItem[]>([]);
  const [transactions, setTransactions] = useState<TransactionItem[]>([]);
  const [quota, setQuota] = useState<FreeQuota | null>(null);
  const [loading, setLoading] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const [f, tx, q] = await Promise.all([fetchFines(), fetchTransactions(), fetchFreeQuota()]);
      setFines(f); setTransactions(tx); setQuota(q);
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { reload(); }, [reload]);
  return { fines, transactions, quota, loading, reload };
}
