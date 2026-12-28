import type {
    AssistantRequest,
    AssistantResponse,
} from "../types/assistant";

export async function mockSendMessage(
    request: AssistantRequest
): Promise<AssistantResponse> {

    await new Promise((resolve) => setTimeout(resolve, 1000));

    const message = request.message.toLowerCase().trim();
    if (request.message.toLowerCase().includes("giải thuật")) {
        return {
            reply: "Bạn có thể tham khảo hai cuốn sách sau:",

            recommendedBooks: [
                {
                    id: "mock-book-1",
                    title: "Cấu trúc dữ liệu và giải thuật",
                    author: "Đỗ Xuân Lôi",
                    availability: "available",
                    availabilityLabel: "CS1 còn 3",
                },
                {
                    id: "mock-book-2",
                    title: "Nhập môn giải thuật",
                    author: "Cormen và cộng sự",
                    availability: "unavailable",
                    availabilityLabel: "CS1 hết sách",
                },
            ],
        };
    }
    if (message.includes("mượn")) {
        return {
            reply: "Bạn có thể xem danh sách sách đang mượn tại mục Thư viện.",
        };
    }

    if (message.includes("in")) {
        return {
            reply: "Bạn có thể tải tài liệu và tạo lệnh in tại mục In ấn.",
        };
    }

    if (message.includes("phạt")) {
        return {
            reply: "Bạn có thể kiểm tra khoản phí phạt tại mục Thư viện.",
        };
    }

    return {
        reply: "Xin chào! Tôi có thể hỗ trợ bạn về thư viện, mượn trả sách và in ấn.",
    };
}