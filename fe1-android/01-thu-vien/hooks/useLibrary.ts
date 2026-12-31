import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { libraryService, SearchFilterParams } from "../services/library.service";
import { BookTitle } from "../types/library";

export const libraryKeys = {
  all: ["library"] as const,
  titles: (f: SearchFilterParams) => [...libraryKeys.all, "titles", f] as const,
  titleDetail: (id: string) => [...libraryKeys.all, "titleDetail", id] as const,
  loans: () => [...libraryKeys.all, "loans"] as const,
  history: () => [...libraryKeys.all, "history"] as const,
  fineSummary: () => [...libraryKeys.all, "fineSummary"] as const,
  reservations: () => [...libraryKeys.all, "reservations"] as const,
  favorites: (userId: string) => [...libraryKeys.all, "favorites", userId] as const,
};

export const useSearchTitles = (filters: SearchFilterParams) =>
  useQuery({
    queryKey: libraryKeys.titles(filters),
    queryFn: () => libraryService.searchTitles(filters),
  });

export const useTitleDetail = (titleId: string) =>
  useQuery({
    queryKey: libraryKeys.titleDetail(titleId),
    queryFn: () => libraryService.getTitleById(titleId),
    enabled: Boolean(titleId),
  });

export const useMyLoans = () =>
  useQuery({
    queryKey: libraryKeys.loans(),
    queryFn: () => libraryService.getMyLoans(),
  });

export const useMyLoanHistory = () =>
  useQuery({
    queryKey: libraryKeys.history(),
    queryFn: () => libraryService.getLoanHistory(),
  });

export const useFineSummary = () =>
  useQuery({
    queryKey: libraryKeys.fineSummary(),
    queryFn: () => libraryService.getFineSummary(),
  });

export const useMyReservations = () =>
  useQuery({
    queryKey: libraryKeys.reservations(),
    queryFn: () => libraryService.getMyReservations(),
  });

export const useFavoriteBooks = (userId: string) =>
  useQuery({
    queryKey: libraryKeys.favorites(userId),
    queryFn: () => libraryService.getFavoriteBooks(userId),
  });

export function useToggleFavorite(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (titleId: string) => libraryService.toggleFavoriteBook(userId, titleId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: libraryKeys.favorites(userId) });
    },
  });
}

export function useBorrowBook() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ barcode }: { barcode: string }) => libraryService.borrowByBarcode(barcode),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: libraryKeys.loans() });
      qc.invalidateQueries({ queryKey: libraryKeys.all });
    },
  });
}

export function useReturnLoan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ loanId, barcode }: { loanId: string; barcode: string }) =>
      libraryService.returnLoan(loanId, barcode),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: libraryKeys.loans() });
      qc.invalidateQueries({ queryKey: libraryKeys.history() });
      qc.invalidateQueries({ queryKey: libraryKeys.all });
    },
  });
}

export function useRenewLoan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (loanId: string) => libraryService.renewLoan(loanId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: libraryKeys.loans() });
    },
  });
}

export function useCreateReservation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ book, pickupCampusId }: { book: BookTitle; pickupCampusId: string }) =>
      libraryService.createReservation(book, pickupCampusId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: libraryKeys.reservations() });
      qc.invalidateQueries({ queryKey: libraryKeys.all });
    },
  });
}

export function useCancelReservation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => libraryService.cancelReservation(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: libraryKeys.reservations() });
      qc.invalidateQueries({ queryKey: libraryKeys.all });
    },
  });
}
