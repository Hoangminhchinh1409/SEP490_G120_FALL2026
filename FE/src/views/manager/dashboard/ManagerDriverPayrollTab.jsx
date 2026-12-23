"use client";
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Spin, Tooltip, Modal, InputNumber, Form, message } from 'antd';
import { managerApi } from '../../../api/managerApi';
import { downloadPayrollReport } from './managerReportExcel';
import { StatCard, Pill, Avatar, HowItWorks, TableState } from './driverTabUi';

// Bảng lương tài xế (thử nghiệm — SRS_PLAN G49). Chưa lưu kỳ, chưa duyệt, hệ thống không chi trả.
// Lương = km VietMap của chuyến hoàn thành × đơn giá/km + chuyến huỷ sau khi đã chạy × mức cố định + phụ cấp đêm.

const vnd = (v) => `${(Number(v) || 0).toLocaleString('vi-VN')} đ`;
const km = (v) => `${(Number(v) || 0).toLocaleString('vi-VN')} km`;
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
  return Number.isNaN(d.getTime()) ? '—' : VN_DATETIME.format(d).replace(',', '');
};

const POLICY_FIELDS = [
  { name: 'rate_per_km', label: 'Đơn giá mỗi km (đ / km)', min: 0, max: 1000000, step: 100, money: true },
  { name: 'cancelled_trip_flat', label: 'Chuyến bị huỷ sau khi đã chạy (đ / chuyến)', min: 0, step: 50000, money: true },
  { name: 'secondary_share_percent', label: 'Lái phụ nhận (% so với lái chính)', min: 0, max: 100, step: 5 },
  { name: 'overnight_allowance', label: 'Phụ cấp đêm (đ / đêm)', min: 0, step: 10000, money: true }
];

