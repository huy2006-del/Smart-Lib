import { useMutation } from "@tanstack/react-query";
import { sendAssistantMessage } from "../services/assistant.service";

export function useAssistant() {
    return useMutation({
        mutationFn: sendAssistantMessage,
        retry: false,
    });
}