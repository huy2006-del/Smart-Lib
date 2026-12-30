import { useState } from "react";
import type { PrintFile, PrintJob, PrintPaymentInfo } from "../types/printing";

export type PrintStep = "home" | "options" | "detail" | "qr" | "incident";

export function usePrintState() {
    const [screen, setScreen] = useState<PrintStep>("home");
    const [selectedFile, setSelectedFile] = useState<PrintFile | null>(null);
    const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
    const [selectedJobCode, setSelectedJobCode] = useState<string>("");
    const [selectedPaymentRef, setSelectedPaymentRef] = useState<string | null>(
        null
    );
    const [pendingPayment, setPendingPayment] =
        useState<PrintPaymentInfo | null>(null);

    function goHome() {
        setScreen("home");
    }

    function backToDetail() {
        if (selectedJobId) {
            setScreen("detail");
        } else {
            setScreen("home");
        }
    }

    function openOptions(file: PrintFile) {
        setSelectedFile(file);
        setScreen("options");
    }

    function openJobDetail(job: PrintJob) {
        setSelectedJobId(job.id);
        setSelectedJobCode(job.code);
        setSelectedPaymentRef(
            job.payment?.payment_ref ?? job.payment_ref ?? null
        );
        setPendingPayment(job.payment ?? null);
        setScreen("detail");
    }

    function openQr(jobId?: string) {
        setSelectedJobId(jobId ?? null);
        setScreen("qr");
    }

    function openIncident(job: PrintJob) {
        setSelectedJobId(job.id);
        setSelectedJobCode(job.code);
        setSelectedPaymentRef(
            job.payment?.payment_ref ?? job.payment_ref ?? null
        );
        setScreen("incident");
    }

    return {
        screen,
        selectedFile,
        selectedJobId,
        selectedJobCode,
        selectedPaymentRef,
        pendingPayment,
        setPendingPayment,
        goHome,
        backToDetail,
        openOptions,
        openJobDetail,
        openQr,
        openIncident,
    };
}
