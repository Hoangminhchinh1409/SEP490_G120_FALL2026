'use client';
import React, { useState, useEffect, useCallback } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  Truck,
  Phone,
  MessageCircle,
  Copy,
  CheckCircle2,
  Clock,
  MapPin,
  FileText,
  Package,
  ShieldCheck,
  RefreshCw,
  AlertTriangle,
  ChevronRight,
  ExternalLink,
  Navigation
} from 'lucide-react';
import { fetchWithoutAuth } from '../../api/apiClient';
import { API_URL } from '../../api/apiConfig';
import Footer from '@/src/components/common/layout/Footer';

// Dynamic import Route Map để không bị lỗi SSR trên Next.js
const InnerRouteMap = dynamic(
  () => import('../../components/common/maps/InnerRouteMap'),
  {
    ssr: false,
    loading: () => (
      <div className="w-full h-64 bg-gray-100 rounded-xl flex items-center justify-center text-gray-400">
        <div className="flex flex-col items-center gap-2">
          <Navigation className="w-6 h-6 animate-spin text-blue-500" />
          <span className="text-sm">Đang tải bản đồ tuyến đường...</span>
        </div>
      </div>
    )
  }
);

export default function PublicTripDetailPage() {
  const params = useParams();
  const tripCode = params?.code || '';

  const [trip, setTrip] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState('overview');

  const fetchTripDetails = useCallback(async () => {
    if (!tripCode) return;
    try {
      // Link công khai gửi Group Zalo Ops có chữ ký ?sig=...; BE từ chối nếu thiếu/sai chữ ký
      const sig = new URLSearchParams(window.location.search).get('sig') || '';
      const res = await fetchWithoutAuth(
        `/trips/public/${encodeURIComponent(tripCode)}?sig=${encodeURIComponent(sig)}`
      );
      if (res && res.trip) {
        setTrip(res.trip);
        setError(null);
      } else {
        setError('Không tìm thấy thông tin chuyến xe này trong hệ thống.');
      }
    } catch (err) {
      console.error('Fetch public trip error:', err);
      setError(err.message || 'Lỗi kết nối khi tải thông tin chuyến xe.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [tripCode]);

  const handleManualRefresh = () => {
    setRefreshing(true);
    fetchTripDetails();
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchTripDetails();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchTripDetails]);

  const copyTripCode = () => {
    if (typeof window !== 'undefined' && trip?.trip_code) {
      navigator.clipboard.writeText(trip.trip_code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const copyPageLink = () => {
    if (typeof window !== 'undefined') {
      navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white p-8 rounded-2xl shadow-sm border border-slate-200 text-center max-w-sm w-full">
          <div className="w-12 h-12 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <h2 className="text-lg font-semibold text-slate-800">Đang tải thông tin chuyến xe</h2>
          <p className="text-sm text-slate-500 mt-1">Mã chuyến: {tripCode}</p>
        </div>
      </div>
    );
  }

  if (error || !trip) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white p-8 rounded-2xl shadow-sm border border-slate-200 text-center max-w-md w-full">
          <div className="w-14 h-14 bg-amber-50 text-amber-500 rounded-full flex items-center justify-center mx-auto mb-4">
            <AlertTriangle className="w-8 h-8" />
          </div>
          <h2 className="text-xl font-bold text-slate-800">Không tìm thấy chuyến xe</h2>
          <p className="text-sm text-slate-600 mt-2">{error || 'Chuyến xe không tồn tại hoặc đã bị xóa.'}</p>
          <div className="mt-6 flex flex-col gap-2">
            <button
              onClick={handleManualRefresh}
              className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-xl transition text-sm flex items-center justify-center gap-2"
            >
              <RefreshCw className="w-4 h-4" /> Thử tải lại
            </button>
            <Link
              href="/"
              className="w-full py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium rounded-xl transition text-sm block"
            >
              Về trang chủ NEXLOG
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Bóc tách thông tin hiển thị
  const cleanPhone = String(trip.driver_phone || '').replace(/\D/g, '');
  const primaryOrder = trip.orders_data?.[0] || {};
  const orderCode = primaryOrder.order_id || primaryOrder.order_code || trip.orders?.[0] || '—';
  const customerName = trip.customer || primaryOrder.customer || 'Chưa cập nhật';

  const pickupAddress = trip.pickup || 'Chưa cập nhật';
  const dropoffAddress = trip.dropoff || 'Chưa cập nhật';
  const truckStatusLabel = trip.truck_status || trip.gps_status || 'Chưa cập nhật';
  const documentStatusLabel = trip.document_status || primaryOrder.document_status || 'Chưa cập nhật';

  // Trạng thái badge nổi bật, sắc nét 100%, dùng mã màu hex cố định chống mờ/lỗi CSS
  const getStatusBadge = () => {
    const s = String(trip.status || '').toUpperCase();
    if (s.includes('DELIVERED') || s.includes('COMPLETED') || s.includes('DONE')) {
      return {
        label: 'ĐÃ HOÀN TẤT',
        bgColor: '#059669',
        borderColor: '#047857',
        hasPulse: false
      };
    }
    if (s.includes('TRANSIT') || s.includes('PROGRESS')) {
      return {
        label: 'ĐANG VẬN CHUYỂN',
        bgColor: '#1d4ed8',
        borderColor: '#1e40af',
        hasPulse: true
      };
    }
    if (s.includes('PICKED') || s.includes('LOADING')) {
      return {
        label: 'ĐANG XẾP HÀNG TẠI KHO',
        bgColor: '#d97706',
        borderColor: '#b45309',
        hasPulse: true
      };
    }
    return {
      label: 'ĐÃ ĐIỀU XE (SẴN SÀNG)',
      bgColor: '#4338ca',
      borderColor: '#3730a3',
      hasPulse: false
    };
  };
  const statusBadge = getStatusBadge();

  const ordersList = Array.isArray(trip.orders_data) ? trip.orders_data : [];
  const totalDocumentsCount = ordersList.reduce(
    (sum, o) => sum + (Array.isArray(o.documents) ? o.documents.length : 0),
    0
  );
  const uploadedDocumentsCount = ordersList.reduce(
    (sum, o) =>
      sum +
      (Array.isArray(o.documents) ? o.documents.filter((d) => Boolean(d.file_link)).length : 0),
    0
  );

  const formatFileSize = (bytes) => {
    if (bytes === null || bytes === undefined || bytes === '') return null;
    if (typeof bytes === 'string' && Number.isNaN(Number(bytes))) {
      return bytes;
    }
    const size = Number(bytes);
    if (Number.isNaN(size)) return null;
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
    return `${(size / (1024 * 1024)).toFixed(2)} MB`;
  };

  const formatDateTime = (value) => {
    if (!value) return null;
    const str = String(value).trim();
    if (!str) return null;
    const d = new Date(str);
    if (Number.isNaN(d.getTime())) return str;
    return d.toLocaleString('vi-VN');
  };

  const formatTimeWithDate = (dateObj) => {
    if (!dateObj || Number.isNaN(dateObj.getTime())) return null;
    const timeStr = dateObj.toLocaleTimeString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit'
    });
    const dateStr = dateObj.toLocaleDateString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    });
    return `${timeStr} • ${dateStr}`;
  };

  const plannedStartObj = trip.planned_start_iso ? new Date(trip.planned_start_iso) : null;
  const plannedFinishObj =
    plannedStartObj && !Number.isNaN(plannedStartObj.getTime()) && trip.planned_duration != null
      ? new Date(plannedStartObj.getTime() + Number(trip.planned_duration) * 60000)
      : null;

  const plannedStartDisplay =
    formatTimeWithDate(plannedStartObj) || trip.planned_start || null;
  const plannedFinishDisplay =
    formatTimeWithDate(plannedFinishObj) || trip.planned_finish || null;

  const getDocStatusMeta = (doc) => {
    const raw = String(doc?.status || '').trim().toUpperCase();
    if (raw === 'APPROVED') {
      return {
        label: 'Đã duyệt',
        badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200'
      };
    }
    if (raw === 'UPLOADED') {
      return {
        label: 'Đã tải lên (chờ duyệt)',
        badgeClass: 'bg-blue-50 text-blue-700 border-blue-200'
      };
    }
    if (raw === 'REJECTED') {
      return {
        label: 'Bị từ chối',
        badgeClass: 'bg-red-50 text-red-700 border-red-200'
      };
    }
    return {
      label: doc?.file_link ? 'Đã tải lên' : 'Chưa tải lên',
      badgeClass: doc?.file_link
        ? 'bg-blue-50 text-blue-700 border-blue-200'
        : 'bg-amber-50 text-amber-700 border-amber-200'
    };
  };

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col font-sans">
      {/* Top Navigation Bar */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-40 px-4 py-3 shadow-xs">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2">
            <img src="/logo-icon.webp" alt="Logo" className="w-8 h-8 object-contain" />
            <span className="font-extrabold text-blue-900 tracking-tight text-lg">NEXLOG</span>
            <span className="text-xs bg-blue-100 text-blue-800 px-2 py-0.5 rounded-full font-semibold hidden sm:inline">
              Smart Logistics OS
            </span>
          </Link>
          <div className="flex items-center gap-2">
            <button
              onClick={handleManualRefresh}
              disabled={refreshing}
              title="Làm mới thông tin"
              className="p-2 text-slate-600 hover:text-blue-600 hover:bg-slate-50 rounded-lg border border-slate-200 transition"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-blue-600' : ''}`} />
            </button>
            <button
              onClick={copyPageLink}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg transition"
            >
              {copied ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Đã sao chép' : 'Chia sẻ link'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 max-w-4xl w-full mx-auto p-3 sm:p-5 lg:p-6 space-y-4">
        {/* TAB SWITCHER: Thông tin chuyến | Chứng từ đơn hàng */}
        <div className="bg-white rounded-2xl p-1.5 border border-slate-200 shadow-xs flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className={`flex-1 flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition ${
              activeTab === 'overview'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Truck className="w-4 h-4 shrink-0" />
            <span>Thông tin chuyến</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('documents')}
            className={`flex-1 flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition ${
              activeTab === 'documents'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <FileText className="w-4 h-4 shrink-0" />
            <span>Chứng từ đơn hàng</span>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold ${
                activeTab === 'documents'
                  ? 'bg-white/20 text-white'
                  : 'bg-slate-100 text-slate-700'
              }`}
            >
              {uploadedDocumentsCount}/{totalDocumentsCount}
            </span>
          </button>
        </div>

        {activeTab === 'overview' && (
          <>
        {/* HERO CARD: Mã chuyến & Lệnh Vận Chuyển Điện Tử */}
        <div className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200 shadow-xs relative overflow-hidden">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4 relative z-10">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                  Lệnh Điều Xe & Lệnh Vận Chuyển
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full">
                  <ShieldCheck className="w-3.5 h-3.5" /> Hệ thống ALS Xác Thực
                </span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
                {trip.trip_code}
                <button
                  onClick={copyTripCode}
                  title="Sao chép mã chuyến"
                  className="text-slate-400 hover:text-slate-600 transition"
                >
                  <Copy className="w-4 h-4" />
                </button>
              </h1>
              <p className="text-xs text-slate-500 mt-1">
                Số Waybill: <span className="font-semibold text-slate-700">{trip.waybill_number || 'Chưa cập nhật'}</span>
                {trip.waybill_version ? ` • Phiên bản: v${trip.waybill_version}` : ''}
              </p>
            </div>

            <div className="text-right flex flex-col items-end">
              <div
                className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-black uppercase tracking-wider border"
                style={{
                  backgroundColor: statusBadge.bgColor,
                  borderColor: statusBadge.borderColor,
                  color: '#ffffff',
                  boxShadow: '0 2px 4px rgba(0, 0, 0, 0.18)'
                }}
              >
                {statusBadge.hasPulse && (
                  <span className="relative flex h-2.5 w-2.5">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-300 opacity-75" />
                    <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-400 border border-white" />
                  </span>
                )}
                <span
                  style={{
                    color: '#ffffff',
                    fontWeight: 900,
                    textShadow: '0 1px 2px rgba(0,0,0,0.3)',
                    letterSpacing: '0.04em'
                  }}
                >
                  {statusBadge.label}
                </span>
              </div>
              <span className="text-xs text-slate-700 font-semibold mt-1.5 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-blue-600" /> Dự kiến xuất phát: <strong className="text-slate-900 font-extrabold">{plannedStartDisplay || 'Chưa cập nhật'}</strong>
              </span>
            </div>
          </div>

          {/* Quick Call Action (Mobile First) */}
          <div className="mt-4 bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-100 rounded-xl p-3.5 flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-3 w-full sm:w-auto">
              <div className="w-12 h-12 bg-white rounded-xl shadow-xs border border-blue-200 flex items-center justify-center text-blue-600 shrink-0">
                <Truck className="w-6 h-6" />
              </div>
              <div>
                <p className="text-xs font-medium text-slate-500">Tài xế phụ trách chuyến</p>
                <p className="text-base font-bold text-slate-900">{trip.driver_name || 'Chưa cập nhật'}</p>
                <p className="text-xs text-blue-700 font-semibold">{trip.driver_phone || 'Chưa cập nhật'}</p>
              </div>
            </div>

            {cleanPhone && (
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <a
                  href={`tel:${cleanPhone}`}
                  className="flex-1 sm:flex-initial py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl shadow-sm text-sm flex items-center justify-center gap-2 transition"
                >
                  <Phone className="w-4 h-4" /> Gọi tài xế
                </a>
                <a
                  href={`https://zalo.me/${cleanPhone}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex-1 sm:flex-initial py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-sm text-sm flex items-center justify-center gap-2 transition"
                >
                  <MessageCircle className="w-4 h-4" /> Nhắn Zalo
                </a>
              </div>
            )}
          </div>
        </div>

        {/* GRID: Thông tin phương tiện + Thủ tục hàng hóa */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Card Phương tiện */}
          <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 shadow-xs flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2 text-slate-700 font-bold text-sm mb-3">
                <Truck className="w-4 h-4 text-blue-600" />
                <span>Phương Tiện Vận Chuyển</span>
              </div>
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-sm py-1.5 border-b border-slate-100">
                  <span className="text-slate-500">Biển số xe</span>
                  <span className="font-mono font-black text-sm bg-amber-300 text-slate-900 px-2.5 py-0.5 rounded border border-amber-400 shadow-xs">
                    {trip.plate || 'Chưa cập nhật'}
                  </span>
                </div>
                <div className="flex items-center justify-between text-sm py-1.5 border-b border-slate-100">
                  <span className="text-slate-500">Loại phương tiện</span>
                  <span className="font-semibold text-slate-800">{trip.truck_model || 'Chưa cập nhật'}</span>
                </div>
                <div className="flex items-center justify-between text-sm py-1.5 border-b border-slate-100">
                  <span className="text-slate-500">Tải trọng cho phép</span>
                  <span className="font-semibold text-slate-800">{trip.max_payload != null ? `${Number(trip.max_payload).toLocaleString('vi-VN')} kg` : 'Chưa cập nhật'}</span>
                </div>
                <div className="flex items-center justify-between text-sm py-1.5">
                  <span className="text-slate-500">Trạng thái xe</span>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 bg-slate-100 px-2 py-0.5 rounded">
                    {truckStatusLabel}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Card Thủ tục Kho ALS & Hàng Hóa */}
          <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 shadow-xs flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2 text-slate-700 font-bold text-sm mb-3">
                <Package className="w-4 h-4 text-indigo-600" />
                <span>Thủ Tục Kho ALS & Lô Hàng</span>
              </div>
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-sm py-1.5 border-b border-slate-100">
                  <span className="text-slate-500">Mã đơn hàng</span>
                  <span className="font-semibold text-slate-800">{orderCode}</span>
                </div>
                <div className="flex items-center justify-between text-sm py-1.5 border-b border-slate-100">
                  <span className="text-slate-500">Khách hàng</span>
                  <span className="font-semibold text-slate-800 text-right truncate max-w-[180px]">{customerName}</span>
                </div>
                <div className="flex items-center justify-between text-sm py-1.5 border-b border-slate-100">
                  <span className="text-slate-500">Trọng lượng hàng</span>
                  <span className="font-bold text-slate-900">{trip.total_weight != null ? `${Number(trip.total_weight).toLocaleString('vi-VN')} kg` : 'Chưa cập nhật'}</span>
                </div>
                <div className="flex items-center justify-between text-sm py-1.5">
                  <span className="text-slate-500">Hồ sơ Hải quan</span>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 bg-slate-100 px-2 py-0.5 rounded">
                    {documentStatusLabel}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* LỘ TRÌNH VẬN CHUYỂN & TIMELINE */}
        <div className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2 text-slate-800 font-bold text-base">
              <MapPin className="w-5 h-5 text-red-500" />
              <span>Lộ Trình Điểm Dừng</span>
            </div>
            <span className="text-xs text-slate-500">
              Quãng đường: {trip.planned_distance != null ? `~${trip.planned_distance} km` : '—'} • Thời gian chạy: {trip.planned_duration != null ? `~${trip.planned_duration} phút` : '—'}
            </span>
          </div>

          <div className="space-y-4 relative before:absolute before:inset-0 before:left-4 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200">
            {/* Điểm 1: Lấy hàng */}
            <div className="relative flex items-start gap-3 pl-1">
              <div className="w-6 h-6 rounded-full bg-blue-600 text-white flex items-center justify-center font-bold text-xs shrink-0 z-10 ring-4 ring-white">
                1
              </div>
              <div className="bg-slate-50 rounded-xl p-3 flex-1 border border-slate-100">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-blue-700 uppercase">Điểm lấy hàng</span>
                  <span className="text-xs font-medium text-slate-500">Dự kiến: {plannedStartDisplay || 'Chưa cập nhật'}</span>
                </div>
                <p className="text-sm font-semibold text-slate-900 mt-1">{pickupAddress}</p>
                <p className="text-xs text-slate-500 mt-0.5">Thủ tục: Trình lệnh xuất kho điện tử & niêm phong chì seal</p>
              </div>
            </div>

            {/* Điểm 2: Giao hàng */}
            <div className="relative flex items-start gap-3 pl-1">
              <div className="w-6 h-6 rounded-full bg-emerald-600 text-white flex items-center justify-center font-bold text-xs shrink-0 z-10 ring-4 ring-white">
                2
              </div>
              <div className="bg-slate-50 rounded-xl p-3 flex-1 border border-slate-100">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-emerald-700 uppercase">Điểm trả hàng</span>
                  <span className="text-xs font-medium text-slate-500">Dự kiến: {plannedFinishDisplay || 'Chưa cập nhật'}</span>
                </div>
                <p className="text-sm font-semibold text-slate-900 mt-1">{dropoffAddress}</p>
                <p className="text-xs text-slate-500 mt-0.5">Thủ tục: Bàn giao hàng hóa & ký biên bản giao nhận</p>
              </div>
            </div>
          </div>

          {/* Bản đồ Tuyến đường */}
          {trip.pickup_coords && trip.dropoff_coords && (
            <div className="mt-5 rounded-xl overflow-hidden border border-slate-200">
              <InnerRouteMap
                pickupCoords={trip.pickup_coords}
                deliveryCoords={trip.dropoff_coords}
              />
            </div>
          )}
        </div>

        {/* THẺ CHỨNG TỰ ĐIỆN TỬ & LIÊN HỆ TRỰC CA */}
        <div className="bg-slate-900 text-white rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center text-blue-400 shrink-0">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <p className="text-xs text-slate-400">Trực ban Điều hành ALS Nội Bài</p>
              <p className="text-sm font-bold text-slate-100">Hotline: 1900 3133</p>
              <p className="text-[11px] text-slate-400 mt-0.5">Hỗ trợ đối soát lệnh xuất kho 24/7</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/"
              className="text-xs text-slate-300 hover:text-white underline px-3 py-1.5 transition"
            >
              Về trang chủ NEXLOG
            </Link>
          </div>
        </div>
          </>
        )}

        {activeTab === 'documents' && (
          <div className="space-y-4">
            {/* Header tóm tắt chứng từ */}
            <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-slate-900 font-extrabold text-base sm:text-lg">
                  <FileText className="w-5 h-5 text-blue-600 shrink-0" />
                  <span>Hồ Sơ Chứng Từ Đơn Hàng — {trip.trip_code}</span>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  Hiển thị các chứng từ do khách hàng đã tải lên cho từng đơn hàng thuộc chuyến xe này.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold bg-blue-50 text-blue-700 border border-blue-200 px-3 py-1.5 rounded-full">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Đã có file: {uploadedDocumentsCount}/{totalDocumentsCount}
                </span>
              </div>
            </div>

            {ordersList.length === 0 ? (
              <div className="bg-white rounded-2xl p-8 border border-slate-200 text-center text-slate-500 text-sm">
                Chưa có đơn hàng nào được gắn vào chuyến xe này.
              </div>
            ) : (
              ordersList.map((order, idx) => {
                const docs = Array.isArray(order.documents) ? order.documents : [];
                return (
                  <div
                    key={order.id || order.order_id || idx}
                    className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 shadow-xs space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                          <Package className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-extrabold text-slate-900 truncate">
                            Đơn hàng: {order.order_id || `#${idx + 1}`}
                          </div>
                          <div className="text-xs text-slate-500 truncate">
                            {order.customer || trip.customer || 'Khách hàng'} • {order.order_type || 'Import'}
                          </div>
                        </div>
                      </div>
                      <span className="text-xs font-semibold text-slate-600 bg-slate-100 px-2.5 py-1 rounded-full">
                        {docs.length} chứng từ
                      </span>
                    </div>

                    {docs.length === 0 ? (
                      <div className="text-xs text-slate-500 bg-slate-50 border border-slate-100 rounded-xl p-4 text-center">
                        Đơn hàng này chưa có danh mục chứng từ nào được tạo hoặc tải lên.
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {docs.map((doc, dIdx) => {
                          const meta = getDocStatusMeta(doc);
                          const sizeLabel = formatFileSize(doc.file_size);
                          const uploadedLabel = formatDateTime(doc.uploaded_time);
                          return (
                            <div
                              key={doc.id || dIdx}
                              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 hover:bg-slate-50 transition"
                            >
                              <div className="min-w-0 space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-sm font-bold text-slate-900">
                                    {doc.document_type || 'Chứng từ'}
                                  </span>
                                  {doc.is_required && (
                                    <span className="text-[10px] font-bold uppercase tracking-wide bg-slate-200 text-slate-700 px-1.5 py-0.5 rounded">
                                      Bắt buộc
                                    </span>
                                  )}
                                  <span
                                    className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${meta.badgeClass}`}
                                  >
                                    {meta.label}
                                  </span>
                                </div>

                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                                  {doc.file_name && (
                                    <span className="font-semibold text-slate-700 truncate max-w-xs">
                                      Tệp: {doc.file_name}
                                    </span>
                                  )}
                                  {doc.file_type && (
                                    <span className="uppercase font-semibold text-slate-600">
                                      Định dạng: {doc.file_type}
                                    </span>
                                  )}
                                  {sizeLabel && <span>Dung lượng: {sizeLabel}</span>}
                                  {uploadedLabel && (
                                    <span className="inline-flex items-center gap-1">
                                      <Clock className="w-3 h-3" /> Tải lên: {uploadedLabel}
                                    </span>
                                  )}
                                </div>

                                {doc.reject_reason && (
                                  <div className="text-xs text-red-600 flex items-center gap-1 pt-0.5">
                                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                    <span>Lý do từ chối: {doc.reject_reason}</span>
                                  </div>
                                )}
                              </div>

                              <div className="shrink-0 flex items-center">
                                {doc.file_link ? (
                                  <a
                                    href={
                                      doc.id
                                        ? `${API_URL}/trips/public/${encodeURIComponent(trip.trip_code)}/documents/${encodeURIComponent(doc.id)}?sig=${encodeURIComponent(typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('sig') || '' : '')}`
                                        : doc.file_link
                                    }
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-xs transition"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                    <span>Xem / Tải file</span>
                                  </a>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-200/70 text-slate-500">
                                    Chưa có file
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </main>

      {/* Footer */}
      <Footer variant="full" />
    </div>
  );
}
