"use client";
import React from 'react';
import { Image, Tag, message } from 'antd';

const ORDER_TYPE_VI = {
  IMPORT: 'Nhập khẩu',
  EXPORT: 'Xuất khẩu'
};

const ORDER_STATUS_VI = {
  DRAFT: 'Nháp',
  PENDING: 'Chờ duyệt',
  PENDING_DOCUMENTS: 'Chờ bổ sung chứng từ',
  READY_FOR_PLANNING: 'Sẵn sàng xếp xe',
  CONFIRMED: 'Đã xác nhận',
  ASSIGNED: 'Đã phân công xe',
  ACCEPTED: 'Tài xế đã nhận chuyến',
  IN_PROGRESS: 'Đang thực hiện',
  AT_PICKUP: 'Đã đến điểm lấy hàng',
  PICKED_UP: 'Đã lấy hàng',
  IN_TRANSIT: 'Đang vận chuyển',
  IN_DELIVERY: 'Đang giao hàng',
  CUSTOMS_HOLD: 'Tắc thông quan / Lưu kho',
  HOLD: 'Tạm giữ / Lưu kho',
  DELIVERED: 'Đã giao hàng',
  DELIVERED_EXCEPTION: 'Đã giao (có ngoại lệ)',
  RETURNING: 'Đang hoàn hàng',
  RETURNED: 'Đã hoàn hàng về kho',
  COMPLETED: 'Hoàn thành',
  CLOSED: 'Đã đóng',
  CANCELLED: 'Đã hủy',
  EXCEPTION: 'Gặp sự cố'
};

const formatOrderStatusVi = (status) => {
  if (!status) return 'Chưa cập nhật';
  const normalized = String(status).trim().toUpperCase().replace(/[\s()-]+/g, '_').replace(/^_+|_+$/g, '');
  return ORDER_STATUS_VI[normalized] || status;
};

