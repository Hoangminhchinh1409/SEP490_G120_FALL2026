"use client";
import React, { useCallback, useEffect, useState } from "react";
import { orderApi } from "@/src/api/orderApi";
import { formatInvoiceDateTime } from "./homePageData";

const formatVnd = (value) =>
  `${Math.round(Number(value) || 0).toLocaleString("vi-VN")} VNĐ`;

// Form tra cứu công khai duy nhất trên Trang chủ:
// Mã đơn + SĐT/Email (2FA, BR-24) + Captcha → trạng thái, hành trình và hóa đơn điện tử (nếu đã phát hành).
export default function PublicLookupForm() {
  const [orderCode, setOrderCode] = useState("");
  const [contact, setContact] = useState("");
  const [captchaInput, setCaptchaInput] = useState("");
  const [captchaCode, setCaptchaCode] = useState("");
  const [captchaToken, setCaptchaToken] = useState("");
  const [captchaLoading, setCaptchaLoading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  const loadCaptcha = useCallback(async () => {
    setCaptchaLoading(true);
    try {
      const data = await orderApi.getPublicInvoiceCaptcha();
      setCaptchaCode(data?.captcha_code || "");
      setCaptchaToken(data?.captcha_token || "");
    } catch {
      setCaptchaCode("");
      setCaptchaToken("");
    } finally {
      setCaptchaLoading(false);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    orderApi
      .getPublicInvoiceCaptcha()
      .then((data) => {
        if (!mounted) return;
        setCaptchaCode(data?.captcha_code || "");
        setCaptchaToken(data?.captcha_token || "");
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  const handleRefreshCaptcha = () => {
    setCaptchaInput("");
    loadCaptcha();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setResult(null);
    if (!orderCode.trim() || !contact.trim()) {
      setError("Vui lòng nhập Mã đơn hàng và SĐT hoặc Email khách hàng.");
      return;
    }
    if (!captchaInput.trim() || !captchaToken) {
      setError("Vui lòng nhập mã xác thực (Captcha) hoặc bấm làm mới mã xác thực.");
      return;
    }

    setLoading(true);
    try {
      const data = await orderApi.publicQuickLookupOrder({
        order_code: orderCode.trim(),
        contact: contact.trim(),
        captcha_code: captchaInput.trim(),
        captcha_token: captchaToken,
      });
      setResult(data);
    } catch (err) {
      setError(err?.message || "Không tìm thấy thông tin đơn hàng phù hợp.");
    } finally {
      setLoading(false);
      setCaptchaInput("");
      loadCaptcha();
    }
  };

  const order = result?.order;
  const invoice = result?.invoice;

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-space-md">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-space-xs pb-space-sm border-b border-surface-container">
        <div className="flex items-center gap-space-xs">
          <span className="material-symbols-outlined text-on-tertiary-container">
            manage_search
          </span>
          <div>
            <h2 className="font-headline-sm text-headline-sm text-primary font-bold">
              Tra cứu đơn hàng &amp; hóa đơn
            </h2>
            <p className="font-body-sm text-body-sm text-on-surface-variant">
              Xác thực bằng Mã đơn hàng và SĐT hoặc Email khách hàng để xem
              hành trình và tải hóa đơn điện tử (nếu có).
            </p>
          </div>
        </div>
        <span className="font-label-sm text-label-sm text-outline uppercase tracking-wider hidden md:inline-block">
          Thông tư 78 / NĐ-123
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-space-md">
        <div>
          <label
            htmlFor="lookup-order-code"
            className="block font-label-md text-label-md text-on-surface-variant uppercase tracking-wider mb-1"
          >
            Mã đơn hàng
          </label>
          <div className="relative flex items-center">
            <span className="absolute left-space-md material-symbols-outlined text-outline text-lg pointer-events-none">
              local_shipping
            </span>
            <input
              id="lookup-order-code"
              type="text"
              value={orderCode}
              onChange={(e) => setOrderCode(e.target.value)}
              placeholder="VD: NEX-482913"
              className="w-full pl-12 pr-space-md py-2.5 rounded-lg bg-surface-container-low text-on-surface font-data-mono text-data-mono uppercase focus:outline-none focus:bg-surface-container-lowest shadow-inner"
            />
          </div>
        </div>
        <div>
          <label
            htmlFor="lookup-contact"
            className="block font-label-md text-label-md text-on-surface-variant uppercase tracking-wider mb-1"
          >
            SĐT hoặc Email khách hàng
          </label>
          <div className="relative flex items-center">
            <span className="absolute left-space-md material-symbols-outlined text-outline text-lg pointer-events-none">
              contact_phone
            </span>
            <input
              id="lookup-contact"
              type="text"
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              placeholder="VD: 0912345678"
              className="w-full pl-12 pr-space-md py-2.5 rounded-lg bg-surface-container-low text-on-surface text-sm focus:outline-none focus:bg-surface-container-lowest shadow-inner"
            />
          </div>
        </div>
        <div>
          <label
            htmlFor="lookup-captcha"
            className="block font-label-md text-label-md text-on-surface-variant uppercase tracking-wider mb-1"
          >
            Mã xác thực (Captcha)
          </label>
          <div className="flex items-center gap-space-xs">
            <input
              id="lookup-captcha"
              type="text"
              value={captchaInput}
              onChange={(e) => setCaptchaInput(e.target.value)}
              placeholder="6 ký tự"
              maxLength={6}
              className="min-w-0 flex-1 px-space-md py-2.5 rounded-lg bg-surface-container-low text-on-surface font-data-mono text-data-mono uppercase focus:outline-none focus:bg-surface-container-lowest shadow-inner"
            />
            <div className="flex items-center gap-1 bg-surface-container-low px-space-xs py-2 rounded-lg border border-outline-variant/40">
              <span className="font-data-mono font-bold tracking-widest text-primary px-space-xs bg-surface-container-lowest rounded select-none min-w-[76px] text-center">
                {captchaLoading ? "..." : captchaCode || "------"}
              </span>
              <button
                type="button"
                onClick={handleRefreshCaptcha}
                disabled={captchaLoading}
                title="Đổi mã khác"
                className="text-outline hover:text-primary transition-colors flex items-center justify-center p-1 rounded cursor-pointer disabled:opacity-50"
              >
                <span className="material-symbols-outlined text-lg">refresh</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <button
        type="submit"
        disabled={loading}
        className="w-full py-3 rounded-lg bg-primary text-on-primary font-bold text-sm uppercase tracking-wider flex items-center justify-center gap-space-xs hover:opacity-95 transition-opacity cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <span className="material-symbols-outlined text-xl">search</span>
        <span>{loading ? "Đang tra cứu..." : "Tra cứu"}</span>
      </button>

      {error && (
        <div
          role="status"
          className="rounded-lg p-space-md font-body-sm text-body-sm flex items-start gap-space-xs border bg-error-container/30 text-error border-error/30"
        >
          <span className="material-symbols-outlined text-base shrink-0 mt-0.5">error</span>
          <span>{error}</span>
        </div>
      )}

      {order && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2 text-xs text-emerald-950">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              Đơn hàng: <strong className="font-mono">{order.order_code}</strong> ({order.order_type})
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-emerald-600 text-white font-bold">
              {order.status}
            </span>
          </div>
          {order.is_vendor && (
            <div>
              Đơn vị vận chuyển: <strong>{order.vendor_name || "Nhà xe đối tác ALS"}</strong>
              {order.vendor_tracking ? ` • Mã vận đơn: ${order.vendor_tracking}` : ""}
            </div>
          )}
          {Array.isArray(order.milestones) && order.milestones.length > 0 && (
            <div className="pt-2 border-t border-emerald-200 space-y-1">
              <div className="font-bold text-[11px] uppercase text-emerald-800">Các mốc hành trình:</div>
              {order.milestones.map((m, idx) => (
                <div key={idx} className="flex justify-between text-[11px]">
                  <span className="font-semibold">{m.status}</span>
                  <span className="text-emerald-700">
                    {m.time ? new Date(m.time).toLocaleString("vi-VN") : ""}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {order && !invoice && (
        <p className="font-body-sm text-body-sm text-on-surface-variant flex items-center gap-space-xs">
          <span className="material-symbols-outlined text-base">info</span>
          Đơn hàng chưa có hóa đơn điện tử được phát hành.
        </p>
      )}

      {invoice && (
        <div className="bg-surface-container-low rounded-lg p-space-md flex flex-col gap-space-sm border border-surface-container-high">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-space-xs pb-space-xs border-b border-surface-container">
            <div className="flex items-center gap-space-xs flex-wrap">
              <span className="material-symbols-outlined text-secondary">receipt</span>
              <span className="font-headline-sm text-headline-sm text-primary font-bold">
                Hóa đơn GTGT #{invoice.invoice_number}
              </span>
              <span className="px-2 py-0.5 rounded text-label-sm font-label-sm bg-surface-container-high text-secondary font-semibold flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-secondary" />
                {invoice.status_label || "Đã phát hành"}
              </span>
            </div>
            {invoice.issued_at && (
              <span className="font-label-sm text-label-sm text-on-surface-variant font-data-mono">
                Phát hành: {formatInvoiceDateTime(invoice.issued_at)}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-space-sm py-space-xs">
            <div className="flex flex-col md:col-span-2">
              <span className="font-label-sm text-label-sm text-on-surface-variant uppercase">
                Khách hàng / Doanh nghiệp (MST: {invoice.tax_code})
              </span>
              <span className="font-body-md text-body-md font-semibold text-on-surface line-clamp-1">
                {invoice.customer_name}
              </span>
            </div>
            <div className="flex flex-col md:text-right">
              <span className="font-label-sm text-label-sm text-on-surface-variant uppercase">
                Tổng tiền thanh toán (VAT {invoice.vat_rate}%)
              </span>
              <span className="font-data-mono text-headline-sm font-bold text-on-tertiary-container">
                {formatVnd(invoice.total_amount)}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-space-sm pt-space-xs border-t border-surface-container">
            <span className="font-body-sm text-body-sm text-on-surface-variant">
              Tiền hàng: <strong className="text-on-surface">{formatVnd(invoice.subtotal_amount)}</strong>
              {" • "}Thuế GTGT: <strong className="text-on-surface">{formatVnd(invoice.vat_amount)}</strong>
            </span>
            <div className="flex flex-wrap items-center gap-space-sm">
              <a
                href={orderApi.getPublicInvoiceFileUrl(invoice.download_token, "pdf")}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-space-xs px-space-md py-2 rounded-lg bg-surface-container-lowest text-primary font-label-md text-label-md font-semibold shadow-sm hover:bg-secondary-fixed transition-colors"
              >
                <span className="material-symbols-outlined text-base">description</span>
                <span>Xem hóa đơn (PDF)</span>
              </a>
              <a
                href={orderApi.getPublicInvoiceFileUrl(invoice.download_token, "xml")}
                download
                className="inline-flex items-center gap-space-xs px-space-md py-2 rounded-lg bg-primary text-on-primary font-label-md text-label-md font-semibold shadow-sm hover:bg-primary-container transition-colors"
              >
                <span className="material-symbols-outlined text-base">code</span>
                <span>Tải XML</span>
              </a>
            </div>
          </div>
        </div>
      )}
    </form>
  );
}
