import axios from "axios";

export function getApiErrorMessage(error: unknown): string {
    if (axios.isAxiosError(error)) {
        if (
            error.code === "ECONNABORTED" ||
            error.code === "ETIMEDOUT"
        ) {
            return "Kết nối quá thời gian chờ";
        }

        if (!error.response) {
            return "Không thể kết nối đến máy chủ";
        }

        switch (error.response.status) {
            case 400:
                return "Dữ liệu không hợp lệ";

            case 401:
                return "Phiên đăng nhập không hợp lệ";

            case 403:
                return "Bạn không có quyền thực hiện thao tác này";

            case 404:
                return "Không tìm thấy dữ liệu";

            case 429:
                return "Quá nhiều yêu cầu, vui lòng thử lại sau";

            default:
                return "Đã xảy ra lỗi khi xử lý yêu cầu";
        }
    }

    return "Đã xảy ra lỗi không xác định";
}