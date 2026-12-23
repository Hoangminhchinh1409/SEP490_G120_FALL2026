import React, { useState, useEffect } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Card, Button, Result, Tag, Spin, message, Alert } from 'antd';
import { 
  Package, 
  MapPin, 
  CheckCircle2, 
  DollarSign, 
  ShieldCheck, 
  PhoneCall, 
  ArrowRight,
  Info,
  MessageSquare,
  Truck,
  FilePlus2,
  Lock
} from 'lucide-react';
import { orderApi } from '../../../src/api/orderApi';
import { getVehicleSpecByKey } from '../../../src/data/dispatcherPresets';
import Footer from '@/src/components/common/layout/Footer';

export default function OrderConfirmationView() {
  const params = useParams();
  const searchParams = useSearchParams();
  const router = useRouter();
  const token = params?.token || searchParams?.get('token') || searchParams?.get('order_code') || '';

  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(Boolean(token));
  const [agreeing, setAgreeing] = useState(false);
  const [agreedSuccess, setAgreedSuccess] = useState(false);

  useEffect(() => {
    if (!token) {
      Promise.resolve().then(() => setLoading(false));
      return;
    }
    const loadOrder = async () => {
      try {
        setLoading(true);
        const data = await orderApi.getOrderByToken(token);
        setOrder(data);
        if (data.web_workflow?.stage === 'CUSTOMER_CONFIRMED' || 
            data.web_workflow?.stage === 'DOCS_UPLOADED' || 
            data.web_workflow?.stage === 'DOCS_APPROVED' || 
            data.web_workflow?.stage === 'CONTRACT_SIGNED') {
          setAgreedSuccess(true);
        }
      } catch (err) {
        console.error('Failed to load order by token:', err);
        message.error('Không tìm thấy thông tin đơn hàng hoặc đường link đã hết hạn.');
      } finally {
        setLoading(false);
      }
    };
    loadOrder();

    // Polling tự động mỗi 8 giây khi tab đang mở để cập nhật khi điều phối chốt lại giá / xe
    const interval = setInterval(async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const latestData = await orderApi.getOrderByToken(token, 'portal', { silent: true });
        if (latestData) {
          setOrder(prev => {
            if (!prev) return latestData;
            const priceChanged = prev.agreed_price !== latestData.agreed_price;
            const vehicleChanged = prev.proposed_vehicle_type !== latestData.proposed_vehicle_type;

            if (priceChanged || vehicleChanged) {
              const vSpec = getVehicleSpecByKey(latestData.proposed_vehicle_type || latestData.vehicle_type_required);
              message.info(
                `Điều phối viên vừa cập nhật phương án ${vSpec?.label || latestData.proposed_vehicle_type || 'xe phù hợp'} & chốt lại mức giá: ${Number(latestData.agreed_price).toLocaleString('vi-VN')} VNĐ${
                  latestData.web_workflow?.adjustment_reason
                    ? ` (Lý do: ${latestData.web_workflow.adjustment_reason})`
                    : ''
                }!`
              );
            }
            return latestData;
          });
        }
      } catch (e) {
        // bỏ qua lỗi polling ngầm
      }
    }, 8000);

    return () => clearInterval(interval);
  }, [token]);

  const handleAgreePrice = async () => {
    try {
      setAgreeing(true);
      await orderApi.customerAgreeOrderPrice(token);
      message.success('Quý khách đã đồng ý chốt Phương án xe & Giá cước thành công!');
      setAgreedSuccess(true);
      setTimeout(() => {
        router.push(`/customer/order-documents/${token}`);
      }, 1500);
    } catch (err) {
      console.error('Agree price error:', err);
      message.error(err.message || 'Lỗi khi xác nhận đơn hàng');
    } finally {
      setAgreeing(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
        <Spin size="large" />
        <p className="mt-4 text-sm text-slate-500 font-medium">Đang tải thông tin xác nhận đơn hàng từ NEXLOG...</p>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <Card className="max-w-md w-full text-center shadow-lg rounded-2xl border-0">
          <Result
            status="404"
            title="Đường link không hợp lệ"
            subTitle="Không tìm thấy đơn hàng yêu cầu xác nhận hoặc link bảo mật đã hết hạn."
            extra={
              <Button type="primary" className="bg-[#4f46e5]" onClick={() => router.push('/')}>
                Về Trang Chủ
              </Button>
            }
          />
        </Card>
      </div>
    );
  }

  const isCancelledOrClosed =
    String(order.status || '').toUpperCase() === 'CANCELLED' ||
    String(order.status || '').toUpperCase() === 'CLOSED' ||
    Boolean(order.is_closed);
  const splitChildren = Array.isArray(order.split_into_orders) ? order.split_into_orders : [];

  if (isCancelledOrClosed) {
    const isSplitParent = splitChildren.length > 0;
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <Card className="max-w-xl w-full shadow-lg rounded-2xl border-0">
          <Result
            status={isSplitParent ? 'info' : 'warning'}
            title={
              isSplitParent
                ? `Đơn hàng ${order.order_code} đã được tách thành ${splitChildren.length} đơn con`
                : `Đơn hàng ${order.order_code} đã hủy hoặc đã đóng`
            }
            subTitle={
              isSplitParent
                ? 'Theo yêu cầu chia nhiều xe nhỏ, Điều phối viên đã tách đơn này thành các đơn con bên dưới. Vui lòng mở từng đơn con để xác nhận báo giá và nộp chứng từ.'
                : order.cancellation_reason || 'Đơn hàng này không còn hiệu lực xử lý. Vui lòng liên hệ Điều phối viên NEXLOG nếu cần hỗ trợ.'
            }
            extra={
              <div className="space-y-3 text-left">
                {isSplitParent && (
                  <div className="space-y-2">
                    {splitChildren.map((child, idx) => (
                      <div
                        key={child.order_code || idx}
                        className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-indigo-50/70 border border-indigo-200"
                      >
                        <div>
                          <div className="font-mono font-bold text-indigo-800 text-sm">
                            {child.order_code}
                          </div>
                          <div className="text-xs text-slate-600">
                            {child.vehicle_type ? `Xe: ${child.vehicle_type}` : ''}
                            {child.weight ? ` • ${Number(child.weight).toLocaleString('vi-VN')} kg` : ''}
                          </div>
                        </div>
                        {child.tracking_token ? (
                          <div className="flex items-center gap-2">
                            <Button
                              type="primary"
                              size="small"
                              className="bg-[#4f46e5]"
                              onClick={() => router.push(`/customer/order-confirmation/${child.tracking_token}`)}
                            >
                              Xác nhận báo giá
                            </Button>
                            <Button
                              size="small"
                              onClick={() => router.push(`/customer/order-documents/${child.tracking_token}`)}
                            >
                              Nộp chứng từ
                            </Button>
                          </div>
                        ) : (
                          <Tag color="default">Chờ điều phối gửi link</Tag>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                <div className="text-center pt-2">
                  <Button onClick={() => router.push('/')}>Về Trang Chủ</Button>
                </div>
              </div>
            }
          />
        </Card>
      </div>
    );
  }

  const hasDispatcherRequoted =
    Boolean(order.web_workflow?.adjustment_reason) &&
    order.web_workflow?.stage === 'PRICE_AGREED_BY_DISPATCHER';

  const workflowStage = order.web_workflow?.stage;
  const workflowDocs = Array.isArray(order.web_workflow?.documents) ? order.web_workflow.documents : [];
  const hasRejectedDocs =
    workflowStage === 'DOCS_REJECTED' || workflowDocs.some((d) => d.status === 'REJECTED');
  const isDocsApproved =
    !hasRejectedDocs &&
    ['DOCS_APPROVED', 'CONTRACT_SENT', 'CONTRACT_SIGNED'].includes(workflowStage);
  const isDocsSubmitted =
    !hasRejectedDocs &&
    (isDocsApproved ||
      workflowStage === 'DOCS_UPLOADED' ||
      workflowDocs.some((d) => d.file && d.file !== 'Chờ tải lên'));

  const customerInitialVehicleKey = order.customer_requested_vehicle || order.vehicle_type_required || '2.5T';
  const proposedVehicleKey = order.agreed_vehicle_type || order.proposed_vehicle_type || order.vehicle_type_required || '2.5T';
  const customerVehicleSpec = getVehicleSpecByKey(customerInitialVehicleKey) || { key: customerInitialVehicleKey, label: customerInitialVehicleKey };
  const proposedVehicleSpec = getVehicleSpecByKey(proposedVehicleKey) || { key: proposedVehicleKey, label: proposedVehicleKey };
  const isVehicleAdjustedByDispatcher = customerVehicleSpec?.key !== proposedVehicleSpec?.key;
  const fallbackHotline = '1900 3133';
  const dispatcherPhoneDisplay = order.dispatcher_phone || fallbackHotline;
  const dispatcherPhoneDigits = dispatcherPhoneDisplay.replace(/[^0-9]/g, '');

  const formatVehicleSpecSummary = (spec) => {
    const parts = [];
    if (spec?.boxText) parts.push(spec.boxText);
    if (spec?.maxPayloadKg != null) {
      parts.push(`Tối đa ${Number(spec.maxPayloadKg).toLocaleString('vi-VN')} kg${spec?.maxVolumeM3 != null ? ` (${spec.maxVolumeM3} m³)` : ''}`);
    }
    return parts.join(' · ') || 'Thông số kỹ thuật theo thực tế điều phối';
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-indigo-50/50 via-slate-50 to-slate-100 flex flex-col">
      <div className="flex-1 py-10 px-4 sm:px-6 lg:px-8">
        <div className="max-w-3xl mx-auto space-y-6">
        
        {/* Header Branding */}
        <div className="text-center space-y-2">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-700 text-xs font-bold tracking-wide uppercase">
            <ShieldCheck size={14} className="text-indigo-600" /> Cổng Xác Nhận Dịch Vụ Vận Tải Trực Tuyến NEXLOG
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            Xác Nhận Phương Án Xe &amp; Chốt Giá Cước
          </h1>
          <p className="text-sm text-slate-600 max-w-xl mx-auto">
            Kính gửi <b>{order.customer_name}</b>, bộ phận Điều phối NEXLOG đã phân tích kích thước/tải trọng hàng hóa và lập phương án xe tối ưu cho Quý khách.
          </p>
        </div>

        {/* Thẻ Giá cước & Phương án xe nổi bật */}
        <div className="bg-gradient-to-br from-indigo-600 to-indigo-800 rounded-3xl p-6 sm:p-8 text-white shadow-xl shadow-indigo-500/15 relative overflow-hidden">
          <div className="absolute top-0 right-0 -mr-12 -mt-12 w-48 h-48 bg-white/10 rounded-full blur-2xl pointer-events-none" />
          <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-bold uppercase tracking-wider text-indigo-200 flex items-center gap-1.5">
                  <DollarSign size={15} /> Giá cước trọn gói ({proposedVehicleSpec.label})
                </span>
              </div>
              <div className="text-3xl sm:text-4xl font-extrabold mt-1 font-mono tracking-tight">
                {(order.agreed_price || 0).toLocaleString()} <span className="text-xl font-normal text-indigo-200">VNĐ</span>
              </div>
              <p className="text-xs text-indigo-100/90 mt-1.5">
                ✓ Phương tiện chốt vận chuyển: <b>{proposedVehicleSpec?.label || proposedVehicleKey}</b>
                {proposedVehicleSpec?.boxText || proposedVehicleSpec?.maxPayloadKg != null
                  ? ` (${[
                      proposedVehicleSpec?.boxText,
                      proposedVehicleSpec?.maxPayloadKg != null
                        ? `tải ${Number(proposedVehicleSpec.maxPayloadKg).toLocaleString('vi-VN')} kg`
                        : null
                    ].filter(Boolean).join(', ')})`
                  : ''}
              </p>
            </div>
            
            <div className="bg-white/15 backdrop-blur-md px-4 py-3 rounded-2xl border border-white/20 text-right shrink-0">
              <span className="text-[11px] text-indigo-200 block uppercase font-bold">Mã vận đơn</span>
              <span className="text-base font-bold font-mono text-white">{order.order_code}</span>
            </div>
          </div>

          {/* Thanh tương tác tức thì (Không delay) */}
          <div className="mt-5 pt-4 border-t border-white/20 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="text-indigo-100 flex items-center gap-1.5 font-medium">
              <span>⚡</span> Trao đổi trực tiếp với Điều phối viên ({order.dispatcher_name || 'Phụ trách đơn'}):
            </span>
            <div className="flex items-center gap-2">
              <a
                href={`tel:${dispatcherPhoneDigits}`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-xs shadow-sm transition-all"
              >
                <PhoneCall size={13} /> Gọi Điều Phối: {dispatcherPhoneDisplay}
              </a>
              {(order.dispatcher_zalo || order.dispatcher_phone) && (
                <a
                  href={order.dispatcher_zalo || `https://zalo.me/${dispatcherPhoneDigits}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-500 hover:bg-sky-600 text-white font-bold text-xs shadow-sm transition-all"
                >
                  <MessageSquare size={13} /> Chat Zalo Điều Phối
                </a>
              )}
            </div>
          </div>
        </div>

        {/* KHỐI PHÂN TÍCH & ĐỀ XUẤT PHƯƠNG ÁN XE CỦA ĐIỀU PHỐI VIÊN */}
        <div className="bg-white rounded-3xl p-5 sm:p-6 shadow-sm border border-indigo-200 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <span className="text-sm font-bold text-indigo-950 flex items-center gap-2">
              <Truck size={18} className="text-indigo-600" />
              Phương án xếp xe &amp; Thẩm định kỹ thuật của Điều phối viên
            </span>
            {isVehicleAdjustedByDispatcher ? (
              <Tag color="gold" className="m-0 font-bold text-[11px]">
                Đề xuất điều chỉnh loại xe phù hợp kích thước / tải trọng
              </Tag>
            ) : (
              <Tag color="green" className="m-0 font-bold text-[11px]">
                Khớp với loại xe Quý khách chọn ban đầu
              </Tag>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
              <span className="text-[11px] font-bold text-slate-500 uppercase block">1. Xe Quý khách chọn ban đầu</span>
              <div className="text-sm font-bold text-slate-800 mt-1">{customerVehicleSpec?.label || customerInitialVehicleKey}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {formatVehicleSpecSummary(customerVehicleSpec)}
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-indigo-50/80 border border-indigo-200">
              <span className="text-[11px] font-bold text-indigo-700 uppercase block">2. Phương án xe Điều phối đề xuất chốt</span>
              <div className="text-sm font-extrabold text-indigo-900 mt-1">{proposedVehicleSpec?.label || proposedVehicleKey}</div>
              <div className="text-[11px] text-indigo-700 mt-0.5">
                {formatVehicleSpecSummary(proposedVehicleSpec)}
              </div>
            </div>
          </div>

          {order.vehicle_analysis_note && (
            <div className="p-3 rounded-xl bg-amber-50/80 border border-amber-200 text-xs text-amber-950">
              <span className="font-bold block mb-0.5">💬 Phân tích &amp; tư vấn xếp xe từ Điều phối viên:</span>
              <span>{order.vehicle_analysis_note}</span>
            </div>
          )}
        </div>

        {/* Thông báo phản hồi giá mới từ Điều phối viên */}
        {hasDispatcherRequoted && !agreedSuccess && (
          <Alert
            title={
              <span className="font-bold text-indigo-950">
                Điều phối viên đã cập nhật phương án {proposedVehicleSpec.label} &amp; chốt lại giá cước mới: {(order.agreed_price || 0).toLocaleString('vi-VN')} VNĐ
              </span>
            }
            description={
              <div className="text-xs text-indigo-900 space-y-1 mt-1">
                <div>
                  • Lý do điều chỉnh / phản hồi từ Điều phối viên: <b>&ldquo;{order.web_workflow.adjustment_reason}&rdquo;</b>
                </div>
                <div className="text-slate-600 pt-0.5">
                  Nếu Quý khách đồng ý với phương án xe và mức giá trên, vui lòng bấm <b>&ldquo;Đồng ý chốt Phương án xe &amp; Giá cước&rdquo;</b>. Nếu cần trao đổi thêm, Quý khách có thể liên hệ trực tiếp Điều phối viên theo số Hotline ở trên!
                </div>
              </div>
            }
            type="info"
            showIcon
            className="rounded-2xl border border-indigo-300 bg-indigo-50/90"
          />
        )}

        {/* Thông báo nếu đã chốt */}
        {agreedSuccess && (
          <Alert
            title={
              isDocsApproved
                ? 'Hồ sơ chứng từ đã được Điều phối viên phê duyệt!'
                : isDocsSubmitted
                  ? 'Quý khách đã nộp hồ sơ chứng từ thành công!'
                  : hasRejectedDocs
                    ? 'Một số chứng từ cần cập nhật lại theo yêu cầu Điều phối viên'
                    : 'Quý khách đã đồng ý chốt Phương án xe và Giá cước thành công!'
            }
            description={
              <div className="space-y-2 mt-1 text-xs">
                <span>
                  {isDocsApproved
                    ? 'Toàn bộ chứng từ của đơn hàng đã hợp lệ. Quý khách có thể xem lại hồ sơ và tiến hành ký hợp đồng vận chuyển.'
                    : isDocsSubmitted
                      ? 'Hồ sơ chứng từ đang được Điều phối viên kiểm duyệt. Nếu cần thay đổi hoặc tải thêm giấy tờ, Quý khách vui lòng bấm nút "Bổ sung hồ sơ".'
                      : hasRejectedDocs
                        ? 'Điều phối viên đã phản hồi một số tệp chứng từ chưa đạt yêu cầu. Vui lòng mở lại trang chứng từ để tải lên tệp mới.'
                        : <>Vui lòng chuyển tiếp tới bước <b>Nộp hồ sơ chứng từ</b> để điều phối viên kiểm duyệt và sắp xếp phương tiện vận chuyển.</>}
                </span>
                <div className="pt-2 flex flex-wrap items-center gap-2">
                  {isDocsSubmitted ? (
                    <>
                      <Button
                        disabled
                        icon={<Lock size={14} />}
                        className="bg-slate-200! text-slate-500! border-slate-300! font-semibold cursor-not-allowed"
                      >
                        {isDocsApproved ? 'Chứng từ đã duyệt' : 'Đã nộp chứng từ'}
                      </Button>
                      {!isDocsApproved ? (
                        <Button
                          type="primary"
                          icon={<FilePlus2 size={14} />}
                          className="bg-amber-500 hover:bg-amber-600 border-amber-500 text-white font-semibold"
                          onClick={() => router.push(`/customer/order-documents/${token}?mode=supplement`)}
                        >
                          Bổ sung hồ sơ
                        </Button>
                      ) : (
                        <Button
                          type="primary"
                          icon={<ArrowRight size={14} />}
                          className="bg-emerald-600 hover:bg-emerald-700 font-semibold"
                          onClick={() => router.push(`/customer/order-documents/${token}`)}
                        >
                          Xem hồ sơ &amp; Hợp đồng
                        </Button>
                      )}
                    </>
                  ) : (
                    <Button
                      type="primary"
                      icon={<ArrowRight size={14} />}
                      className={hasRejectedDocs ? 'bg-red-600 hover:bg-red-700 font-semibold' : 'bg-indigo-600 font-semibold'}
                      onClick={() => router.push(`/customer/order-documents/${token}`)}
                    >
                      {hasRejectedDocs ? 'Cập nhật lại chứng từ' : 'Tiến hành Tải lên Chứng từ'}
                    </Button>
                  )}
                </div>
              </div>
            }
            type={hasRejectedDocs ? 'warning' : 'success'}
            showIcon
            className={
              hasRejectedDocs
                ? 'rounded-2xl border border-amber-300 bg-amber-50/90'
                : 'rounded-2xl border border-emerald-300 bg-emerald-50/90'
            }
          />
        )}

        {/* Chi tiết đơn hàng */}
        <div className="bg-white rounded-3xl p-6 sm:p-7 shadow-sm border border-slate-200 space-y-6">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <h3 className="text-base font-bold text-slate-800 flex items-center gap-2 m-0">
              <Package size={18} className="text-indigo-600" /> Chi Tiết Lô Hàng Đã Tạo
            </h3>
            <Tag color="purple" className="font-semibold text-xs py-0.5 px-2.5 rounded-full">
              {order.source === 'HOMEPAGE' || order.source === 'Web' ? 'Đơn Đăng Ký Website' : order.source}
            </Tag>
          </div>

          {/* Lộ trình Giao nhận */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 p-4 rounded-2xl border border-slate-100">
            <div className="space-y-1">
              <span className="text-xs font-bold text-blue-600 flex items-center gap-1">
                <MapPin size={14} /> Điểm lấy hàng:
              </span>
              <p className="text-xs font-medium text-slate-700 m-0 leading-relaxed">
                {order.pickup_address}
              </p>
            </div>
            <div className="space-y-1">
              <span className="text-xs font-bold text-emerald-600 flex items-center gap-1">
                <MapPin size={14} /> Điểm giao hàng:
              </span>
              <p className="text-xs font-medium text-slate-700 m-0 leading-relaxed">
                {order.delivery_address}
              </p>
            </div>
          </div>

          {/* Quy cách hàng & Trọng lượng */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/70">
              <span className="text-[11px] text-slate-500 block">Số lượng / Quy cách</span>
              <span className="text-sm font-bold text-slate-800">
                {order.package_count || 1} {order.package_unit || 'kiện'}
              </span>
            </div>
            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/70">
              <span className="text-[11px] text-slate-500 block">Kích thước (DxRxC)</span>
              <span className="text-sm font-bold text-slate-800">
                {order.length_cm || 0}×{order.width_cm || 0}×{order.height_cm || 0} cm
              </span>
            </div>
            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/70">
              <span className="text-[11px] text-slate-500 block">Trọng lượng thực</span>
              <span className="text-sm font-bold text-slate-800">
                {(() => {
                  const w =
                    Number(order.actual_weight_kg) ||
                    Number(order.weight) ||
                    Number(order.order_cargos?.[0]?.actual_weight_kg) ||
                    (Array.isArray(order.items)
                      ? order.items.reduce(
                          (s, it) => s + (Number(it.weight) || 0) * Math.max(1, Number(it.package_count) || 1),
                          0
                        )
                      : 0);
                  return `${w.toLocaleString('vi-VN')} kg`;
                })()}
              </span>
            </div>
            <div className="p-3 bg-indigo-50 rounded-xl border border-indigo-150">
              <span className="text-[11px] text-indigo-700 block font-semibold">Tải trọng tính cước</span>
              <span className="text-sm font-extrabold text-indigo-700 font-mono">
                {(() => {
                  const cw =
                    Number(order.chargeable_weight_kg) ||
                    Number(order.chargeable_weight) ||
                    Number(order.order_cargos?.[0]?.chargeable_weight_kg) ||
                    Number(order.actual_weight_kg) ||
                    Number(order.weight) ||
                    0;
                  return `${cw.toLocaleString('vi-VN')} kg`;
                })()}
              </span>
            </div>
          </div>

          {/* Danh sách hàng nếu có nhiều loại */}
          {order.items && Array.isArray(order.items) && order.items.length > 0 && (
            <div className="space-y-2">
              <span className="text-xs font-bold text-slate-700 uppercase tracking-wide block">
                Danh mục chi tiết ({order.items.length} loại hàng):
              </span>
              <div className="border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-100">
                {order.items.map((it, idx) => (
                  <div key={idx} className="p-3 flex items-center justify-between text-xs bg-slate-50/50 flex-wrap gap-2">
                    <div>
                      <span className="font-bold text-slate-800">{idx + 1}. {it.cargo_name}</span>
                      <span className="ml-2 text-slate-500">({it.cargo_type})</span>
                    </div>
                    <div className="flex gap-4 text-slate-600">
                      <span>SL: <b>{it.package_count} {it.package_unit}</b></span>
                      {(it.length_cm || it.width_cm || it.height_cm) ? (
                        <span>KT: <b>{it.length_cm || 0}×{it.width_cm || 0}×{it.height_cm || 0} cm</b></span>
                      ) : null}
                      <span>Trọng lượng: <b>{it.weight} kg</b></span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Ghi chú thật của khách */}
          {order.user_note && (
            <div className="p-3 bg-amber-50/80 rounded-xl border border-amber-200 text-xs text-amber-900">
              <span className="font-bold block mb-1">Ghi chú yêu cầu của Quý khách:</span>
              <p className="m-0 italic">{order.user_note}</p>
            </div>
          )}

          {/* Cam kết dịch vụ */}
          <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200/80 space-y-2">
            <span className="text-xs font-bold text-slate-700 uppercase flex items-center gap-1.5">
              <Info size={14} className="text-indigo-600" /> Cam kết chất lượng vận chuyển NEXLOG:
            </span>
            <ul className="text-xs text-slate-600 space-y-1 list-disc pl-5 m-0">
              <li>Phương tiện vận tải chuyên dùng đạt chuẩn kiểm định an toàn kỹ thuật.</li>
              <li>Hỗ trợ thủ tục kiểm duyệt chứng từ thông quan nhanh tại ga/kho ALS.</li>
              <li>Giám sát lộ trình trực tuyến và bảo hiểm an toàn hàng hóa nguyên seal 100%.</li>
            </ul>
          </div>

          {/* Nút Hành Động Đồng Ý & Thương Lượng Hotline Trực Tiếp */}
          {!agreedSuccess ? (
            <div className="pt-4 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-slate-100">
              <div className="w-full sm:w-auto p-3 bg-amber-50 rounded-xl border border-amber-200 text-xs text-amber-900 flex items-center gap-2">
                <PhoneCall size={16} className="text-amber-700 shrink-0" />
                <span>
                  Nếu Quý khách muốn thương lượng lại giá cước hoặc đổi phương án xe, vui lòng <b>gọi trực tiếp Điều phối viên</b>: 
                  <a href={`tel:${dispatcherPhoneDigits}`} className="font-bold text-amber-950 underline ml-1">
                    {order.dispatcher_name || 'ĐPV Phụ trách'} ({dispatcherPhoneDisplay})
                  </a>
                </span>
              </div>

              <Button
                type="primary"
                size="large"
                loading={agreeing}
                onClick={handleAgreePrice}
                icon={<CheckCircle2 size={18} />}
                className="bg-[#4f46e5] hover:bg-[#4338ca] text-white font-bold px-8 h-12 rounded-xl shadow-lg shadow-indigo-600/25 w-full sm:w-auto shrink-0"
              >
                Đồng ý chốt Phương án xe &amp; Giá cước
              </Button>
            </div>
          ) : isDocsSubmitted ? (
            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-center gap-3">
              <Button
                size="large"
                disabled
                icon={<Lock size={17} />}
                className="bg-slate-200! text-slate-500! border-slate-300! font-bold px-7 h-12 rounded-xl cursor-not-allowed"
              >
                {isDocsApproved ? 'Hồ sơ chứng từ đã được duyệt' : 'Đã nộp chứng từ'}
              </Button>
              {!isDocsApproved ? (
                <Button
                  type="primary"
                  size="large"
                  onClick={() => router.push(`/customer/order-documents/${token}?mode=supplement`)}
                  icon={<FilePlus2 size={18} />}
                  className="bg-amber-500 hover:bg-amber-600 border-amber-500 text-white font-bold px-7 h-12 rounded-xl shadow-md shadow-amber-500/20"
                >
                  Bổ sung / Chỉnh sửa hồ sơ
                </Button>
              ) : (
                <Button
                  type="primary"
                  size="large"
                  onClick={() => router.push(`/customer/order-documents/${token}`)}
                  icon={<ArrowRight size={18} />}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-7 h-12 rounded-xl"
                >
                  Xem hồ sơ &amp; Hợp đồng
                </Button>
              )}
            </div>
          ) : (
            <div className="pt-2 text-center">
              <Button
                type="primary"
                size="large"
                onClick={() => router.push(`/customer/order-documents/${token}`)}
                icon={<ArrowRight size={18} />}
                className={hasRejectedDocs ? 'bg-red-600 hover:bg-red-700 font-bold px-8 h-12 rounded-xl' : 'bg-[#4f46e5] font-bold px-8 h-12 rounded-xl'}
              >
                {hasRejectedDocs ? 'Cập nhật lại chứng từ bị từ chối' : 'Chuyển sang Bước Tải Chứng Từ Ngay'}
              </Button>
            </div>
          )}

        </div>
      </div>
      </div>
      <Footer variant="full" />
    </div>
  );
}