const moneyFormatter = (v) => (v === undefined || v === null || v === '' ? '' : `${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, '.'));
const moneyParser = (v) => (v ? v.replace(/[^\d-]/g, '') : '');

/** Một dòng chính sách: biểu tượng + nhãn + giá trị. */
const PolicyItem = ({ icon, label, value }) => (
  <div className="flex items-center gap-3 rounded-xl bg-surface-container-low px-3 py-2.5 min-w-0">
    <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
      <span className="material-symbols-outlined text-[18px] leading-none">{icon}</span>
    </div>
    <div className="min-w-0">
      <div className="text-[11px] text-on-surface-variant truncate">{label}</div>
      <div className="text-sm font-bold text-on-surface tabular-nums truncate">{value}</div>
    </div>
  </div>
);

/** Ô tiền: số + dòng phụ. */
const Money = ({ value, sub, strong = false, muted = false }) => (
  <div className="text-right">
    <div className={`tabular-nums whitespace-nowrap ${strong ? 'font-black text-emerald-700 text-sm' : muted ? 'text-on-surface-variant/60' : 'font-semibold text-on-surface'}`}>
      {muted ? '—' : vnd(value)}
    </div>
    {sub && <div className="text-[11px] text-on-surface-variant mt-0.5 whitespace-nowrap">{sub}</div>}
  </div>
);

/** Diễn giải cách tính tiền 1 chuyến. */
const tripFormula = (t, policy) => {
  if (t.kind === 'CANCELLED') {
    const parts = [`Chuyến huỷ sau khi đã chạy ${vnd(policy.cancelled_trip_flat)}`];
    if (t.role_factor < 1) parts.push(`× ${Math.round(t.role_factor * 100)}% lái phụ`);
    return parts.join(' ');
  }
  if (t.missing_km) return 'Chuyến chưa có km kế hoạch — chưa tính tiền';
  const parts = [`${km(t.km)} × ${vnd(policy.rate_per_km)}`];
  if (t.share < 1) parts.push(`(chạy ${Math.round(t.share * 100)}% trên ${km(t.planned_distance_km)})`);
  if (t.role_factor < 1) parts.push(`× ${Math.round(t.role_factor * 100)}% lái phụ`);
  return parts.join(' ');
};

function PayrollTripsModal({ line, policy, onClose }) {
  return (
    <Modal
      open={Boolean(line)}
      onCancel={onClose}
      footer={null}
      width={940}
      title={
        <div className="flex items-center gap-3">
          <Avatar name={line?.name} />
          <div>
            <div className="font-bold text-base text-primary leading-tight">{line?.name}</div>
            <div className="text-xs font-normal text-on-surface-variant">Chi tiết cách tính lương</div>
          </div>
        </div>
      }
    >
      {line && (
        <div className="space-y-4 pt-2 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {[
              ['Tiền km', `${km(line.total_distance_km)} × ${vnd(policy.rate_per_km)}`, line.km_pay],
              ['Chuyến huỷ sau khi đã chạy', `${line.cancelled_trips} chuyến × ${vnd(policy.cancelled_trip_flat)}`, line.cancelled_pay],
              ['Phụ cấp đêm', `${line.overnight_count} đêm × ${vnd(policy.overnight_allowance)}`, line.overnight_pay]
            ].map(([label, how, amount]) => (
              <div key={label} className="rounded-xl bg-surface-container-low px-3 py-2.5">
                <div className="text-[11px] text-on-surface-variant">{label}</div>
                <div className="text-sm font-black text-on-surface tabular-nums">{vnd(amount)}</div>
                <div className="text-[11px] text-on-surface-variant mt-0.5">{how}</div>
              </div>
            ))}
          </div>

          {line.trips.length === 0 ? (
            <TableState message="Không có chuyến được trả tiền trong kỳ." />
          ) : (
            <div className="border border-surface-container rounded-xl overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-surface-container-low text-on-surface-variant text-[11px] uppercase tracking-wide">
                  <tr>
                    <th className="py-2.5 px-3 font-bold">Chuyến</th>
                    <th className="py-2.5 px-3 font-bold">Lộ trình</th>
                    <th className="py-2.5 px-3 font-bold">Thời điểm</th>
                    <th className="py-2.5 px-3 font-bold">Cách tính</th>
                    <th className="py-2.5 px-3 font-bold text-right">Thành tiền</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-container">
                  {line.trips.map((t) => (
                    <tr key={t.id} className="align-top">
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-mono font-bold text-primary">{t.code}</div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {t.kind === 'CANCELLED'
                            ? <Pill tone="red">Bị huỷ</Pill>
                            : <Pill tone="green">Hoàn thành</Pill>}
                          {t.role === 'SECONDARY' && <Pill tone="amber">Lái phụ</Pill>}
                        </div>
                      </td>
                      <td className="py-3 px-3 max-w-[240px]">{t.route || '—'}</td>
                      <td className="py-3 px-3 whitespace-nowrap tabular-nums text-on-surface-variant">
                        {t.kind === 'CANCELLED' ? `KH ${formatVnDateTime(t.planned_start)}` : formatVnDateTime(t.completed_at)}
                      </td>
                      <td className={`py-3 px-3 ${t.missing_km ? 'text-amber-700' : 'text-on-surface-variant'}`}>{tripFormula(t, policy)}</td>
                      <td className="py-3 px-3 text-right font-bold tabular-nums whitespace-nowrap">{vnd(t.pay)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-surface-container-low font-bold">
                    <td colSpan={4} className="py-2.5 px-3 text-right text-on-surface-variant">Tổng tiền chuyến</td>
                    <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">{vnd(line.km_pay + line.cancelled_pay)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

export default function ManagerDriverPayrollTab({ period, displayPeriod }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [adjustments, setAdjustments] = useState({});
  const [detailLine, setDetailLine] = useState(null);
  const [policyOpen, setPolicyOpen] = useState(false);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [form] = Form.useForm();

  const fetchPayroll = useCallback(async (options = {}) => {
    try {
      const res = await managerApi.getDriverPayroll(period, options);
      setData(res);
      setLoadError(null);
    } catch (error) {
      setLoadError(error?.message || 'Không tải được bảng lương.');
    } finally {
      setLoading(false);
    }
  }, [period]);

  // Nút "Tính lại" / sau khi lưu chính sách
  const load = useCallback((options = {}) => {
    setLoading(true);
    return fetchPayroll(options);
  }, [fetchPayroll]);

  // Lần đầu: loading khởi tạo = true. Đổi kỳ thì component được dựng lại (key={period} ở ManagerDashboard)
  // nên điều chỉnh tay của kỳ trước tự xoá.
  useEffect(() => {
    let ignore = false;
    async function init() {
      if (!ignore) await fetchPayroll();
    }
    init();
    return () => { ignore = true; };
  }, [fetchPayroll]);

  const lines = useMemo(() => data?.drivers || [], [data]);
  const policy = data?.policy || {};
  const summary = data?.summary || {};
  const adjustTotal = lines.reduce((s, l) => s + (Number(adjustments[l.driver_id]) || 0), 0);
  const grandTotal = (summary.gross_pay || 0) + adjustTotal;

  const openPolicy = () => {
    form.setFieldsValue(policy);
    setPolicyOpen(true);
  };

  const savePolicy = async () => {
    let values;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    setSavingPolicy(true);
    try {
      await managerApi.updatePayrollPolicy(values);
      message.success('Đã lưu chính sách lương.');
      setPolicyOpen(false);
      await load();
    } catch (error) {
      message.error(error?.message || 'Không lưu được chính sách lương.');
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleExport = async () => {
    if (!data || exporting) return;
    setExporting(true);
    try {
      const filename = await downloadPayrollReport({ payroll: data, adjustments });
      message.success(`Đã xuất ${filename}`);
    } catch (error) {
      console.error('Lỗi xuất bảng lương:', error);
      message.error('Không tạo được file Excel.');
    } finally {
      setExporting(false);
    }
  };

  if (loading && !data) {
    return <div className="py-20 flex justify-center bg-surface-container-lowest rounded-2xl border border-outline-variant/30"><Spin size="large" /></div>;
  }

  return (
    <div className="space-y-5">
      {/* Thẻ số liệu */}
      {data && (
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4">
          <StatCard
            icon="groups"
            label="Tài xế"
            value={lines.length}
            hint={summary.drivers_need_review ? `${summary.drivers_need_review} người cần xem` : 'có chuyến được trả tiền'}
          />
          <StatCard icon="route" label="Tiền km" value={vnd(summary.km_pay)} hint={km(summary.total_distance_km)} />
          <StatCard
            icon="cancel"
            label="Chuyến huỷ sau khi chạy"
            value={vnd(summary.cancelled_pay)}
            hint={`${summary.cancelled_trips || 0} chuyến`}
            tone={(summary.cancelled_trips || 0) > 0 ? 'red' : 'muted'}
          />
          <StatCard icon="bedtime" label="Phụ cấp đêm" value={vnd(summary.overnight_pay)} tone="amber" />
          <StatCard
            icon="payments"
            label="Tổng tạm tính"
            value={vnd(grandTotal)}
            hint={adjustTotal ? `gồm điều chỉnh ${vnd(adjustTotal)}` : displayPeriod}
            highlight
          />
        </div>
      )}

      {/* Chính sách lương */}
      {data && (
        <div className="bg-surface-container-lowest rounded-2xl shadow-sm border border-outline-variant/30 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-black text-primary">Chính sách lương</h3>
                {data.policy_is_default ? <Pill tone="amber">Mặc định</Pill> : <Pill tone="green">Đã cấu hình</Pill>}
              </div>
              <p className="text-xs text-on-surface-variant mt-0.5">
                {data.policy_is_default
                  ? 'Đang dùng mức mặc định — bấm "Sửa chính sách" để đặt đơn giá của công ty.'
                  : `Cập nhật lần cuối ${formatVnDateTime(data.policy_updated_time)}.`}
              </p>
            </div>
            <button
              type="button"
              onClick={openPolicy}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-surface-container-low text-primary text-xs font-bold hover:bg-surface-container transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px]">tune</span>
              Sửa chính sách
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            <PolicyItem icon="route" label="Đơn giá mỗi km (chuyến hoàn thành)" value={`${vnd(policy.rate_per_km)} / km`} />
            <PolicyItem icon="cancel" label="Chuyến bị huỷ sau khi đã chạy" value={`${vnd(policy.cancelled_trip_flat)} / chuyến`} />
            <PolicyItem icon="group" label="Lái phụ nhận" value={`${policy.secondary_share_percent}% so với lái chính`} />
            <PolicyItem icon="bedtime" label="Phụ cấp đêm" value={`${vnd(policy.overnight_allowance)} / đêm`} />
          </div>
        </div>
      )}

      {/* Bảng lương */}
      <div className="bg-surface-container-lowest rounded-2xl shadow-sm border border-outline-variant/30">
        <div className="px-6 pt-5 pb-4 flex flex-wrap items-end justify-between gap-4 border-b border-surface-container">
          <div>
            <h3 className="text-lg font-black text-primary tracking-tight">Bảng lương tài xế · {displayPeriod}</h3>
            <p className="text-xs text-on-surface-variant mt-0.5 max-w-2xl">
              Tạm tính theo km kế hoạch (VietMap) của chuyến hoàn thành. Hệ thống không chi trả, chưa gồm thuế TNCN / BHXH; ô điều chỉnh không được lưu, chỉ đưa vào file Excel.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => load({ refresh: true })}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-surface-container-low text-primary text-xs font-bold hover:bg-surface-container transition-colors cursor-pointer disabled:opacity-60"
            >
              <span className={`material-symbols-outlined text-[16px] ${loading ? 'animate-spin' : ''}`}>refresh</span>
              Tính lại
            </button>
            <button
              type="button"
              onClick={handleExport}
              disabled={!data || exporting || lines.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-primary text-on-primary text-xs font-bold hover:bg-primary/90 transition-colors cursor-pointer shadow-sm disabled:opacity-60"
            >
              <span className={`material-symbols-outlined text-[16px] ${exporting ? 'animate-spin' : ''}`}>{exporting ? 'progress_activity' : 'file_download'}</span>
              {exporting ? 'Đang tạo file...' : 'Xuất Excel'}
            </button>
          </div>
        </div>

        {loadError ? (
          <TableState kind="error" message={loadError} onRetry={() => load({ refresh: true })} />
        ) : lines.length === 0 ? (
          <TableState message="Không có tài xế nào có chuyến được trả tiền trong kỳ này." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-surface-container-low text-on-surface-variant text-[11px] font-bold uppercase tracking-wide border-b border-surface-container whitespace-nowrap">
                  <th className="py-3 px-6">Tài xế</th>
                  <th className="py-3 px-3 text-right">Tiền km</th>
                  <th className="py-3 px-3 text-right">Chuyến huỷ</th>
                  <th className="py-3 px-3 text-right">Phụ cấp đêm</th>
                  <th className="py-3 px-3 text-right">Điều chỉnh (±)</th>
                  <th className="py-3 px-3 text-right">Tổng</th>
                  <th className="py-3 px-6">Cần xem</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-container">
                {lines.map((l) => {
                  const a = Number(adjustments[l.driver_id]) || 0;
                  const kmSub = [
                    `${km(l.total_distance_km)} · ${l.completed_trips} chuyến`,
                    l.completed_as_secondary ? `phụ ${l.completed_as_secondary}` : null,
                    l.partial_trips ? `1 phần ${l.partial_trips}` : null
                  ].filter(Boolean).join(' · ');
                  const hasFlags = l.incidents_company_fault || l.claims_approved || l.span_anomaly_trips ||
                    l.trips_without_actions || l.missing_km_trips || l.continuous_driving_alerts;
                  return (
                    <tr key={l.driver_id} className="hover:bg-surface-container-low/60 transition-colors">
                      <td className="py-3.5 px-6">
                        <button type="button" onClick={() => setDetailLine(l)} className="flex items-center gap-3 text-left group cursor-pointer">
                          <Avatar name={l.name} />
                          <div>
                            <div className="font-bold text-sm text-on-surface group-hover:text-primary group-hover:underline whitespace-nowrap">{l.name}</div>
                            <div className="text-[11px] text-on-surface-variant tabular-nums">{l.phone || '—'}</div>
                          </div>
                        </button>
                      </td>
                      <td className="py-3.5 px-3"><Money value={l.km_pay} sub={kmSub} /></td>
                      <td className="py-3.5 px-3"><Money value={l.cancelled_pay} sub={`${l.cancelled_trips} chuyến`} muted={!l.cancelled_pay} /></td>
                      <td className="py-3.5 px-3"><Money value={l.overnight_pay} sub={`${l.overnight_count} đêm`} muted={!l.overnight_pay} /></td>
                      <td className="py-3.5 px-3 text-right">
                        <InputNumber
                          size="small"
                          value={adjustments[l.driver_id] ?? null}
                          onChange={(v) => setAdjustments((prev) => ({ ...prev, [l.driver_id]: v }))}
                          step={50000}
                          formatter={moneyFormatter}
                          parser={moneyParser}
                          placeholder="0"
                          className="w-32"
                        />
                      </td>
                      <td className="py-3.5 px-3"><Money value={l.gross_pay + a} strong /></td>
                      <td className="py-3.5 px-6">
                        {hasFlags ? (
                          <div className="flex flex-wrap gap-1">
                            {l.incidents_company_fault > 0 && <Pill tone="red">{l.incidents_company_fault} sự cố lỗi công ty</Pill>}
                            {l.claims_approved > 0 && <Pill tone="red">{l.claims_approved} khiếu nại</Pill>}
                            {l.missing_km_trips > 0 && (
                              <Tooltip title="Chuyến đã hoàn thành nhưng chưa có km kế hoạch nên chưa tính tiền km — cần cập nhật tuyến hoặc nhập điều chỉnh.">
                                <span className="cursor-help"><Pill tone="amber">{l.missing_km_trips} chuyến thiếu km</Pill></span>
                              </Tooltip>
                            )}
                            {l.span_anomaly_trips > 0 && (
                              <Tooltip title="Thao tác trên chuyến kéo dài bất thường — số đêm chưa tính, cần kiểm tra trước khi chốt.">
                                <span className="cursor-help"><Pill tone="amber">{l.span_anomaly_trips} chuyến bất thường</Pill></span>
                              </Tooltip>
                            )}
                            {l.trips_without_actions > 0 && (
                              <Tooltip title="Chuyến được tính tiền nhưng tài xế không bấm thao tác nào trên app (thường do chuyến được đóng từ phía điều phối) — nên xác nhận lại với tài xế.">
                                <span className="cursor-help"><Pill tone="amber">{l.trips_without_actions} chuyến không có thao tác</Pill></span>
                              </Tooltip>
                            )}
                            {l.continuous_driving_alerts > 0 && <Pill tone="amber">{l.continuous_driving_alerts} lần chạm 4h</Pill>}
                          </div>
                        ) : (
                          <span className="text-on-surface-variant/60">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-surface-container-low border-t border-surface-container text-xs font-bold">
                  <td className="py-3 px-6 text-on-surface-variant">Tổng cộng ({lines.length} tài xế)</td>
                  <td className="py-3 px-3 text-right tabular-nums">{vnd(summary.km_pay)}</td>
                  <td className="py-3 px-3 text-right tabular-nums">{vnd(summary.cancelled_pay)}</td>
                  <td className="py-3 px-3 text-right tabular-nums">{vnd(summary.overnight_pay)}</td>
                  <td className="py-3 px-3 text-right tabular-nums">{vnd(adjustTotal)}</td>
                  <td className="py-3 px-3 text-right tabular-nums text-emerald-700 text-sm font-black">{vnd(grandTotal)}</td>
                  <td className="py-3 px-6" />
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        <div className="px-6 py-4 border-t border-surface-container">
          <HowItWorks
            title="Cách tính lương"
            items={[
              `Tiền km = km kế hoạch (VietMap) của các chuyến hoàn thành trong kỳ × ${vnd(policy.rate_per_km)}/km. Thay tài xế giữa chuyến thì mỗi người tính phần km đã chạy.`,
              `Chuyến bị huỷ sau khi tài xế đã bắt đầu chạy (đã bấm Đến / Rời / Bốc hàng… trên app) được trả cố định ${vnd(policy.cancelled_trip_flat)}. Chuyến huỷ khi tài xế mới chỉ nhận chuyến thì không trả.`,
              `Lái phụ nhận ${policy.secondary_share_percent}% so với lái chính (cả tiền km và tiền chuyến huỷ).`,
              `Phụ cấp đêm = số đêm chuyến kéo qua ngày × ${vnd(policy.overnight_allowance)}.`,
              'Hệ thống không tự trừ tiền: sự cố, khiếu nại, chạm 4h ở cột "Cần xem" để Manager cân nhắc nhập điều chỉnh. Tổng khoản trừ bồi thường không quá 30% lương tháng (Bộ luật Lao động 2019, Điều 102).',
              'Bấm tên tài xế để xem cách tính từng chuyến.'
            ]}
          />
        </div>
      </div>

      <PayrollTripsModal line={detailLine} policy={policy} onClose={() => setDetailLine(null)} />

      <Modal
        open={policyOpen}
        title={
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-primary">tune</span>
            <span className="font-bold text-primary">Chính sách lương tài xế</span>
          </div>
        }
        onCancel={() => setPolicyOpen(false)}
        onOk={savePolicy}
        okText="Lưu chính sách"
        cancelText="Huỷ"
        confirmLoading={savingPolicy}
        width={640}
      >
        <p className="text-xs text-on-surface-variant mb-4">
          Áp dụng cho mọi kỳ khi xem bảng lương (chưa có hiệu lực theo ngày). Mỗi lần lưu được ghi vào nhật ký hoạt động.
        </p>
        <Form form={form} layout="vertical" requiredMark={false}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4">
            {POLICY_FIELDS.map((f) => (
              <Form.Item
                key={f.name}
                name={f.name}
                label={<span className="text-xs font-semibold">{f.label}</span>}
                rules={[{ required: true, message: 'Bắt buộc nhập' }]}
                className="mb-3"
              >
                <InputNumber
                  min={f.min}
                  max={f.max ?? 50000000}
                  step={f.step}
                  precision={0}
                  className="w-full"
                  {...(f.money ? { formatter: moneyFormatter, parser: moneyParser } : {})}
                />
              </Form.Item>
            ))}
          </div>
        </Form>
      </Modal>
    </div>
  );
}
