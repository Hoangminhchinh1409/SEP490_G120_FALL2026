import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import dynamic from 'next/dynamic';
import { Table, Tag, Button, Input, DatePicker, Select, Row, Col, message, Badge, Tooltip, Space, Modal, Image, Empty } from 'antd';
import { Search, Plus, Download, Eye, PhoneCall, Globe, RefreshCw, ArrowUpRight, XCircle, Sparkles, Bot, DollarSign, CheckCircle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { orderApi } from '../../api/orderApi';
import { dispatcherApi } from '../../api/dispatcherApi';
import promptFeeRejectReason from '../../components/dispatcher/orderDetails/promptFeeRejectReason';
import { useAuth } from '../../providers/AuthProvider';
import ReadOnlyBanner from '../../components/common/feedback/ReadOnlyBanner';
import AccessDenied from '../../components/common/feedback/AccessDenied';
import { ORDER_STATUS_COLORS, ORDER_STATUS_LABELS } from '../../utils/orderStatusLabels';

const OrderFormModal = dynamic(
  () => import('../../components/dispatcher/orderForm/OrderFormModal'),
  { ssr: false }
);
const OrderDetailsModal = dynamic(
  () => import('../../components/dispatcher/orderDetails/OrderDetailsModal'),
  { ssr: false }
);
const CancelOrderModal = dynamic(
  () => import('../../components/dispatcher/orderDetails/CancelOrderModal'),
  { ssr: false }
);
const DocumentAssistantDrawer = dynamic(
  () => import('../../components/dispatcher/orderDetails/DocumentAssistantDrawer'),
  { ssr: false }
);

const { RangePicker } = DatePicker;

const statusColors = ORDER_STATUS_COLORS;
const statusLabels = ORDER_STATUS_LABELS;

const OrderManagement = () => {
  const router = useRouter();
  const { user, isReadOnly, hasPermission } = useAuth();
  const isManager = Number(user?.role_id) === 2;
  const readOnly = isReadOnly('ORDER_MANAGE') || isManager;
  const allowed = !user || Number(user.role_id) === 1 || Number(user.role_id) === 3 || (hasPermission && hasPermission('ORDER_MANAGE'));
  const cachedInitialOrders = orderApi.getCachedOrders();
  const [orders, setOrders] = useState(() => cachedInitialOrders || []);
  const [loading, setLoading] = useState(() => !cachedInitialOrders);
  const [filterText, setFilterText] = useState('');
  const [filterStatus, setFilterStatus] = useState('all');
  const [dateRange, setDateRange] = useState(null);
  const pollingInFlightRef = useRef(false);
  
  // Modals state
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [selectedOrderForDetails, setSelectedOrderForDetails] = useState(null);
  const [selectedOrderForCancel, setSelectedOrderForCancel] = useState(null);
  const [assistantDrawerOpen, setAssistantDrawerOpen] = useState(false);
  const [proposedFees, setProposedFees] = useState([]);
  const [isFeeModalOpen, setIsFeeModalOpen] = useState(false);
  const [reviewingFeeId, setReviewingFeeId] = useState(null);

  const fetchProposedFees = useCallback(async () => {
    if (!allowed) return;
    try {
      const fees = await dispatcherApi.getExtraFees('Proposed');
      setProposedFees(fees || []);
    } catch (err) {
      console.warn('fetchProposedFees warn:', err?.message || err);
    }
  }, [allowed]);

  // Tải danh sách đơn hàng từ Backend Supabase (silent: true khi cập nhật nền không bật loading)
  const fetchOrders = useCallback(async (isSilent = false, force = true) => {
    if (!allowed) {
      setLoading(false);
      return;
    }
    try {
      if (!isSilent) setLoading(true);
      const [data, fees] = await Promise.all([
        orderApi.getAllOrders({ force, silent: isSilent }),
        dispatcherApi.getExtraFees('Proposed')
      ]);
      setOrders(data);
      setProposedFees(fees || []);
      setSelectedOrderForDetails(prevSelected => {
        if (!prevSelected || !Array.isArray(data)) return prevSelected;
        const found = data.find(o => o.id === prevSelected.id || o.order_id === prevSelected.order_id);
        return found ? { ...prevSelected, ...found } : prevSelected;
      });
    } catch (err) {
      if (!isSilent) {
        console.warn('Fetch orders warn:', err?.message || err);
        message.error('Không thể kết nối đến máy chủ BE để lấy danh sách đơn');
      }
    } finally {
      if (!isSilent) setLoading(false);
    }
  }, [allowed]);

  const handleReviewProposedFee = async (feeId, action) => {
    let note = '';
    if (action === 'REJECT') {
      note = await promptFeeRejectReason();
      if (!note) return;
    }
    try {
      setReviewingFeeId(feeId);
      const res = await dispatcherApi.reviewExtraFee(feeId, action, note);
      message.success(res?.message || (action === 'CONFIRM' ? 'Đã xác nhận phụ phí!' : 'Đã từ chối phụ phí!'));
      await fetchOrders(true, true);
    } catch (err) {
      message.error(err?.message || 'Lỗi khi duyệt phụ phí');
    } finally {
      setReviewingFeeId(null);
    }
  };

  useEffect(() => {
    let isSubscribed = true;
    const controller = new AbortController();

    const loadInitialData = async () => {
      if (!allowed) {
        setLoading(false);
        return;
      }
      const hasWarmCache = Boolean(orderApi.getCachedOrders());
      try {
        const [data, fees] = await Promise.all([
          orderApi.getAllOrders({ force: !hasWarmCache, silent: hasWarmCache, signal: controller.signal }),
          dispatcherApi.getExtraFees('Proposed')
        ]);
        if (isSubscribed) {
          setOrders(data);
          setProposedFees(fees || []);
          setLoading(false);
        }
      } catch (err) {
        if (isSubscribed && err?.name !== 'AbortError') {
          if (!hasWarmCache) {
            message.error('Không thể kết nối đến máy chủ BE để lấy danh sách đơn');
          }
          setLoading(false);
        }
      }
    };

    loadInitialData();

    // Tự động kiểm tra cập nhật mỗi 15 giây (chỉ chạy khi tab đang mở và không chồng chéo request)
    const pollInterval = setInterval(async () => {
      if (!allowed || document.hidden || pollingInFlightRef.current) return;
      pollingInFlightRef.current = true;
      try {
        const latestOrders = await orderApi.getAllOrders({
          force: true,
          silent: true,
          signal: controller.signal
        });
        if (isSubscribed && Array.isArray(latestOrders)) {
          setOrders(latestOrders);
          setSelectedOrderForDetails(prevSelected => {
            if (!prevSelected) return null;
            const found = latestOrders.find(o => o.id === prevSelected.id || o.order_id === prevSelected.order_id);
            return found ? {...prevSelected,...found }: prevSelected;
          });
        }
      } catch {
        // bỏ qua lỗi polling nền
      } finally {
        pollingInFlightRef.current = false;
      }
    }, 15000);

    const handleStorageChange = () => {
      fetchOrders(true, true);
    };

    window.addEventListener('nexlog_orders_updated', handleStorageChange);
    return () => {
      isSubscribed = false;
      controller.abort();
      clearInterval(pollInterval);
      window.removeEventListener('nexlog_orders_updated', handleStorageChange);
    };
  }, [allowed, fetchOrders]);

  const handleCreateOrder = async (values) => {
    try {
      setLoading(true);
      const newOrder = await orderApi.createDirectOrder(values);
      message.success(`Đã tạo thành công đơn hàng vào Backend: ${newOrder.order_code}!`);
      setIsCreateModalOpen(false);
      await fetchOrders();
    } catch (err) {
      console.error(err);
      message.error(err.message || 'Không thể tạo đơn hàng trên máy chủ');
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateOrder = (updatedOrder) => {
    if (!updatedOrder) {
      fetchOrders(true, true);
      return;
    }
    setOrders(prev => prev.map(o => (o.id === updatedOrder.id || o.order_id === updatedOrder.order_id) ? {...o,...updatedOrder }: o));
    setSelectedOrderForDetails(updatedOrder);
    fetchOrders(true);
  };

  const handleConfirmCancel = async (cancelData) => {
    try {
      const orderTargetId = cancelData.id || cancelData.order_id;
      await orderApi.cancelOrder(orderTargetId, cancelData);
      
      setOrders(prev => prev.map(o => (o.id === cancelData.id || o.order_id === cancelData.order_id)
        ? {...o, status: 'CANCELLED', cancel_reason: cancelData.cancellation_reason, cancellation_fee: cancelData.cancellation_fee }
        : o
      ));
      setSelectedOrderForCancel(null);

      if (!cancelData.cancellation_fee || cancelData.cancellation_fee === 0) {
        message.success(`Đã hủy đơn hàng ${cancelData.order_id || cancelData.id} (Miễn phí hủy: 0 VNĐ)!`);
      } else {
        message.warning(`Đã hủy đơn hàng ${cancelData.order_id || cancelData.id}! Phí phạt / tiền công: ${Number(cancelData.cancellation_fee).toLocaleString()} VNĐ`);
      }
      fetchOrders();
    } catch (err) {
      console.error('cancelOrder error:', err);
      message.error(err.message || 'Không thể hủy đơn hàng trên hệ thống');
    }
  };

  // Filter logic (Lọc theo dispatcher phụ trách nếu đang đăng nhập là Điều phối viên)
  const filteredData = useMemo(() => {
    const searchLower = filterText.trim().toLowerCase();
    const currentUserId = user?.id ? Number(user.id): null;
    const isDispatcher = user && (Number(user.role_id) === 3 || user.role === 'DISPATCHER' || user.role_name === 'DISPATCHER');
    const startMs = Array.isArray(dateRange) && dateRange[0] ? dateRange[0].startOf('day').valueOf() : null;
    const endMs = Array.isArray(dateRange) && dateRange[1] ? dateRange[1].endOf('day').valueOf() : null;

    return orders.filter(item => {
      // Nếu là Dispatcher, chỉ xem đơn được phân công cho mình
      if (isDispatcher && currentUserId) {
        const orderDispId = item.responsible_dispatcher_id ? Number(item.responsible_dispatcher_id): null;
        if (orderDispId && orderDispId !== currentUserId) {
          return false;
        }
      }

      const matchSearch = !searchLower || 
        (item.order_id && item.order_id.toLowerCase().includes(searchLower)) ||
        (item.customer && item.customer.toLowerCase().includes(searchLower));
      
      let matchStatus = true;
      if (filterStatus !== 'all') {
        if (filterStatus === 'CLOSED') {
          matchStatus = item.status === 'CLOSED' || Boolean(item.is_closed);
        } else if (filterStatus === 'DELIVERED_EXCEPTION') {
          matchStatus =
            item.status === 'DELIVERED_EXCEPTION' ||
            item.raw_status === 'DELIVERED_EXCEPTION' ||
            Boolean(item.refusal_reason);
        } else {
          matchStatus = item.status === filterStatus;
        }
      }

      let matchDate = true;
      if (startMs !== null && endMs !== null) {
        const rawDate = item.created_at || item.date || item.created_time;
        if (!rawDate) {
          matchDate = false;
        } else {
          const parsedMs = new Date(rawDate).getTime();
          matchDate = !Number.isNaN(parsedMs) && parsedMs >= startMs && parsedMs <= endMs;
        }
      }

      return matchSearch && matchStatus && matchDate;
    });
  }, [orders, filterText, filterStatus, dateRange, user]);

  const readyPlanningCount = useMemo(
    () => filteredData.filter(o => o.status === 'READY_FOR_PLANNING').length,
    [filteredData]
  );

  const handleExportCsv = useCallback(() => {
    if (!filteredData || filteredData.length === 0) {
      message.warning('Không có đơn hàng nào để xuất dữ liệu.');
      return;
    }
    const escapeCell = (val) => {
      const str = val === null || val === undefined ? '' : String(val);
      return `"${str.replace(/"/g, '""')}"`;
    };
    const headers = [
      'Mã đơn hàng',
      'Khách hàng',
      'Chiều vận chuyển',
      'Nguồn đơn',
      'Điểm lấy hàng',
      'Điểm giao hàng',
      'Số kiện',
      'Trọng lượng thực (kg)',
      'Trọng lượng tính cước (kg)',
      'Giá cước (VNĐ)',
      'Phụ phí (VNĐ)',
      'Trạng thái',
      'Ngày tạo'
    ];
    const rows = filteredData.map((o) => {
      const createdRaw = o.created_at || o.date || o.created_time || '';
      const createdText = createdRaw && !Number.isNaN(new Date(createdRaw).getTime())
        ? new Date(createdRaw).toLocaleString('vi-VN')
        : createdRaw;
      return [
        o.order_id || o.order_code || o.id || '',
        o.customer || o.customer_name || '',
        o.shipping_direction === 'EXPORT' ? 'Xuất khẩu' : 'Nhập khẩu',
        o.source === 'HOMEPAGE' ? 'Đơn Web' : 'Hotline / Trực tiếp',
        o.pickup || o.pickup_address || '',
        o.dropoff || o.delivery_address || '',
        `${o.package_count || 0} ${o.package_unit || 'Kiện'}`,
        o.weight ?? o.weight_kg ?? 0,
        o.chargeable ?? o.chargeable_weight ?? o.weight ?? 0,
        o.agreed_price ?? 0,
        o.extra_fees_surcharge ?? 0,
        statusLabels[o.status] || o.status || '',
        createdText
      ].map(escapeCell).join(',');
    });
    const csvContent = '\uFEFF' + [headers.map(escapeCell).join(','), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const now = new Date();
    const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    link.href = url;
    link.download = `danh-sach-don-hang-${ymd}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    message.success(`Đã xuất ${filteredData.length} đơn hàng ra tệp CSV.`);
  }, [filteredData]);

  const columns = useMemo(() => [
    { 
      title: 'Đơn hàng & Khách hàng', 
      key: 'order_customer', 
      width: '26%',
      render: (_, record) => (
        <div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <span 
              className="font-bold text-[#7367f0] cursor-pointer hover:underline text-xs" 
              onClick={() => setSelectedOrderForDetails(record)}
            >
              {record.order_id}
            </span>
            {record.shipping_direction === 'EXPORT' ? (
              <Tag color="purple" className="text-[10px] px-1.5 py-0 rounded font-semibold border-purple-300 bg-purple-50 text-purple-700 inline-flex items-center gap-1">
                🛫 Xuất khẩu
              </Tag>
            ): (
              <Tag color="cyan" className="text-[10px] px-1.5 py-0 rounded font-semibold border-cyan-300 bg-cyan-50 text-cyan-700 inline-flex items-center gap-1">
                🛬 Nhập khẩu
              </Tag>
            )}
            {record.source === 'HOMEPAGE' ? (
              <Tag color="orange" className="text-[10px] px-1.5 py-0 rounded font-semibold border-amber-300 bg-amber-50 text-amber-700 inline-flex items-center gap-1">
                <Globe size={10} /> Đơn Web
              </Tag>
            ): (
              <Tag color="processing" className="text-[10px] px-1.5 py-0 rounded font-semibold border-blue-200 bg-blue-50 text-blue-700 inline-flex items-center gap-1">
                <PhoneCall size={10} /> Hotline / Trực tiếp
              </Tag>
            )}
          </div>
          <div className="font-semibold text-gray-800 text-xs mt-1 leading-snug">
            {record.customer}
          </div>
        </div>
      )
    },
    { 
      title: 'Tuyến đường', 
      key: 'route', 
      width: '26%',
      render: (_, record) => (
        <div className="text-xs space-y-1">
          <div className="text-gray-700 leading-snug">
            <span className="text-blue-600 font-bold mr-1">Lấy:</span>
            <span>{record.pickup}</span>
          </div>
          <div className="text-gray-700 leading-snug">
            <span className="text-emerald-600 font-bold mr-1">Giao:</span>
            <span>{record.dropoff}</span>
          </div>
          {record.customs_location && record.customs_location !== 'NOI_BAI' && (
            <div className="text-[10px] text-indigo-700 bg-indigo-50 px-1 py-0.5 rounded inline-block">
              ICD thông quan: {record.customs_location === 'MY_DINH' ? 'Mỹ Đình': record.customs_location === 'BAC_NINH' ? 'Bắc Ninh': 'Gia Lâm'}
            </div>
          )}
        </div>
      )
    },
    { 
      title: 'Hàng hóa & Tải trọng', 
      key: 'specs', 
      width: '16%',
      render: (_, record) => (
        <div className="text-xs">
          <div className="font-semibold text-gray-800">{record.package_count} {record.package_unit}</div>
          <div className="text-gray-400 text-[11px] mt-0.5">
            Thực: {record.weight}kg | <span className="font-bold text-amber-600">Cước: {record.chargeable}kg</span>
          </div>
        </div>
      )
    },
    { 
      title: 'Giá cước', 
      dataIndex: 'agreed_price', 
      key: 'agreed_price', 
      width: '12%',
      render: (val, record) => (
        val && val > 0 ? (
          <div>
            <div className="font-bold text-gray-800 text-xs whitespace-nowrap">
              {val.toLocaleString()} đ
            </div>
            {record.extra_fees_surcharge > 0 && (
              <div className="text-[11px] text-amber-700 font-semibold whitespace-nowrap mt-0.5">
                + Phụ phí: {record.extra_fees_surcharge.toLocaleString()} đ
              </div>
            )}
          </div>
        ): (
          <div>
            <span className="font-bold text-amber-600 text-xs whitespace-nowrap bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
              Chờ chốt giá
            </span>
            {record.extra_fees_surcharge > 0 && (
              <div className="text-[11px] text-amber-700 font-semibold whitespace-nowrap mt-0.5">
                + Phụ phí: {record.extra_fees_surcharge.toLocaleString()} đ
              </div>
            )}
          </div>
        )
      )
    },
    { 
      title: 'Trạng thái', 
      dataIndex: 'status', 
      key: 'status', 
      width: '10%',
      render: (status, record) => {
        const isRefused =
          status === 'DELIVERED_EXCEPTION' ||
          (status === 'CLOSED' && Boolean(record.refusal_reason));

        if (status === 'CUSTOMS_HOLD') {
          return (
            <Tag color="gold" className="font-bold text-[11px] rounded-md px-2 py-0.5 whitespace-nowrap">
              Chờ thông quan
            </Tag>
          );
        }

        if (status === 'DELIVERY_WAITING') {
          return (
            <Tag color="orange" className="font-bold text-[11px] rounded-md px-2 py-0.5 whitespace-nowrap">
              Chờ giao tại kho khách
            </Tag>
          );
        }

        if (isRefused) {
          if (record.is_closed || status === 'CLOSED') {
            return (
              <Tooltip title={`Khách từ chối nhận • Đã lưu giữ tại: ${record.warehouse_name || 'Kho ALS'}`}>
                <Tag color="volcano" className="font-semibold text-[11px] rounded-md px-2 py-0.5 whitespace-nowrap">
                  Từ chối • Đã lưu kho ALS (Đóng)
                </Tag>
              </Tooltip>
            );
          }
          if (record.redirected_to_warehouse) {
            return (
              <Tooltip title={`Đang điều tài xế hoàn hàng về: ${record.warehouse_name || 'Kho ALS'}`}>
                <Tag color="orange" className="font-bold text-[11px] rounded-md px-2 py-0.5 whitespace-nowrap">
                  Đang hoàn về Kho ALS
                </Tag>
              </Tooltip>
            );
          }
          return (
            <Tag color="error" className="font-bold text-[11px] rounded-md px-2 py-0.5 whitespace-nowrap animate-pulse">
              Từ chối nhận (Chờ điều kho)
            </Tag>
          );
        }

        if (status === 'CLOSED' || status === 'CANCELLED' || status === 'DELIVERED') {
          if (record.cancel_reason || record.cancellation_reason || status === 'CANCELLED') {
            return (
              <Tag color="red" className="font-semibold text-[11px] rounded-md px-2 py-0.5 whitespace-nowrap">
                Đã hủy (Đã đóng)
              </Tag>
            );
          }
          return (
            <Tag color="green" className="font-semibold text-[11px] rounded-md px-2 py-0.5 whitespace-nowrap">
              Đã giao (Đã đóng)
            </Tag>
          );
        }
        if (record.web_workflow?.stage === 'PRICE_AGREED_BY_DISPATCHER' && status === 'DRAFT') {
          return (
            <Tag color="cyan" className="font-bold text-[11px] rounded-md px-2 py-0.5 whitespace-nowrap border-cyan-400 text-cyan-800 bg-cyan-50">
              Đã báo giá (Chờ khách chốt)
            </Tag>
          );
        }
        if (status === 'CONFIRMED') {
          const hasRej = record.web_workflow?.stage === 'DOCS_REJECTED' || (record.documents || []).some(d => d.status === 'REJECTED');
          if (hasRej) {
            return (
              <Tag color="error" className="font-bold text-[11px] rounded-md px-2 py-0.5 whitespace-nowrap">
                Chờ nộp lại chứng từ
              </Tag>
            );
          }
          if (record.web_workflow?.stage === 'CONTRACT_SENT') {
            return (
              <Tag color="cyan" className="font-bold text-[11px] rounded-md px-2 py-0.5 whitespace-nowrap border-cyan-400 text-cyan-800 bg-cyan-50">
                Đã gửi HĐ - Chờ khách ký
              </Tag>
            );
          }
          if (record.web_workflow?.stage === 'DOCS_APPROVED') {
            return (
              <Tag color="cyan" className="font-bold text-[11px] rounded-md px-2 py-0.5 whitespace-nowrap">
                Đã duyệt CT - Chờ gửi HĐ
              </Tag>
            );
          }
          return (
            <Tag color="blue" className="font-semibold text-[11px] rounded-md px-2 py-0.5 whitespace-nowrap">
              Đã xác nhận
            </Tag>
          );
        }
        return (
          <Tag color={statusColors[status] || 'default'} className="font-semibold text-[11px] rounded-md px-2 py-0.5 whitespace-nowrap">
            {statusLabels[status] || status}
          </Tag>
        );
      }
    },
    { 
      title: 'Thao tác', 
      key: 'action', 
      width: '14%',
      render: (_, record) => {
        if (readOnly) {
          return (
            <Tooltip title="Xem chi tiết hồ sơ đơn hàng (Chỉ xem)">
              <Button 
                size="small" 
                icon={<Eye size={14} />} 
                className="text-gray-600 hover:text-[#7367f0]"
                onClick={() => setSelectedOrderForDetails(record)}
              >
                Hồ sơ
              </Button>
            </Tooltip>
          );
        }
        return (
          <Space size="small" wrap>
            {record.status === 'DRAFT' ? (
            <>
              {record.web_workflow?.stage === 'PRICE_AGREED_BY_DISPATCHER' ? (
                <Tooltip title="Đã gửi báo giá qua email cho khách. Nhấn để xem chi tiết / điều chỉnh lại">
                  <Button 
                    size="small" 
                    type="primary"
                    className="text-xs bg-cyan-600 hover:bg-cyan-700 border-cyan-600 font-semibold"
                    onClick={() => setSelectedOrderForDetails(record)}
                  >
                    Xem báo giá
                  </Button>
                </Tooltip>
              ): (
                <Tooltip title="Xử lý đơn nháp">
                  <Button 
                    size="small" 
                    type="primary"
                    ghost
                    className="text-xs border-indigo-400 text-indigo-700 font-semibold"
                    onClick={() => setSelectedOrderForDetails(record)}
                  >
                    Xử lý
                  </Button>
                </Tooltip>
              )}
              <Tooltip title="Hủy đơn (Miễn phí)">
                <Button 
                  size="small" 
                  danger
                  icon={<XCircle size={13} />}
                  onClick={() => setSelectedOrderForCancel(record)}
                />
              </Tooltip>
            </>
          ): record.status === 'CONFIRMED' ? (
            <>
              <Tooltip title={record.web_workflow?.stage === 'DOCS_APPROVED' ? 'Đính kèm bản scan PDF hợp đồng 2 bên đã ký' : 'Kiểm duyệt & Xác nhận danh mục chứng từ'}>
                <Button 
                  size="small" 
                  type="primary"
                  className={`text-xs font-semibold ${record.web_workflow?.stage === 'DOCS_APPROVED' ? 'bg-cyan-600 hover:bg-cyan-700 border-cyan-600': 'bg-indigo-600 hover:bg-indigo-700'}`}
                  onClick={() => setSelectedOrderForDetails({...record, targetTab: record.web_workflow?.stage === 'DOCS_APPROVED' ? '3': '2' })}
                >
                  {record.web_workflow?.stage === 'DOCS_APPROVED' ? 'Đính kèm HĐ PDF' : 'Xác nhận chứng từ'}
                </Button>
              </Tooltip>
              <Tooltip title="Hủy đơn (Miễn phí)">
                <Button 
                  size="small" 
                  danger
                  icon={<XCircle size={13} />}
                  onClick={() => setSelectedOrderForCancel(record)}
                />
              </Tooltip>
            </>
          ): record.status === 'READY_FOR_PLANNING' ? (
            <>
              <Tooltip title="Hồ sơ">
                <Button 
                  size="small" 
                  icon={<Eye size={14} />} 
                  className="text-gray-600 hover:text-[#7367f0]"
                  onClick={() => setSelectedOrderForDetails(record)}
                >
                  Hồ sơ
                </Button>
              </Tooltip>
              <Tooltip title="Xếp chuyến">
                <Button 
                  size="small" 
                  type="primary" 
                  icon={<ArrowUpRight size={14} />} 
                  className="bg-[#7367f0] hover:bg-[#5e50ee] font-semibold text-xs"
                  onClick={() => router.push('/dispatcher/trips')}
                >
                  Xếp chuyến
                </Button>
              </Tooltip>
            </>
          ): record.status === 'CUSTOMS_HOLD' ? (
            <>
              <Tooltip title="Mở tab Chờ thông quan để xem gợi ý phí chờ sau 17h, nhập phụ cấp tài xế hoặc mở khóa tài xế">
                <Button
                  size="small"
                  type="primary"
                  className="bg-amber-600 hover:bg-amber-700 border-none text-xs font-bold"
                  onClick={() => setSelectedOrderForDetails({ ...record, targetTab: '6' })}
                >
                  Xử lý thông quan
                </Button>
              </Tooltip>
            </>
          ): record.status === 'DELIVERY_WAITING' ? (
            <>
              <Tooltip title="Mở tab Chờ giao tại kho khách để nhập phí chờ sau 17h, phụ cấp tài xế hoặc báo tài xế dỡ hàng">
                <Button
                  size="small"
                  type="primary"
                  className="bg-orange-600 hover:bg-orange-700 border-none text-xs font-bold"
                  onClick={() => setSelectedOrderForDetails({ ...record, targetTab: '6' })}
                >
                  Xử lý chờ giao
                </Button>
              </Tooltip>
            </>
          ): record.status === 'DELIVERED_EXCEPTION' && !record.is_closed ? (
            record.redirected_to_warehouse ? (
              <Tooltip title="Đã chỉ định Kho ALS — đang chờ tài xế chạy về kho hạ hàng và chụp ảnh minh chứng">
                <Button
                  size="small"
                  icon={<Eye size={14} />}
                  className="border-amber-400 text-amber-700 hover:text-amber-800 text-xs font-semibold"
                  onClick={() => setSelectedOrderForDetails({ ...record, targetTab: '1' })}
                >
                  Chờ tài xế hạ kho
                </Button>
              </Tooltip>
            ) : (
              <Tooltip title="Điều tài xế chở hàng bị từ chối về Kho ALS">
                <Button
                  size="small"
                  type="primary"
                  danger
                  className="text-xs font-bold"
                  onClick={() => setSelectedOrderForDetails({ ...record, targetTab: '1' })}
                >
                  Điều về kho ALS
                </Button>
              </Tooltip>
            )
          ): (record.status === 'CANCELLED' || record.status === 'DELIVERED' || record.status === 'DELIVERED_EXCEPTION' || record.status === 'CLOSED') ? (
            <>
              <Tooltip title="Xem chi tiết hồ sơ">
                <Button 
                  size="small" 
                  icon={<Eye size={14} />} 
                  className="text-gray-600 hover:text-[#7367f0]"
                  onClick={() => setSelectedOrderForDetails(record)}
                >
                  Hồ sơ
                </Button>
              </Tooltip>
            </>
          ): record.status === 'ASSIGNED' ? (
            <>
              <Tooltip title="Hồ sơ">
                <Button 
                  size="small" 
                  icon={<Eye size={14} />} 
                  className="text-gray-600 hover:text-[#7367f0]"
                  onClick={() => setSelectedOrderForDetails(record)}
                >
                  Hồ sơ
                </Button>
              </Tooltip>
              <Tooltip title="Hủy đơn (Tính phí điều xe)">
                <Button 
                  size="small" 
                  danger
                  icon={<XCircle size={13} />}
                  onClick={() => setSelectedOrderForCancel(record)}
                />
              </Tooltip>
            </>
          ): (
            <Tooltip title="Hồ sơ">
              <Button 
                size="small" 
                icon={<Eye size={14} />} 
                className="text-gray-600 hover:text-[#7367f0]"
                onClick={() => setSelectedOrderForDetails(record)}
              >
                Hồ sơ
              </Button>
            </Tooltip>
          )}
        </Space>
      )
    }
  }
  ], [router, readOnly]);

  if (!allowed) {
    return (
      <div className="p-4 sm:p-6 lg:p-8">
        <AccessDenied moduleName="Quản lý Đơn hàng" />
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 custom-scrollbar">
      <div className="max-w-[1600px] mx-auto">
        {readOnly && <ReadOnlyBanner moduleName="Quản lý Đơn hàng (Chế độ Xem chéo)" />}
        
        {/* Header Action */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-6 gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold text-gray-800">Quản lý Đơn hàng</h1>
              <Badge count={readyPlanningCount} overflowCount={99} title="Đơn sẵn sàng xếp chuyến">
                <Tag color="cyan" className="font-semibold ml-1">Sẵn sàng: {readyPlanningCount}</Tag>
              </Badge>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {!readOnly && (
              <>
                <Badge count={proposedFees.length} offset={[-4, 4]}>
                  <Button
                    icon={<DollarSign size={15} className="text-amber-600" />}
                    className="h-10 px-3.5 border-amber-300 bg-amber-50/80 text-amber-800 hover:bg-amber-100 font-semibold"
                    onClick={() => {
                      fetchProposedFees();
                      setIsFeeModalOpen(true);
                    }}
                  >
                    Duyệt phụ phí tài xế
                  </Button>
                </Badge>

                <Button 
                  icon={<Sparkles size={15} className="text-purple-600 animate-pulse" />} 
                  className="h-10 px-3.5 border-purple-200 bg-purple-50/70 text-purple-700 hover:bg-purple-100 font-semibold"
                  onClick={() => setAssistantDrawerOpen(true)}
                >
                  Trợ lý AI Logistics
                </Button>
              </>
            )}

            <Button 
              icon={<RefreshCw size={15} className={loading ? "animate-spin text-indigo-600": "text-gray-600"} />} 
              className="h-10 px-3 border-gray-200 text-gray-700 hover:bg-gray-50 font-medium"
              onClick={() => fetchOrders()}
              loading={loading}
            >
              Làm mới
            </Button>

            {!readOnly && (
              <Button 
                type="primary" 
                icon={<Plus size={16} />} 
                className="bg-[#7367f0] hover:bg-[#5e50ee] h-10 px-4 font-semibold" 
                onClick={() => setIsCreateModalOpen(true)}
              >
                Tạo đơn vận chuyển
              </Button>
            )}
          </div>
        </div>

        {/* Filters */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-5 mb-6">
          <Row gutter={[16, 16]} className="items-end">
            <Col xs={24} md={8}>
              <p className="text-xs font-semibold text-gray-500 mb-1.5 uppercase">Tìm kiếm Đơn hàng</p>
              <Input 
                placeholder="Mã đơn, Khách hàng..." 
                prefix={<Search size={16} className="text-gray-400" />} 
                value={filterText}
                onChange={e => setFilterText(e.target.value)}
                allowClear
              />
            </Col>
            <Col xs={24} md={6}>
              <p className="text-xs font-semibold text-gray-500 mb-1.5 uppercase">Trạng thái Vận hành</p>
              <Select 
                value={filterStatus} 
                onChange={setFilterStatus} 
                className="w-full" 
                options={[
                  { value: 'all', label: 'Tất cả trạng thái' },
                  { value: 'DRAFT', label: 'Đơn nháp' },
                  { value: 'CONFIRMED', label: 'Đã xác nhận' },
                  { value: 'READY_FOR_PLANNING', label: 'Sẵn sàng xếp xe' },
                  { value: 'ASSIGNED', label: 'Đợi tài xế xác nhận' },
                  { value: 'ACCEPTED', label: 'Tài xế đã nhận' },
                  { value: 'PICKED_UP', label: 'Đã lấy hàng' },
                  { value: 'IN_TRANSIT', label: 'Đang vận chuyển' },
                  { value: 'HANDED_OVER_VENDOR', label: 'Giao nhà xe ngoài' },
                  { value: 'CUSTOMS_HOLD', label: 'Chờ thông quan tại điểm lấy' },
                  { value: 'DELIVERY_WAITING', label: 'Chờ giao tại kho khách' },
                  { value: 'DELIVERED', label: 'Đã giao hàng' },
                  { value: 'DELIVERED_EXCEPTION', label: 'Từ chối nhận hàng' },
                  { value: 'CANCELLED', label: 'Đã hủy' },
                  { value: 'CLOSED', label: 'Đã đóng' }
                ]} 
              />
            </Col>
            <Col xs={24} md={6}>
              <p className="text-xs font-semibold text-gray-500 mb-1.5 uppercase">Khoảng thời gian tạo</p>
              <RangePicker
                className="w-full"
                value={dateRange}
                onChange={setDateRange}
                format="DD/MM/YYYY"
                allowClear
              />
            </Col>
            <Col xs={24} md={4} className="flex gap-2">
              <Button icon={<Download size={16} />} className="w-full" onClick={handleExportCsv}>
                Xuất Excel
              </Button>
            </Col>
          </Row>
        </div>

        {/* Table */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
          <Table 
            rowKey={record => record.id || record.order_id}
            columns={columns} 
            dataSource={filteredData} 
            loading={loading}
            pagination={{ pageSize: 8 }} 
            className="custom-table"
          />
        </div>

      </div>

      {/* Modal Tạo Đơn Hàng Mới */}
      {!readOnly && isCreateModalOpen && (
        <OrderFormModal 
          open={isCreateModalOpen} 
          onCancel={() => setIsCreateModalOpen(false)} 
          onSubmit={handleCreateOrder} 
        />
      )}

      {/* Modal Chi Tiết Hồ Sơ Đơn Hàng & Duyệt Chứng Từ */}
      {Boolean(selectedOrderForDetails) && (
        <OrderDetailsModal
          key={selectedOrderForDetails.id || selectedOrderForDetails.order_id}
          open={Boolean(selectedOrderForDetails)}
          order={selectedOrderForDetails}
          onCancel={() => setSelectedOrderForDetails(null)}
          onUpdateOrder={handleUpdateOrder}
          readOnly={readOnly}
        />
      )}

      {/* Modal Hủy Đơn Hàng theo chuẩn */}
      {!readOnly && Boolean(selectedOrderForCancel) && (
        <CancelOrderModal
          open={Boolean(selectedOrderForCancel)}
          order={selectedOrderForCancel}
          onCancel={() => setSelectedOrderForCancel(null)}
          onConfirmCancel={handleConfirmCancel}
        />
      )}

      {/* Trợ lý AI Logistics mở trực tiếp ngoài màn hình Quản lý đơn hàng */}
      {!readOnly && assistantDrawerOpen && (
        <DocumentAssistantDrawer
          open={assistantDrawerOpen}
          onClose={() => setAssistantDrawerOpen(false)}
          currentCargo="Lô hàng thiết bị điện tử, linh kiện máy tính nhập khẩu từ Hàn Quốc về Sân bay Nội Bài giao KCN Tiên Sơn Bắc Ninh"
          onApplyRecommendations={() => {
            setAssistantDrawerOpen(false);
            setIsCreateModalOpen(true);
          }}
        />
      )}

      {/* Modal Duyệt Phụ Phí Tài Xế Đề Xuất */}
      {!readOnly && (
      <Modal
        title={
          <div className="flex items-center gap-2 text-amber-800">
            <DollarSign size={18} />
            <span>Phụ phí tài xế đề xuất chờ xác nhận ({proposedFees.length})</span>
          </div>
        }
        open={isFeeModalOpen}
        onCancel={() => setIsFeeModalOpen(false)}
        footer={[
          <Button key="close" onClick={() => setIsFeeModalOpen(false)}>Đóng</Button>
        ]}
        width={720}
      >
        {proposedFees.length === 0 ? (
          <Empty description="Không có khoản phụ phí nào từ tài xế đang chờ xác nhận" className="my-6" />
        ) : (
          <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-1">
            {proposedFees.map((fee) => (
              <div key={fee.id} className="p-3.5 rounded-xl border border-amber-200 bg-amber-50/40 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                <div className="flex items-start gap-3">
                  {fee.photo_url && (
                    <Image
                      src={fee.photo_url}
                      alt="Ảnh chứng từ phụ phí"
                      width={56}
                      height={56}
                      className="rounded-lg object-cover border border-gray-200 shrink-0"
                    />
                  )}
                  <div className="text-xs">
                    <div className="font-bold text-gray-800 flex items-center gap-2 flex-wrap">
                      <span>{fee.fee_type}</span>
                      {fee.order_code && <Tag color="blue" className="m-0 text-[10px]">{fee.order_code}</Tag>}
                      {fee.trip_code && <Tag color="purple" className="m-0 text-[10px]">{fee.trip_code}</Tag>}
                    </div>
                    <div className="text-gray-600 mt-1">
                      <span className="font-semibold">Tài xế:</span> {fee.driver_name || 'Tài xế'} • <span className="font-semibold">Lý do:</span> {fee.reason || 'Không có ghi chú'}
                    </div>
                    <div className="text-[11px] text-gray-400 mt-0.5">
                      Đề xuất lúc: {fee.created_at ? new Date(fee.created_at).toLocaleString('vi-VN') : 'Vừa xong'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                  <span className="font-bold font-mono text-sm text-amber-700 mr-1">
                    {(Number(fee.amount) || 0).toLocaleString()} đ
                  </span>
                  <Button
                    size="small"
                    type="primary"
                    className="bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold"
                    icon={<CheckCircle size={13} />}
                    loading={reviewingFeeId === fee.id}
                    onClick={() => handleReviewProposedFee(fee.id, 'CONFIRM')}
                  >
                    Xác nhận
                  </Button>
                  <Button
                    size="small"
                    danger
                    className="text-xs font-semibold"
                    icon={<XCircle size={13} />}
                    loading={reviewingFeeId === fee.id}
                    onClick={() => handleReviewProposedFee(fee.id, 'REJECT')}
                  >
                    Từ chối
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Modal>
      )}
    </div>
  );
};

export default OrderManagement;
