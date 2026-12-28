import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { libraryService, SearchFilterParams } from "../services/library.service";
import { BookTitle } from "../types/library";

export const libraryKeys = {
  all: ["library"] as const,
  titles: (f: SearchFilterParams) => [...libraryKeys.all, "titles", f] as const,
  loans: () => [...libraryKeys.all, "loans"] as const,
  fineSummary: () => [...libraryKeys.all, "fineSummary"] as const,
  reservations: () => [...libraryKeys.all, "reservations"] as const,
};

export const useSearchTitles = (filters: SearchFilterParams) =>
  useQuery({
    queryKey: libraryKeys.titles(filters),
    queryFn: () => libraryService.searchTitles(filters),
  });

export const useMyLoans = () =>
  useQuery({ queryKey: libraryKeys.loans(), queryFn: () => libraryService.getMyLoans() });

export const useFineSummary = () =>
  useQuery({ queryKey: libraryKeys.fineSummary(), queryFn: () => libraryService.getFineSummary() });

export const useMyReservations = () =>
  useQuery({
    queryKey: libraryKeys.reservations(),
    queryFn: () => libraryService.getMyReservations(),
  });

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
    mutationFn: ({ book, campusCode }: { book: BookTitle; campusCode?: string }) =>
      libraryService.createReservation(book, campusCode),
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
