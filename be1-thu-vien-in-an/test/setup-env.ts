// Biến môi trường cho test: DB riêng, BE 2 giả, kho file trong RAM, tắt bộ lập lịch
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://smartlib:smartlib@localhost:5432/smartlib_be1_test';
process.env.BE2_MODE = 'fake';
process.env.STORAGE_MODE = 'memory';
process.env.AUTH_DEV_LOGIN = 'true';
process.env.SCHEDULER_ENABLED = 'false';
process.env.JWT_SECRET = 'test-secret';
process.env.SERVICE_TOKEN = 'test-service-token';
process.env.CLAMAV_HOST = '';
process.env.SOFFICE_BIN = '';

// Kịch bản in đầu cuối cần cả phần miễn phí lẫn phần trả tiền trong cùng luồng, nên giữ quy tắc hẹp
// (chỉ sinh viên, chỉ A4 đen trắng). Quy tắc thật đã chốt (mọi bạn đọc, mọi loại in) test ở 03-in-an/tests/mien-phi.spec.ts.
process.env.FREE_SHEETS_GROUPS = 'STUDENT';
process.env.FREE_SHEETS_ONLY_A4_BW = 'true';
