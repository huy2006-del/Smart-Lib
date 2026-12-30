# TV1 FE-iOS — UC02 tuần 2

## Git và phạm vi
- Nhánh: `feat/fe2-uc02-week2`, worktree `.worktrees/fe2-week2`.
- Base main: `2848a1fee63eb188af9885f2578762037763aec2` (main tải tại thời điểm triển khai).
- PR #30 head `5d886f255de1b9044502776a68c66f5a32b95b99` là ancestor của base main; tái sử dụng nguyên nền Expo và UC02 đã merge.
- Checkout ban đầu vẫn ở master, giữ nguyên mọi thay đổi chưa commit; không stash, không ghi đè, không push/merge, không sửa main.
- Chỉ sửa FE2. `_layout.tsx` chỉ gộp import trùng, không thay navigator hoặc route nhóm.

## Hoàn thành và file thay đổi
- `03-vi-tai-khoan/screens/ProfileConsentScreen.tsx`: nền #F6F4EF, navy #1E3A5F, card/nút dùng lại, giới hạn bề rộng, Safe Area, cuộn dọc, vùng chạm checkbox; xóa quyền khi hết phiên.
- `03-vi-tai-khoan/components/ConsentUI.tsx`: card trắng bo 24, nút chính navy và nút phụ viền, trạng thái disabled/pressed và accessibility.
- `03-vi-tai-khoan/utils/avatar.ts`: lấy tối đa hai chữ cái cuối của tên, bỏ chú thích `(mẫu)`, chuẩn hóa Unicode và fallback tên rỗng.
- `03-vi-tai-khoan/services/profileConsent.ts`: dùng lại adapter/mock; bổ sung mock hết phiên, nhận HTTP 401 không có body code.
- `src/app/uc02-demo.tsx`: toolbar cuộn ngang, reset, đổi phiên bản, mất mạng một lần, quá hạn, hết phiên. Reset để phục hồi phiên/quyền.
- `src/app/_layout.tsx`: gộp import Expo Router để hết cảnh báo lint.
- `tests/uc02.test.cjs`: kiểm thử component bằng React renderer, mock native primitives và kiểm thử service/contract.
- `package.json`, `package-lock.json`: thêm dev dependency react-test-renderer tương thích React 19.3.0 và script `test:uc02`.
- `AGENTS.md`: file hướng dẫn do agents:setup sinh ra sau khi được cho phép; không chứa logic ứng dụng.
- Báo cáo này và phần cập nhật `SETUP-UC02.md`.

## Ba nhóm FR được xác minh
Không tìm thấy tài liệu đánh số FR chính thức trong phạm vi FE2; bảng dưới là ánh xạ ba nhóm chức năng UC02 theo màn hình/service hiện có, cần đối chiếu mã FR với đặc tả nhóm khi có.
1. Xem hồ sơ, mã bạn đọc, trạng thái, quyền mượn/in và lý do giới hạn.
2. Đọc và xác nhận đúng phiên bản; chỉ mở quyền dựa trên GET /me sau POST; chống bấm gửi trùng.
3. Để sau vẫn xem hồ sơ, chặn mượn/in khi chưa đồng ý; phiên bản mới yêu cầu xác nhận lại.

## Contract được đối chiếu bằng mã nguồn Backend
Đọc `be1-thu-vien-in-an/app/dinh_danh/api/routes.py`, `api/schemas.py`, `domain/ho_so.py`.
- GET `/me`: adapter đọc user, role, consent_required, consent_version, can_borrow, can_print, borrow_block_reasons; bỏ qua campus_ids/cards và trường ngoài phạm vi.
- POST `/me/consents`: body `{consent_version: string}`, HTTP 201 với `{accepted: true, consent_version}`; mismatch trả 422/CONSENT_VERSION_MISMATCH.
- Backend ghi idempotent theo user/version; UI khóa gửi bằng ref đồng bộ trước khi await. Mock giữ nguyên timestamp nếu gửi lại cùng version.
- Quá hạn chặn mượn nhưng không tự chặn in; trạng thái tài khoản không ACTIVE chặn cả hai.
- Tiếp tục dùng mock in-memory, không gọi Backend, không lưu consent bền vững. Chính sách DEMO không được dùng làm điều khoản chính thức trong API mode.

