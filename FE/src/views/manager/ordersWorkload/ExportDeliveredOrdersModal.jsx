"use client";
import React, { useState } from 'react';
import { Modal, DatePicker, Select, Radio, message } from 'antd';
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

const INCLUDED = [
  'Thông tin đơn: mã đơn, vận đơn, loại đơn, ngày tạo, ngày giao thành công, chứng từ',
  'Khách hàng (tên, mã số thuế, địa chỉ, hợp đồng) và người nhận hàng',
  'Tuyến, hàng hóa, chuyến xe, biển số, tài xế, điều phối viên phụ trách',
  'Giá thỏa thuận, phụ phí đã xác nhận, tổng doanh thu, thu / chi hộ',
  'Bảng tổng hợp theo khách hàng, theo điều phối viên và ô ký duyệt'
];

export default function ExportDeliveredOrdersModal({ open, onClose, dispatchers = [], defaultDispatcherId = null, exporterName = '' }) {
  const [preset, setPreset] = useState('LAST_MONTH');
  const [range, setRange] = useState(() => PRESETS.LAST_MONTH.range());
  const [dispatcherId, setDispatcherId] = useState(defaultDispatcherId);
  const [exporting, setExporting] = useState(false);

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
      const report = await managerApi.getDeliveredOrdersReport({ from, to, dispatcherId });
      const count = report?.orders?.length || 0;
      if (count === 0) {
        message.info('Không có đơn nào giao thành công trong khoảng thời gian đã chọn.');
        return;
      }
      const dispatcher = dispatchers.find((d) => Number(d.id) === Number(dispatcherId));
      const filename = await downloadDeliveredOrdersReport({
        report,
        exporterName,
        scopeLabel: dispatcher ? `Điều phối viên: ${dispatcher.full_name || dispatcher.name}` : ''
      });
      message.success(`Đã xuất ${count} đơn ra file ${filename}`);
      onClose?.();
    } catch (error) {
      console.error('Lỗi xuất báo cáo đơn đã giao:', error);
      message.error(error?.message || 'Không thể xuất báo cáo. Vui lòng thử lại.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <Modal
      open={open}
      onCancel={() => !exporting && onClose?.()}
      onOk={handleExport}
      okText={exporting ? 'Đang tạo file...' : 'Xuất Excel'}
      cancelText="Hủy"
      okButtonProps={{ disabled: !valid, loading: exporting, icon: <span className="material-symbols-outlined text-[16px]">download</span> }}
      cancelButtonProps={{ disabled: exporting }}
      width={520}
      destroyOnHidden
      title={
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined text-emerald-700">table_view</span>
          <span className="font-bold text-base text-primary">Xuất báo cáo đơn đã giao thành công</span>
        </div>
      }
    >
      <div className="space-y-4 pt-1">
        <p className="text-xs text-on-surface-variant">
          File Excel gửi kế toán kiểm duyệt. Đơn được lọc theo <b>ngày giao thành công</b>, không gồm đơn bị từ chối nhận hoặc đã hủy.
        </p>

        <div className="space-y-2">
          <label className="block text-xs font-bold text-primary">Kỳ giao hàng</label>
          <Radio.Group
            size="small"
            optionType="button"
            buttonStyle="solid"
            value={preset}
            onChange={(e) => choosePreset(e.target.value)}
            options={Object.entries(PRESETS).map(([value, p]) => ({ value, label: p.label }))}
          />
          <RangePicker
            className="w-full"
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
        </div>

        <div className="space-y-2">
          <label className="block text-xs font-bold text-primary">Điều phối viên phụ trách</label>
          <Select
            allowClear
            className="w-full"
            placeholder="Tất cả điều phối viên"
            value={dispatcherId}
            onChange={(v) => setDispatcherId(v ?? null)}
            options={dispatchers.map((d) => ({ value: d.id, label: d.full_name || d.name }))}
          />
        </div>

        <div className="rounded-xl bg-surface-container-low p-3">
          <p className="text-[11px] font-bold text-primary mb-1.5">File gồm 4 sheet: Tổng hợp · Chi tiết đơn hàng · Phụ phí · Hàng hóa</p>
          <ul className="space-y-1">
            {INCLUDED.map((t) => (
              <li key={t} className="flex gap-1.5 text-[11px] text-on-surface-variant">
                <span className="material-symbols-outlined text-[14px] text-emerald-600">check</span>
                <span>{t}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Modal>
  );
}
