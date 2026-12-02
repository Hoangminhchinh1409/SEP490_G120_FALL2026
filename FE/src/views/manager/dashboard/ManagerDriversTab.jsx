"use client";
import React, { useMemo, useState } from 'react';
import { Spin, Tag, Tooltip, Modal, Select, Switch } from 'antd';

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
  ASSIGNED: { label: 'Đã gán', color: 'blue' },
  ACCEPTED: { label: 'Đã nhận', color: 'geekblue' },
  IN_PROGRESS: { label: 'Đang chạy', color: 'processing' },
  IN_TRANSIT: { label: 'Đang chạy', color: 'processing' },
  COMPLETED: { label: 'Hoàn thành', color: 'green' },
  CANCELLED: { label: 'Đã huỷ', color: 'default' }
};
const tripStatusTag = (status) => {
  const key = String(status || '').trim().toUpperCase().replace(/[^A-Z]+/g, '_');
  const meta = TRIP_STATUS[key] || { label: status || '—', color: 'orange' };
  return <Tag color={meta.color} className="m-0">{meta.label}</Tag>;
};

const num = (v) => (Number(v) || 0).toLocaleString('vi-VN');

const onTimeTone = (rate) => {
  if (rate == null) return 'text-on-surface-variant';
  if (rate >= 90) return 'text-emerald-700';
  if (rate < 70) return 'text-error';
  return 'text-amber-700';
};

const SORT_OPTIONS = [
  { value: 'completed_trips', label: 'Số chuyến hoàn thành' },
  { value: 'total_distance_km', label: 'Km kế hoạch' },
  { value: 'working_days', label: 'Ngày có chạy' },
  { value: 'on_time_rate', label: 'Tỷ lệ đúng giờ (thấp trước)' },
  { value: 'issues', label: 'Vi phạm / sự cố (nhiều trước)' },
  { value: 'name', label: 'Tên tài xế' }
];

const issueScore = (d) =>
  (d.continuous_driving_alerts || 0) + (d.incidents_company_fault || 0) + (d.claims_approved || 0) + (d.wait_over_limit || 0);

const sortDrivers = (list, key) => {
  const arr = [...list];
  const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'vi');
  switch (key) {
    case 'name':
      return arr.sort(byName);
    case 'on_time_rate':
      // Chưa đo được xếp cuối
      return arr.sort((a, b) => (a.on_time_rate ?? 101) - (b.on_time_rate ?? 101) || byName(a, b));
    case 'issues':
      return arr.sort((a, b) => issueScore(b) - issueScore(a) || byName(a, b));
    default:
      return arr.sort((a, b) => (Number(b[key]) || 0) - (Number(a[key]) || 0) || byName(a, b));
  }
};

function KpiCard({ label, value, hint, tone = 'text-primary' }) {
  return (
    <div className="rounded-xl border border-surface-container bg-surface-container-low px-4 py-3 min-w-0">
      <div className="text-[11px] font-bold uppercase tracking-wide text-on-surface-variant">{label}</div>
      <div className={`text-xl font-black mt-0.5 ${tone}`}>{value}</div>
      {hint && <div className="text-[11px] text-on-surface-variant mt-0.5 truncate">{hint}</div>}
    </div>
  );
}

