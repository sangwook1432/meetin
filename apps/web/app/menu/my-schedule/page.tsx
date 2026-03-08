"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/ui/AppShell";
import { useAuth } from "@/context/AuthContext";
import { getMySchedule } from "@/lib/api";

interface MySchedule {
  schedule_id: number;
  meeting_id: number;
  meeting_title: string | null;
  chat_room_id: number | null;
  scheduled_at: string;
  location: string | null;
  note: string | null;
  updated_at: string;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
  });
}

function getDDay(iso: string): string {
  const now = new Date();
  const target = new Date(iso);
  const diff = Math.ceil((target.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
  if (diff === 0) return "D-Day";
  if (diff > 0) return `D-${diff}`;
  return `D+${Math.abs(diff)}`;
}

export default function MySchedulePage() {
  const { user } = useAuth();
  const router = useRouter();
  const [schedules, setSchedules] = useState<MySchedule[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) {
      router.replace("/login");
      return;
    }
    loadSchedules();
  }, [user]);

  async function loadSchedules() {
    try {
      setLoading(true);
      const data = await getMySchedule();
      setSchedules(data.schedules);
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
          <h1 className="text-xl font-bold text-gray-900">나의 미팅 일정</h1>
        </div>

        {loading && (
          <div className="text-center py-12 text-gray-400">
            <p>불러오는 중...</p>
          </div>
        )}
        {error && (
          <div className="rounded-xl bg-red-50 p-4 text-sm text-red-600">{error}</div>
        )}

        {!loading && !error && schedules.length === 0 && (
          <div className="text-center py-16 text-gray-400">
            <div className="text-5xl mb-4">📅</div>
            <p className="text-lg font-medium text-gray-500">확정된 미팅 일정이 없습니다</p>
            <p className="text-sm mt-1">채팅방에서 일정을 확정하면 여기에 표시됩니다</p>
          </div>
        )}

        <div className="space-y-4">
          {schedules.map((s) => {
            const dday = getDDay(s.scheduled_at);
            const isPast = new Date(s.scheduled_at) < new Date();

            return (
              <div
                key={s.schedule_id}
                className={`rounded-2xl border p-5 shadow-sm ${
                  isPast ? "border-gray-100 bg-gray-50 opacity-70" : "border-blue-100 bg-white"
                }`}
              >
                {/* D-Day 뱃지 */}
                <div className="flex items-start justify-between mb-3">
                  <div className="flex-1 min-w-0">
                    <p className="font-bold text-gray-900 truncate">
                      {s.meeting_title || `미팅 #${s.meeting_id}`}
                    </p>
                  </div>
                  <span className={`ml-2 flex-shrink-0 rounded-xl px-3 py-1 text-sm font-black ${
                    isPast
                      ? "bg-gray-200 text-gray-500"
                      : dday === "D-Day"
                      ? "bg-red-500 text-white"
                      : "bg-blue-600 text-white"
                  }`}>
                    {dday}
                  </span>
                </div>

                {/* 일정 정보 */}
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-sm">
                    <span className="text-lg">📅</span>
                    <span className={isPast ? "text-gray-400" : "text-gray-700 font-medium"}>
                      {formatDate(s.scheduled_at)}
                    </span>
                  </div>
                  {s.location && (
                    <div className="flex items-center gap-2 text-sm">
                      <span className="text-lg">📍</span>
                      <span className={isPast ? "text-gray-400" : "text-gray-700"}>
                        {s.location}
                      </span>
                    </div>
                  )}
                  {s.note && (
                    <div className="flex items-start gap-2 text-sm">
                      <span className="text-lg mt-0.5">📝</span>
                      <span className="text-gray-500">{s.note}</span>
                    </div>
                  )}
                </div>

                {/* 채팅방 이동 버튼 */}
                {s.chat_room_id && !isPast && (
                  <button
                    onClick={() => router.push(`/chats/${s.chat_room_id}`)}
                    className="mt-4 w-full rounded-xl bg-blue-600 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 transition-colors"
                  >
                    💬 채팅방 이동
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </AppShell>
  );
}
