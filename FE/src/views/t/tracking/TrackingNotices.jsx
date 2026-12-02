"use client";
import React from 'react';
import Link from 'next/link';
import { AlertTriangle, BadgeCheck, CircleX, Banknote, CircleCheckBig, Warehouse, FileUp, Image as ImageIcon } from 'lucide-react';
import { formatDate, formatVnd } from './trackingFormat';

const TONES = {
  amber: { box: 'border-amber-200 bg-amber-50', icon: 'bg-amber-100 text-amber-700', title: 'text-amber-950', text: 'text-amber-900', btn: 'bg-amber-600 hover:bg-amber-700' },
  blue: { box: 'border-blue-200 bg-blue-50', icon: 'bg-blue-100 text-blue-700', title: 'text-blue-950', text: 'text-blue-900', btn: 'bg-blue-600 hover:bg-blue-700' },
  red: { box: 'border-red-200 bg-red-50', icon: 'bg-red-100 text-red-700', title: 'text-red-950', text: 'text-red-900', btn: 'bg-red-600 hover:bg-red-700' },
  cyan: { box: 'border-cyan-200 bg-cyan-50', icon: 'bg-cyan-100 text-cyan-700', title: 'text-cyan-950', text: 'text-cyan-900', btn: 'bg-cyan-700 hover:bg-cyan-800' },
  green: { box: 'border-emerald-200 bg-emerald-50', icon: 'bg-emerald-100 text-emerald-700', title: 'text-emerald-950', text: 'text-emerald-900', btn: 'bg-emerald-600 hover:bg-emerald-700' },
};

// Khung thông báo thống nhất: icon tròn + tiêu đề + đoạn mô tả + các dòng "nhãn: giá trị" + nút (tuỳ chọn)
export function Notice({ tone = 'amber', Icon = AlertTriangle, title, description, rows = [], footnote, action }) {
  const t = TONES[tone];
  const visibleRows = rows.filter((r) => r && r.value);
  return (
    <div className={`flex gap-3 rounded-xl border p-4 ${t.box}`}>
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${t.icon}`}>
        <Icon size={18} />
      </span>
      <div className={`min-w-0 flex-1 text-sm ${t.text}`}>
        <div className={`font-bold leading-snug ${t.title}`}>{title}</div>
        {description && <p className="m-0 mt-1 leading-relaxed">{description}</p>}
        {visibleRows.length > 0 && (
          <dl className="m-0 mt-3 grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
            {visibleRows.map((r) => (
              <div key={r.label} className={r.wide ? 'sm:col-span-2' : ''}>
                <dt className="text-xs opacity-75">{r.label}</dt>
                <dd className={`m-0 font-semibold ${r.mono ? 'font-mono' : ''}`}>{r.value}</dd>
              </div>
            ))}
          </dl>
        )}
        {footnote && <p className="m-0 mt-3 text-xs leading-relaxed opacity-80">{footnote}</p>}
        {action && <div className="mt-3">{action}</div>}
      </div>
    </div>
  );
}

const ProofLink = ({ href, tone }) =>
  href ? (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold text-white ${TONES[tone].btn}`}
    >
      <ImageIcon size={14} /> Xem biên lai chuyển khoản
    </a>
  ) : null;