export default function IncidentEvidenceSection({
  orderCode,
  orderType,
  orderStatus,
  customerName,
  receiverName,
  receiverPhone,
  contactPhone,
  routeDisplay,
  agreedPrice,
  cargoDescription,
  declaredValue,
  tripCode,
  truckPlate,
  driverName,
  driverPhone,
  sealNumber,
  contractNumber,
  requestedClaimAmount,
  claimCode,
  incidentSource,
  sourceType = 'DISPATCHER_ESCALATED',
  escalatedTimeDisplay,
  escalationReasonDisplay,
  incidentCode,
  incidentTitle,
  incidentTime,
  incidentLocation,
  incidentDescription,
  compensationEvidencePhotos = [],
  cargoAffected,
  hasCoordinates = true,
  onOpenOrderDetail,
  onOpenContractViewer,
  onOpenLocationMap
}) {
  const isCustomerSource = String(sourceType || '').toUpperCase() === 'CUSTOMER_CLAIM';
  const evidenceItems = Array.isArray(compensationEvidencePhotos)
    ? compensationEvidencePhotos.filter((item) => item?.url)
    : [];
  const displayReceiverPhone = receiverPhone || contactPhone;
  return (
    <>
      {/* MỤC 1 & 2: THÔNG TIN ĐƠN HÀNG & CHUYẾN XE */}
      <div className="p-3.5 bg-surface-container-lowest rounded-2xl border border-surface-container space-y-3 shadow-2xs">
        <div className="pb-1 border-b border-surface-container/60">
          <span className="font-bold text-primary uppercase text-xs tracking-wider">
            Thông tin đơn hàng &amp; chuyến xe
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-2">
          {/* Cột trái */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-on-surface-variant shrink-0">Đơn hàng:</span>
              <strong className="font-mono text-primary font-bold text-right">
                {orderCode} ({ORDER_TYPE_VI[String(orderType || '').toUpperCase()] || orderType})
              </strong>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-on-surface-variant shrink-0">Trạng thái đơn:</span>
              <strong className="text-primary font-bold text-right">
                {formatOrderStatusVi(orderStatus)}
              </strong>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-on-surface-variant shrink-0">Khách hàng:</span>
              <strong className="text-primary font-bold text-right">{customerName}</strong>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-on-surface-variant shrink-0">Người nhận / Liên hệ:</span>
              <strong className="text-primary font-semibold text-right">{receiverName} - {displayReceiverPhone}</strong>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-on-surface-variant shrink-0">Tuyến:</span>
              <strong className="text-primary font-semibold text-right">{routeDisplay}</strong>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-on-surface-variant shrink-0">Cước phí vận chuyển:</span>
              <strong className="text-primary font-mono font-bold text-right">
                {agreedPrice !== null && agreedPrice !== undefined ? `${Number(agreedPrice).toLocaleString('vi-VN')} đ` : 'Chưa cập nhật'}
              </strong>
            </div>
          </div>

          {/* Cột phải */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-on-surface-variant shrink-0">Hàng hóa:</span>
              <strong className="text-primary font-semibold text-right">{cargoDescription}</strong>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-on-surface-variant shrink-0">Giá trị khai báo:</span>
              <strong className="text-error font-mono font-bold text-sm text-right">
                {declaredValue !== null && declaredValue !== undefined ? `${Number(declaredValue).toLocaleString('vi-VN')} đ` : 'Chưa khai báo'}
              </strong>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-on-surface-variant shrink-0">Chuyến xe:</span>
              <strong className="font-mono text-primary font-bold text-right">{tripCode}</strong>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-on-surface-variant shrink-0">Xe vận chuyển:</span>
              <strong className="font-mono text-primary font-bold text-right">{truckPlate}</strong>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-on-surface-variant shrink-0">Tài xế:</span>
              <strong className="text-primary font-bold text-right">{driverName} ({driverPhone})</strong>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-on-surface-variant shrink-0">Số niêm phong chì:</span>
              <strong className="font-mono text-primary font-bold text-right">{sealNumber}</strong>
            </div>
          </div>
        </div>

        {/* Hàng chân Mục 1 & 2: Hợp đồng áp dụng, Nút Chi tiết đơn hàng & Xem hợp đồng */}
        <div className="pt-2 border-t border-surface-container/60 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
          <span className="text-primary font-semibold text-xs">
            Hợp đồng áp dụng: <b>{contractNumber}</b>
          </span>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenOrderDetail}
              className="h-8.5 px-3.5 rounded-xl bg-secondary/10 hover:bg-secondary/20 text-secondary font-bold text-xs cursor-pointer border border-secondary/30 transition-all shadow-2xs inline-flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-[16px]">receipt_long</span>
              <span>Chi tiết đơn hàng</span>
            </button>
            <button
              type="button"
              onClick={onOpenContractViewer}
              className="h-8.5 px-3.5 rounded-xl bg-surface-container hover:bg-surface-container-high text-primary font-bold text-xs cursor-pointer border border-surface-container-highest transition-all shadow-2xs shrink-0"
            >
              Xem hợp đồng
            </button>
          </div>
        </div>
      </div>

      {/* MỤC 3 & 4: YÊU CẦU BỒI THƯỜNG & NGUỒN CHUYỂN ĐƠN */}
      <div className="p-3.5 bg-surface-container-low rounded-2xl border border-surface-container flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-2xs">
        <div className="flex items-center gap-6 shrink-0">
          <div>
            <span className="text-[11px] font-semibold text-outline uppercase tracking-wider block">
              Số tiền yêu cầu bồi thường
            </span>
            <div className="font-mono font-black text-2xl text-error mt-0.5">
              {requestedClaimAmount > 0 ? `${requestedClaimAmount.toLocaleString('vi-VN')} đ` : 'Chưa ghi nhận (Chờ giám định)'}
            </div>
          </div>

          <div className="border-l border-surface-container pl-6 space-y-1">
            <div className="text-xs text-on-surface-variant font-medium">
              Mã yêu cầu: <b className="font-mono text-primary">{claimCode || 'Chưa tạo hồ sơ bồi thường'}</b>
            </div>
            <div className="text-xs text-on-surface-variant font-medium flex items-center gap-1.5 flex-wrap">
              <span>Nguồn gửi:</span>
              <Tag color={isCustomerSource ? 'purple' : 'orange'} className="m-0 font-bold text-[11px]">
                {isCustomerSource ? 'Khách hàng khiếu nại' : 'Điều phối viên chuyển lên'}
              </Tag>
            </div>
            <div className="text-xs text-on-surface-variant font-medium">
              Ảnh hưởng hàng hóa:{' '}
              {cargoAffected === true ? (
                <Tag color="red" className="m-0 font-bold text-[10px]">Có ảnh hưởng</Tag>
              ) : cargoAffected === false ? (
                <Tag color="green" className="m-0 font-bold text-[10px]">Không ảnh hưởng</Tag>
              ) : (
                <Tag className="m-0 text-[10px]">Chưa đánh giá</Tag>
              )}
            </div>
          </div>
        </div>

        {/* Thông tin nguồn tiếp nhận (Khách hàng vs Điều phối viên) */}
        <div className={`lg:max-w-md w-full p-2.5 rounded-xl border space-y-0.5 ${
          isCustomerSource
            ? 'bg-purple-50/70 border-purple-200'
            : 'bg-surface-container-lowest border-surface-container'
        }`}>
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className={`font-bold uppercase tracking-wider flex items-center gap-1 ${
              isCustomerSource ? 'text-purple-900' : 'text-primary'
            }`}>
              <span className={`material-symbols-outlined text-[15px] ${
                isCustomerSource ? 'text-purple-600' : 'text-amber-600'
              }`}>
                {isCustomerSource ? 'person_raised_hand' : 'forward_to_inbox'}
              </span>
              {isCustomerSource ? 'Khách hàng gửi khiếu nại' : 'Chuyển cấp từ Điều phối viên'}
            </span>
            <span className="font-mono text-on-surface-variant">{escalatedTimeDisplay}</span>
          </div>
          <p className="text-[11px] text-on-surface-variant leading-snug line-clamp-2 m-0">
            {escalationReasonDisplay}
          </p>
        </div>
      </div>

      {/* MỤC 5, 6, 7, 8, 9: THÔNG TIN SỰ CỐ PHÁT SINH */}
      <div className="p-4 bg-surface-container-lowest rounded-2xl border border-surface-container space-y-3 shadow-2xs">
        <div className="pb-1 border-b border-surface-container/60">
          <span className="font-bold text-primary uppercase text-xs tracking-wider">
            Thông tin sự cố phát sinh
          </span>
        </div>

        {/* Mục 6: Header Sự cố */}
        <div className="space-y-1.5">
          <h4 className="font-bold text-primary text-xs flex items-center gap-2">
            <span className="font-mono font-black text-error">{incidentCode}</span>
            <span>-</span>
            <span>{incidentTitle}</span>
          </h4>
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs text-on-surface-variant">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
              <span>Nguồn gốc: <strong className="text-primary font-semibold">{incidentSource}</strong></span>
              <span>Thời điểm báo: <strong className="text-error font-mono font-semibold">{incidentTime}</strong></span>
              <span className="inline-flex items-center gap-1">
                <span>Vị trí:</span>
                <strong className="text-error font-mono font-semibold">{incidentLocation}</strong>
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                if (!hasCoordinates) {
                  message.info('Sự cố này chưa ghi nhận tọa độ GPS hiện trường.');
                  return;
                }
                onOpenLocationMap?.();
              }}
              className={`h-8 px-3 rounded-xl font-bold text-xs inline-flex items-center gap-1.5 border transition-colors shrink-0 shadow-2xs ${
                hasCoordinates
                  ? 'bg-red-50 hover:bg-red-100 text-error cursor-pointer border-red-200'
                  : 'bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed'
              }`}
              title={hasCoordinates ? 'Mở bản đồ VietMap xác định vị trí xảy ra sự cố khi tài xế gửi báo cáo' : 'Chưa có tọa độ GPS'}
            >
              <span className="material-symbols-outlined text-[16px]">location_on</span>
              <span>{hasCoordinates ? 'Xác định vị trí sự cố trên bản đồ' : 'Chưa có tọa độ GPS'}</span>
            </button>
          </div>
        </div>

        {/* Mục 7: Mô tả nguyên nhân / Thiệt hại (làm nổi bật để Quản lý dễ đọc nhanh) */}
        <div className="p-4 rounded-2xl bg-red-50/75 border border-red-200 border-l-4 border-l-error space-y-2 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-error uppercase tracking-wider inline-flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[18px]">report_problem</span>
              Mô tả nguyên nhân / Thiệt hại
            </span>
            <Tag color={isCustomerSource ? 'purple' : 'red'} className="m-0 font-bold text-[10px]">
              {isCustomerSource ? 'Nội dung khách hàng khai báo' : 'Báo cáo sự cố vận hành'}
            </Tag>
          </div>
          <div className="p-3 bg-white/95 rounded-xl border border-red-100 text-sm text-slate-900 font-semibold leading-relaxed whitespace-pre-line">
            {incidentDescription}
          </div>
        </div>

        {/* Mục 9: Toàn bộ hình ảnh minh chứng khách hàng / tài xế gửi lên để yêu cầu bồi thường */}
        <div className="space-y-2 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-primary uppercase tracking-wider inline-flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[16px] text-amber-600">photo_library</span>
              Hình ảnh minh chứng yêu cầu bồi thường ({evidenceItems.length})
            </span>
            {onOpenOrderDetail && (
              <button
                type="button"
                onClick={onOpenOrderDetail}
                className="text-[11px] font-semibold text-secondary hover:underline cursor-pointer bg-transparent border-0 p-0"
              >
                Xem toàn bộ ảnh nhận/giao hàng tại Chi tiết đơn hàng →
              </button>
            )}
          </div>

          {evidenceItems.length > 0 ? (
            <Image.PreviewGroup>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {evidenceItems.map((item, idx) => {
                  const isFromCustomer = String(item.source || '').toUpperCase() === 'CUSTOMER';
                  return (
                    <div
                      key={`${item.url}-${idx}`}
                      className={`p-2 rounded-xl border flex flex-col gap-1.5 ${
                        isFromCustomer
                          ? 'bg-purple-50/50 border-purple-200'
                          : 'bg-amber-50/60 border-amber-200'
                      }`}
                    >
                      <div className="w-full h-28 rounded-lg overflow-hidden bg-black/5 shadow-inner flex items-center justify-center">
                        <Image
                          src={item.url}
                          alt={`Ảnh minh chứng #${idx + 1}`}
                          className="w-full h-28 object-cover"
                        />
                      </div>
                      <div className="flex items-center justify-between gap-1">
                        <Tag
                          color={isFromCustomer ? 'purple' : 'orange'}
                          className="m-0 text-[10px] font-bold"
                        >
                          {item.source_label || (isFromCustomer ? 'Khách hàng gửi' : 'Tài xế báo cáo')}
                        </Tag>
                        <span className="text-[10px] font-mono text-on-surface-variant font-semibold">
                          #{idx + 1}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Image.PreviewGroup>
          ) : (
            <div className="p-4 rounded-xl bg-surface-container-low border border-dashed border-surface-container-highest text-center text-xs text-outline italic">
              {isCustomerSource
                ? 'Khách hàng chưa đính kèm hình ảnh minh chứng cho yêu cầu bồi thường này.'
                : 'Tài xế chưa đính kèm hình ảnh minh chứng cho sự cố bồi thường này.'}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
