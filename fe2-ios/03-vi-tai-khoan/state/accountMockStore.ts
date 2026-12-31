import { useCallback, useMemo, useState } from "react";
import {
  BridgedFine,
  BridgedHistoryEntry,
  BridgedPayment,
  BridgedQuota,
  getBridgedFines,
  getBridgedHistory,
  getBridgedPayments,
  getBridgedQuota,
  PaymentChannel,
} from "../services/mockBridge";

export function useAccountMockStore() {
  const [incidentMode, setIncidentMode] = useState(false);
  const [fines, setFines] = useState<BridgedFine[]>(() => getBridgedFines());
  const [history] = useState<BridgedHistoryEntry[]>(() => getBridgedHistory());
  const payments = useMemo<Record<string, BridgedPayment>>(() => getBridgedPayments(), []);
  const quota: BridgedQuota = useMemo(() => getBridgedQuota(incidentMode), [incidentMode]);

  const [activePayment, setActivePayment] = useState<BridgedPayment | null>(() => payments.pending ?? null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const startPaymentWithKey = useCallback(
    (refType: "FINE" | "PRINT_JOB", refId: string, amount: number, channel: PaymentChannel) => {
      if (isSubmitting || activePayment?.status === "PENDING") return;
      setIsSubmitting(true);
      try {
        const base = payments.pending ?? payments.success;
        setActivePayment({
          id: base?.id ?? `pay-${refId}`,
          refType,
          refId,
          amount,
          channel,
          status: "PENDING",
          idempotencyKey: `${refType}:${refId}:${Date.now()}`,
          expiresAt: base?.expiresAt,
        });
      } finally {
        setIsSubmitting(false);
      }
    },
    [activePayment?.status, isSubmitting, payments],
  );

  const applyPollOutcome = useCallback(
    (outcome: "pending" | "success" | "failed" | "expired") => {
      const sample = payments[outcome];
      if (!sample) return;
      setActivePayment(sample);
      if (outcome === "success" && sample.refType === "FINE") {
        setFines((prev) => prev.map((f, idx) => (idx === 0 ? { ...f, status: "PAID" } : f)));
      }
    },
    [payments],
  );

  return {
    incidentMode,
    setIncidentMode,
    fines,
    history,
    quota,
    payments,
    activePayment,
    isSubmitting,
    startPaymentWithKey,
    applyPollOutcome,
  };
}
