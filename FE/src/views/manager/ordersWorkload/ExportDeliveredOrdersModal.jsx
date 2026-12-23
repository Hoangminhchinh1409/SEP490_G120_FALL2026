"use client";
import React, { useState } from 'react';
import { Modal, DatePicker, Select, Segmented, Switch, message } from 'antd';
import dayjs from 'dayjs';
import { managerApi } from '../../../api/managerApi';
import { downloadDeliveredOrdersReport } from './deliveredOrdersExcel';

const { RangePicker } = DatePicker;

const PRESETS = {
  THIS_MONTH: { label: 'Tháng này', range: () => [dayjs().startOf('month'), dayjs()] },
  LAST_MONTH: {
    label: 'Tháng trước',
    range: () => [dayjs().subtract(1, 'month').startOf('month'), dayjs().subtract(1, 'month').endOf('month')]
  },
  THIS_QUARTER: {
    label: 'Quý này',
    range: () => {
      const start = dayjs().month(Math.floor(dayjs().month() / 3) * 3).startOf('month');
      return [start, dayjs()];
    }
  },
  CUSTOM: { label: 'Tùy chọn', range: null }
};

// Nội dung file — hiển thị gọn theo từng sheet
const SHEETS = [
  { icon: 'summarize', name: 'Tổng hợp', desc: 'Doanh thu theo khách hàng, điều phối viên, ô ký duyệt' },
  { icon: 'list_alt', name: 'Chi tiết đơn hàng', desc: 'Khách hàng, tuyến, chuyến xe, giá và cột kế toán điền' },
  { icon: 'request_quote', name: 'Phụ phí', desc: 'Từng khoản phụ phí đã xác nhận, thu / chi hộ' },
  { icon: 'inventory_2', name: 'Hàng hóa', desc: 'Số lượng, khối lượng, giá trị khai báo' }
];

const STEPS = [
  { icon: 'download', text: 'Xuất file gửi kế toán' },
  { icon: 'edit_note', text: 'Kế toán điền các cột nền vàng' },
  { icon: 'upload_file', text: 'Tải file gửi lại để ghi nhận' }
];

