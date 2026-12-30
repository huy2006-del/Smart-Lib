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
    importFromGoogleDrive,
    releasePrintJobs,
    retryHoldPrintJob,
    submitIncidentReport,
    uploadAndMergeImages,
    uploadPrintFile,
} from "../services/printing.service";
import type {
    GoogleDriveImportPayload,
    IncidentReportPayload,
    LocalPickFile,
    PrintJobStatus,
    PrintQuotePayload,
    ReleaseJobsPayload,
} from "../types/printing";

const ACTIVE_JOB_STATUSES: PrintJobStatus[] = [
    "AWAITING_PAYMENT",
    "PENDING_HOLD",
    "HELD",
    "RELEASED",
    "PRINTING",
];

function isActiveJobStatus(status?: PrintJobStatus | null): boolean {
    return Boolean(status && ACTIVE_JOB_STATUSES.includes(status));
}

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
        // tu dong poll khi dang co lenh cho thanh toan / cho in / dang in
        refetchInterval: (query) => {
            const list = query.state.data;
            if (!list || list.length === 0) return false;
            const hasActive = list.some((j) => isActiveJobStatus(j.status));
            return hasActive ? 6000 : false;
        },
    });
}

export function usePrintJobDetail(jobId: string | null) {
    return useQuery({
        queryKey: ["printing", "job", jobId],
        queryFn: ({ signal }) => getPrintJobDetail(jobId!, signal),
        enabled: Boolean(jobId),
        // tu cap nhat trang thai lenh in khi chua ket thuc
        refetchInterval: (query) => {
            const job = query.state.data;
            if (!job) return false;
            return isActiveJobStatus(job.status) ? 4000 : false;
        },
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

export function useMergeImages() {
    return useMutation({
        mutationFn: ({
            files,
            originalName,
            onStep,
        }: {
            files: LocalPickFile[];
            originalName?: string;
            onStep?: (step: string) => void;
        }) => uploadAndMergeImages(files, originalName, onStep),
    });
}

export function useImportGoogleDrive() {
    return useMutation({
        mutationFn: ({
            payload,
            onStep,
        }: {
            payload: GoogleDriveImportPayload;
            onStep?: (step: string) => void;
        }) => importFromGoogleDrive(payload, onStep),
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

export function useRetryHoldPrintJob() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (jobId: string) => retryHoldPrintJob(jobId),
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
