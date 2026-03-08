"use client";

/**
 * /chats/[roomId] — 그룹 채팅방 페이지 (v2)
 *
 * 추가 기능:
 *   - 나가기 (보증금 차감 / 대체인원 초대)
 *   - 미팅 취소 제안 + 투표
 *   - 미팅 일정 제안 + 투표
 *   - 시스템 메시지 UI (sender_user_id === 0)
 */

import { useEffect, useRef, useState, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  getMessages,
  sendMessage,
  getToken,
  leaveChatRoom,
  cancelProposal,
  cancelVote,
  proposeSchedule,
  scheduleVote,
  getChatSchedule,
} from "@/lib/api";
import type { ChatMessage } from "@/types";
import { jwtDecode } from "jwt-decode";

function getCurrentUserId(): number | null {
  try {
    const token = getToken();
    if (!token) return null;
    const payload = jwtDecode<{ sub: string }>(token);
    return Number(payload.sub);
  } catch {
    return null;
  }
}

// ── 시스템 메시지 파싱 ─────────────────────────────────────
function tryParseJson(content: string): Record<string, unknown> | null {
  try {
    const obj = JSON.parse(content);
    if (typeof obj === "object" && obj !== null) return obj as Record<string, unknown>;
    return null;
  } catch {
    return null;
  }
}

function isSystemMsg(senderId: number) {
  return senderId === 0;
}

// ─────────────────────────────────────────────────────────

