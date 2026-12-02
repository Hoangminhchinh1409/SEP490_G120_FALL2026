"use client";
import React from 'react';
import { Modal, Tag, Image, Empty } from 'antd';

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

const STOP_TYPE_VI = {
  PICKUP: { label: 'Điểm lấy hàng', color: 'blue' },
  DROPOFF: { label: 'Điểm giao hàng', color: 'green' },
  DELIVERY: { label: 'Điểm giao hàng', color: 'green' },
  REST: { label: 'Điểm dừng nghỉ', color: 'default' },
  RETURN: { label: 'Điểm hoàn hàng', color: 'volcano' }
};

const EVIDENCE_TYPE_VI = {
  PICKUP: 'Ảnh nhận hàng',
  CHECKIN: 'Ảnh check-in nhận hàng',
  CARGOPHOTO: 'Ảnh hàng trước bốc',
  CARGO_PHOTO: 'Ảnh hàng trước bốc',
  LOADEDCARGO: 'Ảnh hàng đã xếp lên xe',
  LOADED_CARGO: 'Ảnh hàng đã xếp lên xe',
  SEAL: 'Ảnh niêm phong chì & biển số',
  TRANSITSEAL: 'Ảnh chì trung chuyển',
  TRANSIT_SEAL: 'Ảnh chì trung chuyển',
  CUTSEAL: 'Ảnh cắt chì tại điểm giao',
  CUT_SEAL: 'Ảnh cắt chì tại điểm giao',
  DELIVERY: 'Ảnh giao hàng',
  POD: 'Biên bản giao nhận (POD)',
  UNLOADED: 'Ảnh hàng đã dỡ',
  DAMAGE: 'Ảnh thiệt hại hàng hóa',
  RETURNWAREHOUSE: 'Ảnh hoàn hàng về kho',
  RETURN_WAREHOUSE: 'Ảnh hoàn hàng về kho'
};

const formatDateTime = (val) => {
  if (!val) return 'Chưa ghi nhận';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
};

const formatOrderStatus = (status) => {
  if (!status) return 'Chưa cập nhật';
  const norm = String(status).trim().toUpperCase().replace(/[\s()-]+/g, '_').replace(/^_+|_+$/g, '');
  return ORDER_STATUS_VI[norm] || status;
};

const formatEvidenceType = (type) => {
  if (!type) return 'Ảnh chứng từ';
  const norm = String(type).trim().toUpperCase().replace(/[\s-]+/g, '_');
  return EVIDENCE_TYPE_VI[norm] || EVIDENCE_TYPE_VI[norm.replace(/_/g, '')] || type;
};

