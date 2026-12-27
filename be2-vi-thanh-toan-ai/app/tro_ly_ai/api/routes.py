"""API Trợ lý AI nội bộ (TV5 sở hữu — bản chạy thật lưu phiên hỏi đáp trên DB cho demo Tuần 1)."""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.core.bao_mat import NguoiDung
from app.core.db import db

router = APIRouter(prefix="/assistant", tags=["03 Trợ lý AI (TV5)"])


class HoiTroLyReq(BaseModel):
    sessionId: uuid.UUID | None = None
    question: str = Field(min_length=2, max_length=2000)


@router.get("/documents", summary="UC-46 Danh sách tài liệu tri thức hiện hành cho Trợ lý AI")
def danh_sach_tai_lieu() -> list[dict[str, Any]]:
    return db.many(
        """SELECT id::text AS id, title, version, valid_from AS validFrom,
                  valid_to AS validTo, storage_key AS storageKey
           FROM ai_document
           WHERE valid_to IS NULL OR valid_to > now()
           ORDER BY valid_from DESC"""
    )


@router.post("/messages", status_code=201, summary="UC-20 Gửi câu hỏi tới Trợ lý AI (TV5 tích hợp RAG P2)")
def gui_cau_hoi(body: HoiTroLyReq, u: NguoiDung) -> dict[str, Any]:
    with db.atomic():
        if body.sessionId:
            session_id = str(body.sessionId)
            exists = db.one(
                "SELECT id FROM chat_session WHERE id = CAST(:id AS uuid) AND user_id = CAST(:u AS uuid)",
                {"id": session_id, "u": u.id},
            )
            if not exists:
                session_id = str(uuid.uuid4())
                db.exec(
                    "INSERT INTO chat_session (id, user_id) VALUES (CAST(:id AS uuid), CAST(:u AS uuid))",
                    {"id": session_id, "u": u.id},
                )
        else:
            session_id = str(uuid.uuid4())
            db.exec(
                "INSERT INTO chat_session (id, user_id) VALUES (CAST(:id AS uuid), CAST(:u AS uuid))",
                {"id": session_id, "u": u.id},
            )

        reply = (
            "Trợ lý AI Smart-Lib (bản nền Tuần 1) đã ghi nhận câu hỏi của bạn. "
            "TV5 sẽ tích hợp tìm kiếm RAG trên tài liệu nội bộ thư viện ở giai đoạn P2."
        )
        ans = db.one(
            """INSERT INTO answer (session_id, question, response)
               VALUES (CAST(:sid AS uuid), :q, :r)
               RETURNING id::text AS answerId, session_id::text AS sessionId,
                         question, response, created_at AS createdAt""",
            {"sid": session_id, "q": body.question, "r": reply},
        )
        assert ans is not None
        return ans
