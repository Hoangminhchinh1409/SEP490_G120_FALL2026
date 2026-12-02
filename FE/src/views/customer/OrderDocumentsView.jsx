"use client";
import React, { useState, useEffect, useRef } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Button, Card, Result, Tag, Spin, message, Alert, Table, Tooltip, Progress } from 'antd';
import { 
  FileText, 
  Upload, 
  Clock, 
  ArrowLeft, 
  ShieldCheck, 
  AlertCircle,
  FileCheck,
  Send,
  RefreshCw,
  PhoneCall,
  MessageSquare,
  FilePlus2,
  Lock
} from 'lucide-react';
import { orderApi } from '../../../src/api/orderApi';
import { uploadApi, validateUploadFile } from '../../../src/api/uploadApi';
import { getRecommendedDocsByCargo } from '../../../src/data/dispatcherPresets';
import ContractSigningSection from './components/ContractSigningSection';
import ContractPreviewModal from './components/ContractPreviewModal';
import Footer from '@/src/components/common/layout/Footer';

// Poll để thấy điều phối duyệt / từ chối chứng từ; dùng scope=documents (API rút gọn)
const POLL_INTERVAL_MS = 15000;
const POLL_SCOPE = { scope: 'documents' };

export default function OrderDocumentsView() {
  const params = useParams();
  const searchParams = useSearchParams();
  const router = useRouter();
  const token = params?.token || searchParams?.get('token') || searchParams?.get('order_code') || '';

  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(Boolean(token));
  const [documents, setDocuments] = useState([]);
  // key chứng từ -> % đang tải lên (có key = dòng đó đang upload)
  const [uploadProgress, setUploadProgress] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [isSupplementing, setIsSupplementing] = useState(searchParams?.get('mode') === 'supplement');

  // State upload file scan hợp đồng
  const [uploadingContractScan, setUploadingContractScan] = useState(false);
  const [contractModalOpen, setContractModalOpen] = useState(false);

  const fileInputRef = useRef(null);
  // Dòng chứng từ đang chờ chọn tệp (ref để không render lại khi mở hộp chọn tệp)
  const pendingDocKeyRef = useRef(null);
  // Số tệp đang tải lên: >0 thì tạm dừng polling để không tranh băng thông
  const uploadingCountRef = useRef(0);
  // Chứng từ khách vừa tải tệp mới nhưng chưa bấm "Gửi": polling không được ghi đè
  const dirtyDocKeysRef = useRef(new Set());
  const orderRef = useRef(null);

  const isUploading = Object.keys(uploadProgress).length > 0;

  useEffect(() => {
    if (!token) {
      Promise.resolve().then(() => setLoading(false));
      return;
    }
    const loadOrder = async () => {
      try {
        setLoading(true);
        const data = await orderApi.getOrderByToken(token, 'portal', POLL_SCOPE);
        orderRef.current = data;
        setOrder(data);

        // Khởi tạo danh mục chứng từ theo đúng loại hàng hóa khách đã tạo lúc đầu
        const existingDocs = data.web_workflow?.documents;
        if (existingDocs && existingDocs.length > 0) {
          setDocuments(existingDocs);
          const hasAnyRejected = existingDocs.some(d => d.status === 'REJECTED') || data.web_workflow?.stage === 'DOCS_REJECTED';
          if (hasAnyRejected) {
            // Nếu có chứng từ bị từ chối -> Mở khóa để khách hàng upload lại
            setSubmitted(false);
          } else {
            // Nếu không có chứng từ nào bị từ chối và đã có file tải lên -> Đã nộp thành công, chờ hoặc đã duyệt
            const hasUploadedFile = existingDocs.some(d => d.file && d.file !== 'Chờ tải lên');
            if (
              hasUploadedFile ||
              data.web_workflow?.stage === 'DOCS_UPLOADED' ||
              data.web_workflow?.stage === 'DOCS_APPROVED' ||
              data.web_workflow?.stage === 'CONTRACT_SENT' ||
              data.web_workflow?.stage === 'CONTRACT_SIGNED'
            ) {
              setSubmitted(true);
            }
          }
        } else {
          const recDocs = getRecommendedDocsByCargo(
            data.cargo_description || '',
            data.cargo_type || 'GENERAL',
            data.user_note || ''
          );
          setDocuments(recDocs);
        }
      } catch (err) {
        console.error('Failed to load order docs:', err);
        message.error('Không tìm thấy thông tin đơn hàng hoặc link đã hết hạn.');
      } finally {
        setLoading(false);
      }
    };
    loadOrder();

    // Lấy danh sách chứng từ từ server nhưng giữ nguyên các dòng khách vừa tải tệp mới mà chưa gửi
    const mergeServerDocs = (latestDocs) => {
      setDocuments(prevDocs =>
        latestDocs.map(ld => {
          if (!dirtyDocKeysRef.current.has(ld.key)) return ld;
          return prevDocs.find(p => p.key === ld.key) || ld;
        })
      );
    };

    // Polling khi tab đang mở để tự động cập nhật khi Điều phối viên duyệt hoặc từ chối giấy tờ
    const interval = setInterval(async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (uploadingCountRef.current > 0) return;

      let latestData;
      try {
        latestData = await orderApi.getOrderByToken(token, 'portal', { silent: true, ...POLL_SCOPE });
      } catch {
        return; // ignore polling error
      }
      if (!latestData) return;

      const prev = orderRef.current;
      // Không có gì thay đổi -> không render lại cả trang
      if (prev && JSON.stringify(prev) === JSON.stringify(latestData)) return;
      orderRef.current = latestData;

      const prevStage = prev?.web_workflow?.stage;
      const nextStage = latestData.web_workflow?.stage;
      const latestDocs = latestData.web_workflow?.documents || [];
      const hasAnyRejected = latestDocs.some(d => d.status === 'REJECTED') || nextStage === 'DOCS_REJECTED';

      if (hasAnyRejected) {
        mergeServerDocs(latestDocs);
        setSubmitted(false);
        // Điều phối vừa từ chối 1 chứng từ
        if (prevStage !== 'DOCS_REJECTED') {
          message.warning('Điều phối viên vừa yêu cầu tải lại một số chứng từ chưa hợp lệ!');
        }
      } else {
        // Không có chứng từ nào bị từ chối
        const hasUploadedFile = latestDocs.some(d => d.file && d.file !== 'Chờ tải lên');
        if (
          hasUploadedFile ||
          nextStage === 'DOCS_UPLOADED' ||
          nextStage === 'DOCS_APPROVED' ||
          nextStage === 'CONTRACT_SENT' ||
          nextStage === 'CONTRACT_SIGNED'
        ) {
          setSubmitted(true);
        }
        if (nextStage === 'DOCS_APPROVED' && prevStage !== 'DOCS_APPROVED') {
          dirtyDocKeysRef.current.clear();
          setDocuments(latestDocs);
          message.success('Hồ sơ chứng từ đã được chấp nhận! Điều phối viên sẽ sớm liên hệ với Quý khách để tiến hành ký kết hợp đồng.');
        }
      }
      setOrder(latestData);
    }, POLL_INTERVAL_MS);

    return () => clearInterval(interval);
  }, [token]);

  const triggerUpload = (docKey) => {
    if (uploadProgress[docKey] !== undefined) return; // dòng này đang tải
    pendingDocKeyRef.current = docKey;
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    const targetDocKey = pendingDocKeyRef.current;
    pendingDocKeyRef.current = null;
    if (!file || !targetDocKey) return;

    // Kiểm tra định dạng / dung lượng ngay, không bắt khách chờ tải xong mới báo lỗi
    const invalidReason = validateUploadFile(file);
    if (invalidReason) {
      message.error(`${file.name}: ${invalidReason}`);
      return;
    }

    const sizeFormatted = file.size > 1024 * 1024
      ? `${(file.size / (1024 * 1024)).toFixed(1)} MB`
      : `${Math.round(file.size / 1024)} KB`;

    const nowFormatted = new Date().toLocaleString('vi-VN', {
      day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
    });
    const orderFolder = `nexlog/orders/${order?.id || order?.order_id || 'guest'}/docs`;

    uploadingCountRef.current += 1;
    setUploadProgress(prev => ({ ...prev, [targetDocKey]: 0 }));

    try {
      const uploaded = await uploadApi.uploadFileDirect(file, orderFolder, {
        trackingToken: token,
        onProgress: (pct) => {
          setUploadProgress(prev =>
            prev[targetDocKey] === undefined || prev[targetDocKey] === pct ? prev : { ...prev, [targetDocKey]: pct }
          );
        }
      });
      dirtyDocKeysRef.current.add(targetDocKey);
      setDocuments(prev => prev.map(d => {
        if (d.key === targetDocKey) {
          return {
            ...d,
            file: file.name,
            file_url: uploaded.url,
            file_data: uploaded.url,
            size: sizeFormatted,
            uploadDate: nowFormatted,
            status: 'PENDING_REVIEW',
            reuploaded: d.status === 'REJECTED' ? true : d.reuploaded
          };
        }
        return d;
      }));

      message.success(`Đã tải lên tệp: ${file.name}`);
    } catch (err) {
      message.error(err.message || `Không thể tải tệp ${file.name} lên.`);
    } finally {
      uploadingCountRef.current = Math.max(0, uploadingCountRef.current - 1);
      setUploadProgress(prev => {
        const next = { ...prev };
        delete next[targetDocKey];
        return next;
      });
    }
  };

  const handleSubmitAllDocs = async () => {
    // 1. Kiểm tra xem còn chứng từ nào đang ở trạng thái REJECTED chưa được khách chọn tệp mới không
    const stillRejectedDocs = documents.filter(d => d.status === 'REJECTED');
    if (stillRejectedDocs.length > 0) {
      message.error(
        `Quý khách còn ${stillRejectedDocs.length} chứng từ bị từ chối (${stillRejectedDocs.map(d => d.name).join(', ')}) chưa được tải tệp mới lên. Vui lòng bấm "Upload lại tệp mới" trước khi gửi!`
      );
      return;
    }

    // 2. Khách hàng không cần nộp Tờ khai hải quan (do điều phối chuẩn bị)
    const missingDocs = documents.filter(d => {
      const isCustomsDeclaration = d.preparedBy === 'DISPATCHER' || d.key === 'doc-basic-1' || d.name?.toLowerCase().includes('tờ khai hải quan');
      if (isCustomsDeclaration) return false;
      return d.file === 'Chờ tải lên' || d.status === 'WAITING_UPLOAD';
    });

    if (missingDocs.length > 0) {
      message.warning(`Quý khách còn ${missingDocs.length} chứng từ chưa tải tệp lên. Vui lòng tải đầy đủ để điều phối viên có thể phê duyệt!`);
      return;
    }

    if (isUploading) {
      message.warning('Vui lòng chờ các tệp đang tải lên hoàn tất rồi mới gửi hồ sơ.');
      return;
    }

    try {
      setSubmitting(true);
      await orderApi.customerUploadDocuments(token, documents);
      dirtyDocKeysRef.current.clear();
      message.success(
        isSupplementing
          ? 'Đã bổ sung và cập nhật hồ sơ chứng từ thành công! Điều phối viên sẽ kiểm duyệt bản mới nhất.'
          : 'Đã gửi hồ sơ chứng từ thành công! Điều phối viên đang tiến hành kiểm duyệt.'
      );
      setSubmitted(true);
      setIsSupplementing(false);
      const latest = await orderApi.getOrderByToken(token, 'portal', POLL_SCOPE);
      if (latest) {
        orderRef.current = latest;
        setOrder(latest);
        if (Array.isArray(latest.web_workflow?.documents) && latest.web_workflow.documents.length > 0) {
          setDocuments(latest.web_workflow.documents);
        }
      }
    } catch (err) {
      console.error('Submit docs error:', err);
      message.error(err.message || 'Lỗi khi gửi hồ sơ chứng từ');
    } finally {
      setSubmitting(false);
    }
  };

  const customerRequiredDocs = documents.filter(d => !(d.preparedBy === 'DISPATCHER' || d.key === 'doc-basic-1' || d.name?.toLowerCase().includes('tờ khai hải quan')));
  const uploadedCount = customerRequiredDocs.filter(d => d.file !== 'Chờ tải lên' && d.status !== 'REJECTED').length;
  const progressPercent = customerRequiredDocs.length > 0 ? Math.round((uploadedCount / customerRequiredDocs.length) * 100) : 100;
  const rejectedDocs = documents.filter(d => d.status === 'REJECTED');
  const isDocsApproved =
    rejectedDocs.length === 0 &&
    (order?.web_workflow?.stage === 'DOCS_APPROVED' || order?.web_workflow?.stage === 'CONTRACT_SENT' || order?.web_workflow?.stage === 'CONTRACT_SIGNED');

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
        <Spin size="large" />
        <p className="mt-4 text-sm text-slate-500 font-medium">Đang tải danh mục hồ sơ chứng từ cần thiết...</p>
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
            subTitle="Không tìm thấy đơn hàng hoặc đường dẫn nộp chứng từ đã hết hạn."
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
                ? 'Đơn gốc đã đóng do tách thành nhiều xe nhỏ nên không thể tải chứng từ vào đường link cũ này. Vui lòng chọn từng đơn con bên dưới để tiếp tục.'
                : order.cancellation_reason || 'Đơn hàng này đã đóng hoặc đã hủy nên không thể tải lên chứng từ.'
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

  const columns = [
    {
      title: 'Tên loại chứng từ',
      dataIndex: 'name',
      key: 'name',
      render: (text, record) => {
        const isCustomsDeclaration = record.preparedBy === 'DISPATCHER' || record.key === 'doc-basic-1' || record.name?.toLowerCase().includes('tờ khai hải quan');
        return (
          <div>
            <div className="font-bold text-xs text-slate-800 flex items-center gap-1.5 flex-wrap">
              <FileText size={14} className="text-indigo-600 shrink-0" />
              <span>{text}</span>
              {isCustomsDeclaration ? (
                <Tag color="cyan" className="text-[10px] px-1 py-0 rounded font-semibold">NEXLOG chuẩn bị</Tag>
              ) : record.isBasic ? (
                <Tag color="blue" className="text-[10px] px-1 py-0 rounded">Bắt buộc</Tag>
              ) : null}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {isCustomsDeclaration ? 'Điều phối viên NEXLOG sẽ chuẩn bị tờ khai hải quan cho quý khách.' : record.description}
            </div>
            {record.status === 'REJECTED' && record.reject_reason && (
              <div className="mt-1.5 p-2 rounded-lg bg-red-50 border border-red-200 text-[11px] text-red-700 font-medium flex items-start gap-1.5">
                <AlertCircle size={13} className="text-red-600 shrink-0 mt-0.5" />
                <span><b>Lý do từ chối:</b> {record.reject_reason}</span>
              </div>
            )}
          </div>
        );
      }
    },
    {
      title: 'Tệp đã tải lên',
      dataIndex: 'file',
      key: 'file',
      width: '36%',
      render: (text, record) => {
        const isCustomsDeclaration = record.preparedBy === 'DISPATCHER' || record.key === 'doc-basic-1' || record.name?.toLowerCase().includes('tờ khai hải quan');
        
        if (isCustomsDeclaration) {
          if (record.file && record.file !== 'Chờ tải lên') {
            return (
              <div 
                className="flex items-center gap-1.5 text-xs font-mono text-indigo-700 truncate max-w-[200px] cursor-pointer hover:underline bg-slate-50 p-1.5 px-2.5 rounded-lg border border-slate-200" 
                title="Bấm để tải về / xem tệp"
                onClick={() => {
                  const fileHref = record.file_url || record.file_data;
                  if (fileHref) {
                    window.open(fileHref, '_blank', 'noopener,noreferrer');
                    message.success(`Đang mở tệp: ${record.file}`);
                  }
                }}
              >
                <FileCheck size={14} className="text-emerald-600 shrink-0" />
                <span className="truncate font-semibold">{text}</span>
              </div>
            );
          }
          return (
            <span className="text-xs text-indigo-600 bg-indigo-50/70 border border-indigo-100 rounded-lg px-2.5 py-1 inline-flex items-center gap-1">
              <Clock size={12} className="text-indigo-500" /> Điều phối NEXLOG chuẩn bị
            </span>
          );
        }

        // Dòng đang tải tệp lên -> hiện % tiến độ thay cho nút
        const rowProgress = uploadProgress[record.key];
        if (rowProgress !== undefined) {
          return (
            <div className="space-y-1 max-w-[220px]">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-indigo-700">
                <Spin size="small" />
                <span>{rowProgress >= 100 ? 'Đang xử lý tệp...' : `Đang tải lên ${rowProgress}%`}</span>
              </div>
              <Progress percent={rowProgress} size="small" showInfo={false} strokeColor="#4f46e5" />
            </div>
          );
        }

        // Nếu chứng từ bị TỪ CHỐI -> Hiển thị nút đỏ yêu cầu Upload lại tệp mới
        if (record.status === 'REJECTED') {
          return (
            <div className="space-y-1.5">
              {text && text !== 'Chờ tải lên' && (
                <div className="text-[11px] text-red-500 line-through font-mono truncate max-w-[200px]">
                  {text} (Bị từ chối)
                </div>
              )}
              <Button
                size="small"
                type="primary"
                danger
                icon={<RefreshCw size={12} />}
                onClick={() => triggerUpload(record.key)}
                className="text-xs font-semibold rounded-lg"
              >
                Upload lại tệp mới
              </Button>
            </div>
          );
        }

        return text === 'Chờ tải lên' || record.status === 'WAITING_UPLOAD' ? (
          <Button
            size="small"
            icon={<Upload size={12} />}
            onClick={() => triggerUpload(record.key)}
            className="text-xs border-dashed border-indigo-300 text-indigo-700 hover:border-indigo-500 hover:text-indigo-800"
          >
            Tải lên tệp (PDF/JPG)
          </Button>
        ) : (
          <div className="flex items-center justify-between bg-slate-50 p-1.5 px-2.5 rounded-lg border border-slate-200">
            <div 
              className="flex items-center gap-1.5 text-xs font-mono text-indigo-700 truncate max-w-[170px] cursor-pointer hover:underline" 
              title="Bấm để tải về / xem tệp"
              onClick={() => {
                const fileHref = record.file_url || record.file_data;
                if (fileHref) {
                  window.open(fileHref, '_blank', 'noopener,noreferrer');
                  message.success(`Đang mở tệp: ${record.file}`);
                }
              }}
            >
              <FileCheck size={14} className="text-emerald-600 shrink-0" />
              <span className="truncate font-semibold">{text}</span>
            </div>
            {(!submitted || isSupplementing) && !isDocsApproved && record.status !== 'APPROVED' && (
              <Tooltip title="Chọn tệp khác để thay thế / bổ sung">
                <Button 
                  type="text" 
                  size="small" 
                  icon={<Upload size={12} />} 
                  className="p-1 text-indigo-500 hover:text-indigo-700"
                  onClick={() => triggerUpload(record.key)}
                />
              </Tooltip>
            )}
          </div>
        );
      }
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: '20%',
      render: (st, record) => {
        const isCustomsDeclaration = record.preparedBy === 'DISPATCHER' || record.key === 'doc-basic-1' || record.name?.toLowerCase().includes('tờ khai hải quan');
        if (isCustomsDeclaration) {
          return record.file !== 'Chờ tải lên' ? (
            <Tag color="success" className="text-[11px] font-bold">ĐÃ CÓ TỆP</Tag>
          ) : (
            <Tag color="cyan" className="text-[11px] font-medium">ĐIỀU PHỐI TỰ LẬP</Tag>
          );
        }

        return record.file === 'Chờ tải lên' ? (
          <Tag color="default" className="text-[11px]">Chưa nộp</Tag>
        ) : st === 'APPROVED' ? (
          <Tag color="success" className="text-[11px] font-bold">ĐÃ HỢP LỆ</Tag>
        ) : st === 'REJECTED' ? (
          <Tag color="error" className="text-[11px] font-bold">CẦN UPLOAD LẠI</Tag>
        ) : record.reuploaded ? (
          <Tag color="processing" className="text-[11px] font-bold">ĐÃ TẢI LẠI TỆP MỚI</Tag>
        ) : (
          <Tag color="processing" className="text-[11px]">ĐÃ TẢI LÊN</Tag>
        );
      }
    }
  ];

  return (
    <div className="min-h-screen bg-gradient-to-b from-indigo-50/50 via-slate-50 to-slate-100 flex flex-col">
      {/* Hidden File Input */}
      <input 
        type="file" 
        ref={fileInputRef} 
        onChange={handleFileChange} 
        className="hidden" 
        accept=".pdf,.png,.jpg,.jpeg,.doc,.docx"
      />

      <div className="flex-1 py-10 px-4 sm:px-6 lg:px-8">
        <div className="max-w-4xl mx-auto space-y-6">
        
        {/* Navigation & Header */}
        <div className="flex items-center justify-between">
          <Button 
            icon={<ArrowLeft size={14} />} 
            onClick={() => router.push(`/customer/order-confirmation/${token}`)}
            className="text-xs text-slate-600"
          >
            Quay lại Xem đơn hàng
          </Button>
          <div className="text-xs font-mono text-indigo-700 bg-indigo-50 px-3 py-1 rounded-full border border-indigo-200">
            Mã đơn: <b>{order?.order_code}</b>
          </div>
        </div>

        <div className="text-center space-y-2">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold uppercase tracking-wide">
            <ShieldCheck size={14} /> Bước 2: Nộp Chứng Từ Vận Tải Theo Loại Hàng
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            Hồ Sơ Chứng Từ Xuất Nhập Khẩu
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 max-w-xl mx-auto">
            Dựa trên thông tin loại hàng <b>{order?.cargo_description}</b> mà Quý khách đã tạo, hệ thống đề xuất danh mục các chứng từ pháp lý cần hoàn thiện dưới đây:
          </p>
        </div>

        {/* Thanh tiến độ tải hồ sơ */}
        <div className="bg-white p-5 rounded-3xl shadow-sm border border-slate-200 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-700">
              Tiến độ hoàn thiện chứng từ hợp lệ: <b>{uploadedCount}/{customerRequiredDocs.length}</b> chứng từ khách nộp
            </span>
            <span className="font-bold text-indigo-600 font-mono text-sm">{progressPercent}%</span>
          </div>
          <Progress percent={progressPercent} strokeColor={rejectedDocs.length > 0 ? '#dc2626' : '#4f46e5'} showInfo={false} />
        </div>

        {/* Cảnh báo nếu có chứng từ bị Điều phối viên từ chối yêu cầu tải lại */}
        {(rejectedDocs.length > 0 || order?.web_workflow?.stage === 'DOCS_REJECTED') && !isDocsApproved && (
          <Alert
            title={
              <span className="font-bold text-red-900">
                Yêu cầu cập nhật lại chứng từ: Có {rejectedDocs.length} chứng từ bị từ chối cần Upload lại!
              </span>
            }
            description={
              <div className="text-xs text-red-800 space-y-1 mt-1">
                {rejectedDocs.map((d) => (
                  <div key={d.key}>
                    • <b>{d.name}:</b> {d.reject_reason || 'Tệp chưa hợp lệ, vui lòng tải lại tệp mới.'}
                  </div>
                ))}
                <div className="pt-1 font-semibold">
                  Vui lòng bấm nút &ldquo;Upload lại tệp mới&rdquo; ở dòng tương ứng bên dưới, sau đó nhấn &ldquo;Gửi Lại Hồ Sơ Cho Điều Phối Duyệt&rdquo;.
                </div>
              </div>
            }
            type="error"
            showIcon
            className="rounded-2xl border border-red-300 bg-red-50/90"
          />
        )}

        {/* Thông báo nếu đã được duyệt toàn bộ chứng từ */}
        {isDocsApproved && (
          <Alert
            title="Hồ sơ chứng từ đã được chấp nhận hợp lệ!"
            description={
              <div className="space-y-2 text-xs text-slate-700 mt-1">
                <p className="m-0">
                  Bộ phận Điều phối NEXLOG đã kiểm tra và xác nhận chấp nhận toàn bộ hồ sơ chứng từ, giấy tờ của Quý khách.
                </p>
                <p className="m-0 font-semibold text-emerald-700">
                  ✓ Điều phối viên phụ trách ({order?.dispatcher_name || 'Ban Điều phối NEXLOG'}) sẽ sớm liên lạc trực tiếp với Quý khách để tiến hành ký kết hợp đồng vận chuyển và sắp xếp phương tiện theo đúng lộ trình!
                </p>
                <div className="pt-1 flex flex-wrap items-center gap-2">
                  <a
                    href={`tel:${(order?.dispatcher_phone || '0988 123 456').replace(/[^0-9]/g, '')}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-sm transition-all"
                  >
                    <PhoneCall size={13} /> Liên hệ Điều phối: {order?.dispatcher_phone || '0988 123 456'}
                  </a>
                  <a
                    href={order?.dispatcher_zalo || `https://zalo.me/${(order?.dispatcher_phone || '0988123456').replace(/[^0-9]/g, '')}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs shadow-sm transition-all"
                  >
                    <MessageSquare size={13} /> Nhắn Zalo Điều phối
                  </a>
                </div>
              </div>
            }
            type="success"
            showIcon
            className="rounded-2xl border border-emerald-300 bg-emerald-50/90"
          />
        )}

        {/* Thông báo nếu đã nộp và đang chờ duyệt */}
        {submitted && !isDocsApproved && rejectedDocs.length === 0 && (
          <Alert
            title="Hồ sơ chứng từ đã được nộp thành công!"
            description={
              <div className="space-y-1 text-xs text-slate-700 mt-1">
                <p className="m-0">
                  Điều phối viên đang thẩm định tính hợp lệ của từng loại chứng từ, giấy tờ.
                </p>
                <p className="m-0 text-emerald-700 font-semibold">
                  Ngay sau khi giấy tờ được chấp nhận, Điều phối viên sẽ liên lạc sớm với Quý khách để tiến hành ký hợp đồng vận chuyển!
                </p>
              </div>
            }
            type="success"
            showIcon
            className="rounded-2xl border border-emerald-300 bg-emerald-50/90"
          />
        )}

        {/* Bảng chứng từ */}
        <div className="bg-white rounded-3xl p-6 shadow-sm border border-slate-200 overflow-hidden">
          <Table 
            columns={columns}
            dataSource={documents}
            pagination={false}
            rowKey="key"
            size="middle"
            className="rounded-xl overflow-hidden"
          />

          {(!submitted || isSupplementing) && !isDocsApproved ? (
            <div className="mt-6 pt-5 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-4">
              <span className="text-xs text-slate-500">
                {isSupplementing
                  ? 'Chế độ bổ sung hồ sơ: Bấm biểu tượng tải lên ở từng dòng chứng từ để thay thế tệp mới, sau đó bấm gửi.'
                  : 'Chấp nhận định dạng: PDF, JPG, PNG, DOC (Tối đa 10MB/tệp).'}
              </span>
              <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto justify-end">
                {submitted && isSupplementing && (
                  <Button
                    size="large"
                    disabled={submitting || isUploading}
                    onClick={() => {
                      dirtyDocKeysRef.current.clear();
                      if (Array.isArray(order?.web_workflow?.documents) && order.web_workflow.documents.length > 0) {
                        setDocuments(order.web_workflow.documents);
                      }
                      setIsSupplementing(false);
                    }}
                    className="h-12 px-5 rounded-xl font-semibold"
                  >
                    Hủy bổ sung
                  </Button>
                )}
                <Button
                  type="primary"
                  size="large"
                  loading={submitting}
                  disabled={isUploading}
                  onClick={handleSubmitAllDocs}
                  icon={<Send size={16} />}
                  className="bg-[#4f46e5] hover:bg-[#4338ca] text-white font-bold px-8 h-12 rounded-xl shadow-lg shadow-indigo-600/25 w-full sm:w-auto"
                >
                  {isSupplementing
                    ? 'Lưu & Gửi Bổ Sung Hồ Sơ'
                    : order?.web_workflow?.stage === 'DOCS_REJECTED'
                      ? 'Gửi Lại Hồ Sơ Cho Điều Phối Duyệt'
                      : 'Gửi Hồ Sơ Cho Điều Phối Duyệt'}
                </Button>
              </div>
            </div>
          ) : isDocsApproved ? (
            <div className="mt-6 pt-4 border-t border-slate-100 text-center">
              <Tag color="success" className="py-1.5 px-4 text-xs font-bold rounded-full">
                Trạng thái: Giấy tờ đã được chấp nhận — Vui lòng ký hợp đồng bên dưới
              </Tag>
            </div>
          ) : (
            <div className="mt-6 pt-5 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3">
              <Tag color="cyan" className="py-1.5 px-4 text-xs font-semibold rounded-full m-0">
                Trạng thái: Đang chờ Điều phối viên NEXLOG phê duyệt chứng từ
              </Tag>
              <div className="flex flex-wrap items-center gap-2.5">
                <Button
                  size="large"
                  disabled
                  icon={<Lock size={15} />}
                  className="bg-slate-200! text-slate-500! border-slate-300! font-bold px-5 h-11 rounded-xl cursor-not-allowed"
                >
                  Đã nộp chứng từ
                </Button>
                <Button
                  type="primary"
                  size="large"
                  icon={<FilePlus2 size={16} />}
                  onClick={() => setIsSupplementing(true)}
                  className="bg-amber-500 hover:bg-amber-600 border-amber-500 text-white font-bold px-6 h-11 rounded-xl shadow-sm"
                >
                  Bổ sung hồ sơ
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* Khối Hợp đồng Vận chuyển: In, Ký, Scan nộp và Hướng dẫn gửi bản cứng */}
        {isDocsApproved && (
          <ContractSigningSection
            order={order}
            token={token}
            uploadingContractScan={uploadingContractScan}
            setUploadingContractScan={setUploadingContractScan}
            setContractModalOpen={setContractModalOpen}
            setOrder={setOrder}
          />
        )}

        {/* Modal Xem & In Hợp Đồng Chuẩn Nghị định 158/2024/NĐ-CP dành cho Khách hàng */}
        <ContractPreviewModal
          open={contractModalOpen}
          onClose={() => setContractModalOpen(false)}
          order={order}
        />

        </div>
      </div>
      <Footer variant="full" />
    </div>
  );
}
