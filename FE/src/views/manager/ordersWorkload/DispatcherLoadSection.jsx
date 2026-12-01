"use client";
import React from 'react';
import { Spin } from 'antd';
import { LOAD_LEVEL_META, isActiveDispatcher } from './workloadUi';

function LoadBar({ dispatcher }) {
  const meta = LOAD_LEVEL_META[dispatcher.workload_level] || LOAD_LEVEL_META.AVAILABLE;
  const capacity = dispatcher.load_capacity || 8;
  const activeOrders = dispatcher.active_orders || 0;
  const percent = activeOrders > 0 ? Math.min(100, Math.round((activeOrders / capacity) * 100)) : 0;
  return (
    <div className="h-2 w-full rounded-full bg-surface-container overflow-hidden" aria-hidden>
      {percent > 0 && (
        <div className={`h-full rounded-full transition-all ${meta.bar}`} style={{ width: `${Math.max(percent, 3)}%` }} />
      )}
    </div>
  );
}

export default function DispatcherLoadSection({ loading, dispatchers, selectedDispatcherId, onSelectDispatcher }) {
  const sorted = [...(dispatchers || [])].sort(
    (a, b) =>
      Number(isActiveDispatcher(b)) - Number(isActiveDispatcher(a)) ||
      (b.active_orders || 0) - (a.active_orders || 0)
  );

  return (
    <section className="bg-surface-container-lowest rounded-2xl shadow-sm p-6 border border-outline-variant/30 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-extrabold text-primary">Tải của từng điều phối</h2>
          <p className="text-[11px] text-on-surface-variant mt-0.5">
            Bấm vào một điều phối viên để lọc danh sách đơn bên dưới.
          </p>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-on-surface-variant">
          {Object.entries(LOAD_LEVEL_META).map(([key, meta]) => (
            <span key={key} className="inline-flex items-center gap-1.5">
              <span className={`w-2.5 h-2.5 rounded-full ${meta.bar}`} />
              {meta.label}
            </span>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="py-8 flex justify-center"><Spin /></div>
      ) : sorted.length === 0 ? (
        <div className="py-6 text-center text-on-surface-variant text-xs">
          Chưa ghi nhận điều phối viên nào trong hệ thống.
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {sorted.map((d) => {
            const meta = LOAD_LEVEL_META[d.workload_level] || LOAD_LEVEL_META.AVAILABLE;
            const active = isActiveDispatcher(d);
            const selected = Number(selectedDispatcherId) === Number(d.id);
            return (
              <button
                key={d.id}
                type="button"
                onClick={() => onSelectDispatcher(selected ? null : d.id)}
                aria-pressed={selected}
                className={`text-left p-4 rounded-xl border transition-all cursor-pointer ${
                  selected
                    ? 'border-primary ring-2 ring-primary/20 bg-primary/5'
                    : 'border-outline-variant/40 hover:border-primary/40 hover:bg-surface-container-low/50'
                } ${active ? '' : 'opacity-70'}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 shrink-0 rounded-full bg-primary/10 text-primary flex items-center justify-center font-bold text-xs">
                      {d.full_name?.charAt(0) || 'Đ'}
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-sm text-primary truncate">{d.full_name || d.username}</div>
                      <div className="text-[10px] text-on-surface-variant font-mono truncate">{d.username}</div>
                    </div>
                  </div>
                  {active ? (
                    <span className={`shrink-0 px-2 py-0.5 rounded-md border text-[10px] font-bold ${meta.chip}`}>
                      {d.workload_badge || meta.label}
                    </span>
                  ) : (
                    <span className="shrink-0 px-2 py-0.5 rounded-md border text-[10px] font-bold bg-surface-container text-on-surface-variant border-outline-variant/40">
                      Đã khóa
                    </span>
                  )}
                </div>

                <div className="mt-3 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-on-surface-variant">Đang xử lý</span>
                    <span className="font-extrabold text-primary">
                      {d.active_orders || 0}
                      <span className="font-medium text-on-surface-variant"> / {d.load_capacity || 8}</span>
                    </span>
                  </div>
                  <LoadBar dispatcher={d} />
                </div>

                <div className="mt-2.5 flex items-center gap-1.5 text-[11px]">
                  <span
                    className={`material-symbols-outlined text-[14px] ${d.flagged_orders > 0 ? 'text-error' : 'text-outline'}`}
                  >
                    flag
                  </span>
                  {d.flagged_orders > 0 ? (
                    <span className="font-bold text-error">{d.flagged_orders} đơn bị gắn cờ</span>
                  ) : (
                    <span className="text-on-surface-variant">Không có đơn bị gắn cờ</span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
