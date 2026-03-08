"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/ui/AppShell";
import { useAuth } from "@/context/AuthContext";
import { listChats } from "@/lib/api";

interface ChatRoom {
  room_id: number;
  meeting_id: number;
  meeting_title: string | null;
  meeting_status: string | null;
}

const STATUS_LABEL: Record<string, string> = {
  RECRUITING: "모집중",
  FULL: "정원 충족",
  WAITING_CONFIRM: "확인 대기",
  CONFIRMED: "확정",
  CANCELLED: "취소됨",
};

const STATUS_COLOR: Record<string, string> = {
  RECRUITING: "bg-blue-100 text-blue-700",
  FULL: "bg-yellow-100 text-yellow-700",
  WAITING_CONFIRM: "bg-orange-100 text-orange-700",
  CONFIRMED: "bg-emerald-100 text-emerald-700",
  CANCELLED: "bg-gray-100 text-gray-500",
};

export default function ChatsPage() {
  const { user } = useAuth();
  const router = useRouter();
  const [rooms, setRooms] = useState<ChatRoom[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) {
      router.replace("/login");
      return;
    }
    loadRooms();
  }, [user]);

  async function loadRooms() {
    try {
      setLoading(true);
      const data = await listChats();
      setRooms(data.rooms as ChatRoom[]);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "불러오기 실패");
    } finally {
      setLoading(false);
    }
  }

  if (!user) return null;

  return (
    <AppShell>
      <div className="mx-auto max-w-lg px-4 py-6">
        <div className="flex items-center gap-2 mb-6">
          <button onClick={() => router.back()} className="text-gray-400 hover:text-gray-600 text-lg">‹</button>
          <h1 className="text-xl font-bold text-gray-900">내 채팅방</h1>
        </div>

        {loading && (
          <div className="text-center py-12 text-gray-400">
            <div className="text-4xl mb-3">💬</div>
            <p>불러오는 중...</p>
          </div>
        )}

        {error && (
          <div className="rounded-xl bg-red-50 p-4 text-sm text-red-600">{error}</div>
        )}

        {!loading && !error && rooms.length === 0 && (
          <div className="text-center py-16 text-gray-400">
            <div className="text-5xl mb-4">💬</div>
            <p className="text-lg font-medium text-gray-500">참여 중인 채팅방이 없습니다</p>
            <p className="text-sm mt-1">미팅이 확정되면 자동으로 채팅방이 생성됩니다</p>
          </div>
        )}

        <div className="space-y-3">
          {rooms.map((room) => (
            <button
              key={room.room_id}
              onClick={() => router.push(`/chats/${room.room_id}`)}
              className="w-full flex items-center gap-4 rounded-2xl bg-white p-4 shadow-sm border border-gray-100 hover:border-blue-200 hover:shadow-md transition-all text-left"
            >
              <div className="h-12 w-12 rounded-full bg-blue-100 flex items-center justify-center text-xl flex-shrink-0">
                💬
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-gray-900 truncate">
                  {room.meeting_title || `미팅 #${room.meeting_id}`}
                </p>
                <p className="text-xs text-gray-400 mt-0.5">채팅방 #{room.room_id}</p>
              </div>
              {room.meeting_status && (
                <span className={`text-xs px-2 py-0.5 rounded-full font-medium flex-shrink-0 ${
                  STATUS_COLOR[room.meeting_status] ?? "bg-gray-100 text-gray-500"
                }`}>
                  {STATUS_LABEL[room.meeting_status] ?? room.meeting_status}
                </span>
              )}
              <span className="text-gray-300 flex-shrink-0">›</span>
            </button>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
