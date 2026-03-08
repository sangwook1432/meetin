"use client";

import Link from "next/link";
import { AppShell } from "@/components/ui/AppShell";
import { useAuth } from "@/context/AuthContext";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

const MENU_ITEMS = [
  {
    href: "/menu/my-meetings",
    icon: "🤝",
    title: "참여한 미팅",
    desc: "내가 참여 중인 미팅 목록을 확인하세요",
    color: "bg-blue-50 hover:bg-blue-100",
    textColor: "text-blue-700",
  },
  {
    href: "/chats",
    icon: "💬",
    title: "내 채팅방",
    desc: "참여 중인 채팅방 목록",
    color: "bg-emerald-50 hover:bg-emerald-100",
    textColor: "text-emerald-700",
  },
  {
    href: "/menu/friends",
    icon: "👫",
    title: "친구 목록",
    desc: "전화번호로 친구를 추가하고 관리하세요",
    color: "bg-purple-50 hover:bg-purple-100",
    textColor: "text-purple-700",
  },
  {
    href: "/menu/my-schedule",
    icon: "📅",
    title: "나의 미팅 일정",
    desc: "확정된 미팅의 날짜·시간·장소를 확인하세요",
    color: "bg-orange-50 hover:bg-orange-100",
    textColor: "text-orange-700",
  },
];

export default function MenuPage() {
  const { user } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!user) router.replace("/login");
  }, [user, router]);

  if (!user) return null;

  return (
    <AppShell>
      <div className="mx-auto max-w-lg px-4 py-8">
        <h1 className="mb-2 text-2xl font-black text-gray-900">메뉴</h1>
        <p className="mb-6 text-sm text-gray-500">
          안녕하세요, {user.nickname || user.email}님 👋
        </p>

        <div className="space-y-3">
          {MENU_ITEMS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={`flex items-center gap-4 rounded-2xl p-4 transition-colors ${item.color}`}
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-white text-2xl shadow-sm">
                {item.icon}
              </div>
              <div className="flex-1">
                <p className={`font-bold ${item.textColor}`}>{item.title}</p>
                <p className="text-xs text-gray-500">{item.desc}</p>
              </div>
              <span className="text-gray-400">›</span>
            </Link>
          ))}
        </div>

        {/* 프로필 카드 */}
        <div className="mt-8 rounded-2xl bg-white p-5 shadow-sm border border-gray-100">
          <div className="flex items-center gap-3 mb-3">
            <div className="h-10 w-10 rounded-full bg-gray-200 flex items-center justify-center text-lg">
              {user.gender === "MALE" ? "👨" : user.gender === "FEMALE" ? "👩" : "👤"}
            </div>
            <div>
              <p className="font-semibold text-gray-900">{user.nickname || "닉네임 없음"}</p>
              <p className="text-xs text-gray-400">{user.university || user.email}</p>
            </div>
          </div>
          <div className="flex gap-2">
            <Link
              href="/me/profile"
              className="flex-1 rounded-xl bg-gray-100 py-2 text-center text-sm font-medium text-gray-700 hover:bg-gray-200 transition-colors"
            >
              프로필 편집
            </Link>
            {user.verification_status !== "VERIFIED" && (
              <Link
                href="/me/docs"
                className="flex-1 rounded-xl bg-yellow-100 py-2 text-center text-sm font-medium text-yellow-700 hover:bg-yellow-200 transition-colors"
              >
                인증하기
              </Link>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
