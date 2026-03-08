"""
채팅방 API

엔드포인트
──────────────────────────────────────────────────────────────────────
GET  /chats                             내가 속한 채팅방 목록
GET  /chats/{room_id}                   메시지 폴링 (since_id)
POST /chats/{room_id}/messages          메시지 전송

POST /chats/{room_id}/leave             채팅방 나가기
  body: { "leave_type": "REPLACEMENT" | "FORFEIT" }
  - REPLACEMENT : 대체인원 초대 흐름으로 이동 (replacement.py 엔드포인트 사용)
                  — 이 엔드포인트에서는 PENDING 대기 상태임을 응답
  - FORFEIT      : 보증금 차감 후 즉시 나가기 (슬롯 비움, 미팅 RECRUITING 복귀)

POST /chats/{room_id}/cancel-proposal   미팅 취소 제안 (찬반 투표 시작)
POST /chats/{room_id}/cancel-vote       미팅 취소 투표 (accept/reject)
  body: { "accept": true }
  — 전원 동의 시 ChatRoom + Meeting 삭제, 보증금 환불

POST /chats/{room_id}/schedule          미팅 일정 제안 (날짜/시간/장소)
  body: { "scheduled_at": "ISO8601", "location": "...", "note": "..." }
POST /chats/{room_id}/schedule-vote     일정 동의 투표
  body: { "accept": true }
  — 전원 동의 시 MeetingSchedule 확정

GET  /chats/{room_id}/schedule          확정된 일정 조회

GET  /me/schedule                       내가 속한 CONFIRMED 미팅의 일정 목록
──────────────────────────────────────────────────────────────────────
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import delete, or_, select
from sqlalchemy.orm import Session

from app.core.deps import get_db, require_verified, get_current_user
from app.models.chat_message import ChatMessage
from app.models.chat_room import ChatRoom
from app.models.deposit import Deposit, DepositStatus
from app.models.meeting import Meeting, MeetingStatus
from app.models.meeting_schedule import MeetingSchedule
from app.models.meeting_slot import MeetingSlot
from app.models.user import User

router = APIRouter()


# ─────────────────────────────────────────────────────────────────
# 헬퍼
# ─────────────────────────────────────────────────────────────────

def _now() -> datetime:
    return datetime.now(timezone.utc)


def _ensure_user_in_room(db: Session, room_id: int, user_id: int) -> int:
    """
    chat_rooms → meeting_id → meeting_slots 에 user 가 있으면 접근 허용.
    return meeting_id
    """
    room = db.get(ChatRoom, room_id)
    if not room:
        raise HTTPException(status_code=404, detail="Chat room not found.")

    meeting_id = room.meeting_id
    exists = db.execute(
        select(MeetingSlot.id).where(
            MeetingSlot.meeting_id == meeting_id,
            MeetingSlot.user_id == user_id,
        )
    ).first()
    if not exists:
        raise HTTPException(status_code=403, detail="You are not a member of this chat room.")

    return meeting_id


def _post_system_message(db: Session, room_id: int, content: str) -> None:
    """시스템 메시지 (sender_user_id=0 으로 표시)"""
    msg = ChatMessage(
        room_id=room_id,
        sender_user_id=0,  # 시스템
        content=content,
        created_at=_now(),
    )
    db.add(msg)


# ─────────────────────────────────────────────────────────────────
# Pydantic
# ─────────────────────────────────────────────────────────────────

class ChatSendIn(BaseModel):
    content: str


class LeaveIn(BaseModel):
    leave_type: str  # "REPLACEMENT" | "FORFEIT"


class CancelVoteIn(BaseModel):
    accept: bool


class ScheduleIn(BaseModel):
    scheduled_at: str   # ISO 8601 문자열
    location: Optional[str] = None
    note: Optional[str] = None


class ScheduleVoteIn(BaseModel):
    accept: bool


# ─────────────────────────────────────────────────────────────────
# 1. 채팅방 목록
# ─────────────────────────────────────────────────────────────────

@router.get("/chats")
def list_chats(
    db: Session = Depends(get_db),
    user=Depends(require_verified),
):
    """내가 속한 meeting 들의 chat_room 리스트 (meeting_slots 기반)"""
    meeting_ids = db.execute(
        select(MeetingSlot.meeting_id).where(MeetingSlot.user_id == user.id)
    ).scalars().all()

    if not meeting_ids:
        return {"rooms": []}

    rooms = db.execute(
        select(ChatRoom).where(ChatRoom.meeting_id.in_(meeting_ids))
    ).scalars().all()

    # meeting title 같이 내려주기
    meetings = db.execute(
        select(Meeting).where(Meeting.id.in_([r.meeting_id for r in rooms]))
    ).scalars().all()
    m_by_id = {m.id: m for m in meetings}

    return {
        "rooms": [
            {
                "room_id": r.id,
                "meeting_id": r.meeting_id,
                "meeting_title": m_by_id.get(r.meeting_id, Meeting()).title,
                "meeting_status": m_by_id.get(r.meeting_id, Meeting()).status.value
                    if hasattr(m_by_id.get(r.meeting_id, Meeting()), "status") and
                       m_by_id.get(r.meeting_id, Meeting()).status
                    else None,
            }
            for r in rooms
        ]
    }


# ─────────────────────────────────────────────────────────────────
# 2. 메시지 폴링
# ─────────────────────────────────────────────────────────────────

@router.get("/chats/{room_id}")
def get_messages(
    room_id: int,
    since_id: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    db: Session = Depends(get_db),
    user=Depends(require_verified),
):
    """폴링: since_id 이후 메시지 가져오기"""
    _ensure_user_in_room(db, room_id, user.id)

    msgs = db.execute(
        select(ChatMessage)
        .where(ChatMessage.room_id == room_id, ChatMessage.id > since_id)
        .order_by(ChatMessage.id.asc())
        .limit(limit)
    ).scalars().all()

    return {
        "messages": [
            {
                "id": m.id,
                "room_id": m.room_id,
                "sender_user_id": m.sender_user_id,
                "content": m.content,
                "created_at": m.created_at,
            }
            for m in msgs
        ]
    }


# ─────────────────────────────────────────────────────────────────
# 3. 메시지 전송
# ─────────────────────────────────────────────────────────────────

@router.post("/chats/{room_id}/messages")
def send_message(
    room_id: int,
    payload: ChatSendIn,
    db: Session = Depends(get_db),
    user=Depends(require_verified),
):
    """메시지 전송"""
    _ensure_user_in_room(db, room_id, user.id)

    content = (payload.content or "").strip()
    if not content:
        raise HTTPException(status_code=400, detail="content is required.")

    msg = ChatMessage(
        room_id=room_id,
        sender_user_id=user.id,
        content=content,
        created_at=_now(),
    )
    db.add(msg)
    db.commit()
    db.refresh(msg)
    return {"id": msg.id}


# ─────────────────────────────────────────────────────────────────
# 4. 채팅방 나가기
# ─────────────────────────────────────────────────────────────────

@router.post("/chats/{room_id}/leave")
def leave_chat(
    room_id: int,
    payload: LeaveIn,
    db: Session = Depends(get_db),
    user=Depends(require_verified),
):
    """
    채팅방(CONFIRMED 미팅) 나가기.

    leave_type:
      REPLACEMENT  → 대체인원 초대 흐름 안내 (실제 slot 변경 없음)
                     클라이언트는 /meetings/{id}/replacement/request 호출
      FORFEIT      → 보증금 차감 즉시 나가기
                     - deposit.status = FORFEITED
                     - slot user_id = None, confirmed = False
                     - 미팅 status = RECRUITING 으로 복귀
                     - 시스템 메시지 게시
    """
    try:
        meeting_id = _ensure_user_in_room(db, room_id, user.id)

        meeting = db.execute(
            select(Meeting).where(Meeting.id == meeting_id).with_for_update()
        ).scalar_one_or_none()
        if not meeting:
            raise HTTPException(404, "Meeting not found")
        if meeting.status != MeetingStatus.CONFIRMED:
            raise HTTPException(409, "Chat-leave is only for CONFIRMED meetings. Use /meetings/{id}/leave for earlier stages.")

        leave_type = payload.leave_type.upper()
        if leave_type not in ("REPLACEMENT", "FORFEIT"):
            raise HTTPException(400, "leave_type must be REPLACEMENT or FORFEIT")

        if leave_type == "REPLACEMENT":
            # 대체인원 초대 흐름은 별도 엔드포인트에서 처리
            # 여기서는 안내만 반환
            return {
                "leave_type": "REPLACEMENT",
                "status": "pending_replacement",
                "message": "대체인원 초대 흐름을 시작하세요. POST /meetings/{meeting_id}/replacement/request",
                "meeting_id": meeting_id,
            }

        # ── FORFEIT: 보증금 차감 후 즉시 나가기 ──────────────────
        slots = db.execute(
            select(MeetingSlot)
            .where(MeetingSlot.meeting_id == meeting_id)
            .with_for_update()
        ).scalars().all()

        my_slot = next((s for s in slots if s.user_id == user.id), None)
        if not my_slot:
            raise HTTPException(403, "Not a member of this meeting")

        # 보증금 차감
        held_deposit = db.execute(
            select(Deposit).where(
                Deposit.meeting_id == meeting_id,
                Deposit.user_id == user.id,
                Deposit.status == DepositStatus.HELD,
            ).with_for_update()
        ).scalar_one_or_none()

        if held_deposit:
            held_deposit.status = DepositStatus.FORFEITED

        # 슬롯 비우기
        my_slot.user_id = None
        my_slot.confirmed = False

        # 호스트가 나가면 재할당
        remaining = [s.user_id for s in slots if s.user_id is not None and s.user_id != user.id]
        if meeting.host_user_id == user.id and remaining:
            meeting.host_user_id = remaining[0]

        # 미팅 상태 복귀 (CONFIRMED → RECRUITING)
        if remaining:
            meeting.status = MeetingStatus.RECRUITING
            # 남은 멤버들의 confirmed 리셋
            for s in slots:
                if s.user_id is not None:
                    s.confirmed = False
        else:
            # 아무도 없으면 삭제
            db.delete(meeting)
            db.commit()
            return {"left": True, "meeting_deleted": True}

        # 시스템 메시지
        _post_system_message(
            db, room_id,
            f"[시스템] {user.nickname or '멤버'}님이 보증금을 차감하고 나갔습니다. 미팅이 모집 중 상태로 돌아갑니다."
        )

        db.commit()
        return {
            "left": True,
            "leave_type": "FORFEIT",
            "meeting_status": meeting.status.value,
            "forfeited_amount": held_deposit.amount if held_deposit else 0,
        }

    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise


# ─────────────────────────────────────────────────────────────────
# 5. 미팅 취소 제안 + 투표
# ─────────────────────────────────────────────────────────────────

@router.post("/chats/{room_id}/cancel-proposal")
def cancel_proposal(
    room_id: int,
    db: Session = Depends(get_db),
    user=Depends(require_verified),
):
    """
    미팅 취소 제안 시작.
    시스템 메시지로 취소 투표 시작 공지 → 멤버들이 /cancel-vote 로 응답.
    투표 상태는 ChatMessage content 기반 파싱 없이 별도 집계.
    (간단 구현: 투표 상태를 채팅 메시지 + KV 형태로 관리)
    """
    meeting_id = _ensure_user_in_room(db, room_id, user.id)

    meeting = db.get(Meeting, meeting_id)
    if not meeting:
        raise HTTPException(404, "Meeting not found")
    if meeting.status != MeetingStatus.CONFIRMED:
        raise HTTPException(409, "Only CONFIRMED meetings can be cancelled via chat.")

    # 이미 진행중인 취소 투표가 있는지 확인 (type=CANCEL_VOTE 메시지)
    existing = db.execute(
        select(ChatMessage).where(
            ChatMessage.room_id == room_id,
            ChatMessage.sender_user_id == 0,
            ChatMessage.content.like("%[CANCEL_VOTE_START]%"),
        )
    ).first()

    # 이미 진행 중이면 중복 방지
    # 간단하게 최근 CANCEL_VOTE_START 이후 CANCEL_VOTE_END가 없으면 진행 중으로 간주

    slots = db.execute(
        select(MeetingSlot).where(
            MeetingSlot.meeting_id == meeting_id,
            MeetingSlot.user_id.is_not(None),
        )
    ).scalars().all()
    member_ids = [s.user_id for s in slots]
    member_count = len(member_ids)

    system_content = json.dumps({
        "type": "CANCEL_VOTE_START",
        "proposed_by": user.id,
        "proposer_nickname": user.nickname or f"User#{user.id}",
        "member_count": member_count,
        "votes": {},  # user_id → bool
    }, ensure_ascii=False)

    _post_system_message(
        db, room_id,
        f"[CANCEL_VOTE_START] {user.nickname or '멤버'}님이 미팅 취소를 제안했습니다. 모든 멤버가 동의하면 미팅이 취소됩니다."
    )
    # 구조화된 투표 메타 메시지 (파싱용)
    meta_msg = ChatMessage(
        room_id=room_id,
        sender_user_id=0,
        content=system_content,
        created_at=_now(),
    )
    db.add(meta_msg)
    db.commit()
    db.refresh(meta_msg)

    return {
        "vote_message_id": meta_msg.id,
        "member_count": member_count,
        "status": "voting",
    }


@router.post("/chats/{room_id}/cancel-vote")
def cancel_vote(
    room_id: int,
    payload: CancelVoteIn,
    db: Session = Depends(get_db),
    user=Depends(require_verified),
):
    """
    미팅 취소 투표.
    전원 accept=True 시 ChatRoom + Meeting 삭제, 보증금 전액 환불.
    """
    try:
        meeting_id = _ensure_user_in_room(db, room_id, user.id)

        meeting = db.execute(
            select(Meeting).where(Meeting.id == meeting_id).with_for_update()
        ).scalar_one_or_none()
        if not meeting:
            raise HTTPException(404, "Meeting not found")
        if meeting.status != MeetingStatus.CONFIRMED:
            raise HTTPException(409, "Only CONFIRMED meetings can vote on cancellation.")

        # 최신 CANCEL_VOTE_START 메타 메시지 가져오기
        meta_msg = db.execute(
            select(ChatMessage).where(
                ChatMessage.room_id == room_id,
                ChatMessage.sender_user_id == 0,
                ChatMessage.content.like("%CANCEL_VOTE_START%"),
                ChatMessage.content.like("%member_count%"),
            ).order_by(ChatMessage.id.desc()).limit(1)
        ).scalar_one_or_none()

        if not meta_msg:
            raise HTTPException(400, "No active cancel vote found. Start one with /cancel-proposal")

        try:
            vote_data = json.loads(meta_msg.content)
        except Exception:
            raise HTTPException(500, "Vote data corrupted")

        if vote_data.get("type") != "CANCEL_VOTE_START":
            raise HTTPException(400, "No active cancel vote found.")

        # 투표 기록
        votes: dict = vote_data.get("votes", {})
        votes[str(user.id)] = payload.accept

        # 메시지 업데이트 (content 갱신)
        vote_data["votes"] = votes
        meta_msg.content = json.dumps(vote_data, ensure_ascii=False)
        db.add(meta_msg)

        slots = db.execute(
            select(MeetingSlot).where(
                MeetingSlot.meeting_id == meeting_id,
                MeetingSlot.user_id.is_not(None),
            )
        ).scalars().all()
        member_ids = [str(s.user_id) for s in slots]
        member_count = len(member_ids)

        # 반대 투표 있으면 즉시 취소 거부
        if not payload.accept:
            _post_system_message(
                db, room_id,
                f"[시스템] {user.nickname or '멤버'}님이 미팅 취소에 반대했습니다. 취소가 철회됩니다."
            )
            # vote 초기화
            vote_data["type"] = "CANCEL_VOTE_REJECTED"
            meta_msg.content = json.dumps(vote_data, ensure_ascii=False)
            db.commit()
            return {"result": "rejected", "voted_by": user.id}

        # 전원 동의 여부
        voted_yes = [uid for uid, v in votes.items() if v is True]
        all_agreed = set(voted_yes) >= set(member_ids)

        if not all_agreed:
            db.commit()
            return {
                "result": "waiting",
                "agreed": len(voted_yes),
                "total": member_count,
            }

        # ── 전원 동의: 미팅 취소 처리 ──────────────────────────
        # 1) 보증금 전액 환불 (HELD → REFUND_PENDING)
        deposits = db.execute(
            select(Deposit).where(
                Deposit.meeting_id == meeting_id,
                Deposit.status == DepositStatus.HELD,
            ).with_for_update()
        ).scalars().all()

        for d in deposits:
            d.status = DepositStatus.REFUND_PENDING

        # 2) 시스템 메시지
        _post_system_message(
            db, room_id,
            "[시스템] 모든 멤버가 동의했습니다. 미팅이 취소되고 보증금은 환불 처리됩니다."
        )

        db.flush()

        # 3) Meeting 삭제 (cascade → slots, deposits, chat_room, messages 모두 삭제)
        db.delete(meeting)
        db.commit()

        return {"result": "cancelled", "refund_count": len(deposits)}

    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise


# ─────────────────────────────────────────────────────────────────
# 6. 미팅 일정 확정
# ─────────────────────────────────────────────────────────────────

@router.post("/chats/{room_id}/schedule")
def propose_schedule(
    room_id: int,
    payload: ScheduleIn,
    db: Session = Depends(get_db),
    user=Depends(require_verified),
):
    """
    미팅 일정 제안 (날짜/시간/장소 입력).
    시스템 메시지 + 투표 메타 메시지 생성.
    멤버들이 /schedule-vote 로 동의.
    """
    meeting_id = _ensure_user_in_room(db, room_id, user.id)

    meeting = db.get(Meeting, meeting_id)
    if not meeting or meeting.status != MeetingStatus.CONFIRMED:
        raise HTTPException(409, "Only CONFIRMED meetings can set a schedule.")

    try:
        scheduled_dt = datetime.fromisoformat(payload.scheduled_at)
    except ValueError:
        raise HTTPException(400, "Invalid scheduled_at format. Use ISO 8601.")

    slots = db.execute(
        select(MeetingSlot).where(
            MeetingSlot.meeting_id == meeting_id,
            MeetingSlot.user_id.is_not(None),
        )
    ).scalars().all()
    member_ids = [s.user_id for s in slots]
    member_count = len(member_ids)

    # 기존 SCHEDULE_VOTE_START 메시지 무효화
    old_vote = db.execute(
        select(ChatMessage).where(
            ChatMessage.room_id == room_id,
            ChatMessage.sender_user_id == 0,
            ChatMessage.content.like("%SCHEDULE_VOTE_START%"),
        ).order_by(ChatMessage.id.desc()).limit(1)
    ).scalar_one_or_none()

    if old_vote:
        try:
            old_data = json.loads(old_vote.content)
            old_data["type"] = "SCHEDULE_VOTE_SUPERSEDED"
            old_vote.content = json.dumps(old_data, ensure_ascii=False)
            db.add(old_vote)
        except Exception:
            pass

    vote_data = {
        "type": "SCHEDULE_VOTE_START",
        "proposed_by": user.id,
        "proposer_nickname": user.nickname or f"User#{user.id}",
        "scheduled_at": payload.scheduled_at,
        "location": payload.location,
        "note": payload.note,
        "member_count": member_count,
        "votes": {},
    }
    meta_msg = ChatMessage(
        room_id=room_id,
        sender_user_id=0,
        content=json.dumps(vote_data, ensure_ascii=False),
        created_at=_now(),
    )
    db.add(meta_msg)

    _post_system_message(
        db, room_id,
        f"[SCHEDULE_VOTE_START] {user.nickname or '멤버'}님이 일정을 제안했습니다.\n"
        f"📅 날짜: {payload.scheduled_at}\n"
        f"📍 장소: {payload.location or '미정'}\n"
        f"📝 {payload.note or ''}\n"
        "모든 멤버가 동의하면 일정이 확정됩니다."
    )

    db.commit()
    db.refresh(meta_msg)

    return {
        "vote_message_id": meta_msg.id,
        "member_count": member_count,
        "status": "voting",
    }


@router.post("/chats/{room_id}/schedule-vote")
def schedule_vote(
    room_id: int,
    payload: ScheduleVoteIn,
    db: Session = Depends(get_db),
    user=Depends(require_verified),
):
    """
    일정 제안 동의 투표.
    전원 accept=True 시 MeetingSchedule 생성/갱신.
    """
    try:
        meeting_id = _ensure_user_in_room(db, room_id, user.id)

        meeting = db.execute(
            select(Meeting).where(Meeting.id == meeting_id).with_for_update()
        ).scalar_one_or_none()
        if not meeting or meeting.status != MeetingStatus.CONFIRMED:
            raise HTTPException(409, "Only CONFIRMED meetings can vote on schedule.")

        # 최신 SCHEDULE_VOTE_START 메타 메시지
        meta_msg = db.execute(
            select(ChatMessage).where(
                ChatMessage.room_id == room_id,
                ChatMessage.sender_user_id == 0,
                ChatMessage.content.like("%SCHEDULE_VOTE_START%"),
                ChatMessage.content.like("%scheduled_at%"),
            ).order_by(ChatMessage.id.desc()).limit(1)
        ).scalar_one_or_none()

        if not meta_msg:
            raise HTTPException(400, "No active schedule vote found.")

        try:
            vote_data = json.loads(meta_msg.content)
        except Exception:
            raise HTTPException(500, "Vote data corrupted")

        if vote_data.get("type") != "SCHEDULE_VOTE_START":
            raise HTTPException(400, "No active schedule vote found.")

        votes: dict = vote_data.get("votes", {})
        votes[str(user.id)] = payload.accept
        vote_data["votes"] = votes
        meta_msg.content = json.dumps(vote_data, ensure_ascii=False)
        db.add(meta_msg)

        slots = db.execute(
            select(MeetingSlot).where(
                MeetingSlot.meeting_id == meeting_id,
                MeetingSlot.user_id.is_not(None),
            )
        ).scalars().all()
        member_ids = [str(s.user_id) for s in slots]
        member_count = len(member_ids)

        if not payload.accept:
            _post_system_message(
                db, room_id,
                f"[시스템] {user.nickname or '멤버'}님이 일정 제안에 반대했습니다."
            )
            vote_data["type"] = "SCHEDULE_VOTE_REJECTED"
            meta_msg.content = json.dumps(vote_data, ensure_ascii=False)
            db.commit()
            return {"result": "rejected"}

        voted_yes = [uid for uid, v in votes.items() if v is True]
        all_agreed = set(voted_yes) >= set(member_ids)

        if not all_agreed:
            db.commit()
            return {"result": "waiting", "agreed": len(voted_yes), "total": member_count}

        # ── 전원 동의: 일정 확정 ────────────────────────────────
        try:
            scheduled_dt = datetime.fromisoformat(vote_data["scheduled_at"])
        except Exception:
            raise HTTPException(500, "Corrupted scheduled_at in vote data")

        existing_schedule = db.execute(
            select(MeetingSchedule).where(MeetingSchedule.meeting_id == meeting_id)
        ).scalar_one_or_none()

        if existing_schedule:
            existing_schedule.scheduled_at = scheduled_dt
            existing_schedule.location = vote_data.get("location")
            existing_schedule.note = vote_data.get("note")
            existing_schedule.proposed_by = vote_data.get("proposed_by")
            existing_schedule.updated_at = _now()
        else:
            existing_schedule = MeetingSchedule(
                meeting_id=meeting_id,
                chat_room_id=room_id,
                proposed_by=vote_data.get("proposed_by"),
                scheduled_at=scheduled_dt,
                location=vote_data.get("location"),
                note=vote_data.get("note"),
                created_at=_now(),
                updated_at=_now(),
            )
            db.add(existing_schedule)

        vote_data["type"] = "SCHEDULE_VOTE_CONFIRMED"
        meta_msg.content = json.dumps(vote_data, ensure_ascii=False)

        _post_system_message(
            db, room_id,
            f"[시스템] 일정이 확정됐습니다! 📅 {vote_data['scheduled_at']} 📍 {vote_data.get('location') or '미정'}"
        )

        db.commit()
        db.refresh(existing_schedule)

        return {
            "result": "confirmed",
            "schedule_id": existing_schedule.id,
            "scheduled_at": existing_schedule.scheduled_at,
            "location": existing_schedule.location,
        }

    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise


# ─────────────────────────────────────────────────────────────────
# 7. 확정 일정 조회
# ─────────────────────────────────────────────────────────────────

@router.get("/chats/{room_id}/schedule")
def get_schedule(
    room_id: int,
    db: Session = Depends(get_db),
    user=Depends(require_verified),
):
    """채팅방의 확정된 일정 조회"""
    meeting_id = _ensure_user_in_room(db, room_id, user.id)

    schedule = db.execute(
        select(MeetingSchedule).where(MeetingSchedule.meeting_id == meeting_id)
    ).scalar_one_or_none()

    if not schedule:
        return {"schedule": None}

    meeting = db.get(Meeting, meeting_id)

    return {
        "schedule": {
            "id": schedule.id,
            "meeting_id": meeting_id,
            "meeting_title": meeting.title if meeting else None,
            "scheduled_at": schedule.scheduled_at,
            "location": schedule.location,
            "note": schedule.note,
            "updated_at": schedule.updated_at,
        }
    }


# ─────────────────────────────────────────────────────────────────
# 8. 내 미팅 일정 목록 (메뉴 > 나의 미팅 일정)
# ─────────────────────────────────────────────────────────────────

@router.get("/me/schedule")
def my_schedule(
    db: Session = Depends(get_db),
    user=Depends(get_current_user),
):
    """내가 속한 CONFIRMED 미팅들의 확정 일정 목록"""
    # 내가 속한 미팅 슬롯 조회
    my_meeting_ids = db.execute(
        select(MeetingSlot.meeting_id).where(MeetingSlot.user_id == user.id)
    ).scalars().all()

    if not my_meeting_ids:
        return {"schedules": []}

    # CONFIRMED 미팅만
    confirmed_meetings = db.execute(
        select(Meeting).where(
            Meeting.id.in_(my_meeting_ids),
            Meeting.status == MeetingStatus.CONFIRMED,
        )
    ).scalars().all()
    confirmed_ids = [m.id for m in confirmed_meetings]
    meeting_by_id = {m.id: m for m in confirmed_meetings}

    if not confirmed_ids:
        return {"schedules": []}

    schedules = db.execute(
        select(MeetingSchedule).where(MeetingSchedule.meeting_id.in_(confirmed_ids))
    ).scalars().all()

    result = []
    for s in schedules:
        m = meeting_by_id.get(s.meeting_id)
        room = db.execute(
            select(ChatRoom).where(ChatRoom.meeting_id == s.meeting_id)
        ).scalar_one_or_none()
        result.append({
            "schedule_id": s.id,
            "meeting_id": s.meeting_id,
            "meeting_title": m.title if m else None,
            "chat_room_id": room.id if room else None,
            "scheduled_at": s.scheduled_at,
            "location": s.location,
            "note": s.note,
            "updated_at": s.updated_at,
        })

    # 일정 빠른 순
    result.sort(key=lambda x: x["scheduled_at"] or datetime.min)

    return {"schedules": result}


# ─────────────────────────────────────────────────────────────────
# 9. 내가 참여한 미팅 목록 (메뉴 > 참여한 미팅)
# ─────────────────────────────────────────────────────────────────

@router.get("/me/meetings")
def my_meetings(
    db: Session = Depends(get_db),
    user=Depends(get_current_user),
):
    """내가 슬롯에 포함된 미팅 목록"""
    my_slots = db.execute(
        select(MeetingSlot).where(MeetingSlot.user_id == user.id)
    ).scalars().all()

    if not my_slots:
        return {"meetings": []}

    meeting_ids = [s.meeting_id for s in my_slots]
    meetings = db.execute(
        select(Meeting).where(Meeting.id.in_(meeting_ids))
    ).scalars().all()

    # 채팅방 맵
    rooms = db.execute(
        select(ChatRoom).where(ChatRoom.meeting_id.in_(meeting_ids))
    ).scalars().all()
    room_by_mid = {r.meeting_id: r for r in rooms}

    # 슬롯 맵 (filled 계산)
    all_slots = db.execute(
        select(MeetingSlot).where(MeetingSlot.meeting_id.in_(meeting_ids))
    ).scalars().all()
    slots_by_mid: dict[int, list] = {}
    for s in all_slots:
        slots_by_mid.setdefault(s.meeting_id, []).append(s)

    result = []
    for m in meetings:
        slots = slots_by_mid.get(m.id, [])
        room = room_by_mid.get(m.id)
        result.append({
            "meeting_id": m.id,
            "title": m.title,
            "status": m.status.value,
            "meeting_type": m.meeting_type.value,
            "chat_room_id": room.id if room else None,
            "filled": {
                "total": sum(1 for s in slots if s.user_id is not None),
                "capacity": len(slots),
            },
        })

    return {"meetings": result}
