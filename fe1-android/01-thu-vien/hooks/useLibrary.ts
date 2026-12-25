import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { libraryService } from "../services/library.service";
import { BookTitle } from "../types/library";

export const libraryKeys = {
  all: ["library"] as const,
  campuses: () => [...libraryKeys.all, "campuses"] as const,
  titles: (q: string, campusId: string) => [...libraryKeys.all, "titles", q, campusId] as const,
  loans: () => [...libraryKeys.all, "loans"] as const,
  reservations: () => [...libraryKeys.all, "reservations"] as const,
  fines: () => [...libraryKeys.all, "fines"] as const,
};

export const useCampuses = () =>
  useQuery({ queryKey: libraryKeys.campuses(), queryFn: () => libraryService.getCampuses() });

export const useSearchTitles = (q: string, campusId: string) =>
  useQuery({ queryKey: libraryKeys.titles(q, campusId), queryFn: () => libraryService.searchTitles(q, campusId) });

export const useMyLoans = () =>
  useQuery({ queryKey: libraryKeys.loans(), queryFn: () => libraryService.getMyLoans() });

export const useMyReservations = () =>
  useQuery({ queryKey: libraryKeys.reservations(), queryFn: () => libraryService.getMyReservations() });

export const useMyFines = () =>
  useQuery({ queryKey: libraryKeys.fines(), queryFn: () => libraryService.getMyFines() });

export function useBorrowBook() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ barcode }: { barcode: string }) => libraryService.borrowByBarcode(barcode),
    onSuccess: () => qc.invalidateQueries({ queryKey: libraryKeys.loans() }),
  });
}

export function useReturnLoan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ loanId, barcode }: { loanId: string; barcode: string }) =>
      libraryService.returnLoan(loanId, barcode),
    onSuccess: () => qc.invalidateQueries({ queryKey: libraryKeys.loans() }),
  });
}

export function useRenewLoan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (loanId: string) => libraryService.renewLoan(loanId),
    onSuccess: () => qc.invalidateQueries({ queryKey: libraryKeys.loans() }),
  });
}

export function useCreateReservation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (book: BookTitle) => libraryService.createReservation(book),
    onSuccess: () => qc.invalidateQueries({ queryKey: libraryKeys.reservations() }),
  });
}

export function useCancelReservation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => libraryService.cancelReservation(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: libraryKeys.reservations() }),
  });
}
