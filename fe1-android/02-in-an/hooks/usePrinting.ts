import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
    cancelPrintJob,
    createPrintJob,
    getActiveIncident,
    getCampuses,
    getCurrentWifiCampus,
    getFreeQuota,
    getMyPrintJobs,
    getPrintJobDetail,
    getPrintQuote,
    releasePrintJobs,
    submitIncidentReport,
    uploadPrintFile,
} from "../services/printing.service";
import type {
    IncidentReportPayload,
    LocalPickFile,
    PrintQuotePayload,
    ReleaseJobsPayload,
} from "../types/printing";

export function useCampuses() {
    return useQuery({
        queryKey: ["printing", "campuses"],
        queryFn: ({ signal }) => getCampuses(signal),
    });
}

export function useCurrentWifiCampus() {
    return useQuery({
        queryKey: ["printing", "wifi-campus"],
        queryFn: ({ signal }) => getCurrentWifiCampus(signal),
    });
}

export function useFreeQuota() {
    return useQuery({
        queryKey: ["printing", "free-quota"],
        queryFn: ({ signal }) => getFreeQuota(signal),
    });
}

export function useActiveIncident(campusId: string) {
    return useQuery({
        queryKey: ["printing", "incident", campusId],
        queryFn: ({ signal }) => getActiveIncident(campusId, signal),
        enabled: Boolean(campusId),
    });
}

export function useMyPrintJobs(status?: string) {
    return useQuery({
        queryKey: ["printing", "jobs", status ?? "all"],
        queryFn: ({ signal }) => getMyPrintJobs(status, signal),
    });
}

export function usePrintJobDetail(jobId: string | null) {
    return useQuery({
        queryKey: ["printing", "job", jobId],
        queryFn: ({ signal }) => getPrintJobDetail(jobId!, signal),
        enabled: Boolean(jobId),
    });
}

export function useUploadPrintFile() {
    return useMutation({
        mutationFn: ({
            file,
            onStep,
        }: {
            file: LocalPickFile;
            onStep?: (step: string) => void;
        }) => uploadPrintFile(file, onStep),
    });
}

export function usePrintQuote() {
    return useMutation({
        mutationFn: (payload: PrintQuotePayload) => getPrintQuote(payload),
    });
}

export function useCreatePrintJob() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({
            quoteId,
            idemKey,
        }: {
            quoteId: string;
            idemKey: string;
        }) => createPrintJob(quoteId, idemKey),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["printing", "jobs"] });
            queryClient.invalidateQueries({
                queryKey: ["printing", "free-quota"],
            });
        },
    });
}

export function useCancelPrintJob() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (jobId: string) => cancelPrintJob(jobId),
        onSuccess: (_data, jobId) => {
            queryClient.invalidateQueries({ queryKey: ["printing", "jobs"] });
            queryClient.invalidateQueries({
                queryKey: ["printing", "job", jobId],
            });
            queryClient.invalidateQueries({
                queryKey: ["printing", "free-quota"],
            });
        },
    });
}

export function useReleasePrintJobs() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({
            payload,
            idemKey,
        }: {
            payload: ReleaseJobsPayload;
            idemKey: string;
        }) => releasePrintJobs(payload, idemKey),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["printing", "jobs"] });
            queryClient.invalidateQueries({ queryKey: ["printing", "job"] });
            queryClient.invalidateQueries({
                queryKey: ["printing", "free-quota"],
            });
        },
    });
}

export function useReportIncident() {
    return useMutation({
        mutationFn: (payload: IncidentReportPayload) =>
            submitIncidentReport(payload),
    });
}
