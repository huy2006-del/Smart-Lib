# 04-agent-su-co

Phía server cho agent tại cơ sở, máy in, chế độ in miễn phí khi sự cố, công tắc cục bộ, đồng bộ offline. UC-14, 15, 37, 45, 50.

- Agent xác thực bằng `Authorization: Agent <id>:<secret>`, khóa cấp khi `POST /admin/agents`.
- `GET /agent/offline-cache`: lệnh HELD + băm mã thẻ để in được khi server sập.
- Mã công tắc cục bộ lưu dạng băm scrypt (`domain/ma-cuc-bo.ts`), agent tải qua heartbeat và tự so khớp.
- `POST /agent/incidents/sync`: đồng bộ đợt sự cố bật cục bộ, chống trùng theo `local_id` và `event_id`.
- Phần mềm agent và adapter theo hãng máy in là dự án riêng, làm sau khảo sát máy in.
