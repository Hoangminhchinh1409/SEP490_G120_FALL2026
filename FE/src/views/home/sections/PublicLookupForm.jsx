"use client";
import React, { useCallback, useEffect, useState } from "react";
import { orderApi } from "@/src/api/orderApi";

// Tra cứu nhanh trên Trang chủ: Mã đơn + SĐT/Email (2FA, BR-24) + Captcha.
// Chỉ hiện trạng thái hiện tại và các mốc hành trình — không giá, MST, địa chỉ, chứng từ (SRS IV.2.3).
export default function PublicLookupForm() {
  const [orderCode, setOrderCode] = useState("");
  const [contact, setContact] = useState("");
  const [captchaInput, setCaptchaInput] = useState("");
  const [captchaImage, setCaptchaImage] = useState("");
  const [captchaToken, setCaptchaToken] = useState("");
  const [captchaLoading, setCaptchaLoading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  const loadCaptcha = useCallback(async () => {
    setCaptchaLoading(true);
    try {
      const data = await orderApi.getPublicCaptcha();
      setCaptchaImage(data?.captcha_image || "");
      setCaptchaToken(data?.captcha_token || "");
    } catch {
      setCaptchaImage("");
      setCaptchaToken("");
    } finally {
      setCaptchaLoading(false);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    orderApi
      .getPublicCaptcha()
      .then((data) => {
        if (!mounted) return;
        setCaptchaImage(data?.captcha_image || "");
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

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-space-md">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-space-xs pb-space-sm border-b border-surface-container">
        <div className="flex items-center gap-space-xs">
          <span className="material-symbols-outlined text-on-tertiary-container">
            manage_search
          </span>
          <div>
            <h2 className="font-headline-sm text-headline-sm text-primary font-bold">
              Tra cứu đơn hàng
            </h2>
            <p className="font-body-sm text-body-sm text-on-surface-variant">
              Nhập Mã đơn hàng và SĐT hoặc Email khách hàng để xem trạng
              thái và các mốc hành trình.
            </p>
          </div>
        </div>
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
              <span className="flex items-center justify-center bg-surface-container-lowest rounded select-none w-[112px] h-[35px] overflow-hidden text-outline">
                {captchaLoading || !captchaImage ? (
                  "..."
                ) : (
                  // Ảnh SVG captcha do BE sinh (data URI); next/image không cần thiết cho ảnh nhỏ inline
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={captchaImage}
                    alt="Mã xác thực captcha"
                    width={112}
                    height={35}
                    draggable={false}
                  />
                )}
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
              {order.status_label || order.status}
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
                  <span className="font-semibold">{m.label}</span>
                  <span className="text-emerald-700">
                    {m.time ? new Date(m.time).toLocaleString("vi-VN") : ""}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </form>
  );
}
