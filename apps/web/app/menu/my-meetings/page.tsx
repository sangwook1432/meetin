"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/ui/AppShell";
import { useAuth } from "@/context/AuthContext";
import { getMyMeetings } from "@/lib/api";

interface MyMeeting {
  meeting_id: number;
  title: string | null;
  status: string;
  meeting_type: string;
  chat_room_id: number | null;
  filled: { total: number; capacity: number };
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

export default function MyMeetingsPage() {
  const { user } = useAuth();
  const router = useRouter();
  const [meetings, setMeetings] = useState<MyMeeting[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) {
      router.replace("/login");
      return;
    }
    loadMeetings();
  }, [user]);

  async function loadMeetings() {
    try {
      setLoading(true);
      const data = await getMyMeetings();
      setMeetings(data.meetings);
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
          <h1 className="text-xl font-bold text-gray-900">참여한 미팅</h1>
        </div>

        {loading && (
          <div className="text-center py-12 text-gray-400">
            <p>불러오는 중...</p>
          </div>
        )}
        {error && (
          <div className="rounded-xl bg-red-50 p-4 text-sm text-red-600">{error}</div>
        )}

        {!loading && !error && meetings.length === 0 && (
          <div className="text-center py-16 text-gray-400">
            <div className="text-5xl mb-4">🤝</div>
            <p className="text-lg font-medium text-gray-500">참여 중인 미팅이 없습니다</p>
            <p className="text-sm mt-1">둘러보기에서 미팅에 참여해보세요!</p>
            <button
              onClick={() => router.push("/discover")}
              className="mt-4 rounded-xl bg-blue-600 px-6 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              둘러보기
            </button>
          </div>
        )}

        <div className="space-y-3">
          {meetings.map((m) => (
            <div
              key={m.meeting_id}
              className="rounded-2xl bg-white p-4 shadow-sm border border-gray-100"
            >
              <div className="flex items-start justify-between gap-2 mb-3">
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-gray-900 truncate">
                    {m.title || `미팅 #${m.meeting_id}`}
                  </p>
                  <p className="text-xs text-gray-400 mt-0.5">
                    {m.meeting_type === "TWO_BY_TWO" ? "2:2" : "3:3"} · {m.filled.total}/{m.filled.capacity}명
                  </p>
                </div>
                <span className={`text-xs px-2.5 py-1 rounded-full font-semibold flex-shrink-0 ${
                  STATUS_COLOR[m.status] ?? "bg-gray-100 text-gray-500"
                }`}>
                  {STATUS_LABEL[m.status] ?? m.status}
                </span>
              </div>

              <div className="flex gap-2">
                <button
                  onClick={() => router.push(`/meetings/${m.meeting_id}`)}
                  className="flex-1 rounded-xl bg-gray-100 py-2 text-sm font-medium text-gray-700 hover:bg-gray-200 transition-colors"
                >
                  미팅 상세
                </button>
                {m.chat_room_id && m.status === "CONFIRMED" && (
                  <button
                    onClick={() => router.push(`/chats/${m.chat_room_id}`)}
                    className="flex-1 rounded-xl bg-blue-600 py-2 text-sm font-medium text-white hover:bg-blue-700 transition-colors"
                  >
                    💬 채팅방
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
