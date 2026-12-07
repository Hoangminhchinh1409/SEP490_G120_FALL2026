/* eslint-disable @next/next/no-img-element */
"use client";
import React from "react";
import Link from "next/link";
import { Phone } from "lucide-react";

const HOTLINE = "1900 3133";

// Header gọn cho trang của khách (theo dõi đơn /t/{token}):
// chỉ logo + tên trang + hotline. Không menu marketing, không nút đăng nhập nhân viên,
// không gọi /auth/me (khách không có tài khoản — SRS LI-02).
export default function CustomerHeader({ title = "Theo dõi đơn hàng", maxWidthClass = "max-w-4xl" }) {
  return (
    <header className="sticky top-0 z-50 border-b border-slate-200/80 bg-white/90 backdrop-blur">
      <div className={`mx-auto flex h-16 w-full items-center justify-between gap-3 px-4 sm:px-6 lg:px-8 ${maxWidthClass}`}>
        <div className="flex min-w-0 items-center gap-3">
          <Link href="/" className="flex shrink-0 items-center gap-2" aria-label="NEXLOG - Trang chủ">
            <img src="/logo-icon.webp" alt="" className="h-8 w-8 object-contain" />
            <img src="/logo-text.webp" alt="NEXLOG" className="hidden h-6 w-auto object-contain sm:block" />
          </Link>
          {title && (
            <>
              <span aria-hidden="true" className="h-6 w-px bg-slate-200" />
              <span className="truncate text-sm font-semibold text-slate-600">{title}</span>
            </>
          )}
        </div>

        <a
          href={`tel:${HOTLINE.replace(/\s+/g, "")}`}
          className="inline-flex shrink-0 items-center gap-2 rounded-full border border-[#0056a0]/20 bg-[#0056a0]/5 px-3 py-1.5 text-[#0056a0] transition-colors hover:bg-[#0056a0]/10"
        >
          <Phone size={16} />
          <span className="flex flex-col leading-tight">
            <span className="hidden text-[10px] font-medium uppercase tracking-wider text-slate-500 sm:block">
              Hotline 24/7
            </span>
            <span className="text-sm font-bold">{HOTLINE}</span>
          </span>
        </a>
      </div>
    </header>
  );
}
