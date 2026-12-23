"use client";
import React from 'react';
import { MapPin, Flag, Handshake, ShieldCheck, Phone, MessageCircle, Route } from 'lucide-react';
import RouteMapPicker from '../../../components/common/maps/RouteMapPicker';

const CardShell = ({ Icon, iconCls, title, children }) => (
  <section className="flex h-full flex-col rounded-2xl border border-slate-200 bg-white shadow-sm">
    <header className="flex items-center gap-2 border-b border-slate-100 px-5 py-4">
      <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${iconCls}`}>
        <Icon size={16} />
      </span>
      <h2 className="m-0 text-base font-bold text-slate-900">{title}</h2>
    </header>
    <div className="flex flex-1 flex-col gap-4 p-5">{children}</div>
  </section>
);

// Tuyến vận chuyển (dọc) + nhà xe đối tác + lưu ý bảo mật; thẻ hỗ trợ: Điều phối viên phụ trách
export default function TrackingInfoCards({ order }) {
  const initial = (order.dispatcher.name || 'N').trim().split(/\s+/).pop().charAt(0).toUpperCase();

  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-5">
      <div className="md:col-span-3">
        <CardShell Icon={Route} iconCls="bg-blue-50 text-blue-600" title="Tuyến vận chuyển">
          <ol className="m-0 list-none p-0">
            <li className="relative m-0 flex gap-3 pb-5">
              <span aria-hidden="true" className="absolute left-[15px] top-8 bottom-0 w-0.5 border-l-2 border-dashed border-slate-200" />
              <span className="relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-600 ring-1 ring-blue-100">
                <MapPin size={16} />
              </span>
              <div className="min-w-0 pt-0.5">
                <div className="text-xs uppercase tracking-wider text-slate-500">Điểm lấy hàng</div>
                <div className="text-sm font-semibold leading-snug text-slate-900">{order.pickup}</div>
              </div>
            </li>
            <li className="relative m-0 flex gap-3">
              <span className="relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 ring-1 ring-emerald-100">
                <Flag size={16} />
              </span>
              <div className="min-w-0 pt-0.5">
                <div className="text-xs uppercase tracking-wider text-slate-500">Điểm giao hàng</div>
                <div className="text-sm font-semibold leading-snug text-slate-900">{order.dropoff}</div>
              </div>
            </li>
          </ol>

          <div className="pt-1">
            <RouteMapPicker
              pickupAddress={order.pickup}
              deliveryAddress={order.dropoff}
              pickupCoords={order.pickupCoords}
              deliveryCoords={order.deliveryCoords}
              height={240}
            />
          </div>

          {order.isVendor && (
            <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              <Handshake size={18} className="mt-0.5 shrink-0 text-amber-600" />
              <div>
                <div>Vận chuyển bởi nhà xe đối tác <strong>{order.vendorName || 'của ALS'}</strong></div>
                {order.vendorTracking && (
                  <div className="text-xs">Mã vận đơn đối tác: <strong className="font-mono">{order.vendorTracking}</strong></div>
                )}
              </div>
            </div>
          )}

          <div className="mt-auto flex items-start gap-3 rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
            <ShieldCheck size={16} className="mt-0.5 shrink-0 text-slate-400" />
            <span>
              Ảnh niêm chì và biên bản nội bộ được lưu trữ bảo mật tại hệ thống ALS. Nếu cần đối soát chứng từ, vui lòng
              liên hệ Điều phối viên phụ trách.
            </span>
          </div>
        </CardShell>
      </div>

      <div className="md:col-span-2">
        <CardShell Icon={Phone} iconCls="bg-emerald-50 text-emerald-600" title="Hỗ trợ khách hàng">
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#0056a0] text-lg font-bold text-white">
              {initial}
            </span>
            <div className="min-w-0">
              <div className="truncate text-base font-bold text-slate-900">{order.dispatcher.name}</div>
              <div className="text-xs text-slate-500">Điều phối viên phụ trách đơn hàng</div>
            </div>
          </div>

          <div className="mt-auto flex flex-col gap-2">
            <a
              href={`tel:${String(order.dispatcher.phone).replace(/\s+/g, '')}`}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0056a0] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#004785]"
            >
              <Phone size={16} /> Gọi {order.dispatcher.phone}
            </a>
            <a
              href={order.dispatcher.zalo}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-blue-200 bg-white px-4 py-2.5 text-sm font-bold text-blue-700 hover:bg-blue-50"
            >
              <MessageCircle size={16} /> Nhắn tin qua Zalo
            </a>
          </div>
        </CardShell>
      </div>
    </div>
  );
}
