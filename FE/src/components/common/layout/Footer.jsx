"use client";
/* eslint-disable @next/next/no-img-element */

import React, { useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import {
  Phone,
  Mail,
  MapPin,
  Clock,
  ShieldCheck,
  MessageCircle,
  ChevronRight,
  ArrowUpRight,
  FilePlus2,
} from "lucide-react";

const ConsultationBookingModal = dynamic(
  () => import("../../home/ConsultationBookingModal"),
  { ssr: false }
);

export const FOOTER_BRAND = {
  name: "NEXLOG",
  tagline: "Hệ thống điều phối vận tải thông minh",
  description:
    "Nền tảng quản lý và điều phối vận tải đường bộ gắn với ga hàng hóa hàng không ALS — số hóa trọn vòng đời đơn hàng từ tiếp nhận, xếp tải 3D, giám sát GPS đến bàn giao POD minh bạch.",
  hotline: "1900 3133",
  hotlineHref: "tel:19003133",
  email: "nexlogcustomerservice@gmail.com",
  emailHref: "mailto:nexlogcustomerservice@gmail.com",
  address: "Ga Hàng hóa Kéo dài ALS, Cảng HKQT Nội Bài, Sóc Sơn, Hà Nội",
  hours: "Trực điều phối 24/7 (Kể cả Lễ, Tết)",
  copyright: "© 2026 NEXLOG. All rights reserved.",
};

const EXPLORE_LINKS = [
  { label: "Trang chủ", href: "/" },
  { label: "Giới thiệu", sectionId: "gioi-thieu" },
  { label: "Quy trình", sectionId: "quy-trinh" },
  { label: "Tính năng", sectionId: "tinh-nang" },
  { label: "Tin tức & Sự kiện", href: "/blog" },
];

export default function Footer({
  variant = "full",
  id = "lien-he",
  showCta = false,
  showFloatingButton = false,
  onOpenConsultation,
  onNavigateSection,
  className = "",
}) {
  const [internalConsultationOpen, setInternalConsultationOpen] =
    useState(false);

  const handleOpenConsultation = () => {
    if (typeof onOpenConsultation === "function") {
      onOpenConsultation();
    } else {
      setInternalConsultationOpen(true);
    }
  };

  const renderSectionLink = (sectionId, label) => {
    const linkClass =
      "group inline-flex items-center gap-1.5 text-sm text-surface-dim/90 hover:text-white transition-colors";
    if (typeof onNavigateSection === "function") {
      return (
        <a
          href={`#${sectionId}`}
          onClick={(e) => onNavigateSection(e, sectionId)}
          className={linkClass}
        >
          <ChevronRight className="w-3.5 h-3.5 text-on-tertiary-container/80 group-hover:translate-x-0.5 transition-transform shrink-0" />
          <span>{label}</span>
        </a>
      );
    }
    return (
      <Link href={`/#${sectionId}`} className={linkClass}>
        <ChevronRight className="w-3.5 h-3.5 text-on-tertiary-container/80 group-hover:translate-x-0.5 transition-transform shrink-0" />
        <span>{label}</span>
      </Link>
    );
  };

  if (variant === "compact") {
    return (
      <footer
        className={`w-full bg-white border-t border-slate-200/80 mt-auto shrink-0 ${className}`}
      >
        <div className="h-[2px] w-full bg-gradient-to-r from-primary/80 via-on-tertiary-container/80 to-secondary/80" />
        <div className="max-w-[1600px] mx-auto px-6 py-3.5 flex flex-col md:flex-row items-center justify-between gap-3 text-xs text-slate-500">
          <div className="flex items-center gap-2 flex-wrap justify-center md:justify-start">
            <img
              src="/logo-icon.webp"
              alt="Logo NEXLOG"
              className="w-5 h-5 object-contain shrink-0"
            />
            <span className="text-primary font-extrabold tracking-tight">
              {FOOTER_BRAND.name}
            </span>
            <span aria-hidden="true">•</span>
            <span>{FOOTER_BRAND.copyright}</span>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5">
            <Link
              href="/"
              className="hover:text-primary font-medium transition-colors"
            >
              Trang chủ
            </Link>
            <Link
              href="/blog"
              className="hover:text-primary font-medium transition-colors"
            >
              Tin tức
            </Link>
            <a
              href={FOOTER_BRAND.hotlineHref}
              className="inline-flex items-center gap-1 hover:text-primary font-semibold text-slate-600 transition-colors"
            >
              <Phone className="w-3.5 h-3.5 text-on-tertiary-container" />
              <span>{FOOTER_BRAND.hotline}</span>
            </a>
            <a
              href={FOOTER_BRAND.emailHref}
              className="inline-flex items-center gap-1 hover:text-primary transition-colors"
            >
              <Mail className="w-3.5 h-3.5 text-secondary" />
              <span>{FOOTER_BRAND.email}</span>
            </a>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold border border-emerald-200/80">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              Vận hành 24/7
            </span>
          </div>
        </div>
      </footer>
    );
  }

  return (
    <>
      <footer
        id={id}
        className={`relative w-full bg-primary text-surface-container-high overflow-hidden scroll-mt-20 mt-auto ${className}`}
      >
        {/* Top brand gradient accent */}
        <div className="h-1 w-full bg-gradient-to-r from-primary via-on-tertiary-container to-secondary" />

        {/* Ambient decorative radial glows */}
        <div className="pointer-events-none absolute -top-24 -left-24 w-72 h-72 rounded-full bg-secondary/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -right-20 w-80 h-80 rounded-full bg-on-tertiary-container/10 blur-3xl" />

        <div className="relative z-10 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 pb-8">
          {/* Optional CTA Banner */}
          {showCta && (
            <div className="mb-12 rounded-2xl bg-primary-container/80 border border-white/10 p-6 md:p-8 shadow-xl backdrop-blur-sm flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              <div className="max-w-2xl space-y-2">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/10 text-xs font-bold uppercase tracking-widest text-secondary-fixed">
                  Liên hệ &amp; Báo giá
                </span>
                <h2 className="font-headline-xl text-2xl sm:text-3xl text-on-primary font-bold tracking-tight">
                  Sẵn sàng tối ưu chuyến hàng cùng NEXLOG?
                </h2>
                <p className="text-sm text-surface-dim leading-relaxed">
                  Liên hệ với đội ngũ điều phối viên NEXLOG để được tư vấn
                  phương án xe, báo giá trọn gói hoặc gửi yêu cầu vận chuyển
                  trực tuyến 24/7.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={handleOpenConsultation}
                  className="px-5 py-3 rounded-xl text-sm font-bold text-on-primary bg-on-tertiary-container hover:bg-[#e05d00] shadow-lg transition-all cursor-pointer inline-flex items-center gap-2"
                >
                  <FilePlus2 className="w-4 h-4" />
                  <span>Gửi yêu cầu vận chuyển</span>
                </button>
                <a
                  href={FOOTER_BRAND.hotlineHref}
                  className="px-5 py-3 rounded-xl text-sm font-semibold text-white bg-white/10 hover:bg-white/20 border border-white/15 transition-all inline-flex items-center gap-2"
                >
                  <Phone className="w-4 h-4 text-secondary-fixed" />
                  <span>Hotline {FOOTER_BRAND.hotline}</span>
                </a>
              </div>
            </div>
          )}

          {/* Main 4-column responsive grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-8 lg:gap-10 pb-10">
            {/* Column 1: Brand & Trust Badges */}
            <div className="lg:col-span-4 space-y-4">
              <Link
                href="/"
                className="inline-flex items-center gap-2.5 bg-white px-3.5 py-2 rounded-xl shadow-md"
              >
                <img
                  src="/logo-icon.webp"
                  alt="Logo NEXLOG"
                  className="w-8 h-8 object-contain"
                />
                <img
                  src="/logo-text.webp"
                  alt="NEXLOG"
                  className="h-6 w-auto object-contain"
                />
              </Link>

              <p className="text-sm text-surface-dim/90 leading-relaxed">
                {FOOTER_BRAND.description}
              </p>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/10 text-xs font-semibold text-white">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  Vận hành 24/7
                </span>
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/10 text-xs font-semibold text-secondary-fixed">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  Kết nối Ga hàng hóa ALS Nội Bài
                </span>
              </div>
            </div>

            {/* Column 2: Khám phá */}
            <div className="lg:col-span-2 space-y-4">
              <h3 className="text-xs font-bold uppercase tracking-widest text-secondary-fixed">
                Khám phá
              </h3>
              <ul className="space-y-2.5">
                {EXPLORE_LINKS.map((item) => (
                  <li key={item.label}>
                    {item.sectionId ? (
                      renderSectionLink(item.sectionId, item.label)
                    ) : (
                      <Link
                        href={item.href}
                        className="group inline-flex items-center gap-1.5 text-sm text-surface-dim/90 hover:text-white transition-colors"
                      >
                        <ChevronRight className="w-3.5 h-3.5 text-on-tertiary-container/80 group-hover:translate-x-0.5 transition-transform shrink-0" />
                        <span>{item.label}</span>
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </div>

            {/* Column 3: Dịch vụ & Hỗ trợ */}
            <div className="lg:col-span-3 space-y-4">
              <h3 className="text-xs font-bold uppercase tracking-widest text-secondary-fixed">
                Dịch vụ &amp; Hỗ trợ
              </h3>
              <ul className="space-y-2.5">
                <li>{renderSectionLink("tra-cuu-hoa-don", "Tra cứu đơn hàng")}</li>
                <li>{renderSectionLink("faq", "Câu hỏi thường gặp")}</li>
                <li>
                  <button
                    type="button"
                    onClick={handleOpenConsultation}
                    className="group inline-flex items-center gap-1.5 text-sm text-surface-dim/90 hover:text-white transition-colors cursor-pointer text-left"
                  >
                    <ChevronRight className="w-3.5 h-3.5 text-on-tertiary-container/80 group-hover:translate-x-0.5 transition-transform shrink-0" />
                    <span>Gửi yêu cầu vận chuyển</span>
                  </button>
                </li>
                <li>
                  <Link
                    href="/login"
                    className="group inline-flex items-center gap-1.5 text-sm text-surface-dim/90 hover:text-white transition-colors"
                  >
                    <ChevronRight className="w-3.5 h-3.5 text-on-tertiary-container/80 group-hover:translate-x-0.5 transition-transform shrink-0" />
                    <span>Cổng đăng nhập nội bộ</span>
                    <ArrowUpRight className="w-3.5 h-3.5 opacity-70 group-hover:opacity-100 transition-opacity shrink-0" />
                  </Link>
                </li>
              </ul>
            </div>

            {/* Column 4: Thông tin liên hệ */}
            <div className="lg:col-span-3 space-y-4">
              <h3 className="text-xs font-bold uppercase tracking-widest text-secondary-fixed">
                Thông tin liên hệ
              </h3>
              <ul className="space-y-3 text-sm text-surface-dim/90">
                <li>
                  <a
                    href={FOOTER_BRAND.hotlineHref}
                    className="flex items-start gap-2.5 hover:text-white transition-colors group"
                  >
                    <Phone className="w-4 h-4 text-on-tertiary-container mt-0.5 shrink-0" />
                    <div>
                      <span className="block text-[11px] uppercase tracking-wider text-surface-dim/70">
                        Hotline 24/7
                      </span>
                      <span className="font-bold text-white group-hover:text-secondary-fixed transition-colors">
                        {FOOTER_BRAND.hotline}
                      </span>
                    </div>
                  </a>
                </li>
                <li>
                  <a
                    href={FOOTER_BRAND.emailHref}
                    className="flex items-start gap-2.5 hover:text-white transition-colors group"
                  >
                    <Mail className="w-4 h-4 text-secondary-fixed mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <span className="block text-[11px] uppercase tracking-wider text-surface-dim/70">
                        Email hỗ trợ
                      </span>
                      <span className="font-medium text-white/95 break-all group-hover:text-secondary-fixed transition-colors">
                        {FOOTER_BRAND.email}
                      </span>
                    </div>
                  </a>
                </li>
                <li className="flex items-start gap-2.5">
                  <MapPin className="w-4 h-4 text-secondary-fixed mt-0.5 shrink-0" />
                  <div>
                    <span className="block text-[11px] uppercase tracking-wider text-surface-dim/70">
                      Trung tâm điều phối
                    </span>
                    <span className="leading-relaxed">{FOOTER_BRAND.address}</span>
                  </div>
                </li>
                <li className="flex items-start gap-2.5">
                  <Clock className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                  <div>
                    <span className="block text-[11px] uppercase tracking-wider text-surface-dim/70">
                      Giờ phục vụ
                    </span>
                    <span>{FOOTER_BRAND.hours}</span>
                  </div>
                </li>
              </ul>
            </div>
          </div>

          {/* Bottom legal bar */}
          <div className="border-t border-white/10 pt-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-surface-dim/80">
            <p>{FOOTER_BRAND.copyright}</p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <span>
                {FOOTER_BRAND.name} – {FOOTER_BRAND.tagline}
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/5 border border-white/10 text-[11px] text-emerald-300 font-medium">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                Hệ thống hoạt động bình thường
              </span>
            </div>
          </div>
        </div>
      </footer>

      {showFloatingButton && (
        <div className="fixed bottom-6 right-6 z-50">
          <button
            type="button"
            aria-label="Gửi yêu cầu tư vấn & vận chuyển"
            title="Gửi yêu cầu tư vấn & vận chuyển"
            onClick={handleOpenConsultation}
            className="w-14 h-14 rounded-full bg-on-tertiary-container text-on-primary shadow-xl hover:bg-[#e05d00] flex items-center justify-center transition-all cursor-pointer hover:scale-105"
          >
            <MessageCircle className="w-6 h-6" />
          </button>
        </div>
      )}

      {internalConsultationOpen && typeof onOpenConsultation !== "function" && (
        <ConsultationBookingModal
          open={internalConsultationOpen}
          onCancel={() => setInternalConsultationOpen(false)}
        />
      )}
    </>
  );
}
