
export type ChatRole = "user" | "assistant";

export type ChatMessage = {
    id: string;
    role: "user" | "assistant";
    content: string;
    createdAt: string;
    feedback?: AssistantFeedback;
    recommendedBooks?: RecommendedBook[];
};
export interface AssistantRequest {
    message: string;
}

export interface AssistantResponse {
    reply: string;
    recommendedBooks?: RecommendedBook[];
}
export type RecommendedBook = {
    id: string;
    title: string;
    author: string;
    coverUrl?: string;
    availability: "available" | "unavailable" | "unknown";
    availabilityLabel: string;
};
export type AssistantFeedback = "helpful" | "unhelpful";