export default function ChatRoomPage() {
  const params = useParams();
  const router = useRouter();
  const roomId = Number(params.roomId);
  const myUserId = getCurrentUserId();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // 패널 상태
  const [showMenu, setShowMenu] = useState(false);
  const [showLeaveModal, setShowLeaveModal] = useState(false);
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);

  // 일정 폼
  const [scheduleDate, setScheduleDate] = useState("");
  const [scheduleLocation, setScheduleLocation] = useState("");
  const [scheduleNote, setScheduleNote] = useState("");

  // 확정 일정
  const [confirmedSchedule, setConfirmedSchedule] = useState<{
    scheduled_at: string; location: string | null; note: string | null;
  } | null>(null);

  const lastIdRef = useRef(0);
  const bottomRef = useRef<HTMLDivElement>(null);
  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // ── 메시지 fetch ──────────────────────────────────────────

  const fetchMessages = useCallback(async () => {
    try {
      const res = await getMessages(roomId, lastIdRef.current);
      if (res.messages.length > 0) {
        setMessages((prev) => [...prev, ...res.messages]);
        lastIdRef.current = res.messages[res.messages.length - 1].id;
        setError(null);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "메시지를 가져올 수 없습니다");
    }
  }, [roomId]);

  const fetchSchedule = useCallback(async () => {
    try {
      const res = await getChatSchedule(roomId);
      if (res.schedule) {
        setConfirmedSchedule({
          scheduled_at: res.schedule.scheduled_at,
          location: res.schedule.location,
          note: res.schedule.note,
        });
      }
    } catch {
      // 조용히 무시
    }
  }, [roomId]);

  useEffect(() => {
    fetchMessages();
    fetchSchedule();
  }, [fetchMessages, fetchSchedule]);

  useEffect(() => {
    pollingRef.current = setInterval(fetchMessages, 2000);
    return () => { if (pollingRef.current) clearInterval(pollingRef.current); };
  }, [fetchMessages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // ── 메시지 전송 ──────────────────────────────────────────

  const handleSend = async () => {
    const content = input.trim();
    if (!content || sending) return;
    setSending(true);
    try {
      await sendMessage(roomId, content);
      setInput("");
      await fetchMessages();
    } catch (e) {
      alert(e instanceof Error ? e.message : "전송 실패");
    } finally {
      setSending(false);
      textareaRef.current?.focus();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSend(); }
  };

  // ── 나가기 ─────────────────────────────────────────────

  async function handleLeave(type: "FORFEIT" | "REPLACEMENT") {
    if (type === "FORFEIT") {
      if (!confirm("보증금(10,000원)을 차감하고 나가시겠습니까? 이 작업은 취소할 수 없습니다.")) return;
    }
    setActionLoading(true);
    try {
      const res = await leaveChatRoom(roomId, type);
      if (type === "REPLACEMENT") {
        setSuccessMsg("대체인원 초대 흐름을 시작합니다. 미팅 상세 페이지에서 진행해주세요.");
        setShowLeaveModal(false);
        // 미팅 상세 이동은 사용자가 직접
      } else {
        if (res.meeting_deleted) {
          alert("모든 멤버가 나가 미팅이 삭제됐습니다.");
          router.replace("/discover");
        } else {
          setSuccessMsg("채팅방을 나갔습니다. 미팅이 모집 중 상태로 돌아갑니다.");
          router.replace("/menu/my-meetings");
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "나가기 실패");
    } finally {
      setActionLoading(false);
      setShowLeaveModal(false);
    }
  }

  // ── 미팅 취소 ──────────────────────────────────────────

  async function handleCancelProposal() {
    if (!confirm("미팅 취소를 제안하시겠습니까? 모든 멤버가 동의해야 취소됩니다.")) return;
    setActionLoading(true);
    setShowMenu(false);
    try {
      await cancelProposal(roomId);
      setSuccessMsg("취소 투표가 시작됐습니다. 채팅방을 확인하세요.");
      await fetchMessages();
    } catch (e) {
      setError(e instanceof Error ? e.message : "취소 제안 실패");
    } finally {
      setActionLoading(false);
    }
  }

  async function handleCancelVote(accept: boolean) {
    setActionLoading(true);
    try {
      const res = await cancelVote(roomId, accept);
      if (res.result === "cancelled") {
        alert("미팅이 취소되었습니다. 보증금이 환불 처리됩니다.");
        router.replace("/discover");
      } else if (res.result === "rejected") {
        setSuccessMsg("취소 투표가 철회됐습니다.");
      } else {
        setSuccessMsg(`투표 완료. ${res.agreed ?? 0}/${res.total ?? "?"}명 동의`);
      }
      await fetchMessages();
    } catch (e) {
      setError(e instanceof Error ? e.message : "투표 실패");
    } finally {
      setActionLoading(false);
    }
  }

  // ── 일정 제안 ──────────────────────────────────────────

  async function handleProposeSchedule(e: React.FormEvent) {
    e.preventDefault();
    if (!scheduleDate) return;
    setActionLoading(true);
    try {
      const isoDate = new Date(scheduleDate).toISOString();
      await proposeSchedule(roomId, {
        scheduled_at: isoDate,
        location: scheduleLocation || undefined,
        note: scheduleNote || undefined,
      });
      setSuccessMsg("일정 제안이 등록됐습니다. 채팅방에서 투표를 진행하세요.");
      setShowScheduleModal(false);
      setScheduleDate("");
      setScheduleLocation("");
      setScheduleNote("");
      await fetchMessages();
    } catch (e) {
      setError(e instanceof Error ? e.message : "일정 제안 실패");
    } finally {
      setActionLoading(false);
    }
  }

  async function handleScheduleVote(accept: boolean) {
    setActionLoading(true);
    try {
      const res = await scheduleVote(roomId, accept);
      if (res.result === "confirmed") {
        setSuccessMsg("일정이 확정됐습니다!");
        await fetchSchedule();
      } else if (res.result === "rejected") {
        setSuccessMsg("일정 투표가 거절됐습니다.");
      } else {
        setSuccessMsg(`투표 완료. ${res.result}`);
      }
      await fetchMessages();
    } catch (e) {
      setError(e instanceof Error ? e.message : "투표 실패");
    } finally {
      setActionLoading(false);
    }
  }

  // ─────────────────────────────────────────────────────────

  return (
    <div className="flex h-screen flex-col bg-gray-50">
      {/* 헤더 */}
      <div className="flex items-center gap-3 border-b border-gray-100 bg-white px-4 py-3 shadow-sm">
        <button
          onClick={() => router.back()}
          className="rounded-full p-1.5 text-gray-400 hover:bg-gray-100 transition-colors"
        >
          ←
        </button>
        <div className="flex-1 min-w-0">
          <h1 className="font-semibold text-gray-900 text-sm">그룹 채팅방</h1>
          <p className="text-xs text-gray-400">Room #{roomId}</p>
        </div>

        {/* 확정 일정 배지 */}
        {confirmedSchedule && (
          <div className="hidden sm:flex items-center gap-1 text-xs text-emerald-600 bg-emerald-50 rounded-lg px-2 py-1">
            <span>📅</span>
            <span className="truncate max-w-[120px]">
              {new Date(confirmedSchedule.scheduled_at).toLocaleDateString("ko-KR")}
              {confirmedSchedule.location && ` · ${confirmedSchedule.location}`}
            </span>
          </div>
        )}

        {/* 더보기 메뉴 */}
        <div className="relative">
          <button
            onClick={() => setShowMenu(!showMenu)}
            className="rounded-full p-1.5 text-gray-400 hover:bg-gray-100 transition-colors text-lg"
          >
            ⋮
          </button>
          {showMenu && (
            <div className="absolute right-0 top-full mt-1 w-48 rounded-xl bg-white shadow-lg border border-gray-100 z-50">
              <button
                onClick={() => { setShowMenu(false); setShowScheduleModal(true); }}
                className="w-full text-left px-4 py-3 text-sm text-gray-700 hover:bg-gray-50 rounded-t-xl"
              >
                📅 미팅 일정 제안
              </button>
              <button
                onClick={() => { setShowMenu(false); setShowLeaveModal(true); }}
                className="w-full text-left px-4 py-3 text-sm text-orange-600 hover:bg-orange-50"
              >
                🚪 채팅방 나가기
              </button>
              <button
                onClick={handleCancelProposal}
                disabled={actionLoading}
                className="w-full text-left px-4 py-3 text-sm text-red-600 hover:bg-red-50 rounded-b-xl disabled:opacity-50"
              >
                ❌ 미팅 취소 제안
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 알림 배너 */}
      {error && (
        <div className="bg-red-50 px-4 py-2 text-xs text-red-600 border-b border-red-100 flex justify-between">
          <span>⚠️ {error}</span>
          <button onClick={() => setError(null)}>✕</button>
        </div>
      )}
      {successMsg && (
        <div className="bg-emerald-50 px-4 py-2 text-xs text-emerald-700 border-b border-emerald-100 flex justify-between">
          <span>✓ {successMsg}</span>
          <button onClick={() => setSuccessMsg(null)}>✕</button>
        </div>
      )}

      {/* 메시지 목록 */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
        {messages.length === 0 ? (
          <div className="flex h-full items-center justify-center">
            <p className="text-sm text-gray-400">아직 메시지가 없습니다. 첫 인사를 건네보세요! 👋</p>
          </div>
        ) : (
          messages.map((msg) => (
            <MessageBubble
              key={msg.id}
              message={msg}
              isMe={msg.sender_user_id === myUserId}
              onCancelVote={handleCancelVote}
              onScheduleVote={handleScheduleVote}
              myUserId={myUserId}
            />
          ))
        )}
        <div ref={bottomRef} />
      </div>

      {/* 입력창 */}
      <div className="border-t border-gray-100 bg-white px-4 py-3">
        <div className="flex items-end gap-2">
          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="메시지를 입력하세요..."
            rows={1}
            className="flex-1 resize-none rounded-2xl border border-gray-200 bg-gray-50 px-4 py-2.5 text-sm text-gray-900 placeholder-gray-400 outline-none focus:border-blue-400 focus:bg-white transition-all max-h-32 overflow-y-auto"
            style={{ minHeight: "44px" }}
          />
          <button
            onClick={handleSend}
            disabled={!input.trim() || sending}
            className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40 active:scale-95 transition-all"
          >
            <SendIcon />
          </button>
        </div>
        <p className="mt-1.5 text-center text-xs text-gray-300">Enter 전송 · Shift+Enter 줄바꿈</p>
      </div>

      {/* 나가기 모달 */}
      {showLeaveModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white rounded-3xl p-6">
            <h2 className="text-lg font-bold text-gray-900 mb-2">채팅방 나가기</h2>
            <p className="text-sm text-gray-500 mb-6">
              미팅이 확정된 상태입니다. 나가기 방법을 선택해주세요.
            </p>
            <div className="space-y-3">
              <button
                onClick={() => handleLeave("REPLACEMENT")}
                disabled={actionLoading}
                className="w-full rounded-2xl bg-blue-50 p-4 text-left hover:bg-blue-100 transition-colors disabled:opacity-50"
              >
                <p className="font-semibold text-blue-700">👤 대체인원 초대</p>
                <p className="text-xs text-blue-500 mt-1">
                  대체 참가자를 초대합니다. 수락 전까지 나가기가 불가하며, 수락 시 보증금이 환급됩니다.
                </p>
              </button>
              <button
                onClick={() => handleLeave("FORFEIT")}
                disabled={actionLoading}
                className="w-full rounded-2xl bg-red-50 p-4 text-left hover:bg-red-100 transition-colors disabled:opacity-50"
              >
                <p className="font-semibold text-red-700">💸 보증금 차감 후 나가기</p>
                <p className="text-xs text-red-500 mt-1">
                  보증금(10,000원)을 포기하고 즉시 나갑니다. 미팅은 모집 중 상태로 돌아갑니다.
                </p>
              </button>
            </div>
            <button
              onClick={() => setShowLeaveModal(false)}
              className="mt-4 w-full rounded-2xl bg-gray-100 py-3 text-sm font-medium text-gray-700 hover:bg-gray-200 transition-colors"
            >
              취소
            </button>
          </div>
        </div>
      )}

      {/* 일정 제안 모달 */}
      {showScheduleModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white rounded-3xl p-6">
            <h2 className="text-lg font-bold text-gray-900 mb-4">📅 미팅 일정 제안</h2>
            <form onSubmit={handleProposeSchedule} className="space-y-4">
              <div>
                <label className="text-sm font-medium text-gray-700 block mb-1">날짜 & 시간 *</label>
                <input
                  type="datetime-local"
                  value={scheduleDate}
                  onChange={(e) => setScheduleDate(e.target.value)}
                  required
                  className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400"
                />
              </div>
              <div>
                <label className="text-sm font-medium text-gray-700 block mb-1">장소</label>
                <input
                  type="text"
                  value={scheduleLocation}
                  onChange={(e) => setScheduleLocation(e.target.value)}
                  placeholder="예: 홍대 A카페"
                  className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400"
                />
              </div>
              <div>
                <label className="text-sm font-medium text-gray-700 block mb-1">메모</label>
                <input
                  type="text"
                  value={scheduleNote}
                  onChange={(e) => setScheduleNote(e.target.value)}
                  placeholder="예: 2호선 홍대입구역 9번 출구 앞"
                  className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400"
                />
              </div>
              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowScheduleModal(false)}
                  className="flex-1 rounded-xl bg-gray-100 py-2.5 text-sm font-medium text-gray-700"
                >
                  취소
                </button>
                <button
                  type="submit"
                  disabled={actionLoading || !scheduleDate}
                  className="flex-1 rounded-xl bg-blue-600 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {actionLoading ? "제안 중..." : "제안하기"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── 말풍선 ────────────────────────────────────────────────

interface MessageBubbleProps {
  message: ChatMessage;
  isMe: boolean;
  myUserId: number | null;
  onCancelVote: (accept: boolean) => void;
  onScheduleVote: (accept: boolean) => void;
}

function MessageBubble({ message, isMe, myUserId, onCancelVote, onScheduleVote }: MessageBubbleProps) {
  const time = new Date(message.created_at).toLocaleTimeString("ko-KR", {
    hour: "2-digit", minute: "2-digit",
  });

  // 시스템 메시지
  if (isSystemMsg(message.sender_user_id)) {
    const json = tryParseJson(message.content);
    const type = json?.type as string | undefined;

    // 구조화된 투표 메타 메시지는 숨김 (텍스트 시스템 메시지만 표시)
    if (type && (type.includes("VOTE") || type.includes("SCHEDULE") || type.includes("CANCEL"))) {
      // 투표 메타 메시지: 투표 버튼 렌더
      const votes = (json?.votes ?? {}) as Record<string, boolean>;
      const memberCount = (json?.member_count ?? 0) as number;
      const agreedCount = Object.values(votes).filter(v => v === true).length;
      const hasVoted = myUserId !== null && String(myUserId) in votes;

      if (type === "CANCEL_VOTE_START") {
        return (
          <div className="flex justify-center">
            <div className="max-w-xs w-full rounded-2xl bg-red-50 border border-red-100 p-4 text-center">
              <p className="text-sm font-semibold text-red-700 mb-1">❌ 미팅 취소 투표</p>
              <p className="text-xs text-red-500 mb-3">
                {agreedCount}/{memberCount}명 동의
              </p>
              {!hasVoted && (
                <div className="flex gap-2">
                  <button onClick={() => onCancelVote(true)}
                    className="flex-1 rounded-xl bg-red-600 py-2 text-xs font-semibold text-white hover:bg-red-700">
                    동의
                  </button>
                  <button onClick={() => onCancelVote(false)}
                    className="flex-1 rounded-xl bg-gray-100 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-200">
                    반대
                  </button>
                </div>
              )}
              {hasVoted && <p className="text-xs text-gray-400">투표 완료</p>}
            </div>
          </div>
        );
      }

      if (type === "SCHEDULE_VOTE_START") {
        const scheduledAt = json?.scheduled_at as string;
        const location = json?.location as string | undefined;
        return (
          <div className="flex justify-center">
            <div className="max-w-xs w-full rounded-2xl bg-blue-50 border border-blue-100 p-4 text-center">
              <p className="text-sm font-semibold text-blue-700 mb-1">📅 일정 제안 투표</p>
              {scheduledAt && (
                <p className="text-xs text-blue-600 mb-1">
                  {new Date(scheduledAt).toLocaleString("ko-KR", { month:"long", day:"numeric", hour:"2-digit", minute:"2-digit" })}
                </p>
              )}
              {location && <p className="text-xs text-blue-500 mb-2">📍 {location}</p>}
              <p className="text-xs text-gray-400 mb-3">{agreedCount}/{memberCount}명 동의</p>
              {!hasVoted && (
                <div className="flex gap-2">
                  <button onClick={() => onScheduleVote(true)}
                    className="flex-1 rounded-xl bg-blue-600 py-2 text-xs font-semibold text-white hover:bg-blue-700">
                    동의
                  </button>
                  <button onClick={() => onScheduleVote(false)}
                    className="flex-1 rounded-xl bg-gray-100 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-200">
                    반대
                  </button>
                </div>
              )}
              {hasVoted && <p className="text-xs text-gray-400">투표 완료</p>}
            </div>
          </div>
        );
      }

      // 기타 구조화 메시지: 숨김
      return null;
    }

    // 일반 시스템 메시지 (텍스트)
    const displayContent = message.content
      .replace(/\[CANCEL_VOTE_START\]/g, "")
      .replace(/\[SCHEDULE_VOTE_START\]/g, "")
      .trim();

    if (!displayContent) return null;

    return (
      <div className="flex justify-center">
        <div className="max-w-xs rounded-2xl bg-gray-100 px-4 py-2.5 text-center">
          <p className="text-xs text-gray-500 whitespace-pre-wrap">{displayContent}</p>
          <span className="text-xs text-gray-300 mt-1 block">{time}</span>
        </div>
      </div>
    );
  }

  // 일반 사용자 메시지
  return (
    <div className={`flex items-end gap-2 ${isMe ? "flex-row-reverse" : "flex-row"}`}>
      {!isMe && (
        <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-gray-200 text-xs font-semibold text-gray-600">
          {message.sender_user_id}
        </div>
      )}
      <div className={`flex flex-col gap-1 max-w-[72%] ${isMe ? "items-end" : "items-start"}`}>
        <div className={`rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words ${
          isMe
            ? "rounded-br-sm bg-blue-600 text-white"
            : "rounded-bl-sm bg-white text-gray-900 border border-gray-100 shadow-sm"
        }`}>
          {message.content}
        </div>
        <span className="text-xs text-gray-400">{time}</span>
      </div>
    </div>
  );
}

function SendIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="h-5 w-5">
      <path d="M3.478 2.405a.75.75 0 00-.926.94l2.432 7.905H13.5a.75.75 0 010 1.5H4.984l-2.432 7.905a.75.75 0 00.926.94 60.519 60.519 0 0018.445-8.986.75.75 0 000-1.218A60.517 60.517 0 003.478 2.405z" />
    </svg>
  );
}
