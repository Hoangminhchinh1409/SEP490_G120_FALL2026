/* eslint-disable @next/next/no-img-element */

"use client";
import React from "react";
import { HIGHLIGHT_ITEMS } from "./homePageData";
import PublicLookupForm from "./PublicLookupForm";

export default function HomeHeroSection({ onOpenConsultation, scrollToSection }) {
  return (
    <section className="relative w-full overflow-hidden bg-primary pb-space-xl text-on-primary">
      <div className="absolute inset-0 z-0">
        <img
          alt="Hệ thống điều phối vận tải thông minh NEXLOG"
          className="w-full h-full object-cover object-center opacity-35 scale-105"
          src="/nexlog-banner.webp"
          fetchPriority="high"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-primary/95 via-primary-container/85 to-primary" />
        <div className="absolute -top-40 -right-40 w-96 h-96 rounded-full bg-secondary-container/20 blur-3xl pointer-events-none" />
      </div>

      <div className="relative z-10 w-full px-margin-lg pt-space-xl pb-space-lg flex flex-col items-center max-w-7xl mx-auto">
        <div className="inline-flex items-center gap-space-xs px-space-md py-1 rounded-full bg-surface-container-lowest/10 backdrop-blur-md shadow-sm mb-space-md">
          <span className="w-2 h-2 rounded-full bg-on-tertiary-container animate-pulse" />
          <span className="font-label-sm text-label-sm uppercase tracking-widest text-primary-fixed">
            Hệ thống điều phối vận tải thông minh
          </span>
        </div>

        <div className="text-center max-w-4xl mb-space-xl">
          <h1 className="font-headline-xl text-headline-xl md:font-display-lg md:text-display-lg text-on-primary tracking-tight font-extrabold">
            Một nền tảng cho mọi{" "}
            <span className="text-on-tertiary-container">
              chuyến hàng của bạn
            </span>
          </h1>
          <p className="font-body-lg text-body-lg text-surface-dim mt-space-sm max-w-2xl mx-auto">
            NEXLOG kết nối khách hàng, điều phối viên và tài xế trên cùng một hệ
            thống: đặt đơn, lập chuyến, giám sát GPS và tra cứu hành trình theo
            thời gian thực.
          </p>
          <div className="mt-space-lg flex flex-wrap items-center justify-center gap-space-sm">
            <button
              type="button"
              onClick={onOpenConsultation}
              className="px-6 py-3 rounded-xl font-label-lg text-on-primary bg-on-tertiary-container hover:bg-tertiary-container shadow-lg hover:shadow-xl transition-all cursor-pointer font-bold inline-flex items-center gap-2"
            >
              <span className="material-symbols-outlined text-xl">
                assignment_add
              </span>
              <span>Gửi yêu cầu vận chuyển &amp; Báo giá</span>
            </button>
            <a
              href="#quy-trinh"
              onClick={(e) => scrollToSection(e, "quy-trinh")}
              className="px-5 py-3 rounded-xl font-label-lg text-on-primary bg-surface-container-lowest/20 hover:bg-surface-container-lowest/30 backdrop-blur-md transition-all cursor-pointer font-semibold inline-flex items-center gap-2"
            >
              <span className="material-symbols-outlined text-xl">route</span>
              <span>Xem quy trình vận chuyển</span>
            </a>
          </div>
        </div>

        {/* Tra cứu đơn hàng & hóa đơn điện tử (#tra-cuu-hoa-don) */}
        <div
          id="tra-cuu-hoa-don"
          className="w-full max-w-4xl bg-surface-container-lowest text-on-surface rounded-xl shadow-2xl p-space-md md:p-space-lg mb-space-xl flex flex-col gap-space-md scroll-mt-24"
        >
          <PublicLookupForm />
        </div>

        {/* 4 Quick Highlights */}
        <div className="w-full grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter">
          {HIGHLIGHT_ITEMS.map((item) => (
            <div
              key={item.title}
              className="bg-surface-container-lowest/10 backdrop-blur-md rounded-xl p-space-md border border-surface-container-lowest/15 flex flex-col gap-space-xs"
            >
              <div className="w-10 h-10 rounded-lg bg-on-tertiary-container/20 text-on-tertiary-container flex items-center justify-center mb-1">
                <span className="material-symbols-outlined text-2xl">
                  {item.icon}
                </span>
              </div>
              <h3 className="font-headline-sm text-headline-sm font-bold text-on-primary">
                {item.title}
              </h3>
              <p className="font-body-sm text-body-sm text-surface-dim leading-relaxed">
                {item.description}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
