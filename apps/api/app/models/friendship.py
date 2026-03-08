from __future__ import annotations

from datetime import datetime
from enum import Enum

from sqlalchemy import DateTime, Enum as SAEnum, ForeignKey, Integer, Index, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class FriendshipStatus(str, Enum):
    PENDING = "PENDING"    # 요청 보낸 상태
    ACCEPTED = "ACCEPTED"  # 수락됨
    REJECTED = "REJECTED"  # 거절됨
    BLOCKED = "BLOCKED"    # 차단


class Friendship(Base):
    __tablename__ = "friendships"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)

    # 요청 보낸 사람
    requester_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    # 요청 받은 사람
    addressee_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )

    status: Mapped[FriendshipStatus] = mapped_column(
        SAEnum(FriendshipStatus, name="friendship_status_enum"),
        nullable=False,
        default=FriendshipStatus.PENDING,
    )

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    __table_args__ = (
        # 같은 두 사람 사이에 중복 요청 방지
        UniqueConstraint("requester_id", "addressee_id", name="uq_friendship_pair"),
        Index("ix_friendship_requester_id", "requester_id"),
        Index("ix_friendship_addressee_id", "addressee_id"),
    )