## Kiểm thử thủ công tuần 2 — cập nhật 2026-12-30
- Người dùng xác nhận đã kiểm thử UC02 trên Chrome mô phỏng iPhone 16 Pro Max: tất cả kịch bản mock PASS.
- Phạm vi kịch bản tuần 2: đồng ý, để sau, đổi phiên bản điều khoản, giới hạn quyền, mất mạng, hết phiên và chống gửi trùng.
- Kết quả thủ công do người dùng cung cấp; không có biên bản từng bước hoặc ảnh mới được đính kèm trong lần xác nhận này.
- Môi trường là Chrome mô phỏng thiết bị; kiểm tra native trên iPhone thật và iOS smoke vẫn còn chờ.

## Kiểm tra lại trước commit — 2026-12-30
- Đã xác minh Git top-level là `.worktrees/fe2-week2`, nhánh `feat/fe2-uc02-week2`.
- Đã rà soát diff các file đã sửa và nội dung component, helper, test mới; thay đổi nằm trong `fe2-ios/`, không đổi nghiệp vụ của thành viên khác hoặc navigation toàn nhóm.
- `git diff --check`: PASS, không lỗi whitespace. Git chỉ thông báo chuẩn hóa LF/CRLF cho lockfile.
- TypeScript, lint và test được chạy lại trong `fe2-ios/` của đúng worktree; kết quả bên dưới là lần kiểm tra lại trước commit.
- Commit cục bộ với tiêu đề tiếng Anh: `feat(ios): complete UC02 week 2 consent UI and tests`.
- Không push, không merge main, không commit trong checkout gốc.

## Kết quả kiểm tra
- `npx @expo/agent-cli typecheck`: PASS, không lỗi.
- `npx @expo/agent-cli lint`: PASS, không lỗi/cảnh báo sau khi gộp import.
- `node --test tests/uc02.test.cjs`: PASS 9/9.
- Bao phủ: để sau không POST, đồng ý và refresh quyền, double tap chỉ 1 POST, đổi version giữa đọc/gửi, overdue, tài khoản khóa/inactive, GET mất mạng và retry, POST mất mạng, POST hết phiên và callback, POST thành công/GET thất bại đóng quyền, contract/malformed response, timestamp idempotent, avatar Unicode/tên rỗng.
- Renderer cảnh báo deprecated; đây là kiểm thử component dùng native stubs, không phải kiểm thử layout hay thao tác trên thiết bị thật.
- `npx @expo/agent-cli smoke --ios`: server/bundler/iOS bundle PASS; FAIL boot-device vì Windows thiếu xcrun simctl. App/runtime/reload/screenshot iOS chưa kiểm tra được.
- Chrome headless: web bundle và hydrate chạy được, đã mở ảnh kiểm tra card/nút/chữ ở viewport hẹp; ảnh `.expo/uc02-mobile-final.png` (artifact local, không commit).
- Expo status: SDK 58.1.5, Expo Go compatible; chưa có thiết bị kết nối.
- `agents:setup --yes --agent codex` đã chạy theo xác nhận; bước Codex plugin list timeout, chưa cài được expo-overview. Tài liệu SDK58 đã tra và đọc cục bộ.
- Install báo 4 dependency audit findings (3 moderate, 1 high); chưa áp dụng nâng cấp ngoài phạm vi UC02.

## Demo và phần còn thiếu
Expo chạy detached tại http://localhost:8081/uc02-demo.
Từ thư mục fe2-ios của worktree: `npx @expo/agent-cli dev:logs` để xem log, `npx @expo/agent-cli dev:stop` để dừng.
Có thể mở Expo Go cùng mạng: `exp://192.168.25.1:8081/--/uc02-demo` (IP do Expo status cung cấp; tùy mạng máy).

Còn thiếu: kiểm tra trực tiếp iPhone/Safe Area/Dynamic Type, iOS smoke trên macOS hoặc thiết bị được hỗ trợ, đối chiếu pixel với link Figma thật và mã FR chính thức. Backend thật và điều khoản được phê duyệt chưa thuộc tuần 2. Không sửa navigation toàn nhóm.
