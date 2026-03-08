"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/ui/AppShell";
import { useAuth } from "@/context/AuthContext";
import {
  listFriends,
  listFriendRequests,
  requestFriend,
  respondFriendRequest,
  deleteFriend,
} from "@/lib/api";

interface Friend {
  friendship_id: number;
  friend_user_id: number;
  nickname: string | null;
  phone_last4: string;
  status: string;
}

interface FriendRequest {
  friendship_id: number;
  requester_user_id: number;
  nickname: string | null;
  phone_last4: string;
  created_at: string;
}

type Tab = "friends" | "requests";

export default function FriendsPage() {
  const { user } = useAuth();
  const router = useRouter();

  const [tab, setTab] = useState<Tab>("friends");
  const [friends, setFriends] = useState<Friend[]>([]);
  const [requests, setRequests] = useState<FriendRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // 친구 신청 폼
  const [phone, setPhone] = useState("");
  const [sending, setSending] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);

  useEffect(() => {
    if (!user) {
      router.replace("/login");
      return;
    }
    loadData();
  }, [user]);

  async function loadData() {
    try {
      setLoading(true);
      const [fr, req] = await Promise.all([listFriends(), listFriendRequests()]);
      setFriends(fr.friends);
      setRequests(req.requests);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "불러오기 실패");
    } finally {
      setLoading(false);
    }
  }

  async function handleAddFriend(e: React.FormEvent) {
    e.preventDefault();
    if (!phone.trim()) return;
    setSending(true);
    setError(null);
    setSuccess(null);
    try {
      await requestFriend(phone.trim());
      setSuccess("친구 신청을 보냈습니다!");
      setPhone("");
      setShowAddForm(false);
      await loadData();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "친구 신청 실패");
    } finally {
      setSending(false);
    }
  }

  async function handleRespond(friendship_id: number, accept: boolean) {
    try {
      await respondFriendRequest(friendship_id, accept);
      setSuccess(accept ? "친구 요청을 수락했습니다!" : "친구 요청을 거절했습니다");
      await loadData();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "처리 실패");
    }
  }

  async function handleDelete(friend_user_id: number) {
    if (!confirm("친구를 삭제하시겠습니까?")) return;
    try {
      await deleteFriend(friend_user_id);
      setSuccess("친구를 삭제했습니다");
      await loadData();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "삭제 실패");
    }
  }

  if (!user) return null;

  return (
    <AppShell>
      <div className="mx-auto max-w-lg px-4 py-6">
        {/* 헤더 */}
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-2">
            <button onClick={() => router.back()} className="text-gray-400 hover:text-gray-600 text-lg">‹</button>
            <h1 className="text-xl font-bold text-gray-900">친구 목록</h1>
          </div>
          <button
            onClick={() => setShowAddForm(!showAddForm)}
            className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 transition-colors"
          >
            + 친구 추가
          </button>
        </div>

        {/* 친구 추가 폼 */}
        {showAddForm && (
          <form onSubmit={handleAddFriend} className="mb-5 rounded-2xl bg-blue-50 p-4">
            <p className="text-sm font-semibold text-blue-800 mb-3">전화번호로 친구 신청</p>
            <div className="flex gap-2">
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="010-0000-0000"
                className="flex-1 rounded-xl border border-blue-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400"
              />
              <button
                type="submit"
                disabled={sending}
                className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {sending ? "..." : "신청"}
              </button>
            </div>
            <p className="text-xs text-blue-600 mt-2">가입 시 등록한 전화번호를 입력하세요</p>
          </form>
        )}

        {/* 알림 */}
        {error && (
          <div className="mb-4 rounded-xl bg-red-50 p-3 text-sm text-red-600 flex justify-between">
            <span>{error}</span>
            <button onClick={() => setError(null)} className="text-red-400">✕</button>
          </div>
        )}
        {success && (
          <div className="mb-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700 flex justify-between">
            <span>{success}</span>
            <button onClick={() => setSuccess(null)} className="text-emerald-400">✕</button>
          </div>
        )}

        {/* 탭 */}
        <div className="flex rounded-xl bg-gray-100 p-1 mb-5">
          <button
            onClick={() => setTab("friends")}
            className={`flex-1 rounded-lg py-2 text-sm font-semibold transition-colors ${
              tab === "friends" ? "bg-white text-gray-900 shadow-sm" : "text-gray-500"
            }`}
          >
            친구 {friends.length > 0 && `(${friends.length})`}
          </button>
          <button
            onClick={() => setTab("requests")}
            className={`flex-1 rounded-lg py-2 text-sm font-semibold transition-colors ${
              tab === "requests" ? "bg-white text-gray-900 shadow-sm" : "text-gray-500"
            }`}
          >
            받은 신청 {requests.length > 0 && (
              <span className="ml-1 rounded-full bg-red-500 px-1.5 text-xs text-white">
                {requests.length}
              </span>
            )}
          </button>
        </div>

        {/* 친구 목록 */}
        {loading && <div className="text-center py-8 text-gray-400">불러오는 중...</div>}

        {!loading && tab === "friends" && (
          <div className="space-y-3">
            {friends.length === 0 ? (
              <div className="text-center py-12 text-gray-400">
                <div className="text-4xl mb-3">👫</div>
                <p>아직 친구가 없습니다</p>
                <p className="text-xs mt-1">전화번호로 친구를 추가해보세요</p>
              </div>
            ) : (
              friends.map((f) => (
                <div key={f.friendship_id} className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm border border-gray-100">
                  <div className="h-10 w-10 rounded-full bg-purple-100 flex items-center justify-center text-lg flex-shrink-0">
                    👤
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-gray-900">{f.nickname || `사용자`}</p>
                    <p className="text-xs text-gray-400">뒷번호 {f.phone_last4}</p>
                  </div>
                  <button
                    onClick={() => handleDelete(f.friend_user_id)}
                    className="text-xs text-red-400 hover:text-red-600 px-2 py-1 rounded-lg hover:bg-red-50 transition-colors"
                  >
                    삭제
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        {!loading && tab === "requests" && (
          <div className="space-y-3">
            {requests.length === 0 ? (
              <div className="text-center py-12 text-gray-400">
                <div className="text-4xl mb-3">📩</div>
                <p>받은 친구 신청이 없습니다</p>
              </div>
            ) : (
              requests.map((r) => (
                <div key={r.friendship_id} className="rounded-2xl bg-white p-4 shadow-sm border border-gray-100">
                  <div className="flex items-center gap-3 mb-3">
                    <div className="h-10 w-10 rounded-full bg-blue-100 flex items-center justify-center text-lg flex-shrink-0">
                      👤
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-gray-900">{r.nickname || "사용자"}</p>
                      <p className="text-xs text-gray-400">뒷번호 {r.phone_last4}</p>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => handleRespond(r.friendship_id, true)}
                      className="flex-1 rounded-xl bg-blue-600 py-2 text-sm font-semibold text-white hover:bg-blue-700 transition-colors"
                    >
                      수락
                    </button>
                    <button
                      onClick={() => handleRespond(r.friendship_id, false)}
                      className="flex-1 rounded-xl bg-gray-100 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-200 transition-colors"
                    >
                      거절
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
