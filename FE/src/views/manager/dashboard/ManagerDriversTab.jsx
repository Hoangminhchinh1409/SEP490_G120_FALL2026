"use client";
import React from 'react';
import { Spin, Tooltip, Modal } from 'antd';
import { StatCard, Pill, CountBadge, Avatar, HowItWorks, TableState } from './driverTabUi';

// Giờ hiển thị UTC+7, dd/MM/yyyy HH:mm (SRS V.3)
const VN_DATETIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Ho_Chi_Minh',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false
});
const formatVnDateTime = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return VN_DATETIME.format(d).replace(',', '');
};

const TRIP_STATUS = {
  ASSIGNED: { label: 'Đã gán', tone: 'blue' },
  ACCEPTED: { label: 'Đã nhận', tone: 'blue' },
  IN_PROGRESS: { label: 'Đang chạy', tone: 'amber' },
  IN_TRANSIT: { label: 'Đang chạy', tone: 'amber' },
  COMPLETED: { label: 'Hoàn thành', tone: 'green' },
  CANCELLED: { label: 'Đã huỷ', tone: 'muted' }
};
const TripStatus = ({ status }) => {
  const key = String(status || '').trim().toUpperCase().replace(/[^A-Z]+/g, '_');
  const meta = TRIP_STATUS[key] || { label: status || '—', tone: 'amber' };
  return <Pill tone={meta.tone}>{meta.label}</Pill>;
};

const num = (v) => (Number(v) || 0).toLocaleString('vi-VN');

const TONE_TEXT = { green: 'text-emerald-700', amber: 'text-amber-700', red: 'text-error', muted: 'text-on-surface-variant', primary: 'text-primary' };

/** Ô số: giá trị chính + dòng phụ nhỏ. */
const Metric = ({ value, sub, tone = 'primary', align = 'center' }) => (
  <div className={align === 'right' ? 'text-right' : 'text-center'}>
    <div className={`font-bold tabular-nums ${TONE_TEXT[tone] || ''}`}>{value}</div>
    {sub && <div className="text-[11px] text-on-surface-variant mt-0.5 whitespace-nowrap">{sub}</div>}
  </div>
);

