"use client";
import React, { useState } from 'react';
import { Modal, Table, Tag, Alert, message } from 'antd';
import { managerApi } from '../../../api/managerApi';
import { uploadApi } from '../../../api/uploadApi';
import { parseReturnedWorkbook } from './accountingImport';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const STATUS_META = {
  ACCEPTED: { label: 'Đã nghiệm thu', color: 'blue' },
  PAID: { label: 'Đã thu đủ', color: 'green' },
  ISSUE: { label: 'Kế toán báo sai lệch', color: 'red' }
};

const money = (v) => (v === null || v === undefined ? '—' : `${Number(v).toLocaleString('vi-VN')} đ`);
const StatusTag = ({ value }) =>
  value ? <Tag color={STATUS_META[value]?.color}>{STATUS_META[value]?.label}</Tag> : <span className="text-xs text-slate-400">Chưa xác nhận</span>;

/**
 * Manager tải file Excel kế toán gửi lại → hệ thống quét theo mã đơn → xem trước → ghi nhận
 * đơn đã nghiệm thu / đã thu tiền vào từng đơn.
 */
export default function AccountingUploadModal({ open, onClose, onApplied }) {
  const [file, setFile] = useState(null);
  const [rows, setRows] = useState(null);
  const [preview, setPreview] = useState(null);
  const [selected, setSelected] = useState([]);
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  const [applying, setApplying] = useState(false);

  const reset = () => {
    setFile(null);
    setRows(null);
    setPreview(null);
    setSelected([]);
    setError('');
  };

  const close = () => {
    if (applying) return;
    reset();
    onClose?.();
  };

  const handleFile = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    reset();
    if (!/\.xlsx$/i.test(f.name)) {
      setError('Chỉ nhận file Excel dạng .xlsx (đúng file đã xuất từ hệ thống).');
      return;
    }
    setFile(f);
    setReading(true);
    try {
      const mod = await import('exceljs');
      const ExcelJS = mod.default || mod;
      const parsed = await parseReturnedWorkbook(ExcelJS, await f.arrayBuffer());
      if (parsed.problems.length) throw new Error(parsed.problems.join(' '));
      const res = await managerApi.previewAccountingFile(parsed.rows);
      setRows(parsed.rows);
      setPreview(res);
      setSelected((res?.lines || []).filter((l) => l.applicable).map((l) => l.order_code));
    } catch (err) {
      setError(err?.message || 'Không đọc được file.');
    } finally {
      setReading(false);
    }
  };

  const apply = async () => {
    if (!rows || selected.length === 0 || applying) return;
    setApplying(true);
    try {
      // Lưu bản gốc kế toán gửi lại làm bằng chứng; lỗi lưu file không chặn việc ghi nhận
      let uploaded = null;
      try {
        uploaded = await uploadApi.uploadFileDirect(new File([file], file.name, { type: file.type || XLSX_MIME }), 'nexlog/accounting');
      } catch (uploadErr) {
        console.warn('Lưu file kế toán thất bại:', uploadErr);
        message.warning('Không lưu được bản gốc file, hệ thống vẫn ghi nhận kết quả.');
      }
      const res = await managerApi.applyAccountingFile({
        rows,
        order_codes: selected,
        file_name: file.name,
        file_url: uploaded?.url || null
      });
      const parts = [
        res?.accepted ? `${res.accepted} đơn nghiệm thu` : null,
        res?.paid ? `${res.paid} đơn đã thu đủ` : null,
        res?.issues ? `${res.issues} đơn báo điều phối viên` : null
      ].filter(Boolean);
      message.success(`Đã cập nhật ${res?.updated || 0} đơn${parts.length ? `: ${parts.join(', ')}` : ''}.`);
      if (res?.failed?.length) message.error(`Không cập nhật được: ${res.failed.join(', ')}. Vui lòng thử lại.`);
      reset();
      onApplied?.();
      onClose?.();
    } catch (err) {
      message.error(err?.message || 'Không ghi nhận được file kế toán gửi lại.');
    } finally {
      setApplying(false);
    }
  };

  const s = preview?.summary;
  const columns = [
    {
      title: 'Đơn hàng',
      width: 170,
      render: (_, l) => (
        <div>
          <div className="font-bold text-primary">{l.order_code}</div>
          {l.customer_name && <div className="text-[11px] text-on-surface-variant line-clamp-1">{l.customer_name}</div>}
        </div>
      )
    },
    {
      title: 'Doanh thu',
      width: 130,
      align: 'right',
      render: (_, l) => <span className="text-xs">{money(l.current_revenue ?? l.file_revenue)}</span>
    },
    { title: 'Hiện tại', width: 150, render: (_, l) => <StatusTag value={l.current_status} /> },
    {
      title: 'Sau khi ghi nhận',
      width: 230,
      render: (_, l) =>
        l.applicable ? (
          <div className="space-y-0.5">
            <StatusTag value={l.next_status} />
            <div className="text-[11px] text-emerald-800">{l.changes.join('; ')}</div>
          </div>
        ) : (
          <span className="text-xs text-slate-400">Không thay đổi</span>
        )
    },
    {
      title: 'Lưu ý',
      render: (_, l) => (
        <div className="space-y-0.5 text-[11px]">
          {l.issues.map((t) => <div key={t} className="text-red-600">✕ {t}</div>)}
          {l.warnings.map((t) => <div key={t} className="text-amber-700">! {t}</div>)}
          {l.accountant_note && <div className="text-on-surface-variant">Ghi chú: {l.accountant_note}</div>}
        </div>
      )
    }
  ];

  return (
    <Modal
      open={open}
      onCancel={close}
      onOk={apply}
      okText={applying ? 'Đang ghi nhận...' : `Ghi nhận ${selected.length} đơn`}
      cancelText="Đóng"
      okButtonProps={{ disabled: !preview || selected.length === 0, loading: applying }}
      cancelButtonProps={{ disabled: applying }}
      width={1040}
      destroyOnHidden
      title={
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined text-emerald-700">upload_file</span>
          <span className="font-bold text-base text-primary">Tải file kế toán gửi lại</span>
        </div>
      }
    >
      <div className="space-y-3 pt-1">
        <div className="text-xs text-on-surface-variant space-y-1">
          <p>Chọn file Excel đơn đã giao (xuất từ hệ thống) mà kế toán đã điền. Hệ thống quét theo mã đơn:</p>
          <ul className="list-disc pl-5 space-y-0.5">
            <li><b>&quot;Đã khớp&quot;</b> → đơn được ghi <b>đã nghiệm thu</b> (khóa thêm / duyệt phụ phí).</li>
            <li><b>&quot;Đã thu đủ&quot;</b> (đơn đã khớp) → đơn được ghi <b>đã thu đủ tiền</b>. Thu một phần / chưa thu: lưu số tiền, chờ lần sau.</li>
            <li><b>&quot;Sai lệch&quot; / &quot;Cần bổ sung&quot;</b> → báo điều phối viên phụ trách kèm ghi chú kế toán.</li>
            <li>Số tiền trong file khác số hiện tại trên hệ thống thì không ghi nhận, cần xuất file mới.</li>
          </ul>
        </div>

        <label className="flex items-center justify-center gap-2 border-2 border-dashed border-outline-variant/60 rounded-xl p-4 cursor-pointer hover:border-primary/50">
          <span className="material-symbols-outlined text-primary">attach_file</span>
          <span className="text-sm font-semibold text-primary">{file ? file.name : 'Chọn file .xlsx'}</span>
          <input type="file" accept=".xlsx" className="hidden" onChange={handleFile} disabled={reading || applying} />
        </label>

        {reading && <p className="text-xs text-on-surface-variant">Đang đọc và kiểm tra file...</p>}
        {error && <Alert type="error" showIcon message={error} />}

        {preview && (
          <>
            <div className="grid grid-cols-2 md:grid-cols-5 gap-2 text-xs">
              <div className="rounded-lg bg-blue-50 p-2"><b className="text-base">{s.accept}</b><div>đơn nghiệm thu mới</div></div>
              <div className="rounded-lg bg-emerald-50 p-2"><b className="text-base">{s.paid}</b><div>đơn đã thu đủ</div></div>
              <div className="rounded-lg bg-red-50 p-2"><b className="text-base">{s.issue}</b><div>đơn báo sai lệch</div></div>
              <div className="rounded-lg bg-amber-50 p-2"><b className="text-base">{s.blocked}</b><div>dòng không ghi nhận được</div></div>
              <div className="rounded-lg bg-slate-50 p-2"><b className="text-base">{s.unchanged}</b><div>dòng không thay đổi</div></div>
            </div>
            <Table
              size="small"
              rowKey={(l) => `${l.row_number ?? ''}-${l.order_code}`}
              columns={columns}
              dataSource={preview.lines.filter((l) => l.applicable || l.issues.length || l.warnings.length)}
              pagination={{ pageSize: 8, size: 'small' }}
              scroll={{ x: 900 }}
              locale={{ emptyText: 'Kế toán chưa điền thêm thông tin nào so với lần trước.' }}
              rowSelection={{
                selectedRowKeys: preview.lines
                  .filter((l) => selected.includes(l.order_code))
                  .map((l) => `${l.row_number ?? ''}-${l.order_code}`),
                onChange: (keys) => {
                  const keySet = new Set(keys);
                  setSelected(preview.lines.filter((l) => keySet.has(`${l.row_number ?? ''}-${l.order_code}`)).map((l) => l.order_code));
                },
                getCheckboxProps: (l) => ({ disabled: !l.applicable })
              }}
            />
          </>
        )}
      </div>
    </Modal>
  );
}
