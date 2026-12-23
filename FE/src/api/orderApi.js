import { fetchWithAuth, fetchWithoutAuth } from './apiClient';

const ORDERS_CACHE_TTL_MS = 15000;
const ordersCache = new Map();
const inFlightOrdersRequests = new Map();

const getOrdersCacheKey = (params = {}) =>
  params?.dispatcher_id ? `disp_${params.dispatcher_id}` : 'all';

const invalidateOrdersCache = () => {
  ordersCache.clear();
};

export const orderApi = {
  invalidateOrdersCache,

  getCachedOrders: (params = {}) => {
    const entry = ordersCache.get(getOrdersCacheKey(params));
    return entry ? entry.orders : null;
  },

  // 1. Lấy danh sách toàn bộ đơn hàng từ Backend Supabase (có cache ngắn hạn & chống gọi trùng)
  getAllOrders: async (params = {}) => {
    const cacheKey = getOrdersCacheKey(params);
    const force = Boolean(params?.force);
    const silent = Boolean(params?.silent);
    const cached = ordersCache.get(cacheKey);
    if (!force && cached && Date.now() - cached.updatedAt < ORDERS_CACHE_TTL_MS) {
      return cached.orders;
    }

    // force = cần dữ liệu mới sau khi vừa ghi: không dùng lại request đã bắt đầu trước đó (có thể là bản cũ).
    if (!force && inFlightOrdersRequests.has(cacheKey)) {
      return inFlightOrdersRequests.get(cacheKey);
    }

    const requestPromise = (async () => {
      try {
        const queryStr = params?.dispatcher_id ? `?dispatcher_id=${params.dispatcher_id}` : '';
        const fetchOpts = params?.signal ? { signal: params.signal } : {};
        const data = await fetchWithAuth(`/orders${queryStr}`, fetchOpts);
        const orders = data.orders || [];
        ordersCache.set(cacheKey, { orders, updatedAt: Date.now() });
        return orders;
      } catch (error) {
        if (!silent && error?.name !== 'AbortError') {
          console.warn('orderApi.getAllOrders warn:', error?.message || error);
        }
        throw error;
      } finally {
        if (inFlightOrdersRequests.get(cacheKey) === requestPromise) {
          inFlightOrdersRequests.delete(cacheKey);
        }
      }
    })();

    inFlightOrdersRequests.set(cacheKey, requestPromise);
    return requestPromise;
  },

  // 2. Khách hàng gửi yêu cầu tư vấn & báo giá từ Homepage
  createConsultationOrder: async (orderData) => {
    try {
      const data = await fetchWithoutAuth('/orders/consultation', {
        method: 'POST',
        body: JSON.stringify(orderData)
      });
      invalidateOrdersCache();
      return data.order;
    } catch (error) {
      console.error('orderApi.createConsultationOrder Error:', error);
      throw error;
    }
  },

  // 3. Điều phối viên tạo đơn trực tiếp
  createDirectOrder: async (orderData) => {
    try {
      const data = await fetchWithAuth('/orders', {
        method: 'POST',
        body: JSON.stringify(orderData)
      });
      invalidateOrdersCache();
      return data.order;
    } catch (error) {
      console.error('orderApi.createDirectOrder Error:', error);
      throw error;
    }
  },

  // 4. Chốt giá cước thỏa thuận & Phương án xe (hoặc Chốt lại giá kèm lý do điều chỉnh)
  updateAgreedPrice: async (orderId, agreedPrice, adjustmentReason = '', extraOptions = {}) => {
    try {
      const data = await fetchWithoutAuth(`/orders/${orderId}/price`, {
        method: 'PATCH',
        body: JSON.stringify({
          agreed_price: agreedPrice,
          adjustment_reason: adjustmentReason,
          proposed_vehicle_type: extraOptions.proposed_vehicle_type || null,
          vehicle_analysis_note: extraOptions.vehicle_analysis_note || null,
          ...(extraOptions.request_split_trucks !== undefined
            ? { request_split_trucks: Boolean(extraOptions.request_split_trucks) }
            : {}),
          ...(extraOptions.split_details !== undefined
            ? { split_details: extraOptions.split_details }
            : {})
        })
      });
      invalidateOrdersCache();
      return data;
    } catch (error) {
      console.error('orderApi.updateAgreedPrice Error:', error);
      throw error;
    }
  },

  // 5. Xác nhận đơn hàng (chuyển sang READY_FOR_PLANNING)
  confirmOrder: async (orderId, agreedPrice) => {
    try {
      const data = await fetchWithoutAuth(`/orders/${orderId}/confirm`, {
        method: 'PATCH',
        body: JSON.stringify({ agreed_price: agreedPrice })
      });
      invalidateOrdersCache();
      return data.order;
    } catch (error) {
      console.error('orderApi.confirmOrder Error:', error);
      throw error;
    }
  },

  // 6. Gán xe & lập chuyến (chuyển sang ASSIGNED)
  assignTrip: async (orderId) => {
    try {
      const data = await fetchWithoutAuth(`/orders/${orderId}/assign`, {
        method: 'POST'
      });
      invalidateOrdersCache();
      return data.order;
    } catch (error) {
      console.error('orderApi.assignTrip Error:', error);
      throw error;
    }
  },

  // 7a. Gợi ý phí hủy đơn từ BE (BUG-SYS-51)
  getCancellationFeeSuggestion: async (orderId) => {
    return fetchWithoutAuth(`/orders/${orderId}/cancellation-fee-suggestion`);
  },

  // 7. Hủy đơn hàng (chuyển sang CANCELLED)
  cancelOrder: async (orderId, { cancellation_reason, cancellation_fee }) => {
    const data = await fetchWithoutAuth(`/orders/${orderId}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ cancellation_reason, cancellation_fee })
    });
    invalidateOrdersCache();
    return data.order;
  },

  // 8. Đóng đơn hàng (chuyển sang CLOSED)
  closeOrder: async (orderId, payload = {}) => {
    try {
      const data = await fetchWithoutAuth(`/orders/${orderId}/close`, {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      invalidateOrdersCache();
      return data.order;
    } catch (error) {
      console.error('orderApi.closeOrder Error:', error);
      throw error;
    }
  },

  // 8b. Điều tài xế chở hàng bị từ chối về Kho ALS hoặc xác nhận đã hạ hàng tại kho ALS & đóng đơn
  redirectToAlsWarehouse: async (orderId, { location_id = null, warehouse_name = '', close_immediately = false, note = '' } = {}) => {
    const data = await fetchWithoutAuth(`/orders/${orderId}/redirect-warehouse`, {
      method: 'POST',
      body: JSON.stringify({
        location_id,
        warehouse_name,
        close_immediately,
        note
      })
    });
    return data;
  },

  // 8b.0 Lấy gợi ý phí chờ xe sau 17:00 theo hợp đồng khách hàng
  getWaitingFeeEstimate: async (orderId) => {
    const data = await fetchWithoutAuth(`/orders/${orderId}/waiting-fee-estimate`);
    return data;
  },

  // 8b.1 Chuyển đơn sang Chờ thông quan (xe & tài xế chờ tại điểm lấy hàng)
  putOrderOnCustomsHold: async (orderId, payload = {}) => {
    const data = await fetchWithoutAuth(`/orders/${orderId}/customs-hold`, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return data;
  },

  // 8b.2 Tiếp tục đơn từ Chờ thông quan / Chờ giao tại kho khách hoặc ghi nhận phụ phí chờ & phụ cấp tài xế
  resumeOrderFromHold: async (orderId, payload = {}) => {
    const data = await fetchWithoutAuth(`/orders/${orderId}/resume-from-hold`, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return data;
  },

  // 8c. Lấy danh sách hệ thống kho ALS
  getAlsWarehouses: async () => {
    try {
      const data = await fetchWithoutAuth('/orders/public-locations');
      return data.locations || [];
    } catch (error) {
      console.warn('orderApi.getAlsWarehouses fallback:', error);
      return [];
    }
  },

  // 9. Khách hàng: Lấy chi tiết đơn hàng qua Token bí mật gửi qua Gmail
  // scope='documents': bản rút gọn cho trang nộp chứng từ (BE bỏ truy vấn sự cố / bồi thường)
  getOrderByToken: async (token, view = 'portal', { silent = false, scope = '' } = {}) => {
    try {
      const scopeQuery = scope ? `&scope=${encodeURIComponent(scope)}` : '';
      const data = await fetchWithoutAuth(`/orders/customer-view/${encodeURIComponent(token)}?view=${encodeURIComponent(view)}${scopeQuery}`);
      return data.order;
    } catch (error) {
      if (!silent) {
        console.error('orderApi.getOrderByToken Error:', error);
      }
      throw error;
    }
  },

  // 9b. Khách hàng: Tra cứu đơn hàng 2FA + Captcha tại Trang chủ (Mã đơn + SĐT/Email - BR-24)
  // Trả về { order } — chỉ trạng thái và mốc hành trình (BR-24)
  publicQuickLookupOrder: async ({ order_code, contact, captcha_code, captcha_token }) => {
    try {
      const data = await fetchWithoutAuth('/orders/public-quick-lookup', {
        method: 'POST',
        body: JSON.stringify({ order_code, contact, captcha_code, captcha_token })
      });
      return { order: data.order };
    } catch (error) {
      console.error('orderApi.publicQuickLookupOrder Error:', error);
      throw error;
    }
  },

  // 9b. Khách hàng: Gửi link trang theo dõi (có ô khiếu nại) về email đã lưu, dùng vé do tra cứu nhanh cấp
  requestTrackingLinkEmail: async (ticket) => {
    try {
      return await fetchWithoutAuth('/orders/public-lookup/tracking-link', {
        method: 'POST',
        body: JSON.stringify({ ticket })
      });
    } catch (error) {
      console.error('orderApi.requestTrackingLinkEmail Error:', error);
      throw error;
    }
  },

  // 10. Khách hàng: Đồng ý chốt giá cước thỏa thuận
  customerAgreeOrderPrice: async (token) => {
    try {
      const data = await fetchWithoutAuth(`/orders/customer-agree/${token}`, {
        method: 'POST',
        body: JSON.stringify({ agreed: true })
      });
      return data;
    } catch (error) {
      console.error('orderApi.customerAgreeOrderPrice Error:', error);
      throw error;
    }
  },

  // 11. Khách hàng: Tải lên hồ sơ chứng từ liên quan
  customerUploadDocuments: async (token, documents) => {
    try {
      const data = await fetchWithoutAuth(`/orders/customer-upload-docs/${token}`, {
        method: 'POST',
        body: JSON.stringify({ documents })
      });
      return data;
    } catch (error) {
      console.error('orderApi.customerUploadDocuments Error:', error);
      throw error;
    }
  },

  // 11a. Khách hàng: Gửi yêu cầu bồi thường thiệt hại hàng hóa từ Tracking Page (BR-59)
  submitGuestClaim: async (token, payload) => {
    try {
      const data = await fetchWithoutAuth(`/orders/customer-claim/${encodeURIComponent(token)}`, {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      return data;
    } catch (error) {
      console.error('orderApi.submitGuestClaim Error:', error);
      throw error;
    }
  },

  // 11b. Khách hàng: Xác nhận đã nhận tiền bồi thường trên Tracking Page (BF-04)
  confirmGuestClaimPayment: async (token, claimId) => {
    try {
      const data = await fetchWithoutAuth(`/orders/customer-confirm-claim/${encodeURIComponent(token)}`, {
        method: 'POST',
        body: JSON.stringify({ claim_id: claimId })
      });
      return data;
    } catch (error) {
      console.error('orderApi.confirmGuestClaimPayment Error:', error);
      throw error;
    }
  },

  // Khách bổ sung hồ sơ bồi thường (nội dung + ảnh) khi hồ sơ còn chờ thẩm định
  supplementGuestClaim: async (token, claimId, payload) => {
    try {
      return await fetchWithoutAuth(
        `/orders/customer-claim/${encodeURIComponent(token)}/${encodeURIComponent(claimId)}/supplement`,
        { method: 'POST', body: JSON.stringify(payload) }
      );
    } catch (error) {
      console.error('orderApi.supplementGuestClaim Error:', error);
      throw error;
    }
  },

  // 11b. Điều phối viên: Từ chối 1 chứng từ & tự động gửi email yêu cầu khách tải lại
  rejectOrderDocument: async (orderId, { doc_key, reject_reason, documents }) => {
    try {
      const data = await fetchWithoutAuth(`/orders/${orderId}/reject-document`, {
        method: 'POST',
        body: JSON.stringify({ doc_key, reject_reason, documents })
      });
      return data;
    } catch (error) {
      console.error('orderApi.rejectOrderDocument Error:', error);
      throw error;
    }
  },

  // 12. Điều phối viên: Kiểm duyệt toàn bộ chứng từ của đơn hàng
  approveWebOrderDocuments: async (orderId, approvedDocuments) => {
    try {
      const data = await fetchWithoutAuth(`/orders/${orderId}/approve-web-docs`, {
        method: 'POST',
        body: JSON.stringify({ approved_documents: approvedDocuments })
      });
      return data;
    } catch (error) {
      console.error('orderApi.approveWebOrderDocuments Error:', error);
      throw error;
    }
  },

  // 14. Điều phối viên: Tải lên tệp hợp đồng đã scan (PDF)
  uploadContractFile: async (orderId, { file_name, file_data, file_size }) => {
    try {
      const data = await fetchWithoutAuth(`/orders/${orderId}/contract-file`, {
        method: 'POST',
        body: JSON.stringify({ file_name, file_data, file_size })
      });
      return data;
    } catch (error) {
      console.error('orderApi.uploadContractFile Error:', error);
      throw error;
    }
  },

  // 14a. Khách hàng: Tải lên tệp hợp đồng đã ký (PDF) qua token công khai
  customerUploadContractFile: async (token, payload) => {
    try {
      const data = await fetchWithoutAuth(`/orders/public/${encodeURIComponent(token)}/contract-file`, {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      return data;
    } catch (error) {
      console.error('orderApi.customerUploadContractFile Error:', error);
      throw error;
    }
  },

  // 14b. Gửi email hợp đồng vận tải chính thức kèm điều khoản bổ sung & thông tin điều chỉnh cho khách hàng
  sendContractToCustomer: async (orderId, { custom_terms = [], contract_details = {}, pdf_base64 = null } = {}) => {
    try {
      const data = await fetchWithoutAuth(`/orders/${orderId}/send-contract`, {
        method: 'POST',
        body: JSON.stringify({ custom_terms, contract_details, pdf_base64 })
      });
      return data;
    } catch (error) {
      console.error('orderApi.sendContractToCustomer Error:', error);
      throw error;
    }
  },

  // 14c. Xác nhận đã nhận bản cứng hợp đồng gốc có dấu đỏ qua bưu điện/chuyển phát
  confirmHardcopyContractReceived: async (orderId, { received = true, notes = '', postal_code = '' } = {}) => {
    try {
      const data = await fetchWithoutAuth(`/orders/${orderId}/hardcopy-contract`, {
        method: 'PATCH',
        body: JSON.stringify({ received, notes, received_notes: notes, postal_code })
      });
      return data;
    } catch (error) {
      console.error('orderApi.confirmHardcopyContractReceived Error:', error);
      throw error;
    }
  },

  // 15. Điều phối viên: Lưu danh mục chứng từ vào hồ sơ đơn hàng
  uploadOrderDocuments: async (orderId, documents, stage = null) => {
    try {
      const payload = { documents };
      if (stage) payload.stage = stage;
      const data = await fetchWithoutAuth(`/orders/${orderId}/documents`, {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      invalidateOrdersCache();
      return data;
    } catch (error) {
      console.error('orderApi.uploadOrderDocuments Error:', error);
      throw error;
    }
  },

  // 15b. Điều phối viên: Duyệt nhanh 1 hoặc nhiều chứng từ theo key (nhẹ, chống race condition)
  approveOrderDocumentKeys: async (orderId, docKeys = []) => {
    try {
      const data = await fetchWithoutAuth(`/orders/${orderId}/documents`, {
        method: 'POST',
        body: JSON.stringify({ approve_doc_keys: docKeys })
      });
      invalidateOrdersCache();
      return data;
    } catch (error) {
      console.error('orderApi.approveOrderDocumentKeys Error:', error);
      throw error;
    }
  },

  // 17. Tách đơn hàng lớn sang nhiều xe nhỏ
  splitOrder: async (orderId, splitData) => {
    try {
      const data = await fetchWithoutAuth(`/orders/${orderId}/split`, {
        method: 'POST',
        body: JSON.stringify(splitData)
      });
      return data;
    } catch (error) {
      console.error('orderApi.splitOrder Error:', error);
      throw error;
    }
  },

  // 16. Xuất hóa đơn GTGT điện tử bàn giao cho Kế toán thu nợ
  issueInvoice: async (orderId, invoiceData) => {
    try {
      const data = await fetchWithoutAuth(`/orders/${orderId}/issue-invoice`, {
        method: 'PATCH',
        body: JSON.stringify(invoiceData)
      });
      return data;
    } catch (error) {
      console.error('orderApi.issueInvoice Error:', error);
      throw error;
    }
  },

  // 17. Khách hàng: Lấy danh sách điểm kho bãi công khai (Public)
  getPublicLocations: async () => {
    try {
      const data = await fetchWithoutAuth('/orders/public-locations');
      return data.locations || [];
    } catch (error) {
      return [];
    }
  },

  // 18. Khách hàng: Lấy mã Captcha cho tra cứu nhanh đơn hàng trên Trang chủ (Public)
  getPublicCaptcha: async () => {
    return fetchWithoutAuth('/orders/public-captcha');
  },

  // 21. Điều phối viên: Cập nhật trạng thái đơn hàng đã giao Vendor thủ công (BF-02/BF-03)
  updateVendorOrderStatus: async (orderId, payload) => {
    const data = await fetchWithoutAuth(`/orders/${orderId}/vendor-status`, {
      method: 'PATCH',
      body: JSON.stringify(payload)
    });
    invalidateOrdersCache();
    return data;
  },

  // 22. Điều phối viên: Ghi nhận phụ phí phát sinh vào đơn hàng (BR-11/BR-23)
  addOrderExtraFee: async (orderId, payload) => {
    const data = await fetchWithoutAuth(`/orders/${orderId}/extra-fees`, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    invalidateOrdersCache();
    return data;
  }
};