export function ManagerDriverTripsModal({ selectedDriverModal, onClose }) {
  const d = selectedDriverModal;
  return (
    <Modal
      title={
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined text-primary">route</span>
          <span className="font-bold text-base text-primary">Chuyến trong kỳ: {d?.name}</span>
        </div>
      }
      open={Boolean(d)}
      onCancel={onClose}
      footer={null}
      width={900}
    >
      {d && (
        <div className="space-y-4 pt-2">
          <div className="bg-surface-container-low p-3 rounded-xl text-xs grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div>
              <span className="text-on-surface-variant">Số điện thoại: </span>
              <span className="font-bold text-primary">{d.phone || 'Chưa cập nhật'}</span>
            </div>
            <div>
              <span className="text-on-surface-variant">GPLX: </span>
              <span className="font-bold text-primary">
                {d.license_number || 'Chưa cập nhật'}{d.license_class ? ` (hạng ${d.license_class})` : ''}
              </span>
            </div>
            <div>
              <span className="text-on-surface-variant">Trạng thái: </span>
              <Tag color={d.is_inactive ? 'default' : 'green'} className="m-0">{d.status}</Tag>
            </div>
          </div>

          {d.trips && d.trips.length > 0 ? (
            <div className="border border-surface-container rounded-xl overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-surface-container-low text-on-surface-variant font-bold border-b border-surface-container">
                  <tr>
                    <th className="py-2.5 px-3">Mã chuyến</th>
                    <th className="py-2.5 px-3">Lộ trình</th>
                    <th className="py-2.5 px-3">Bắt đầu (KH)</th>
                    <th className="py-2.5 px-3">Hoàn thành</th>
                    <th className="py-2.5 px-3">Vai trò</th>
                    <th className="py-2.5 px-3 text-right">Km tính công</th>
                    <th className="py-2.5 px-3">Trạng thái</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-container">
                  {d.trips.map((t) => (
                    <tr key={t.id} className="hover:bg-surface-container-low/50">
                      <td className="py-2.5 px-3 font-mono font-bold text-primary whitespace-nowrap">{t.code}</td>
                      <td className="py-2.5 px-3">{t.route || 'Chưa cập nhật'}</td>
                      <td className="py-2.5 px-3 text-on-surface-variant whitespace-nowrap">{formatVnDateTime(t.planned_start)}</td>
                      <td className="py-2.5 px-3 text-on-surface-variant whitespace-nowrap">
                        {formatVnDateTime(t.completed_at)}
                        {t.span_anomaly && (
                          <Tooltip title="Thao tác của tài xế trên chuyến trải dài bất thường (quên bấm / dữ liệu sai) — không tính giờ chạy và số đêm.">
                            <Tag color="warning" className="ml-1 text-[10px] cursor-help">Bất thường</Tag>
                          </Tooltip>
                        )}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {t.role === 'SECONDARY' ? 'Lái phụ' : 'Lái chính'}
                        {t.replaced && <Tag color="orange" className="ml-1 text-[10px]">Bị thay giữa chuyến</Tag>}
                        {t.replacement && <Tag color="purple" className="ml-1 text-[10px]">Thay thế</Tag>}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono whitespace-nowrap">
                        {t.km != null ? `${num(t.km)} km` : '—'}
                        {t.km != null && t.planned_distance_km != null && t.km < t.planned_distance_km && (
                          <span className="text-on-surface-variant"> / {num(t.planned_distance_km)}</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">{tripStatusTag(t.status)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="text-center py-6 text-on-surface-variant text-xs italic bg-surface-container-low rounded-xl">
              Tài xế không có chuyến nào trong kỳ này.
            </div>
          )}
          <p className="text-[11px] text-on-surface-variant">
            Km tính công: km kế hoạch của chuyến; khi thay tài xế giữa chuyến thì chia theo chặng mỗi người đã chạy.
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
  const [sortKey, setSortKey] = useState('completed_trips');
  const [showIdle, setShowIdle] = useState(false);

  const visibleDrivers = useMemo(() => {
    const list = showIdle ? filteredDrivers : filteredDrivers.filter((d) => d.has_activity && !d.is_inactive);
    return sortDrivers(list, sortKey);
  }, [filteredDrivers, showIdle, sortKey]);
  const hiddenCount = filteredDrivers.length - (showIdle ? filteredDrivers.length : visibleDrivers.length);

  const s = driverSummary || {};
  const waitLimit = s.wait_limit_minutes || 60;
  const tolerance = s.on_time_tolerance_minutes || 30;
  const maxSpan = s.max_trip_span_hours || 72;

  return (
    <div className="bg-surface-container-lowest rounded-2xl shadow-sm p-6 border border-outline-variant/30 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h3 className="text-xl font-black text-primary tracking-tight">Hiệu suất tài xế · Bảng công chuyến</h3>
          <p className="text-xs text-on-surface-variant mt-1">
            Số liệu đầu vào để kế toán tính lương (hệ thống không tính tiền lương). Bấm tên tài xế để xem từng chuyến.
          </p>
        </div>
      </div>

      {/* Thẻ KPI tổng của kỳ */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <KpiCard label="Tài xế có chạy" value={num(s.drivers_with_activity)} hint={`trên ${num(s.total_drivers)} tài xế`} />
        <KpiCard label="Chuyến hoàn thành" value={num(s.total_completed_trips)} />
        <KpiCard label="Km kế hoạch" value={`${num(s.total_distance_km)} km`} tone="text-emerald-700" />
        <KpiCard
          label="Đúng giờ"
          value={s.on_time_rate != null ? `${s.on_time_rate}%` : '—'}
          hint={`${num(s.on_time_stops)}/${num(s.on_time_measured)} điểm giao`}
          tone={onTimeTone(s.on_time_rate)}
        />
        <KpiCard
          label="Chạm ngưỡng 4h"
          value={num(s.continuous_driving_alerts)}
          hint="số chuyến có cảnh báo MSG44"
          tone={(s.continuous_driving_alerts || 0) > 0 ? 'text-error' : 'text-primary'}
        />
        <KpiCard
          label="Sự cố lỗi công ty"
          value={num(s.incidents_company_fault)}
          hint={`${num(s.claims_approved)} khiếu nại đã duyệt`}
          tone={(s.incidents_company_fault || 0) > 0 ? 'text-error' : 'text-primary'}
        />
      </div>

      {/* Bộ lọc */}
      <div className="flex flex-wrap items-center gap-3 border-b border-surface-container pb-4">
        <div className="w-full sm:w-72 relative">
          <span className="material-symbols-outlined absolute left-3 top-2.5 text-on-surface-variant text-[18px] pointer-events-none">
            search
          </span>
          <input
            value={driverSearch}
            onChange={(e) => setDriverSearch(e.target.value)}
            className="w-full h-9 pl-9 pr-4 bg-surface-container-low rounded-xl text-xs text-on-surface placeholder:text-on-surface-variant focus:outline-none focus:bg-surface-container-lowest focus:ring-1 focus:ring-primary border border-surface-container"
            placeholder="Tìm tên, SĐT, số bằng lái..."
            type="text"
          />
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="text-on-surface-variant">Sắp xếp:</span>
          <Select size="small" value={sortKey} onChange={setSortKey} options={SORT_OPTIONS} className="w-56" />
        </div>
        <label className="flex items-center gap-2 text-xs text-on-surface-variant cursor-pointer">
          <Switch size="small" checked={showIdle} onChange={setShowIdle} />
          Hiện tài xế không có chuyến / đã khoá
          {!showIdle && hiddenCount > 0 && <span>({hiddenCount} đang ẩn)</span>}
        </label>
      </div>

      {loading ? (
        <div className="py-16 flex justify-center"><Spin size="large" /></div>
      ) : loadError ? (
        <div className="py-10 px-6 rounded-xl bg-error-container/20 border border-error/30 text-center space-y-2">
          <div className="font-bold text-error text-sm">{loadError}</div>
          <button
            type="button"
            onClick={onRetry}
            className="px-4 py-1.5 rounded-lg bg-primary text-on-primary text-xs font-semibold cursor-pointer"
          >
            Thử tải lại
          </button>
        </div>
      ) : visibleDrivers.length === 0 ? (
        <div className="py-12 text-center text-on-surface-variant text-sm">
          {totalDrivers > 0 && driverSearch
            ? `Không có tài xế nào khớp với "${driverSearch}".`
            : 'Không có tài xế nào chạy chuyến trong kỳ này.'}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-surface-container-low text-on-surface-variant uppercase text-[11px] font-extrabold tracking-wider border-b border-surface-container">
                <th className="py-3 px-4" rowSpan={2}>Tài xế</th>
                <th className="py-2 px-3 text-center border-l border-surface-container" colSpan={4}>Sản lượng (bảng công)</th>
                <th className="py-2 px-3 text-center border-l border-surface-container" colSpan={2}>Chất lượng</th>
                <th className="py-2 px-3 text-center border-l border-surface-container" colSpan={3}>Tuân thủ · an toàn</th>
              </tr>
              <tr className="bg-surface-container-low text-on-surface-variant text-[11px] font-bold border-b border-surface-container">
                <th className="py-2 px-3 text-center border-l border-surface-container">Chuyến HT</th>
                <th className="py-2 px-3 text-center">Km KH</th>
                <th className="py-2 px-3 text-center">Ngày chạy · Đêm</th>
                <th className="py-2 px-3 text-center">Giờ chạy</th>
                <th className="py-2 px-3 text-center border-l border-surface-container">Đúng giờ</th>
                <th className="py-2 px-3 text-center">Chờ tại điểm</th>
                <th className="py-2 px-3 text-center border-l border-surface-container">Chạm 4h</th>
                <th className="py-2 px-3 text-center">Sự cố</th>
                <th className="py-2 px-3 text-center">Khiếu nại</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-container text-xs">
              {visibleDrivers.map((d) => (
                <tr key={d.id} className={`hover:bg-surface-container-low/60 transition-colors ${d.is_inactive ? 'opacity-60' : ''}`}>
                  <td className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => onSelectDriver(d)}
                      className="flex items-center gap-3 text-left group cursor-pointer"
                    >
                      <div className="w-8 h-8 shrink-0 rounded-full bg-primary/10 text-primary flex items-center justify-center font-bold text-xs group-hover:bg-primary group-hover:text-on-primary transition-colors">
                        {d.name?.charAt(0) || 'TX'}
                      </div>
                      <div>
                        <div className="font-bold text-primary group-hover:underline">{d.name}</div>
                        <div className="text-[11px] text-on-surface-variant font-mono flex items-center gap-1.5 mt-0.5 flex-wrap">
                          <span>{d.phone || 'Chưa có SĐT'}</span>
                          <span>·</span>
                          <span>GPLX {d.license_number || '—'}</span>
                          {d.license_class && <Tag color="blue" className="text-[10px] px-1 py-0 m-0">Hạng {d.license_class}</Tag>}
                          {d.is_inactive && <Tag className="text-[10px] px-1 py-0 m-0">{d.status}</Tag>}
                        </div>
                      </div>
                    </button>
                  </td>

                  <td className="py-3 px-3 text-center border-l border-surface-container">
                    <Tooltip
                      title={`Lái chính ${d.completed_as_primary || 0} · lái phụ ${d.completed_as_secondary || 0}` +
                        `${d.partial_trips ? ` · ${d.partial_trips} chuyến chạy một phần (thay tài xế)` : ''}` +
                        `${d.unfinished_trips ? ` · ${d.unfinished_trips} chuyến chưa xong` : ''}`}
                    >
                      <div className="cursor-help">
                      <span className="font-bold text-primary">{d.completed_trips}</span>
                      {(d.completed_as_secondary > 0 || d.partial_trips > 0) && (
                        <div className="text-[10px] text-on-surface-variant">
                          {d.completed_as_secondary > 0 && `phụ ${d.completed_as_secondary}`}
                          {d.completed_as_secondary > 0 && d.partial_trips > 0 && ' · '}
                          {d.partial_trips > 0 && `1 phần ${d.partial_trips}`}
                        </div>
                      )}
                      </div>
                    </Tooltip>
                  </td>

                  <td className="py-3 px-3 text-center font-mono font-bold text-emerald-700 whitespace-nowrap">
                    {num(d.total_distance_km)} km
                  </td>

                  <td className="py-3 px-3 text-center font-mono whitespace-nowrap">
                    <Tooltip title="Ngày có thao tác chạy chuyến (giờ VN) · số đêm chuyến kéo qua ngày">
                      <span className="cursor-help">{d.working_days || 0} · {d.overnight_count || 0}</span>
                    </Tooltip>
                  </td>

                  <td className="py-3 px-3 text-center font-mono whitespace-nowrap">
                    <Tooltip
                      title={`Đo được ${d.trip_run_measured ?? 0}/${d.completed_trips ?? 0} chuyến (Rời điểm lấy hàng → Đến điểm giao cuối)` +
                        (d.span_anomaly_trips > 0
                          ? `. ${d.span_anomaly_trips} chuyến có thao tác trải dài quá ${maxSpan} giờ (quên bấm / dữ liệu sai) — không tính giờ chạy và số đêm, cần kiểm tra.`
                          : '')}
                    >
                      <div className="cursor-help">
                        {num(d.trip_run_hours)}h
                        {(d.completed_trips ?? 0) > 0 && (d.trip_run_measured ?? 0) < d.completed_trips && (
                          <span className="text-[10px] text-on-surface-variant ml-1">({d.trip_run_measured ?? 0}/{d.completed_trips})</span>
                        )}
                        {d.span_anomaly_trips > 0 && (
                          <div className="text-[10px] font-bold text-amber-700">{d.span_anomaly_trips} chuyến bất thường</div>
                        )}
                      </div>
                    </Tooltip>
                  </td>

                  <td className="py-3 px-3 text-center border-l border-surface-container whitespace-nowrap">
                    {d.on_time_measured > 0 ? (
                      <Tooltip title={d.on_time_unmeasured ? `${d.on_time_unmeasured} điểm giao thiếu giờ kế hoạch, không tính` : undefined}>
                        <div className={d.on_time_unmeasured ? 'cursor-help' : undefined}>
                          <span className={`font-mono font-bold ${onTimeTone(d.on_time_rate)}`}>{d.on_time_rate}%</span>
                          <div className="text-[10px] text-on-surface-variant">{d.on_time_stops}/{d.on_time_measured} điểm</div>
                        </div>
                      </Tooltip>
                    ) : (
                      <span className="text-on-surface-variant">—</span>
                    )}
                  </td>

                  <td className="py-3 px-3 text-center whitespace-nowrap">
                    {d.wait_avg_minutes != null ? (
                      <>
                        <span className="font-mono">TB {d.wait_avg_minutes}′</span>
                        {d.wait_over_limit > 0 && (
                          <div className="text-[10px] font-bold text-amber-700">{d.wait_over_limit} lần &gt; {waitLimit}′</div>
                        )}
                      </>
                    ) : (
                      <span className="text-on-surface-variant">—</span>
                    )}
                  </td>

                  <td className="py-3 px-3 text-center border-l border-surface-container">
                    <span className={d.continuous_driving_alerts > 0 ? 'font-black text-error' : 'text-on-surface-variant'}>
                      {d.continuous_driving_alerts || 0}
                    </span>
                  </td>

                  <td className="py-3 px-3 text-center whitespace-nowrap">
                    <Tooltip title={`Lỗi công ty ${d.incidents_company_fault || 0} · khách quan / lỗi khách ${d.incidents_objective || 0} · chưa kết luận ${d.incidents_pending || 0}`}>
                      <div className="cursor-help">
                        <span className={d.incidents_company_fault > 0 ? 'font-black text-error' : 'text-on-surface-variant'}>
                          {d.incidents_company_fault || 0}
                        </span>
                        {(d.incidents_objective > 0 || d.incidents_pending > 0) && (
                          <div className="text-[10px] text-on-surface-variant">
                            +{(d.incidents_objective || 0) + (d.incidents_pending || 0)} khác
                          </div>
                        )}
                      </div>
                    </Tooltip>
                  </td>

                  <td className="py-3 px-3 text-center">
                    <span className={d.claims_approved > 0 ? 'font-black text-error' : 'text-on-surface-variant'}>
                      {d.claims_approved || 0}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <ul className="pt-4 text-[11px] text-on-surface-variant space-y-0.5 list-disc pl-4">
            <li>Chuyến HT tính theo ngày hoàn thành trong kỳ. Km theo kế hoạch tuyến (VietMap); lái chính và lái phụ cùng xe đều nhận đủ km, thay tài xế giữa chuyến thì chia theo chặng.</li>
            <li>Giờ chạy tính từ thao tác của tài xế (Rời điểm lấy hàng → Đến điểm giao cuối), chưa phải giờ lái GPS (chưa nối hộp đen).</li>
            <li>Đúng giờ: đến điểm giao không quá {tolerance} phút sau giờ kế hoạch; xanh ≥ 90%, đỏ &lt; 70%. Chờ tại điểm: Đến → Rời, ngưỡng cảnh báo {waitLimit} phút (MSG68).</li>
            <li>Chạm 4h: số chuyến có cảnh báo lái liên tục 4 giờ (MSG44). Sự cố: số lỗi công ty, kèm sự cố khách quan / chưa kết luận. Khiếu nại: chỉ tính khiếu nại đã duyệt bồi thường.</li>
          </ul>
        </div>
      )}
    </div>
  );
}
