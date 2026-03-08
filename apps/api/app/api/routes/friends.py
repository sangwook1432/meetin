"""
친구 관계 API

- POST /friends/request       : 전화번호로 친구 신청
- GET  /friends               : 내 친구 목록 (ACCEPTED)
- GET  /friends/requests      : 받은 친구 신청 목록 (PENDING)
- POST /friends/respond       : 친구 신청 수락/거절
- DELETE /friends/{friend_id} : 친구 삭제
"""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.deps import get_db, get_current_user
from app.models.friendship import Friendship, FriendshipStatus
from app.models.user import User
from app.services.phone import phone_hmac_hash

router = APIRouter(prefix="/friends", tags=["friends"])


def _now() -> datetime:
    return datetime.now(timezone.utc)


# ── Pydantic 스키마 ────────────────────────────────────────────

class FriendRequestIn(BaseModel):
    phone: str  # 한국 번호 (010-XXXX-XXXX 등)


class FriendRespondIn(BaseModel):
    friendship_id: int
    accept: bool


class FriendOut(BaseModel):
    friendship_id: int
    friend_user_id: int
    nickname: str | None
    phone_last4: str
    status: str


# ── 헬퍼 ──────────────────────────────────────────────────────

def _get_friendship(db: Session, friendship_id: int, user_id: int) -> Friendship:
    f = db.get(Friendship, friendship_id)
    if not f:
        raise HTTPException(404, "Friendship not found")
    if f.requester_id != user_id and f.addressee_id != user_id:
        raise HTTPException(403, "Not your friendship")
    return f


# ── 엔드포인트 ─────────────────────────────────────────────────

@router.post("/request")
def request_friend(
    payload: FriendRequestIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """전화번호로 친구 신청"""
    from app.services.phone import normalize_phone_kr_to_e164

    try:
        e164 = normalize_phone_kr_to_e164(payload.phone)
    except ValueError:
        raise HTTPException(400, "Invalid phone number format")

    phone_hash = phone_hmac_hash(e164)

    target = db.execute(
        select(User).where(User.phone_hash == phone_hash)
    ).scalar_one_or_none()

    if not target:
        raise HTTPException(404, "User with that phone number not found")
    if target.id == user.id:
        raise HTTPException(400, "You cannot befriend yourself")

    # 이미 친구 관계 있는지 확인 (양방향)
    existing = db.execute(
        select(Friendship).where(
            or_(
                (Friendship.requester_id == user.id) & (Friendship.addressee_id == target.id),
                (Friendship.requester_id == target.id) & (Friendship.addressee_id == user.id),
            )
        )
    ).scalar_one_or_none()

    if existing:
        if existing.status == FriendshipStatus.ACCEPTED:
            raise HTTPException(409, "Already friends")
        if existing.status == FriendshipStatus.PENDING:
            raise HTTPException(409, "Friend request already pending")
        if existing.status == FriendshipStatus.REJECTED:
            # 거절됐으면 다시 신청 가능 — 상태 초기화
            existing.status = FriendshipStatus.PENDING
            existing.requester_id = user.id
            existing.addressee_id = target.id
            existing.updated_at = _now()
            db.add(existing)
            db.commit()
            db.refresh(existing)
            return {"friendship_id": existing.id, "status": existing.status.value}

    try:
        f = Friendship(
            requester_id=user.id,
            addressee_id=target.id,
            status=FriendshipStatus.PENDING,
            created_at=_now(),
            updated_at=_now(),
        )
        db.add(f)
        db.commit()
        db.refresh(f)
        return {"friendship_id": f.id, "status": f.status.value}
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Friend request already exists")


@router.get("")
def list_friends(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """내 친구 목록 (ACCEPTED)"""
    friendships = db.execute(
        select(Friendship).where(
            or_(
                Friendship.requester_id == user.id,
                Friendship.addressee_id == user.id,
            ),
            Friendship.status == FriendshipStatus.ACCEPTED,
        )
    ).scalars().all()

    result = []
    for f in friendships:
        friend_id = f.addressee_id if f.requester_id == user.id else f.requester_id
        friend = db.get(User, friend_id)
        if friend:
            result.append({
                "friendship_id": f.id,
                "friend_user_id": friend.id,
                "nickname": friend.nickname,
                "phone_last4": friend.phone_last4,
                "status": f.status.value,
            })

    return {"friends": result}


@router.get("/requests")
def list_friend_requests(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """내게 온 친구 신청 목록 (PENDING)"""
    friendships = db.execute(
        select(Friendship).where(
            Friendship.addressee_id == user.id,
            Friendship.status == FriendshipStatus.PENDING,
        )
    ).scalars().all()

    result = []
    for f in friendships:
        requester = db.get(User, f.requester_id)
        if requester:
            result.append({
                "friendship_id": f.id,
                "requester_user_id": requester.id,
                "nickname": requester.nickname,
                "phone_last4": requester.phone_last4,
                "created_at": f.created_at,
            })

    return {"requests": result}


@router.post("/respond")
def respond_friend_request(
    payload: FriendRespondIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """친구 신청 수락 / 거절"""
    f = _get_friendship(db, payload.friendship_id, user.id)

    if f.addressee_id != user.id:
        raise HTTPException(403, "You are not the addressee of this request")
    if f.status != FriendshipStatus.PENDING:
        raise HTTPException(409, f"Request is already {f.status.value}")

    f.status = FriendshipStatus.ACCEPTED if payload.accept else FriendshipStatus.REJECTED
    f.updated_at = _now()
    db.add(f)
    db.commit()

    return {"friendship_id": f.id, "status": f.status.value}


@router.delete("/{friend_id}")
def delete_friend(
    friend_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """친구 삭제 (ACCEPTED 상태인 친구 관계 제거)"""
    f = db.execute(
        select(Friendship).where(
            or_(
                (Friendship.requester_id == user.id) & (Friendship.addressee_id == friend_id),
                (Friendship.requester_id == friend_id) & (Friendship.addressee_id == user.id),
            ),
            Friendship.status == FriendshipStatus.ACCEPTED,
        )
    ).scalar_one_or_none()

    if not f:
        raise HTTPException(404, "Friend not found")

    db.delete(f)
    db.commit()
    return {"deleted": True}
