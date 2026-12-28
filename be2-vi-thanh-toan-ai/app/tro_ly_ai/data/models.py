"""Bảng phần 03 Trợ lý AI (5 bảng pilot: chat_session, answer, feedback, ai_document, answer_source)."""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Text, UniqueConstraint, Uuid, func
from sqlmodel import Field, SQLModel

from app.core.mau_bang import cot_tao_luc as _now
from app.core.mau_bang import cot_thoi_diem as _ts
from app.core.mau_bang import cot_uuid as _uuid


class ChatSession(SQLModel, table=True):
    __tablename__ = "chat_session"

    id: uuid.UUID = _uuid()
    user_id: uuid.UUID = Field(nullable=False)
    started_at: datetime | None = Field(
        default=None,
        sa_column=Column(DateTime(timezone=True), nullable=False, server_default=func.now()),
    )
    ended_at: datetime | None = _ts(nullable=True)


class Answer(SQLModel, table=True):
    __tablename__ = "answer"

    id: uuid.UUID = _uuid()
    session_id: uuid.UUID = Field(
        sa_column=Column(Uuid, ForeignKey("chat_session.id", ondelete="CASCADE"), nullable=False)
    )
    question: str = Field(sa_column=Column(Text, nullable=False))
    response: str = Field(sa_column=Column(Text, nullable=False))
    created_at: datetime | None = _now()


class Feedback(SQLModel, table=True):
    __tablename__ = "feedback"

    id: uuid.UUID = _uuid()
    answer_id: uuid.UUID = Field(
        sa_column=Column(Uuid, ForeignKey("answer.id", ondelete="CASCADE"), nullable=False, unique=True)
    )
    helpful: bool = Field(sa_column=Column(Boolean, nullable=False))
    created_at: datetime | None = _now()


class AiDocument(SQLModel, table=True):
    __tablename__ = "ai_document"

    id: uuid.UUID = _uuid()
    title: str = Field(sa_column=Column(Text, nullable=False))
    version: str = Field(sa_column=Column(Text, nullable=False))
    valid_from: datetime = _ts(nullable=False)
    valid_to: datetime | None = _ts(nullable=True)
    storage_key: str = Field(sa_column=Column(Text, nullable=False))


class AnswerSource(SQLModel, table=True):
    __tablename__ = "answer_source"
    __table_args__ = (UniqueConstraint("answer_id", "document_id", name="uq_answer_source_pair"),)

    id: uuid.UUID = _uuid()
    answer_id: uuid.UUID = Field(sa_column=Column(Uuid, ForeignKey("answer.id", ondelete="CASCADE"), nullable=False))
    document_id: uuid.UUID = Field(
        sa_column=Column(Uuid, ForeignKey("ai_document.id", ondelete="RESTRICT"), nullable=False)
    )