export default function TrackingNotices({ order, token }) {
  const inc = order.incident;
  const notices = [];

  if (order.isRefused) {
    notices.push(
      <Notice
        key="refused"
        tone="amber"
        Icon={Warehouse}
        title="Người nhận từ chối nhận hàng — hàng được hoàn về Kho ALS"
        rows={[
          { label: 'Lý do ghi nhận tại điểm giao', value: order.refusalReason || 'Người nhận từ chối nhận hàng', wide: true },
          { label: 'Kho lưu giữ', value: order.warehouseName || 'Đang điều xe hoàn hàng về Kho ALS' },
          {
            label: 'Tình trạng',
            value: order.isClosed ? 'Đã hạ hàng tại Kho ALS, đóng đơn vận chuyển' : 'Tài xế đang hoàn hàng về Kho ALS',
          },
        ]}
        footnote="Hàng được bảo quản tại Kho ALS. Phí lưu kho (nếu có) tính theo số ngày lưu kho thực tế theo hợp đồng dịch vụ."
      />
    );
  }

  if (inc?.has_incident) {
    const incTitle = `${inc.type_display || 'Sự cố vận chuyển'} (${inc.code})`;
    if (inc.status === 'PENDING_APPROVAL') {
      notices.push(
        <Notice
          key="inc-pending"
          tone="amber"
          Icon={AlertTriangle}
          title={`Đơn hàng phát sinh sự cố: ${incTitle}`}
          description="NEXLOG / ALS đang thẩm định bằng chứng hiện trường và xem xét bồi thường theo hợp đồng. Kết quả sẽ được thông báo qua email và cập nhật tại trang này."
        />
      );
    }
    if (inc.status === 'APPROVED') {
      notices.push(
        <Notice
          key="inc-approved"
          tone="blue"
          Icon={BadgeCheck}
          title={`Đã phê duyệt bồi thường — ${incTitle}`}
          rows={[
            { label: 'Số tiền được bồi thường', value: formatVnd(inc.compensation_amount), mono: true },
            { label: 'Căn cứ', value: inc.clause_ref },
            { label: 'Ghi chú xử lý', value: inc.resolution_note, wide: true },
          ]}
          footnote="Sau khi nhận được tiền bồi thường, Quý khách vui lòng bấm “Xác nhận đã nhận tiền” ở mục Khiếu nại & Yêu cầu Bồi thường bên dưới."
        />
      );
    }
    if (inc.status === 'REJECTED') {
      notices.push(
        <Notice
          key="inc-rejected"
          tone="red"
          Icon={CircleX}
          title={`Kết quả thẩm định ${incTitle}: Từ chối bồi thường`}
          rows={[
            { label: 'Lý do', value: inc.rejection_reason || 'Không đủ điều kiện bồi thường theo hợp đồng vận chuyển.', wide: true },
            { label: 'Căn cứ hợp đồng', value: inc.clause_ref },
            {
              label: 'Ghi chú thẩm định',
              value: inc.resolution_note && inc.resolution_note !== inc.rejection_reason ? inc.resolution_note : null,
              wide: true,
            },
          ]}
          footnote={`Cần hỗ trợ thêm? Gọi Hotline giải quyết khiếu nại ${inc.hotline || '1900 3133'}.`}
        />
      );
    }
    if (inc.status === 'PAID') {
      notices.push(
        <Notice
          key="inc-paid"
          tone="cyan"
          Icon={Banknote}
          title={`Đã chuyển khoản bồi thường — ${incTitle}`}
          rows={[
            { label: 'Số tiền đã chuyển', value: formatVnd(inc.compensation_amount), mono: true },
            { label: 'Mã giao dịch (UNC)', value: inc.transaction_code, mono: true },
            { label: 'Ngày chuyển', value: inc.payment_date ? formatDate(inc.payment_date) : null },
          ]}
          footnote="Sau khi kiểm tra tài khoản, Quý khách vui lòng bấm “Xác nhận đã nhận tiền” ở mục Khiếu nại & Yêu cầu Bồi thường bên dưới."
          action={<ProofLink href={inc.payment_proof_url} tone="cyan" />}
        />
      );
    }
    if (inc.status === 'DONE') {
      notices.push(
        <Notice
          key="inc-done"
          tone="green"
          Icon={CircleCheckBig}
          title={`Đã hoàn tất bồi thường — ${incTitle}`}
          rows={[
            { label: 'Số tiền đã bồi thường', value: formatVnd(inc.compensation_amount), mono: true },
            { label: 'Mã giao dịch (UNC)', value: inc.transaction_code, mono: true },
            { label: 'Ngày chuyển', value: inc.payment_date ? formatDate(inc.payment_date) : null },
            { label: 'Nội dung giải quyết', value: inc.resolution_note, wide: true },
          ]}
          action={<ProofLink href={inc.payment_proof_url} tone="green" />}
        />
      );
    }
  }

  if (order.status === 0 && order.rawStatus !== 'CANCELLED') {
    notices.push(
      <Notice
        key="docs"
        tone="blue"
        Icon={FileUp}
        title="Cần nộp chứng từ xuất nhập khẩu"
        description="Vui lòng tải lên chứng từ hàng hóa (Hóa đơn, Packing List, Vận đơn...) để tiến hành thủ tục và lấy hàng. Tờ khai hải quan do Điều phối viên chuẩn bị. Tối đa 10 MB/tệp."
        footnote="Tệp tự động xóa sau 60 ngày theo Nghị định 13/2023/NĐ-CP."
        action={
          <Link
            href={`/customer/order-documents/${encodeURIComponent(token || '')}`}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-bold text-white ${TONES.blue.btn}`}
          >
            <FileUp size={16} /> Mở cổng tải lên chứng từ
          </Link>
        }
      />
    );
  }

  if (notices.length === 0) return null;
  return <div className="flex flex-col gap-3 border-t border-slate-100 px-6 py-5">{notices}</div>;
}