export default function ExportDeliveredOrdersModal({ open, onClose, dispatchers = [], defaultDispatcherId = null, exporterName = '' }) {
  const [preset, setPreset] = useState('LAST_MONTH');
  const [range, setRange] = useState(() => PRESETS.LAST_MONTH.range());
  const [dispatcherId, setDispatcherId] = useState(defaultDispatcherId);
  const [exporting, setExporting] = useState(false);
  const [unpaidOnly, setUnpaidOnly] = useState(true);

  // Mỗi lần mở: lấy ĐPV đang lọc trên màn hình làm mặc định
  const [lastOpen, setLastOpen] = useState(open);
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) setDispatcherId(defaultDispatcherId);
  }

  const choosePreset = (key) => {
    setPreset(key);
    if (PRESETS[key].range) setRange(PRESETS[key].range());
  };

  const valid = Array.isArray(range) && range[0] && range[1];

  const handleExport = async () => {
    if (!valid || exporting) return;
    setExporting(true);
    try {
      const from = range[0].format('YYYY-MM-DD');
      const to = range[1].format('YYYY-MM-DD');
      const report = await managerApi.getDeliveredOrdersReport({ from, to, dispatcherId, unpaidOnly });
      const count = report?.orders?.length || 0;
      const paidSkipped = Number(report?.paid_excluded_count || 0);
      if (count === 0) {
        message.info(
          paidSkipped > 0
            ? `Cả ${paidSkipped} đơn trong khoảng thời gian này đều đã được kế toán xác nhận thu đủ tiền.`
            : 'Không có đơn nào giao thành công trong khoảng thời gian đã chọn.'
        );
        return;
      }
      const dispatcher = dispatchers.find((d) => Number(d.id) === Number(dispatcherId));
      const filename = await downloadDeliveredOrdersReport({
        report,
        exporterName,
        scopeLabel: dispatcher ? `Điều phối viên: ${dispatcher.full_name || dispatcher.name}` : ''
      });
      message.success(`Đã xuất ${count} đơn ra file ${filename}${paidSkipped > 0 ? ` (bỏ qua ${paidSkipped} đơn đã thu đủ tiền)` : ''}.`);
      onClose?.();
    } catch (error) {
      console.error('Lỗi xuất báo cáo đơn đã giao:', error);
      message.error(error?.message || 'Không thể xuất báo cáo. Vui lòng thử lại.');
    } finally {
      setExporting(false);
    }
  };

  const days = valid ? range[1].startOf('day').diff(range[0].startOf('day'), 'day') + 1 : 0;

  return (
    <Modal
      open={open}
      onCancel={() => !exporting && onClose?.()}
      onOk={handleExport}
      okText={exporting ? 'Đang tạo file...' : 'Xuất Excel'}
      cancelText="Hủy"
      okButtonProps={{
        disabled: !valid,
        loading: exporting,
        className: '!bg-emerald-700 hover:!bg-emerald-800 !border-emerald-700 !font-semibold',
        icon: <span className="material-symbols-outlined text-[18px]">download</span>
      }}
      cancelButtonProps={{ disabled: exporting }}
      width={560}
      destroyOnHidden
      title={
        <div className="flex items-start gap-3 pr-6">
          <span className="w-10 h-10 shrink-0 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
            <span className="material-symbols-outlined text-[22px]">table_view</span>
          </span>
          <div className="min-w-0">
            <div className="font-bold text-base text-primary leading-tight">Xuất báo cáo đơn đã giao thành công</div>
            <div className="text-xs font-normal text-on-surface-variant mt-0.5">
              Gửi kế toán đối chiếu khối lượng và xác nhận thu tiền
            </div>
          </div>
        </div>
      }
    >
      <div className="space-y-5 pt-3">
        {/* Kỳ giao hàng */}
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-xs font-bold text-primary">Kỳ giao hàng</label>
            {valid && <span className="text-[11px] text-on-surface-variant">{days} ngày</span>}
          </div>
          <Segmented
            block
            value={preset}
            onChange={choosePreset}
            options={Object.entries(PRESETS).map(([value, p]) => ({ value, label: p.label }))}
          />
          <RangePicker
            className="w-full"
            size="large"
            format="DD/MM/YYYY"
            value={range}
            allowClear={false}
            placeholder={['Từ ngày', 'Đến ngày']}
            disabledDate={(d) => d && d.isAfter(dayjs(), 'day')}
            onChange={(v) => {
              setRange(v);
              setPreset('CUSTOM');
            }}
          />
          <p className="text-[11px] text-on-surface-variant">
            Lọc theo ngày giao thành công; không gồm đơn bị từ chối nhận hoặc đã hủy.
          </p>
        </section>

        {/* Phạm vi */}
        <section className="space-y-2">
          <label className="block text-xs font-bold text-primary">Điều phối viên phụ trách</label>
          <Select
            allowClear
            size="large"
            className="w-full"
            placeholder="Tất cả điều phối viên"
            value={dispatcherId}
            onChange={(v) => setDispatcherId(v ?? null)}
            options={dispatchers.map((d) => ({ value: d.id, label: d.full_name || d.name }))}
          />
          <label className="flex items-center justify-between gap-3 rounded-xl border border-outline-variant/40 px-3 py-2.5 cursor-pointer hover:bg-surface-container-low transition-colors">
            <span className="min-w-0">
              <span className="block text-xs font-semibold text-on-surface">Bỏ qua đơn đã thu đủ tiền</span>
              <span className="block text-[11px] text-on-surface-variant">Đơn kế toán đã xác nhận thu đủ ở lần trước sẽ không xuất lại</span>
            </span>
            <Switch size="small" checked={unpaidOnly} onChange={setUnpaidOnly} />
          </label>
        </section>

        {/* Nội dung file */}
        <section className="space-y-2">
          <label className="block text-xs font-bold text-primary">Nội dung file</label>
          <div className="grid grid-cols-2 gap-2">
            {SHEETS.map((sh) => (
              <div key={sh.name} className="flex gap-2 rounded-xl bg-surface-container-low p-2.5">
                <span className="material-symbols-outlined text-[18px] text-emerald-700 mt-px">{sh.icon}</span>
                <span className="min-w-0">
                  <span className="block text-xs font-semibold text-on-surface">{sh.name}</span>
                  <span className="block text-[11px] leading-snug text-on-surface-variant">{sh.desc}</span>
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Quy trình với kế toán */}
        <section className="rounded-xl bg-amber-50/70 border border-amber-200/70 p-3">
          <ol className="flex items-start">
            {STEPS.map((st, i) => (
              <li key={st.text} className="flex-1 flex flex-col items-center text-center gap-1 relative">
                {i > 0 && <span className="absolute top-3.5 right-1/2 w-full border-t border-dashed border-amber-300 -z-0" />}
                <span className="relative z-10 w-7 h-7 rounded-full bg-white border border-amber-300 text-amber-700 flex items-center justify-center">
                  <span className="material-symbols-outlined text-[16px]">{st.icon}</span>
                </span>
                <span className="text-[11px] leading-snug text-amber-900 px-1">{st.text}</span>
              </li>
            ))}
          </ol>
          <p className="text-[11px] text-amber-900/80 text-center mt-2">
            Bước 3: bấm <b>Tải file kế toán gửi lại</b> ở màn Khối lượng đơn.
          </p>
        </section>
      </div>
    </Modal>
  );
}
