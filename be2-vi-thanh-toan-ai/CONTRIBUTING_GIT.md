# Quy trình Git bắt buộc – Nhóm 7 (BE 2)

1. Luôn kéo `main` mới nhất trước khi làm: `git checkout main && git pull origin main`.
2. Tách nhánh riêng đúng quy ước (`feat/be2-w<tuần>-<tính-năng>`), **tuyệt đối không push thẳng vào `main`**.
3. Chỉ sửa file thuộc phạm vi của mình trong `be2-vi-thanh-toan-ai/`; không đụng code BE 1, FE hay thành viên khác.
4. Chia nhỏ commit thường xuyên, **tiêu đề commit bằng tiếng Anh** (ví dụ: `feat(be2): implement print price table CRUD`).
5. Trước khi tạo PR bắt buộc chạy xanh:
   - `uv run ruff format app tests scripts`
   - `uv run ruff check app tests scripts`
   - `uv run pytest -v`
6. Mở Pull Request vào `main`, viết mô tả ngắn (Phần việc → Đã làm kèm mã UC → Kiểm thử), gửi link PR lên nhóm để nhóm trưởng/PM review và merge (**không tự bấm Merge**).
