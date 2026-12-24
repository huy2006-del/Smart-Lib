export type PaymentProvider = 'MOMO' | 'VIETQR';
export type PaymentStatus = 'IDLE' | 'CREATING' | 'PENDING' | 'SUCCESS' | 'FAILED' | 'EXPIRED';
export type TargetType = 'FINE' | 'PRINT_JOB';

export interface FineItem {
  id: string;
  amount: number;
  reason: string;
  status: 'UNPAID' | 'PAID' | 'WAIVED';
  createdAt: string;
}

export interface PaymentIntent {
  id: string;
  targetType: TargetType;
  targetId: string;
  amount: number;
  provider: PaymentProvider;
  status: PaymentStatus;
  idempotencyKey: string;
  providerRef?: string;
  expiresAt: string;
  errorCode?: string;
}

export interface TransactionItem {
  id: string;
  type: 'FINE' | 'PRINT_JOB' | 'REFUND';
  refId: string;
  title: string;
  amount: number;
  status: 'PENDING' | 'SUCCESS' | 'FAILED' | 'EXPIRED' | 'PARTIAL' | 'AUTO_APPROVED' | 'APPROVED' | 'REJECTED';
  createdAt: string;
  note?: string;
}

export interface FreeQuota {
  yearMonth: string;
  granted: number;
  used: number;
  reserved: number;
  remaining: number;
  incidentFreeMode: boolean;
}