export function ManagerDriverTripsModal({ selectedDriverModal, onClose }) {
  const d = selectedDriverModal;
  return (
    <Modal
      title={
        <div className="flex items-center gap-3">
          <Avatar name={d?.name} />
          <div>
            <div className="font-bold text-base text-primary leading-tight">{d?.name}</div>
            <div className="text-xs font-normal text-on-surface-variant">Danh sách chuyến trong kỳ</div>
          </div>
        </div>
      }
      open={Boolean(d)}
      onCancel={onClose}
      footer={null}
      width={920}
    >
      {d && (
        <div className="space-y-4 pt-2">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            {[
              ['call', 'Số điện thoại', d.phone || 'Chưa cập nhật'],
              ['badge', 'Giấy phép lái xe', `${d.license_number || 'Chưa cập nhật'}${d.license_class ? ` · hạng ${d.license_class}` : ''}`],
              ['person', 'Trạng thái', d.status || '—']
            ].map(([icon, label, value]) => (
              <div key={label} className="flex items-center gap-2.5 rounded-xl bg-surface-container-low px-3 py-2.5">
                <span className="material-symbols-outlined text-[18px] text-primary">{icon}</span>
                <div className="min-w-0">
                  <div className="text-[11px] text-on-surface-variant">{label}</div>
                  <div className="font-bold text-on-surface truncate">{value}</div>
                </div>
              </div>
            ))}
          </div>

          {d.trips && d.trips.length > 0 ? (
            <div className="border border-surface-container rounded-xl overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-surface-container-low text-on-surface-variant text-[11px] uppercase tracking-wide">
                  <tr>
                    <th className="py-2.5 px-3 font-bold">Chuyến</th>
                    <th className="py-2.5 px-3 font-bold">Lộ trình</th>
                    <th className="py-2.5 px-3 font-bold">Bắt đầu (KH)</th>
                    <th className="py-2.5 px-3 font-bold">Hoàn thành</th>
                    <th className="py-2.5 px-3 font-bold text-right">Km tính công</th>
                    <th className="py-2.5 px-3 font-bold">Trạng thái</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-container">
                  {d.trips.map((t) => (
                    <tr key={t.id} className="hover:bg-surface-container-low/50 align-top">
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-mono font-bold text-primary">{t.code}</div>
                        <div className="flex flex-wrap gap-1 mt-1">
                          <Pill tone={t.role === 'SECONDARY' ? 'amber' : 'blue'}>{t.role === 'SECONDARY' ? 'Lái phụ' : 'Lái chính'}</Pill>
                          {t.replaced && <Pill tone="amber">Bị thay giữa chuyến</Pill>}
                          {t.replacement && <Pill tone="blue">Thay thế</Pill>}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-on-surface max-w-[260px]">{t.route || 'Chưa cập nhật'}</td>
                      <td className="py-3 px-3 text-on-surface-variant whitespace-nowrap tabular-nums">{formatVnDateTime(t.planned_start)}</td>
                      <td className="py-3 px-3 text-on-surface-variant whitespace-nowrap tabular-nums">
                        {formatVnDateTime(t.completed_at)}
                        {t.span_anomaly && (
                          <Tooltip title="Thao tác của tài xế trên chuyến kéo dài bất thường (quên bấm / dữ liệu sai) — không tính giờ chạy và số đêm.">
                            <div className="mt-1 cursor-help"><Pill tone="amber">Bất thường</Pill></div>
                          </Tooltip>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-bold tabular-nums whitespace-nowrap">
                        {t.km != null ? `${num(t.km)} km` : '—'}
                        {t.km != null && t.planned_distance_km != null && t.km < t.planned_distance_km && (
                          <div className="text-[11px] font-normal text-on-surface-variant">trên {num(t.planned_distance_km)} km</div>
                        )}
                      </td>
                      <td className="py-3 px-3"><TripStatus status={t.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <TableState message="Tài xế không có chuyến nào trong kỳ này." />
          )}
          <p className="text-[11px] text-on-surface-variant">
            Km tính công là km kế hoạch của chuyến; khi thay tài xế giữa chuyến thì chia theo chặng mỗi người đã chạy.
          </p>
        </div>
      )}
    </Modal>
  );
}

export default function ManagerDriversTab({
  loading,
  loadError,
  onRetry,
  totalDrivers = 0,
  driverSummary,
  driverSearch,
  setDriverSearch,
  filteredDrivers,
  onSelectDriver
}) {
  // Hiện tất cả tài xế; thứ tự do BE trả về (số chuyến hoàn thành giảm dần → km → tên)
  const visibleDrivers = filteredDrivers;

  const s = driverSummary || {};
  const waitLimit = s.wait_limit_minutes || 60;
  const maxSpan = s.max_trip_span_hours || 72;

  return (
    <div className="space-y-5">
      {/* Thẻ số liệu tổng của kỳ */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        <StatCard icon="groups" label="Tài xế có chạy" value={num(s.drivers_with_activity)} hint={`trên ${num(s.total_drivers)} tài xế`} />
        <StatCard icon="task_alt" label="Chuyến hoàn thành" value={num(s.total_completed_trips)} hint="theo ngày hoàn thành" />
        <StatCard icon="route" label="Km kế hoạch" value={num(s.total_distance_km)} hint="km theo tuyến" tone="green" />
        <StatCard
          icon="hourglass_top"
          label="Chờ tại điểm quá lâu"
          value={num(s.wait_over_limit)}
          hint={`lần chờ quá ${waitLimit} phút`}
          tone={(s.wait_over_limit || 0) > 0 ? 'amber' : 'muted'}
        />
        <StatCard
          icon="timer"
          label="Chạm ngưỡng 4h"
          value={num(s.continuous_driving_alerts)}
          hint="chuyến lái liên tục quá 4 giờ"
          tone={(s.continuous_driving_alerts || 0) > 0 ? 'red' : 'muted'}
        />
        <StatCard
          icon="report"
          label="Sự cố lỗi công ty"
          value={num(s.incidents_company_fault)}
          hint={`${num(s.claims_approved)} khiếu nại đã duyệt`}
          tone={(s.incidents_company_fault || 0) > 0 ? 'red' : 'muted'}
        />
      </div>

      <div className="bg-surface-container-lowest rounded-2xl shadow-sm border border-outline-variant/30">
        {/* Tiêu đề + công cụ */}
        <div className="px-6 pt-5 pb-4 flex flex-wrap items-end justify-between gap-4 border-b border-surface-container">
          <div>
            <h3 className="text-lg font-black text-primary tracking-tight">Bảng công chuyến theo tài xế</h3>
            <p className="text-xs text-on-surface-variant mt-0.5">Số liệu đầu vào để tính lương. Bấm tên tài xế để xem từng chuyến.</p>
          </div>
          <div className="relative w-72">
            <span className="material-symbols-outlined absolute left-3 top-2 text-on-surface-variant text-[18px] pointer-events-none">search</span>
            <input
              value={driverSearch}
              onChange={(e) => setDriverSearch(e.target.value)}
              className="w-full h-9 pl-9 pr-3 bg-surface-container-low rounded-xl text-xs text-on-surface placeholder:text-on-surface-variant focus:outline-none focus:ring-1 focus:ring-primary border border-surface-container"
              placeholder="Tìm tên, SĐT, số bằng lái..."
              type="text"
            />
          </div>
        </div>

        {loading ? (
          <div className="py-16 flex justify-center"><Spin size="large" /></div>
        ) : loadError ? (
          <TableState kind="error" message={loadError} onRetry={onRetry} />
        ) : visibleDrivers.length === 0 ? (
          <TableState
            message={totalDrivers > 0 && driverSearch
              ? `Không có tài xế nào khớp với "${driverSearch}".`
              : 'Không có tài xế nào chạy chuyến trong kỳ này.'}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="text-[11px] font-bold uppercase tracking-wide whitespace-nowrap">
                  <th className="py-2 px-6 bg-surface-container-low" rowSpan={2}>
                    <span className="text-on-surface-variant">Tài xế</span>
                  </th>
                  <th colSpan={4} className="py-2 px-3 text-center bg-primary/5 text-primary border-b-2 border-primary/40">Sản lượng</th>
                  <th className="py-2 px-3 text-center bg-emerald-500/5 text-emerald-700 border-b-2 border-emerald-500/40">Tại điểm</th>
                  <th colSpan={3} className="py-2 px-3 text-center bg-amber-500/5 text-amber-700 border-b-2 border-amber-500/40">Tuân thủ · an toàn</th>
                </tr>
                <tr className="text-[11px] font-semibold text-on-surface-variant bg-surface-container-low border-b border-surface-container whitespace-nowrap">
                  <th className="py-2.5 px-3 text-center">Chuyến</th>
                  <th className="py-2.5 px-3 text-center">Km KH</th>
                  <th className="py-2.5 px-3 text-center">Ngày · Đêm</th>
                  <th className="py-2.5 px-3 text-center">Giờ chạy</th>
                  <th className="py-2.5 px-3 text-center">Chờ tại điểm</th>
                  <th className="py-2.5 px-3 text-center">Chạm 4h</th>
                  <th className="py-2.5 px-3 text-center">Sự cố</th>
                  <th className="py-2.5 px-3 text-center">Khiếu nại</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-container">
                {visibleDrivers.map((d) => {
                  const tripSub = [
                    d.completed_as_secondary > 0 ? `phụ ${d.completed_as_secondary}` : null,
                    d.partial_trips > 0 ? `1 phần ${d.partial_trips}` : null,
                    d.unfinished_trips > 0 ? `dở ${d.unfinished_trips}` : null
                  ].filter(Boolean).join(' · ');
                  return (
                    <tr key={d.id} className={`hover:bg-surface-container-low/60 transition-colors ${d.is_inactive ? 'opacity-60' : ''}`}>
                      <td className="py-3.5 px-6">
                        <button type="button" onClick={() => onSelectDriver(d)} className="flex items-center gap-3 text-left group cursor-pointer">
                          <Avatar name={d.name} />
                          <div className="min-w-0">
                            <div className="font-bold text-sm text-on-surface group-hover:text-primary group-hover:underline whitespace-nowrap">{d.name}</div>
                            <div className="text-[11px] text-on-surface-variant flex items-center gap-1.5 mt-0.5 whitespace-nowrap">
                              <span className="tabular-nums">{d.phone || 'Chưa có SĐT'}</span>
                              {d.license_class && <><span>·</span><span>Hạng {d.license_class}</span></>}
                              {d.is_inactive && <Pill>{d.status}</Pill>}
                            </div>
                          </div>
                        </button>
                      </td>

                      <td className="py-3.5 px-3">
                        <Tooltip
                          title={`Lái chính ${d.completed_as_primary || 0} · lái phụ ${d.completed_as_secondary || 0}` +
                            `${d.partial_trips ? ` · ${d.partial_trips} chuyến chạy một phần (thay tài xế)` : ''}` +
                            `${d.unfinished_trips ? ` · ${d.unfinished_trips} chuyến chưa xong` : ''}`}
                        >
                          <div className="cursor-help"><Metric value={num(d.completed_trips)} sub={tripSub || null} /></div>
                        </Tooltip>
                      </td>
                      <td className="py-3.5 px-3"><Metric value={num(d.total_distance_km)} sub="km" tone="green" /></td>
                      <td className="py-3.5 px-3">
                        <Tooltip title="Số ngày (giờ VN) có thao tác chạy chuyến · số đêm chuyến kéo qua ngày">
                          <div className="cursor-help"><Metric value={`${d.working_days || 0} · ${d.overnight_count || 0}`} sub="ngày · đêm" /></div>
                        </Tooltip>
                      </td>
                      <td className="py-3.5 px-3">
                        <Tooltip
                          title={`Đo được ${d.trip_run_measured ?? 0}/${d.completed_trips ?? 0} chuyến (Rời điểm lấy hàng → Đến điểm giao cuối)` +
                            (d.span_anomaly_trips > 0
                              ? `. ${d.span_anomaly_trips} chuyến có thao tác kéo dài quá ${maxSpan} giờ — không tính, cần kiểm tra.`
                              : '')}
                        >
                          <div className="cursor-help text-center">
                            <div className="font-bold tabular-nums text-primary">{num(d.trip_run_hours)}h</div>
                            {d.span_anomaly_trips > 0 ? (
                              <div className="mt-0.5"><Pill tone="amber">{d.span_anomaly_trips} bất thường</Pill></div>
                            ) : (
                              <div className="text-[11px] text-on-surface-variant mt-0.5">{d.trip_run_measured ?? 0}/{d.completed_trips ?? 0} chuyến</div>
                            )}
                          </div>
                        </Tooltip>
                      </td>

                      <td className="py-3.5 px-3 text-center">
                        {d.wait_avg_minutes != null ? (
                          <div>
                            <div className="font-bold tabular-nums text-primary whitespace-nowrap">{d.wait_avg_minutes} phút</div>
                            {d.wait_over_limit > 0
                              ? <div className="mt-0.5"><Pill tone="amber">{d.wait_over_limit} lần &gt; {waitLimit}′</Pill></div>
                              : <div className="text-[11px] text-on-surface-variant mt-0.5">trung bình</div>}
                          </div>
                        ) : (
                          <span className="text-on-surface-variant/60">—</span>
                        )}
                      </td>

                      <td className="py-3.5 px-3 text-center"><CountBadge value={d.continuous_driving_alerts} /></td>
                      <td className="py-3.5 px-3 text-center">
                        <Tooltip title={`Lỗi công ty ${d.incidents_company_fault || 0} · khách quan / lỗi khách ${d.incidents_objective || 0} · chưa kết luận ${d.incidents_pending || 0}`}>
                          <div className="cursor-help">
                            <CountBadge value={d.incidents_company_fault} />
                            {(d.incidents_objective > 0 || d.incidents_pending > 0) && (
                              <div className="text-[11px] text-on-surface-variant mt-1">+{(d.incidents_objective || 0) + (d.incidents_pending || 0)} khác</div>
                            )}
                          </div>
                        </Tooltip>
                      </td>
                      <td className="py-3.5 px-3 text-center"><CountBadge value={d.claims_approved} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="px-6 py-4 border-t border-surface-container">
          <HowItWorks
            items={[
              'Chuyến: tính theo ngày hoàn thành trong kỳ. "phụ" = lái phụ, "1 phần" = thay tài xế giữa chuyến, "dở" = chuyến chưa xong.',
              'Km KH: km kế hoạch tuyến (VietMap). Lái chính và lái phụ cùng xe đều nhận đủ km; thay tài xế giữa chuyến thì chia theo chặng.',
              `Giờ chạy: từ thao tác Rời điểm lấy hàng đến Đến điểm giao cuối — chưa phải giờ lái GPS (chưa nối hộp đen). Chuyến kéo dài quá ${maxSpan} giờ bị loại và đánh dấu bất thường.`,
              `Chờ tại điểm: từ Đến tới Rời tại cùng điểm; cảnh báo khi quá ${waitLimit} phút.`,
              'Chạm 4h: số chuyến hệ thống cảnh báo tài xế lái liên tục quá 4 giờ. Sự cố: số kết luận lỗi công ty, "+n khác" là khách quan / chưa kết luận. Khiếu nại: chỉ tính khiếu nại đã duyệt bồi thường.'
            ]}
          />
        </div>
      </div>
    </div>
  );
}
