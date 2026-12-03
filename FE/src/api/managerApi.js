import { fetchWithAuth } from './apiClient';

const getCurrentMonthPeriod = () =>
  new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 7);

export const managerApi = {
  // 1. Thống kê Dashboard (Screen 16: Hybrid BI Overview)
  getDashboardStats: async (period = getCurrentMonthPeriod(), options = {}) => {
    try {
      const params = new URLSearchParams({ period: period || 'ALL' });
      if (options?.refresh) params.set('refresh', '1');
      const data = await fetchWithAuth(`/manager/dashboard/overview?${params.toString()}`);
      return data;
    } catch (error) {
      console.warn('managerApi.getDashboardStats Notice:', error.message || error);
      throw error;
    }
  },

  // Báo cáo hiệu suất tài xế
  getDriverPerformance: async (period, options = {}) => {
    try {
      const params = new URLSearchParams();
      if (period) params.set('period', period);
      if (options?.refresh) params.set('refresh', '1');
      const qs = params.toString();
      const url = `/manager/drivers/performance${qs ? `?${qs}` : ''}`;
      const data = await fetchWithAuth(url);
      return data;
    } catch (error) {
      console.warn('managerApi.getDriverPerformance Notice:', error.message || error);
      throw error;
    }
  },

  // Bảng lương tài xế nháp (thử nghiệm — SRS_PLAN G49)
  getDriverPayroll: async (period, options = {}) => {
    const params = new URLSearchParams({ period });
    if (options?.refresh) params.set('refresh', '1');
    return fetchWithAuth(`/manager/payroll?${params.toString()}`);
  },

  updatePayrollPolicy: async (policy) => {
    return fetchWithAuth('/manager/payroll/policy', {
      method: 'PUT',
      body: JSON.stringify({ policy })
    });
  },

  // 2. Lấy danh sách đội xe & tài xế
  getVehicles: async () => {
    try {
      const data = await fetchWithAuth('/manager/vehicles');
      return data;
    } catch (error) {
      console.error('managerApi.getVehicles Error:', error);
      throw error;
    }
  },

  // Thêm mới hồ sơ tài xế
  createDriver: async (driverData) => {
    try {
      const data = await fetchWithAuth('/manager/drivers', {
        method: 'POST',
        body: JSON.stringify(driverData)
      });
      return data;
    } catch (error) {
      if (!error?.status || error.status >= 500) console.error('managerApi.createDriver Error:', error);
      throw error;
    }
  },

  // Lấy danh sách tài xế đội xe
  getFleetDrivers: async () => {
    try {
      const data = await fetchWithAuth('/manager/vehicles');
      return data.drivers || [];
    } catch (error) {
      console.error('managerApi.getFleetDrivers Error:', error);
      return [];
    }
  },

  // 3. Lấy danh sách đơn hàng & điều phối viên
  getOrders: async () => {
    try {
      const data = await fetchWithAuth('/manager/orders');
      return data;
    } catch (error) {
      console.error('managerApi.getOrders Error:', error);
      throw error;
    }
  },

  // Chuyển giao đơn hàng
  reassignOrder: async (orderId, newDispatcherId, reason) => {
    try {
      const data = await fetchWithAuth(`/manager/orders/${orderId}/reassign`, {
        method: 'PATCH',
        body: JSON.stringify({ newDispatcherId, reason })
      });
      return data;
    } catch (error) {
      console.error('managerApi.reassignOrder Error:', error);
      throw error;
    }
  },

  // Dữ liệu báo cáo đơn đã giao thành công (xuất Excel cho kế toán). from/to: "YYYY-MM-DD"
  getDeliveredOrdersReport: async ({ from, to, dispatcherId, unpaidOnly = false } = {}) => {
    const params = new URLSearchParams();
    if (from && to) {
      params.set('from', from);
      params.set('to', to);
    }
    if (dispatcherId) params.set('dispatcher_id', String(dispatcherId));
    if (unpaidOnly) params.set('unpaid_only', '1');
    const qs = params.toString();
    try {
      return await fetchWithAuth(`/manager/orders/delivered-report${qs ? `?${qs}` : ''}`);
    } catch (error) {
      console.error('managerApi.getDeliveredOrdersReport Error:', error);
      throw error;
    }
  },

  // File kế toán gửi lại: đọc thử (không ghi) và ghi nhận nghiệm thu / thu tiền vào từng đơn
  previewAccountingFile: async (rows) =>
    fetchWithAuth('/manager/orders/accounting-file/preview', { method: 'POST', body: JSON.stringify({ rows }) }),

  applyAccountingFile: async (payload) =>
    fetchWithAuth('/manager/orders/accounting-file/apply', { method: 'POST', body: JSON.stringify(payload) }),

  // Xem chi tiết đơn hàng chỉ đọc
  getOrderDetail: async (orderId) => {
    try {
      const data = await fetchWithAuth(`/manager/orders/${orderId}`);
      return data.order;
    } catch (error) {
      console.error('managerApi.getOrderDetail Error:', error);
      throw error;
    }
  },

  // 4. NHÓM 6: NHÀ XE ĐỐI TÁC & HỢP ĐỒNG
  getVendors: async (status = 'ALL') => {
    try {
      const endpoint = status !== 'ALL' ? `/manager/vendors?status=${status}`: '/manager/vendors';
      const data = await fetchWithAuth(endpoint);
      return data;
    } catch (error) {
      console.error('managerApi.getVendors Error:', error);
      throw error;
    }
  },

  createVendor: async (vendorData) => {
    try {
      const data = await fetchWithAuth('/manager/vendors', {
        method: 'POST',
        body: JSON.stringify(vendorData)
      });
      return data;
    } catch (error) {
      console.error('managerApi.createVendor Error:', error);
      throw error;
    }
  },

  updateVendor: async (id, vendorData) => {
    try {
      const data = await fetchWithAuth(`/manager/vendors/${id}`, {
        method: 'PUT',
        body: JSON.stringify(vendorData)
      });
      return data;
    } catch (error) {
      console.error('managerApi.updateVendor Error:', error);
      throw error;
    }
  },

  updateVendorStatus: async (id, status) => {
    try {
      const data = await fetchWithAuth(`/manager/vendors/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status })
      });
      return data;
    } catch (error) {
      console.error('managerApi.updateVendorStatus Error:', error);
      throw error;
    }
  },

  // Phê duyệt nhà xe (alias)
  approveVendor: async (vendorId) => {
    try {
      const data = await fetchWithAuth(`/manager/vendors/${vendorId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'APPROVED' })
      });
      return data;
    } catch (error) {
      console.error('managerApi.approveVendor Error:', error);
      throw error;
    }
  },

  // Tra cứu hợp đồng vận tải Read-only
  getContracts: async () => {
    try {
      const data = await fetchWithAuth('/manager/contracts');
      return data;
    } catch (error) {
      console.error('managerApi.getContracts Error:', error);
      throw error;
    }
  },

  // Tra cứu địa điểm kho bãi Read-only
  getLocations: async () => {
    try {
      const data = await fetchWithAuth('/manager/locations');
      return data;
    } catch (error) {
      console.error('managerApi.getLocations Error:', error);
      throw error;
    }
  },

  // 5. NHÓM 4: SỰ CỐ LỚN & KHIẾU NẠI BỒI THƯỜNG
  getIncidents: async (params = {}) => {
    try {
      const query = new URLSearchParams(params).toString();
      const endpoint = query ? `/manager/incidents?${query}`: '/manager/incidents';
      const data = await fetchWithAuth(endpoint);
      return data;
    } catch (error) {
      console.error('managerApi.getIncidents Error:', error);
      throw error;
    }
  },

  getIncidentById: async (id) => {
    try {
      const data = await fetchWithAuth(`/manager/incidents/${id}`);
      return data.incident;
    } catch (error) {
      console.error('managerApi.getIncidentById Error:', error);
      throw error;
    }
  },

  resolveIncident: async (id, { fault, compensation_amount, resolution_note }) => {
    try {
      const data = await fetchWithAuth(`/manager/incidents/${id}/resolve`, {
        method: 'POST',
        body: JSON.stringify({ fault, compensation_amount, resolution_note })
      });
      return data;
    } catch (error) {
      console.error('managerApi.resolveIncident Error:', error);
      throw error;
    }
  },

  decideIncidentCompensation: async (id, payload) => {
    try {
      const data = await fetchWithAuth(`/manager/incidents/${id}/decide`, {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      return data;
    } catch (error) {
      console.error('managerApi.decideIncidentCompensation Error:', error);
      throw error;
    }
  },

  closeIncidentCase: async (id, payload) => {
    try {
      const data = await fetchWithAuth(`/manager/incidents/${id}/close`, {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      return data;
    } catch (error) {
      console.error('managerApi.closeIncidentCase Error:', error);
      throw error;
    }
  },

  getTripReplay: async (tripId) => {
    try {
      const data = await fetchWithAuth(`/manager/trips/${tripId}/replay`);
      return data;
    } catch (error) {
      console.warn('managerApi.getTripReplay warn:', error?.message);
      throw error;
    }
  },

  // 6. NHÓM 7: QUẢN LÝ TIN TỨC
  getBlogs: async (params = {}) => {
    const query = new URLSearchParams(params).toString();
    const endpoint = query ? `/manager/blogs?${query}` : '/manager/blogs';
    return await fetchWithAuth(endpoint);
  },

  createBlog: async (blogData) => {
    return await fetchWithAuth('/manager/blogs', {
      method: 'POST',
      body: JSON.stringify(blogData)
    });
  },

  updateBlog: async (blogId, blogData) => {
    return await fetchWithAuth(`/manager/blogs/${blogId}`, {
      method: 'PUT',
      body: JSON.stringify(blogData)
    });
  },

  updateBlogStatus: async (blogId, status) => {
    return await fetchWithAuth(`/manager/blogs/${blogId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status })
    });
  },

  approveBlog: async (blogId) => {
    return await fetchWithAuth(`/manager/blogs/${blogId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'PUBLISHED' })
    });
  },

  deleteBlog: async (blogId) => {
    return await fetchWithAuth(`/manager/blogs/${blogId}`, {
      method: 'DELETE'
    });
  },

  // 7. Quản lý Tài khoản Nhân sự (Dispatcher & Driver) -  & 
  getStaffAccounts: async (params = {}) => {
    try {
      const query = new URLSearchParams();
      if (params.search) query.append('search', params.search);
      if (params.role && params.role !== 'ALL') query.append('role', params.role);
      if (params.status && params.status !== 'ALL') query.append('status', params.status);

      const qs = query.toString();
      const url = `/manager/accounts${qs ? `?${qs}`: ''}`;
      const data = await fetchWithAuth(url);
      return data;
    } catch (error) {
      console.error('managerApi.getStaffAccounts Error:', error);
      throw error;
    }
  },

  getStaffAccountById: async (id) => {
    try {
      const data = await fetchWithAuth(`/manager/accounts/${id}`);
      return data.account;
    } catch (error) {
      console.error('managerApi.getStaffAccountById Error:', error);
      throw error;
    }
  },

  createStaffAccount: async (payload) => {
    try {
      const data = await fetchWithAuth('/manager/accounts', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      return data;
    } catch (error) {
      console.error('managerApi.createStaffAccount Error:', error);
      throw error;
    }
  },

  updateStaffAccount: async (id, payload) => {
    try {
      const data = await fetchWithAuth(`/manager/accounts/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload)
      });
      return data;
    } catch (error) {
      console.error('managerApi.updateStaffAccount Error:', error);
      throw error;
    }
  },

  toggleStaffAccountStatus: async (id, status) => {
    try {
      const data = await fetchWithAuth(`/manager/accounts/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status })
      });
      return data;
    } catch (error) {
      if (!error?.status || error.status >= 500) {
        console.error('managerApi.toggleStaffAccountStatus Error:', error);
      }
      throw error;
    }
  },

  getStaffAccountLockCheck: async (id) => {
    try {
      return await fetchWithAuth(`/manager/accounts/${id}/lock-check`);
    } catch (error) {
      console.error('managerApi.getStaffAccountLockCheck Error:', error);
      throw error;
    }
  },

  reassignStaffDispatcherOrders: async (id, payload) => {
    try {
      return await fetchWithAuth(`/manager/accounts/${id}/reassign-orders`, {
        method: 'POST',
        body: JSON.stringify(payload)
      });
    } catch (error) {
      if (!error?.status || error.status >= 500) {
        console.error('managerApi.reassignStaffDispatcherOrders Error:', error);
      }
      throw error;
    }
  },

  reassignStaffDriverTrip: async (id, payload) => {
    try {
      return await fetchWithAuth(`/manager/accounts/${id}/reassign-trip-driver`, {
        method: 'POST',
        body: JSON.stringify(payload)
      });
    } catch (error) {
      if (!error?.status || error.status >= 500) {
        console.error('managerApi.reassignStaffDriverTrip Error:', error);
      }
      throw error;
    }
  },

  // 8. Quản lý Đội xe tải
  createTruck: async (payload) => {
    try {
      const data = await fetchWithAuth('/manager/trucks', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      return data;
    } catch (error) {
      console.error('managerApi.createTruck Error:', error);
      throw error;
    }
  },

  updateTruck: async (id, payload) => {
    try {
      const data = await fetchWithAuth(`/manager/trucks/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload)
      });
      return data;
    } catch (error) {
      console.error('managerApi.updateTruck Error:', error);
      throw error;
    }
  },

  updateTruckStatus: async (id, status) => {
    try {
      const data = await fetchWithAuth(`/manager/trucks/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status })
      });
      return data;
    } catch (error) {
      console.error('managerApi.updateTruckStatus Error:', error);
      throw error;
    }
  },

  deleteTruck: async (id) => {
    try {
      const data = await fetchWithAuth(`/manager/trucks/${id}`, {
        method: 'DELETE'
      });
      return data;
    } catch (error) {
      console.error('managerApi.deleteTruck Error:', error);
      throw error;
    }
  },

  // Cập nhật số km trên đồng hồ / chu kỳ bảo dưỡng của xe
  updateTruckOdometer: async (id, payload) => {
    try {
      return await fetchWithAuth(`/manager/trucks/${id}/odometer`, {
        method: 'PATCH',
        body: JSON.stringify(payload)
      });
    } catch (error) {
      if (!error?.status || error.status >= 500) console.error('managerApi.updateTruckOdometer Error:', error);
      throw error;
    }
  },

  // Ghi nhận một lần bảo dưỡng đã hoàn thành
  recordTruckMaintenance: async (id, payload) => {
    try {
      return await fetchWithAuth(`/manager/trucks/${id}/maintenance`, {
        method: 'POST',
        body: JSON.stringify(payload)
      });
    } catch (error) {
      if (!error?.status || error.status >= 500) console.error('managerApi.recordTruckMaintenance Error:', error);
      throw error;
    }
  },

  updateDriverProfile: async (id, payload) => {
    try {
      const data = await fetchWithAuth(`/manager/drivers/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload)
      });
      return data;
    } catch (error) {
      console.error('managerApi.updateDriverProfile Error:', error);
      throw error;
    }
  },

  // 10. Quản lý Đơn báo nghỉ đột xuất từ Tài xế
  getLeaveRequests: async (status = 'ALL') => {
    try {
      const qs = status && status !== 'ALL' ? `?status=${encodeURIComponent(status)}` : '';
      const data = await fetchWithAuth(`/manager/leave-requests${qs}`);
      return data.leaveRequests || [];
    } catch (error) {
      console.error('managerApi.getLeaveRequests Error:', error);
      throw error;
    }
  },

  decideLeaveRequest: async (id, { decision, comment }) => {
    try {
      const data = await fetchWithAuth(`/manager/leave-requests/${id}/decide`, {
        method: 'PATCH',
        body: JSON.stringify({ decision, comment })
      });
      return data;
    } catch (error) {
      console.error('managerApi.decideLeaveRequest Error:', error);
      throw error;
    }
  },

  // 9. Quản lý Ca trực Tài xế
  autoAssignNextWeekShifts: async (force = true) => {
    try {
      return await fetchWithAuth('/manager/shifts/auto-assign', {
        method: 'POST',
        body: JSON.stringify({ force }),
      });
    } catch (error) {
      console.error('managerApi.autoAssignNextWeekShifts Error:', error);
      throw error;
    }
  },

  sendShiftReminders: async (force = true) => {
    try {
      return await fetchWithAuth('/manager/shifts/send-reminders', {
        method: 'POST',
        body: JSON.stringify({ force }),
      });
    } catch (error) {
      console.error('managerApi.sendShiftReminders Error:', error);
      throw error;
    }
  },

  approveDriverWeekShifts: async ({ driver_id, week_start }) => {
    try {
      return await fetchWithAuth('/manager/shifts/week-approve', {
        method: 'PATCH',
        body: JSON.stringify({ driver_id, week_start }),
      });
    } catch (error) {
      console.error('managerApi.approveDriverWeekShifts Error:', error);
      throw error;
    }
  },

  switchDriverWeekShiftType: async ({ driver_id, week_start, shift_type, auto_approve = false }) => {
    try {
      return await fetchWithAuth('/manager/shifts/week-switch', {
        method: 'PATCH',
        body: JSON.stringify({ driver_id, week_start, shift_type, auto_approve }),
      });
    } catch (error) {
      console.error('managerApi.switchDriverWeekShiftType Error:', error);
      throw error;
    }
  },

  getShifts: async (params = {}) => {
    try {
      const query = new URLSearchParams();
      if (params.from) query.append('from', params.from);
      if (params.to) query.append('to', params.to);
      if (params.status && params.status !== 'ALL') query.append('status', params.status);
      if (params.driver_id) query.append('driver_id', params.driver_id);

      const qs = query.toString();
      const url = `/manager/shifts${qs ? `?${qs}`: ''}`;
      const data = await fetchWithAuth(url);
      return data;
    } catch (error) {
      console.error('managerApi.getShifts Error:', error);
      throw error;
    }
  },

  approveShift: async (id) => {
    try {
      const data = await fetchWithAuth(`/manager/shifts/${id}/approve`, {
        method: 'PATCH'
      });
      return data;
    } catch (error) {
      console.error('managerApi.approveShift Error:', error);
      throw error;
    }
  },

  rejectShift: async (id, reason) => {
    try {
      const data = await fetchWithAuth(`/manager/shifts/${id}/reject`, {
        method: 'PATCH',
        body: JSON.stringify({ reason })
      });
      return data;
    } catch (error) {
      console.error('managerApi.rejectShift Error:', error);
      throw error;
    }
  },

  updateShift: async (id, payload) => {
    try {
      const data = await fetchWithAuth(`/manager/shifts/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload)
      });
      return data;
    } catch (error) {
      console.error('managerApi.updateShift Error:', error);
      throw error;
    }
  },

  createShift: async (payload) => {
    try {
      const data = await fetchWithAuth('/manager/shifts', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      return data;
    } catch (error) {
      console.error('managerApi.createShift Error:', error);
      throw error;
    }
  },

  deleteShift: async (id) => {
    try {
      const data = await fetchWithAuth(`/manager/shifts/${id}`, {
        method: 'DELETE'
      });
      return data;
    } catch (error) {
      console.error('managerApi.deleteShift Error:', error);
      throw error;
    }
  }
};