export default function IncidentOrderDetailModal({ open, onClose, currentData }) {
  const order = currentData?.order || {};
  const customer = order.customer || {};
  const dispatcher = order.users_orders_responsible_dispatcher_idTousers || order.responsible_dispatcher || null;
  const cargos = Array.isArray(order.order_cargos)
    ? order.order_cargos.filter(Boolean)
    : order.order_cargos
      ? [order.order_cargos]
      : [];
  const statusHistory = Array.isArray(order.order_status_history) ? order.order_status_history : [];
  const tripStops = Array.isArray(currentData?.trip_stops_detail) ? currentData.trip_stops_detail : [];
  const tripIncidents = Array.isArray(currentData?.trip_incidents) ? currentData.trip_incidents : [];
  const allEvidences = Array.isArray(currentData?.all_evidences) ? currentData.all_evidences : [];

  const pickupEvidences = allEvidences.filter((e) => e.stage === 'PICKUP');
  const sealEvidences = allEvidences.filter((e) => e.stage === 'SEAL');
  const deliveryEvidences = allEvidences.filter((e) => e.stage === 'DELIVERY' || e.stage === 'OTHER');

  const fallbackStageItems = (evidences, urls, defaultLabel) => {
    if (evidences.length > 0) return evidences;
    return (urls || []).map((url, idx) => ({
      id: `${defaultLabel}-${idx}`,
      type: defaultLabel,
      file_link: url,
      captured_time: null
    }));
  };

  const driverIncidentPhotoItems = [
    ...(String(currentData?.source_type || '').toUpperCase() !== 'CUSTOMER_CLAIM' ? (currentData?.incident_photos || []) : []),
    ...tripIncidents.flatMap((ti) => ti.photos || [])
  ]
    .filter((url, i, arr) => url && arr.indexOf(url) === i)
    .map((url, idx) => ({
      id: `inc-photo-${idx}`,
      type: 'Ảnh hiện trường sự cố',
      file_link: url,
      captured_time: currentData?.reported_time || null
    }));

  const hasDriverReportedIncident = tripIncidents.length > 0 || driverIncidentPhotoItems.length > 0;

  const rawStageGroups = [
    {
      key: 'pickup',
      title: 'Lúc lấy hàng & xếp hàng lên xe',
      accent: 'border-blue-200 bg-blue-50/40',
      badgeColor: 'blue',
      items: fallbackStageItems(pickupEvidences, currentData?.pickup_photos, 'Ảnh hàng khi nhận')
    },
    {
      key: 'seal',
      title: 'Niêm phong chì & cắt chì',
      accent: 'border-indigo-200 bg-indigo-50/40',
      badgeColor: 'geekblue',
      items: fallbackStageItems(sealEvidences, currentData?.seal_photos, 'Ảnh niêm phong chì')
    },
    ...(hasDriverReportedIncident
      ? [
          {
            key: 'incident',
            title: 'Sự cố phát sinh trên chuyến',
            accent: 'border-amber-200 bg-amber-50/50',
            badgeColor: 'orange',
            items: driverIncidentPhotoItems
          }
        ]
      : []),
    {
      key: 'delivery',
      title: 'Giao hàng, dỡ hàng & Biên bản POD',
      accent: 'border-emerald-200 bg-emerald-50/40',
      badgeColor: 'green',
      items: fallbackStageItems(deliveryEvidences, currentData?.delivery_photos, 'Biên bản / Ảnh giao hàng')
    }
  ];

  const stageGroups = rawStageGroups.map((g, idx) => ({
    ...g,
    title: `${idx + 1}. ${g.title}`
  }));

  const totalPhotosCount = stageGroups.reduce((sum, g) => sum + g.items.length, 0);

  return (
    <Modal
      title={
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="material-symbols-outlined text-primary text-[22px]">receipt_long</span>
          <span className="font-bold text-base text-primary">
            Chi tiết đơn hàng {order.order_code || '—'}
          </span>
          {order.status && (
            <Tag color="blue" className="font-bold text-xs m-0">
              {formatOrderStatus(order.status)}
            </Tag>
          )}
          {order.order_type && (
            <Tag color="cyan" className="font-semibold text-xs m-0">
              {ORDER_TYPE_VI[String(order.order_type).toUpperCase()] || order.order_type}
            </Tag>
          )}
        </div>
      }
      open={open}
      onCancel={onClose}
      footer={null}
      width={980}
      centered
      styles={{ body: { maxHeight: '82vh', overflowY: 'auto', padding: '16px 20px' } }}
    >
      <div className="space-y-5 text-xs">
        {/* 1. THÔNG TIN ĐƠN HÀNG & KHÁCH HÀNG */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-4 rounded-2xl bg-surface-container-low border border-surface-container space-y-2">
            <h4 className="font-bold text-primary uppercase text-xs tracking-wider pb-1.5 border-b border-surface-container flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[16px]">inventory_2</span>
              Thông tin đơn hàng
            </h4>
            <div className="space-y-1.5">
              <div className="flex justify-between gap-2">
                <span className="text-on-surface-variant">Mã vận đơn:</span>
                <strong className="font-mono text-primary">{order.order_code || 'Chưa cập nhật'}</strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-on-surface-variant">Trạng thái đơn:</span>
                <strong className="text-primary">{formatOrderStatus(order.status)}</strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-on-surface-variant">Chứng từ:</span>
                <strong className="text-primary">
                  {String(order.document_status || '').toUpperCase() === 'APPROVED'
                    ? 'Đã duyệt'
                    : String(order.document_status || '').toUpperCase() === 'REJECTED'
                      ? 'Từ chối'
                      : 'Chờ duyệt'}
                </strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-on-surface-variant">Ngày tạo đơn:</span>
                <strong className="font-mono text-primary">{formatDateTime(order.created_at)}</strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-on-surface-variant">Cước thỏa thuận:</span>
                <strong className="font-mono text-primary">
                  {order.agreed_price != null ? `${Number(order.agreed_price).toLocaleString('vi-VN')} đ` : 'Chưa cập nhật'}
                </strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-on-surface-variant">Giá trị khai báo:</span>
                <strong className="font-mono text-error">
                  {order.declared_value != null ? `${Number(order.declared_value).toLocaleString('vi-VN')} đ` : 'Chưa khai báo'}
                </strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-on-surface-variant">Điều phối phụ trách:</span>
                <strong className="text-primary">
                  {dispatcher ? `${dispatcher.full_name || dispatcher.username}${dispatcher.phone ? ` (${dispatcher.phone})` : ''}` : 'Chưa cập nhật'}
                </strong>
              </div>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-surface-container-low border border-surface-container space-y-2">
            <h4 className="font-bold text-primary uppercase text-xs tracking-wider pb-1.5 border-b border-surface-container flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[16px]">business</span>
              Khách hàng &amp; Địa điểm giao nhận
            </h4>
            <div className="space-y-1.5">
              <div className="flex justify-between gap-2">
                <span className="text-on-surface-variant shrink-0">Khách hàng:</span>
                <strong className="text-primary text-right">{customer.company_name || order.receiver_name || 'Chưa cập nhật'}</strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-on-surface-variant shrink-0">Mã số thuế:</span>
                <strong className="font-mono text-primary text-right">{customer.tax_code || 'Chưa cập nhật'}</strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-on-surface-variant shrink-0">Email liên hệ:</span>
                <strong className="text-primary text-right">{customer.email || currentData?.customer_email || 'Chưa cập nhật'}</strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-on-surface-variant shrink-0">Người nhận / SĐT:</span>
                <strong className="text-primary text-right">
                  {order.receiver_name || customer.contact_person || 'Chưa cập nhật'} · {order.receiver_phone || customer.phone || '—'}
                </strong>
              </div>
              <div className="pt-1 border-t border-surface-container/60 space-y-1">
                <div>
                  <span className="text-on-surface-variant font-semibold">Điểm lấy hàng: </span>
                  <span className="text-primary font-medium">
                    {order.pickup_location?.name || order.pickup_location?.address || 'Chưa cập nhật'}
                    {order.pickup_location?.name && order.pickup_location?.address ? ` (${order.pickup_location.address})` : ''}
                  </span>
                </div>
                <div>
                  <span className="text-on-surface-variant font-semibold">Điểm giao hàng: </span>
                  <span className="text-primary font-medium">
                    {order.delivery_location?.name || order.delivery_location?.address || 'Chưa cập nhật'}
                    {order.delivery_location?.name && order.delivery_location?.address ? ` (${order.delivery_location.address})` : ''}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Chi tiết hàng hóa */}
        {cargos.length > 0 && (
          <div className="p-4 rounded-2xl bg-surface-container-lowest border border-surface-container space-y-2">
            <h4 className="font-bold text-primary uppercase text-xs tracking-wider pb-1 border-b border-surface-container/60">
              Danh sách hàng hóa ({cargos.length})
            </h4>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-surface-container-low text-on-surface-variant border-b border-surface-container">
                    <th className="py-2 px-3">Tên hàng hóa</th>
                    <th className="py-2 px-3 text-center">Số lượng</th>
                    <th className="py-2 px-3 text-right">Khối lượng (kg)</th>
                    <th className="py-2 px-3 text-center">Kích thước (cm)</th>
                    <th className="py-2 px-3 text-right">Giá trị khai báo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-container">
                  {cargos.map((c, idx) => (
                    <tr key={idx}>
                      <td className="py-2 px-3 font-semibold text-primary">{c.cargo_name || 'Hàng hóa'}</td>
                      <td className="py-2 px-3 text-center">{c.quantity || 1} {c.unit || 'kiện'}</td>
                      <td className="py-2 px-3 text-right font-mono">
                        {c.actual_weight_kg != null ? Number(c.actual_weight_kg).toLocaleString('vi-VN') : '—'}
                      </td>
                      <td className="py-2 px-3 text-center font-mono text-on-surface-variant">
                        {c.length_cm && c.width_cm && c.height_cm ? `${c.length_cm}×${c.width_cm}×${c.height_cm}` : '—'}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-bold text-error">
                        {c.declared_value != null ? `${Number(c.declared_value).toLocaleString('vi-VN')} đ` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 2. LỊCH TRÌNH TRẠNG THÁI & CÁC ĐIỂM DỪNG GIAO NHẬN */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-4 rounded-2xl bg-surface-container-lowest border border-surface-container space-y-2.5">
            <h4 className="font-bold text-primary uppercase text-xs tracking-wider pb-1.5 border-b border-surface-container/60 flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[16px]">history</span>
              Lịch sử trạng thái đơn hàng
            </h4>
            {statusHistory.length > 0 ? (
              <div className="space-y-2">
                {statusHistory.map((h, idx) => (
                  <div key={idx} className="flex items-center justify-between gap-2 p-2 rounded-xl bg-surface-container-low">
                    <span className="font-bold text-primary">{formatOrderStatus(h.status)}</span>
                    <span className="font-mono text-[11px] text-on-surface-variant">{formatDateTime(h.changed_at)}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-on-surface-variant italic">Chưa ghi nhận mốc chuyển trạng thái chi tiết.</p>
            )}
          </div>

          <div className="p-4 rounded-2xl bg-surface-container-lowest border border-surface-container space-y-2.5">
            <h4 className="font-bold text-primary uppercase text-xs tracking-wider pb-1.5 border-b border-surface-container/60 flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[16px]">alt_route</span>
              Lịch trình giao nhận chuyến {currentData?.trip?.trip_code || currentData?.trip_code || ''}
            </h4>
            {tripStops.length > 0 ? (
              <div className="space-y-2">
                {tripStops.map((st, idx) => {
                  const stMeta = STOP_TYPE_VI[String(st.stop_type || '').toUpperCase()] || { label: st.stop_type || 'Điểm dừng', color: 'default' };
                  return (
                    <div key={st.id || idx} className="p-2.5 rounded-xl bg-surface-container-low border border-surface-container/70 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-bold text-primary">#{st.sequence || idx + 1}</span>
                          <Tag color={stMeta.color} className="m-0 text-[10px] font-bold">{stMeta.label}</Tag>
                        </div>
                        <Tag className="m-0 text-[10px] font-semibold">{st.status || 'Chờ xử lý'}</Tag>
                      </div>
                      <div className="font-semibold text-primary">
                        {st.location_name || st.location_address || 'Chưa có địa chỉ'}
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-on-surface-variant">
                        <span>Dự kiến: <b className="font-mono text-primary">{formatDateTime(st.planned_arrival)}</b></span>
                        <span>Thực tế: <b className="font-mono text-emerald-700">{formatDateTime(st.actual_arrival)}</b></span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-on-surface-variant italic">Chưa có dữ liệu điểm dừng chi tiết cho chuyến này.</p>
            )}
          </div>
        </div>

        {/* 3. CÁC VẤN ĐỀ / SỰ CỐ PHÁT SINH TRONG CHUYẾN ĐI */}
        <div className="p-4 rounded-2xl bg-red-50/40 border border-red-200 space-y-2.5">
          <h4 className="font-bold text-error uppercase text-xs tracking-wider pb-1.5 border-b border-red-200/70 flex items-center gap-1.5">
            <span className="material-symbols-outlined text-[17px]">warning</span>
            Các vấn đề / Sự cố phát sinh trong chuyến đi ({tripIncidents.length})
          </h4>
          {tripIncidents.length > 0 ? (
            <div className="space-y-2.5">
              {tripIncidents.map((ti) => (
                <div key={ti.id} className="p-3 rounded-xl bg-white border border-red-200/80 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-black text-error">{ti.code}</span>
                      <span className="font-bold text-primary">{ti.type_display}</span>
                      {ti.cargo_affected === true && <Tag color="red" className="m-0 text-[10px] font-bold">Ảnh hưởng hàng hóa</Tag>}
                    </div>
                    <div className="flex items-center gap-2">
                      <Tag color="orange" className="m-0 text-[10px] font-bold">{ti.status}</Tag>
                      <span className="font-mono text-[11px] text-on-surface-variant">{formatDateTime(ti.reported_time)}</span>
                    </div>
                  </div>
                  <p className="text-xs text-slate-800 font-medium leading-relaxed m-0 whitespace-pre-line">
                    {ti.description || 'Không có mô tả chi tiết.'}
                  </p>
                  {ti.resolution_note && (
                    <p className="text-[11px] text-emerald-800 bg-emerald-50 rounded-lg px-2.5 py-1 m-0">
                      <b>Ghi chú xử lý:</b> {ti.resolution_note}
                    </p>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-on-surface-variant italic m-0">Không có sự cố nào do tài xế báo cáo phát sinh trong chuyến đi này.</p>
          )}
        </div>

        {/* 4. TOÀN BỘ HÌNH ẢNH TÀI XẾ TẢI LÊN TỪ ĐẦU TỚI CUỐI */}
        <div className="p-4 rounded-2xl bg-surface-container-lowest border border-surface-container space-y-3">
          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-surface-container/60">
            <h4 className="font-bold text-primary uppercase text-xs tracking-wider flex items-center gap-1.5 m-0">
              <span className="material-symbols-outlined text-[17px]">photo_library</span>
              Toàn bộ hình ảnh tài xế tải lên từ đầu tới cuối ({totalPhotosCount} ảnh)
            </h4>
            {currentData?.seal_number && (
              <span className="font-mono text-[11px] text-primary bg-surface-container-low px-2.5 py-0.5 rounded-lg border border-surface-container">
                Số chì: <b>{currentData.seal_number}</b>
              </span>
            )}
          </div>

          {totalPhotosCount === 0 ? (
            <Empty description="Chưa có hình ảnh nào được tài xế tải lên cho đơn hàng / chuyến đi này." image={Empty.PRESENTED_IMAGE_SIMPLE} />
          ) : (
            <Image.PreviewGroup>
              <div className="space-y-3">
                {stageGroups.map((group) => (
                  <div key={group.key} className={`p-3 rounded-xl border ${group.accent} space-y-2`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-primary text-xs">{group.title}</span>
                      <Tag color={group.badgeColor} className="m-0 text-[10px] font-bold">
                        {group.items.length} ảnh
                      </Tag>
                    </div>
                    {group.items.length === 0 ? (
                      <span className="text-[11px] text-outline italic block">Chưa có ảnh ở chặng này.</span>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        {group.items.map((item, idx) => (
                          <div key={item.id || idx} className="p-1.5 rounded-xl bg-white border border-surface-container flex flex-col gap-1">
                            <div className="w-full h-24 rounded-lg overflow-hidden bg-black/5 flex items-center justify-center">
                              <Image
                                src={item.file_link}
                                alt={formatEvidenceType(item.type)}
                                className="w-full h-24 object-cover"
                              />
                            </div>
                            <span className="text-[11px] font-bold text-primary truncate" title={formatEvidenceType(item.type)}>
                              {formatEvidenceType(item.type)}
                            </span>
                            {item.captured_time && (
                              <span className="text-[10px] font-mono text-on-surface-variant">
                                {formatDateTime(item.captured_time)}
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </Image.PreviewGroup>
          )}
        </div>
      </div>
    </Modal>
  );
}
