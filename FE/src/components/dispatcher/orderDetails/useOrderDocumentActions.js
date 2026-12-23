'use client';
import { useState, useRef, useEffect } from 'react';
import { message } from 'antd';
import {
  SPECIALIZED_CARGO_CATEGORIES,
  getRecommendedDocsByCargo
} from '../../../data/dispatcherPresets';
import { orderApi } from '../../../api/orderApi';
import { uploadApi } from '../../../api/uploadApi';

export function useOrderDocumentActions({
  order,
  onUpdateOrder,
  currentAgreedPrice,
  onMovedToContract
}) {
  const [confirmingDocs, setConfirmingDocs] = useState(false);
  const [approvingAllDocs, setApprovingAllDocs] = useState(false);

  // State Modal Từ chối 1 chứng từ
  const [rejectDocModalOpen, setRejectDocModalOpen] = useState(false);
  const [rejectingDocKey, setRejectingDocKey] = useState(null);
  const [rejectDocReason, setRejectDocReason] = useState(
    'Chứng từ chưa hợp lệ hoặc bị mờ, vui lòng tải lại tệp đúng quy định.'
  );
  const [submittingRejectDoc, setSubmittingRejectDoc] = useState(false);

  // State Hợp đồng scan
  const [contractUploaded, setContractUploaded] = useState(order.contract_uploaded || false);
  const [, setContractFile] = useState(order.contract_file || null);
  const [, setContractFileData] = useState(order.contract_file_data || null);
  const [, setContractUploadedAt] = useState(order.contract_uploaded_at || null);
  const [uploadingContract, setUploadingContract] = useState(false);

  // State Chứng từ vận tải
  const [documents, setDocuments] = useState(() => {
    if (Array.isArray(order.documents) && order.documents.length > 0) {
      return order.documents;
    }
    return getRecommendedDocsByCargo(
      order.cargo_name || order.cargo_type || '',
      order.cargo_type || '',
      order.order_notes || ''
    );
  });

  // Chống ghi đè danh mục vừa sửa bằng dữ liệu cũ từ lượt tải nền (polling 15s):
  // - pendingSaves > 0: đang lưu danh mục, bỏ qua mọi bản đơn từ server.
  // - lastSavedAtMs: mốc updated_at server trả về sau lần lưu gần nhất; bản đơn cũ hơn bị bỏ qua.
  const [docSyncGuard, setDocSyncGuard] = useState({ pendingSaves: 0, lastSavedAtMs: 0 });

  const [prevOrderDocsState, setPrevOrderDocsState] = useState({
    docs: order.documents,
    uploadedAt: order.web_workflow?.docs_uploaded_at
  });
  if (
    order.documents !== prevOrderDocsState.docs ||
    order.web_workflow?.docs_uploaded_at !== prevOrderDocsState.uploadedAt
  ) {
    setPrevOrderDocsState({
      docs: order.documents,
      uploadedAt: order.web_workflow?.docs_uploaded_at
    });
    const incomingUpdatedMs = Date.parse(order.updated_at || '') || 0;
    const isStaleSnapshot =
      docSyncGuard.pendingSaves > 0 ||
      (docSyncGuard.lastSavedAtMs > 0 &&
        incomingUpdatedMs > 0 &&
        incomingUpdatedMs < docSyncGuard.lastSavedAtMs);
    if (!isStaleSnapshot && Array.isArray(order.documents) && order.documents.length > 0) {
      setDocuments(order.documents);
    }
  }

  // Lưu danh mục chứng từ lên server, đồng bộ lại đơn ở màn cha; lỗi thì hoàn tác.
  const persistDocumentList = async (nextDocs, previousDocs, successText) => {
    setDocuments(nextDocs);
    setDocSyncGuard((g) => ({ ...g, pendingSaves: g.pendingSaves + 1 }));
    try {
      const res = await orderApi.uploadOrderDocuments(order.id || order.order_id, nextDocs);
      const savedDocs = Array.isArray(res?.documents) ? res.documents : nextDocs;
      const savedUpdatedAt = res?.order?.updated_at || new Date().toISOString();
      setDocuments(savedDocs);
      setDocSyncGuard((g) => ({
        pendingSaves: Math.max(0, g.pendingSaves - 1),
        lastSavedAtMs: Date.parse(savedUpdatedAt) || Date.now()
      }));
      onUpdateOrder?.({
        ...order,
        updated_at: savedUpdatedAt,
        documents: savedDocs,
        web_workflow: res?.web_workflow || {
          ...(order.web_workflow || {}),
          documents: savedDocs
        }
      });
      if (successText) message.success(successText);
      return true;
    } catch (err) {
      console.error('Lưu danh mục chứng từ thất bại:', err);
      setDocuments(previousDocs);
      setDocSyncGuard((g) => ({ ...g, pendingSaves: Math.max(0, g.pendingSaves - 1) }));
      message.error(err?.message || 'Không lưu được danh mục chứng từ, vui lòng thử lại.');
      return false;
    }
  };

  const [newDocName, setNewDocName] = useState('');
  const [selectedSpecializedDoc, setSelectedSpecializedDoc] = useState('');
  const [uploadingDocKey, setUploadingDocKey] = useState(null);
  const fileInputRef = useRef(null);
  const contractInputRef = useRef(null);

  // Refs chống race condition khi bấm duyệt nhiều chứng từ liên tiếp nhanh
  const documentsRef = useRef(documents);
  const orderRef = useRef(order);
  const pendingApproveKeysRef = useRef(new Set());
  const approveFlushTimerRef = useRef(null);
  const approveInFlightRef = useRef(false);
  const approveGuardHeldRef = useRef(false);

  useEffect(() => {
    documentsRef.current = documents;
  }, [documents]);

  useEffect(() => {
    orderRef.current = order;
  }, [order]);

  useEffect(() => {
    return () => {
      if (approveFlushTimerRef.current) {
        clearTimeout(approveFlushTimerRef.current);
      }
    };
  }, []);

  const hasRejectedDocs = documents.some((d) => d.status === 'REJECTED');
  const allDocsApproved =
    documents.length > 0 && documents.every((d) => d.status === 'APPROVED');
  const isDocsApprovedStage =
    !hasRejectedDocs &&
    (order.web_workflow?.stage === 'DOCS_APPROVED' ||
      order.web_workflow?.stage === 'CONTRACT_SIGNED');

  // 2. Xử lý Tải lên chứng từ
  const triggerUploadDoc = (docKey) => {
    setUploadingDocKey(docKey);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !uploadingDocKey) return;

    const sizeFormatted =
      file.size > 1024 * 1024
        ? `${(file.size / (1024 * 1024)).toFixed(1)} MB`
        : `${Math.round(file.size / 1024)} KB`;

    const nowFormatted = new Date().toLocaleDateString('vi-VN');
    const orderId = order.id || order.order_id;
    const currentDocKey = uploadingDocKey;

    try {
      const uploaded = await uploadApi.uploadToCloudinary(file, `nexlog/orders/${orderId}/docs`);
      const updatedDocs = documents.map((d) => {
        if (d.key === currentDocKey) {
          return {
            ...d,
            file: file.name,
            file_url: uploaded.url,
            file_data: uploaded.url,
            size: sizeFormatted,
            uploadDate: nowFormatted,
            status: 'PENDING_REVIEW',
            reject_reason: null
          };
        }
        return d;
      });

      setDocuments(updatedDocs);
      setUploadingDocKey(null);

      await orderApi.uploadOrderDocuments(orderId, updatedDocs);
      onUpdateOrder?.({
        ...order,
        documents: updatedDocs,
        web_workflow: {
          ...(order.web_workflow || {}),
          documents: updatedDocs
        }
      });
      message.success(`Đã tải lên Cloudinary và lưu tệp chứng từ: ${file.name}`);
    } catch (err) {
      console.error('Lỗi tải/lưu chứng từ:', err);
      message.error(err.message || `Không thể tải tệp ${file.name} lên Cloudinary.`);
      setUploadingDocKey(null);
    }
  };

  // 2b. Xử lý Tải lên tệp hợp đồng
  const handleContractFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.name.toLowerCase().endsWith('.pdf')) {
      message.error('Tệp hợp đồng tải lên bắt buộc phải là định dạng PDF (.pdf)!');
      if (contractInputRef.current) contractInputRef.current.value = '';
      return;
    }

    const sizeFormatted =
      file.size > 1024 * 1024
        ? `${(file.size / (1024 * 1024)).toFixed(1)} MB`
        : `${Math.round(file.size / 1024)} KB`;

    try {
      setUploadingContract(true);
      const orderId = order.id || order.order_id;
      const uploaded = await uploadApi.uploadToCloudinary(file, `nexlog/orders/${orderId}/contract`);
      const contractUrl = uploaded.url;

      const res = await orderApi.uploadContractFile(orderId, {
        file_name: file.name,
        file_data: contractUrl,
        file_url: contractUrl,
        file_size: sizeFormatted
      });

      setContractUploaded(true);
      setContractFile(file.name);
      setContractFileData(contractUrl);
      setContractUploadedAt(res.contract_uploaded_at || new Date().toISOString());

      const nextStatus =
        res?.order?.status || (isDocsApprovedStage ? 'READY_FOR_PLANNING' : order.status);
      const updatedOrder = {
        ...order,
        status: nextStatus,
        contract_uploaded: true,
        contract_file: file.name,
        contract_file_data: contractUrl,
        contract_uploaded_at: res.contract_uploaded_at || new Date().toISOString(),
        web_workflow: res?.web_workflow || {
          ...(order.web_workflow || {}),
          stage: 'CONTRACT_SIGNED',
          signed_contract: {
            signed_at: res.contract_uploaded_at || new Date().toISOString(),
            signer_name: 'Hai bên ký trực tiếp (Bản Scan PDF)',
            contract_file: file.name
          }
        }
      };

      onUpdateOrder?.(updatedOrder);
      message.success(
        res?.message ||
          `Đã đính kèm bản scan hợp đồng [${file.name}] vào hồ sơ đơn hàng thành công!`
      );
    } catch (err) {
      console.error('Upload contract api error:', err);
      message.error(err.message || 'Lỗi khi tải tệp hợp đồng lên Cloudinary');
    } finally {
      setUploadingContract(false);
    }
  };

  // 3. Duyệt từng chứng từ — gom batch (120ms) & gửi tuần tự qua fast-path để vừa nhanh vừa không bao giờ mất/nhảy ngược trạng thái
  const releaseApproveGuard = (savedUpdatedAt = null) => {
    if (!approveGuardHeldRef.current) return;
    approveGuardHeldRef.current = false;
    setDocSyncGuard((g) => ({
      pendingSaves: Math.max(0, g.pendingSaves - 1),
      lastSavedAtMs: savedUpdatedAt
        ? Math.max(g.lastSavedAtMs, Date.parse(savedUpdatedAt) || Date.now())
        : g.lastSavedAtMs
    }));
  };

  const flushApproveQueue = async () => {
    if (approveInFlightRef.current) return;
    const keysToApprove = Array.from(pendingApproveKeysRef.current);
    if (keysToApprove.length === 0) {
      releaseApproveGuard();
      return;
    }
    pendingApproveKeysRef.current.clear();
    approveInFlightRef.current = true;

    const currentOrder = orderRef.current;
    const targetOrderId = currentOrder.id || currentOrder.order_id;

    try {
      const res = await orderApi.approveOrderDocumentKeys(targetOrderId, keysToApprove);
      const savedUpdatedAt = res?.order?.updated_at || new Date().toISOString();

      // Nếu trong lúc request đang bay, user vừa bấm thêm chứng từ khác -> tiếp tục xả hàng đợi trước khi sync cha
      if (pendingApproveKeysRef.current.size > 0) {
        approveInFlightRef.current = false;
        void flushApproveQueue();
        return;
      }

      // Hợp nhất trạng thái server trả về (giữ nguyên mọi key đã duyệt local)
      const serverDocs = Array.isArray(res?.documents) ? res.documents : documentsRef.current;
      const localApprovedKeys = new Set(
        documentsRef.current.filter((d) => d.status === 'APPROVED').map((d) => d.key)
      );
      const mergedDocs = serverDocs.map((d) =>
        localApprovedKeys.has(d.key) && d.status !== 'REJECTED'
          ? { ...d, status: 'APPROVED', reject_reason: null }
          : d
      );

      documentsRef.current = mergedDocs;
      setDocuments(mergedDocs);
      releaseApproveGuard(savedUpdatedAt);

      onUpdateOrder?.({
        ...orderRef.current,
        updated_at: savedUpdatedAt,
        documents: mergedDocs,
        web_workflow: res?.web_workflow || {
          ...(orderRef.current.web_workflow || {}),
          documents: mergedDocs
        }
      });
    } catch (e) {
      console.error('flushApproveQueue error:', e);
      releaseApproveGuard();
      message.error(e?.message || 'Lưu trạng thái duyệt chứng từ thất bại, vui lòng thử lại.');
    } finally {
      approveInFlightRef.current = false;
      if (pendingApproveKeysRef.current.size > 0) {
        void flushApproveQueue();
      }
    }
  };

  const handleApproveDoc = (docKey) => {
    // 1. Optimistic update ngay lập tức từ state mới nhất
    setDocuments((prev) => {
      const next = prev.map((d) =>
        d.key === docKey ? { ...d, status: 'APPROVED', reject_reason: null } : d
      );
      documentsRef.current = next;
      return next;
    });

    // 2. Giữ guard chống polling/response cũ ghi đè trong suốt quá trình lưu
    if (!approveGuardHeldRef.current) {
      approveGuardHeldRef.current = true;
      setDocSyncGuard((g) => ({ ...g, pendingSaves: g.pendingSaves + 1 }));
    }

    // 3. Gom các click liên tiếp trong 120ms thành 1 request tuần tự
    pendingApproveKeysRef.current.add(docKey);
    if (approveFlushTimerRef.current) {
      clearTimeout(approveFlushTimerRef.current);
    }
    approveFlushTimerRef.current = setTimeout(() => {
      approveFlushTimerRef.current = null;
      void flushApproveQueue();
    }, 120);
  };

  // 3b. Duyệt tất cả chứng từ (chỉ duyệt chứng từ, KHÔNG tự động chuyển sang hợp đồng)
  const handleApproveAllDocs = async () => {
    const currentDocs = documentsRef.current;
    const rejectedList = currentDocs.filter((d) => d.status === 'REJECTED');
    if (rejectedList.length > 0) {
      message.error(
        `Không thể duyệt tất cả vì đang có ${rejectedList.length} chứng từ bị TỪ CHỐI (${rejectedList.map((d) => d.name).join(', ')}).`
      );
      return;
    }

    const unuploaded = currentDocs.filter(
      (d) => !d.file || d.file === 'Chờ tải lên' || d.status === 'WAITING_UPLOAD'
    );
    if (unuploaded.length > 0) {
      message.warning(
        `Còn ${unuploaded.length} chứng từ chưa được tải tệp lên (${unuploaded.map((d) => d.name).join(', ')}). Vui lòng tải đủ tệp trước khi duyệt tất cả.`
      );
      return;
    }

    const keysToApprove = currentDocs
      .filter((d) => d.status !== 'APPROVED')
      .map((d) => d.key)
      .filter(Boolean);

    if (keysToApprove.length === 0) {
      message.info('Tất cả chứng từ đã được duyệt.');
      return;
    }

    // Hủy debounce lẻ nếu đang chờ và gom luôn vào batch duyệt tất cả
    if (approveFlushTimerRef.current) {
      clearTimeout(approveFlushTimerRef.current);
      approveFlushTimerRef.current = null;
    }
    pendingApproveKeysRef.current.clear();

    const previousDocs = currentDocs;
    const approvedDocs = currentDocs.map((d) => ({
      ...d,
      status: 'APPROVED',
      reject_reason: null
    }));

    documentsRef.current = approvedDocs;
    setDocuments(approvedDocs);
    setApprovingAllDocs(true);
    setDocSyncGuard((g) => ({ ...g, pendingSaves: g.pendingSaves + 1 }));

    try {
      const targetOrderId = orderRef.current.id || orderRef.current.order_id;
      const res = await orderApi.approveOrderDocumentKeys(targetOrderId, keysToApprove);
      const savedDocs = Array.isArray(res?.documents) ? res.documents : approvedDocs;
      const savedUpdatedAt = res?.order?.updated_at || new Date().toISOString();

      documentsRef.current = savedDocs;
      setDocuments(savedDocs);
      setDocSyncGuard((g) => ({
        pendingSaves: Math.max(0, g.pendingSaves - 1),
        lastSavedAtMs: Math.max(g.lastSavedAtMs, Date.parse(savedUpdatedAt) || Date.now())
      }));

      onUpdateOrder?.({
        ...orderRef.current,
        updated_at: savedUpdatedAt,
        documents: savedDocs,
        web_workflow: res?.web_workflow || {
          ...(orderRef.current.web_workflow || {}),
          documents: savedDocs
        }
      });
      message.success('Đã duyệt tất cả chứng từ! Bạn có thể bấm "Chuyển sang hợp đồng" để tiếp tục.');
    } catch (err) {
      console.error('handleApproveAllDocs error:', err);
      documentsRef.current = previousDocs;
      setDocuments(previousDocs);
      setDocSyncGuard((g) => ({ ...g, pendingSaves: Math.max(0, g.pendingSaves - 1) }));
      message.error(err?.message || 'Lỗi khi duyệt tất cả chứng từ');
    } finally {
      setApprovingAllDocs(false);
    }
  };

  const handleRejectDoc = (docKey) => {
    setRejectingDocKey(docKey);
    setRejectDocReason(
      'Chứng từ bị mờ hoặc thông tin chưa khớp, vui lòng tải lại tệp đúng quy định.'
    );
    setRejectDocModalOpen(true);
  };

  const handleConfirmRejectDoc = async () => {
    if (!rejectingDocKey) return;
    if (!rejectDocReason.trim()) {
      message.error('Vui lòng nhập lý do từ chối chứng từ để thông báo cho khách hàng!');
      return;
    }

    try {
      setSubmittingRejectDoc(true);
      const updated = documents.map((d) =>
        d.key === rejectingDocKey
          ? { ...d, status: 'REJECTED', reject_reason: rejectDocReason.trim() }
          : d
      );
      setDocuments(updated);

      const res = await orderApi.rejectOrderDocument(order.id || order.order_id, {
        doc_key: rejectingDocKey,
        reject_reason: rejectDocReason.trim(),
        documents: updated
      });

      onUpdateOrder?.({
        ...order,
        documents: res?.documents || updated,
        web_workflow: res?.web_workflow || {
          ...(order.web_workflow || {}),
          stage: 'DOCS_REJECTED',
          documents: updated
        }
      });

      setRejectDocModalOpen(false);
      setRejectingDocKey(null);
      message.warning(
        res?.message || 'Đã từ chối chứng từ và gửi email yêu cầu khách hàng tải lại tệp mới!'
      );
    } catch (err) {
      console.error('rejectOrderDocument error:', err);
      message.error(err.message || 'Lỗi khi từ chối chứng từ');
    } finally {
      setSubmittingRejectDoc(false);
    }
  };

  // 4. Bổ sung chứng từ tùy biến
  const handleAddCustomDoc = (docTitle) => {
    const title =
      typeof docTitle === 'string' && docTitle.trim()
        ? docTitle.trim()
        : (selectedSpecializedDoc || newDocName).trim();

    if (!title) {
      message.error('Vui lòng chọn hoặc nhập tên loại chứng từ cần bổ sung!');
      return;
    }

    if (documents.some((d) => d.name.toLowerCase() === title.toLowerCase())) {
      message.warning(`Chứng từ "${title}" đã có trong danh mục!`);
      return;
    }

    let docDesc = 'Chứng từ hồ sơ đối chiếu bổ sung theo yêu cầu';
    let catName = 'Chứng từ bổ sung';
    for (const cat of SPECIALIZED_CARGO_CATEGORIES) {
      const match = cat.specializedDocs.find((d) => d.name === title);
      if (match) {
        docDesc = match.description;
        catName = cat.categoryName;
        break;
      }
    }

    const slug =
      title
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '')
        .slice(0, 24) || 'doc';
    let suffix = documents.length + 1;
    let newKey = `custom-doc-${suffix}-${slug}`;
    while (documents.some((d) => d.key === newKey)) {
      suffix += 1;
      newKey = `custom-doc-${suffix}-${slug}`;
    }
    const newDoc = {
      key: newKey,
      name: title,
      description: docDesc,
      file: 'Chờ tải lên',
      status: 'WAITING_UPLOAD',
      size: '-',
      uploadDate: '-',
      isBasic: false,
      isCustom: true,
      categoryName: catName
    };

    const previous = documents;
    const updated = [...documents, newDoc];
    setNewDocName('');
    setSelectedSpecializedDoc('');
    persistDocumentList(updated, previous, `Đã thêm mục chứng từ mới: "${newDoc.name}"`);
  };

  const handleApplyAssistantRecommendations = (recommendedList) => {
    const previous = documents;
    const hasFile = (d) => d && d.file && d.file !== 'Chờ tải lên';
    const usedExistingKeys = new Set();

    const merged = recommendedList.map((rec) => {
      const exist = documents.find((p) => p.name === rec.name);
      if (!hasFile(exist) || usedExistingKeys.has(exist.key)) return { doc: rec, fromExisting: false };
      usedExistingKeys.add(exist.key);
      // Giữ nguyên key + tệp đã tải để không mất file và không vi phạm khóa chứng từ đã duyệt.
      return { fromExisting: true, doc: {
        ...rec,
        key: exist.key,
        file: exist.file,
        file_url: exist.file_url,
        file_data: exist.file_data,
        size: exist.size,
        uploadDate: exist.uploadDate,
        status: exist.status,
        reject_reason: exist.reject_reason ?? null
      } };
    });

    // Chứng từ đã có tệp nhưng không nằm trong gợi ý mới: giữ lại, không xóa ngầm.
    const keptUploaded = documents
      .filter((d) => hasFile(d) && !usedExistingKeys.has(d.key))
      .map((d) => ({ doc: d, fromExisting: true }));

    // Bảo đảm key duy nhất: key của chứng từ cũ luôn giữ nguyên,
    // mục gợi ý mới trùng key thì được đổi key.
    const entries = [...merged, ...keptUploaded];
    const reservedKeys = new Set(entries.filter((e) => e.fromExisting).map((e) => e.doc.key));
    const seen = new Set(reservedKeys);
    const updated = entries.map(({ doc, fromExisting }, idx) => {
      if (fromExisting) return doc;
      const baseKey = doc.key || 'doc-ai';
      let key = baseKey;
      let n = idx + 1;
      while (seen.has(key)) {
        key = `${baseKey}-${n}`;
        n += 1;
      }
      seen.add(key);
      return key === doc.key ? doc : { ...doc, key };
    });

    persistDocumentList(updated, previous, 'Đã cập nhật danh mục chứng từ từ Trợ lý AI!');
  };

  const handleDeleteCustomDoc = (docKey) => {
    const target = documents.find((d) => d.key === docKey);
    if (!target) return;
    if (String(target.status || '').toUpperCase() === 'APPROVED') {
      message.warning(`Chứng từ "${target.name}" đã được duyệt, không thể xóa.`);
      return;
    }
    const previous = documents;
    const updated = documents.filter((d) => d.key !== docKey);
    persistDocumentList(updated, previous, 'Đã xóa mục chứng từ.');
  };

  // 5. Chuyển sang bước Hợp đồng (chỉ thực hiện khi TẤT CẢ chứng từ đã được duyệt)
  const handleConfirmAllDocuments = async () => {
    const currentDocs = documentsRef.current;
    const rejectedList = currentDocs.filter((d) => d.status === 'REJECTED');
    if (rejectedList.length > 0) {
      message.error(
        `Không thể chuyển sang hợp đồng vì đang có ${rejectedList.length} chứng từ bị TỪ CHỐI (${rejectedList.map((d) => d.name).join(', ')}).`
      );
      return;
    }

    const unapprovedList = currentDocs.filter((d) => d.status !== 'APPROVED');
    if (unapprovedList.length > 0) {
      message.warning(
        `Vui lòng duyệt tất cả chứng từ trước khi chuyển sang hợp đồng (còn ${unapprovedList.length} chứng từ chưa duyệt).`
      );
      return;
    }

    // Nếu vẫn còn batch duyệt lẻ đang chờ flush thì xả xong trước
    if (approveFlushTimerRef.current) {
      clearTimeout(approveFlushTimerRef.current);
      approveFlushTimerRef.current = null;
    }
    if (pendingApproveKeysRef.current.size > 0) {
      await flushApproveQueue();
    }

    const isWebOrder = order.source === 'HOMEPAGE' || order.source === 'Web';

    try {
      setConfirmingDocs(true);
      if (isWebOrder) {
        const res = await orderApi.approveWebOrderDocuments(
          order.id || order.order_id,
          currentDocs
        );

        const nextStatus =
          res?.order?.status ||
          res?.status ||
          (order.contract_uploaded ? 'READY_FOR_PLANNING' : order.status);

        const updatedOrder = {
          ...order,
          status: nextStatus,
          document_status: 'APPROVED',
          documents: currentDocs,
          web_workflow: res?.web_workflow || {
            ...(order.web_workflow || {}),
            stage: 'DOCS_APPROVED',
            documents: currentDocs,
            approved_documents: currentDocs
          }
        };

        onUpdateOrder?.(updatedOrder);
        message.success(
          res?.message || 'Đã chuyển đơn hàng sang bước Hợp đồng vận tải!'
        );
        onMovedToContract?.();
      } else {
        const res = await orderApi.confirmOrder(order.id || order.order_id, currentAgreedPrice);
        const nextStatus =
          res?.order?.status ||
          res?.status ||
          (order.contract_uploaded ? 'READY_FOR_PLANNING' : order.status);
        const updatedOrder = {
          ...order,
          status: nextStatus,
          document_status: 'APPROVED',
          documents: currentDocs,
          web_workflow: {
            ...(order.web_workflow || {}),
            stage: 'DOCS_APPROVED',
            documents: currentDocs,
            approved_documents: currentDocs
          }
        };
        onUpdateOrder?.(updatedOrder);
        message.success(res?.message || 'Đã chuyển đơn hàng sang bước Hợp đồng vận tải!');
        onMovedToContract?.();
      }
    } catch (err) {
      console.error(err);
      message.error(err.message || 'Lỗi khi chuyển sang bước Hợp đồng trên máy chủ');
    } finally {
      setConfirmingDocs(false);
    }
  };

  return {
    documents,
    setDocuments,
    hasRejectedDocs,
    allDocsApproved,
    isDocsApprovedStage,
    confirmingDocs,
    approvingAllDocs,
    rejectDocModalOpen,
    setRejectDocModalOpen,
    rejectingDocKey,
    setRejectingDocKey,
    rejectDocReason,
    setRejectDocReason,
    submittingRejectDoc,
    contractUploaded,
    uploadingContract,
    newDocName,
    setNewDocName,
    selectedSpecializedDoc,
    setSelectedSpecializedDoc,
    fileInputRef,
    contractInputRef,
    triggerUploadDoc,
    handleFileChange,
    handleContractFileChange,
    handleApproveDoc,
    handleApproveAllDocs,
    handleRejectDoc,
    handleConfirmRejectDoc,
    handleAddCustomDoc,
    handleApplyAssistantRecommendations,
    handleDeleteCustomDoc,
    handleConfirmAllDocuments
  };
}
