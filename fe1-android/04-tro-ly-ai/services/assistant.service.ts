import { env } from "../../src/shared/config/env";

import { mockSendMessage } from "../mocks/assistant.mock";

import type {
    AssistantRequest,
    AssistantResponse,
} from "../types/assistant";

export async function sendAssistantMessage(
    request: AssistantRequest
): Promise<AssistantResponse> {

    if (!request.message.trim()) {
        throw new Error("Vui lòng nhập câu hỏi.");
    }

    if (env.dataMode === "mock") {
        return mockSendMessage(request);
    }

    throw new Error("API trợ lý AI chưa sẵn sàng.");
}