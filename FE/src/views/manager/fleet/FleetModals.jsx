import React from 'react';
import { Modal, Form, Input, Select, DatePicker, Alert } from 'antd';
import dayjs from 'dayjs';

const positiveNumberRule = (label) => ({
  validator: (_, val) => {
    const num = Number(val);
    if (val === undefined || val === null || val === '' || !Number.isFinite(num) || num <= 0) {
      return Promise.reject(new Error(`${label} phải lớn hơn 0`));
    }
    return Promise.resolve();
  }
});

// Khớp với BE (fleetValidationHelper): kích thước thùng tính bằng cm, chặn nhập nhầm m / mm
const cmRangeRule = (label, min, max) => ({
  validator: (_, val) => {
    const num = Number(val);
    if (val === undefined || val === null || val === '' || !Number.isFinite(num)) return Promise.resolve();
    if (num < min || num > max) {
      return Promise.reject(new Error(`${label} phải từ ${min} đến ${max} cm`));
    }
    return Promise.resolve();
  }
});

const TRUCK_PLATE_REGEX = /^\d{2}[A-Z]{1,2}\d?-(\d{4}|\d{3}\.?\d{2})$/;
const plateRule = {
  validator: (_, val) => {
    const clean = String(val || '').trim().toUpperCase().replace(/\s+/g, '');
    if (!clean || TRUCK_PLATE_REGEX.test(clean)) return Promise.resolve();
    return Promise.reject(new Error('Biển số không hợp lệ (ví dụ đúng: 29C-458.99)'));
  }
};

export function FleetTruckModal({
  open,
  onCancel,
  editingTruck,
  form,
  onFinish,
  submitting,
  isReadOnly = false
}) {
  const watchedInspection = Form.useWatch('inspection_expiry', form);
  const inspectionExpired = Boolean(watchedInspection) && dayjs(watchedInspection).isBefore(dayjs(), 'day');
  const truckOnTrip = String(editingTruck?.status || '').trim().toUpperCase() === 'ON_TRIP';
  return (
    <Modal
      title={
        <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
          <span className="material-symbols-outlined text-blue-600">local_shipping</span>
          <span className="font-bold text-slate-900 text-base">
            {editingTruck ? `${isReadOnly ? 'Thông tin xe' : 'Sửa thông tin xe'} ${editingTruck.plate_number}` : 'Thêm xe tải mới'}
          </span>
        </div>
      }
      open={open}
      onCancel={onCancel}
      footer={null}
      forceRender
      width={680}
    >
      <Form form={form} layout="vertical" onFinish={onFinish} disabled={isReadOnly} className="mt-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Form.Item
            name="plate_number"
            label={<span className="font-semibold text-slate-700">Biển số xe</span>}
            rules={[{ required: true, message: 'Vui lòng nhập biển số xe' }, plateRule]}
          >
            <Input placeholder="VD: 29H-889.99" className="h-10 rounded-lg uppercase font-mono font-bold" />
          </Form.Item>

          <Form.Item
            name="model"
            label={<span className="font-semibold text-slate-700">Model / Dòng xe</span>}
            rules={[{ required: true, message: 'Vui lòng nhập dòng xe' }]}
          >
            <Input placeholder="VD: Hino 500 Series, Isuzu FVR" className="h-10 rounded-lg" />
          </Form.Item>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Form.Item
            name="allowed_payload"
            label={<span className="font-semibold text-slate-700">Tải trọng tối đa (kg)</span>}
            rules={[
              { required: true, message: 'Nhập tải trọng cho phép' },
              positiveNumberRule('Tải trọng cho phép')
            ]}
            extra="Giới hạn tải trọng tối đa khi gán đơn hàng."
          >
            <Input type="number" min={1} placeholder="5000" className="h-10 rounded-lg font-mono font-bold" />
          </Form.Item>

          <Form.Item
            name="required_license_class"
            label={<span className="font-semibold text-slate-700">Hạng bằng lái yêu cầu</span>}
            rules={[{ required: true }]}
          >
            <Select
              className="h-10"
              options={[
                { value: 'B2', label: 'Hạng B2 (Xe tải dưới 3.5 tấn)' },
                { value: 'C', label: 'Hạng C (Xe tải từ 3.5 tấn trở lên)' },
                { value: 'FC', label: 'Hạng FC (Xe đầu kéo Container)' }
              ]}
            />
          </Form.Item>
        </div>

        {/* Kích thước thùng D x R x C */}
        <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 mb-4">
          <span className="font-semibold text-slate-800 text-xs uppercase tracking-wider block mb-2">
            Kích thước thùng xe (cm)
          </span>
          <div className="grid grid-cols-3 gap-3">
            <Form.Item
              name="box_length"
              label="Chiều Dài (cm)"
              className="mb-0"
              rules={[
                { required: true, message: 'Nhập chiều dài' },
                positiveNumberRule('Chiều dài'),
                cmRangeRule('Chiều dài', 100, 1400)
              ]}
            >
              <Input type="number" min={1} placeholder="620" className="rounded-lg font-mono" />
            </Form.Item>
            <Form.Item
              name="box_width"
              label="Chiều Rộng (cm)"
              className="mb-0"
              rules={[
                { required: true, message: 'Nhập chiều rộng' },
                positiveNumberRule('Chiều rộng'),
                cmRangeRule('Chiều rộng', 100, 260)
              ]}
            >
              <Input type="number" min={1} placeholder="210" className="rounded-lg font-mono" />
            </Form.Item>
            <Form.Item
              name="box_height"
              label="Chiều Cao (cm)"
              className="mb-0"
              rules={[
                { required: true, message: 'Nhập chiều cao' },
                positiveNumberRule('Chiều cao'),
                cmRangeRule('Chiều cao', 100, 300)
              ]}
            >
              <Input type="number" min={1} placeholder="220" className="rounded-lg font-mono" />
            </Form.Item>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Form.Item
            name="inspection_expiry"
            label={<span className="font-semibold text-slate-700">Hạn đăng kiểm</span>}
            rules={[{ required: true, message: 'Vui lòng chọn hạn đăng kiểm' }]}
            extra="Nếu hết hạn, xe tự động bị khóa không thể bật Sẵn sàng."
          >
            <DatePicker className="w-full h-10 rounded-lg" format="DD/MM/YYYY" placeholder="Chọn ngày hết hạn" />
          </Form.Item>

          <Form.Item
            name="insurance_expiry"
            label={<span className="font-semibold text-slate-700">Hạn bảo hiểm trách nhiệm</span>}
            rules={[{ required: true, message: 'Vui lòng chọn hạn bảo hiểm' }]}
          >
            <DatePicker className="w-full h-10 rounded-lg" format="DD/MM/YYYY" placeholder="Chọn ngày hết hạn" />
          </Form.Item>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Form.Item
            name="gps_device_id"
            label={<span className="font-semibold text-slate-700">Mã thiết bị định vị GPS (Hộp đen)</span>}
          >
            <Input placeholder="VD: GPS-ALS-09" className="h-10 rounded-lg font-mono" />
          </Form.Item>

          <Form.Item
            name="status"
            label={<span className="font-semibold text-slate-700">Trạng thái xe</span>}
            rules={[{ required: true, message: 'Vui lòng chọn trạng thái' }]}
            extra={
              truckOnTrip
                ? 'Xe đang chạy chuyến — trạng thái sẽ tự cập nhật khi kết thúc chuyến.'
                : inspectionExpired
                  ? 'Đăng kiểm đã hết hạn nên không thể đặt Sẵn sàng.'
                  : undefined
            }
          >
            <Select
              className="h-10"
              disabled={truckOnTrip}
              options={[
                ...(truckOnTrip ? [{ value: 'ON_TRIP', label: 'Đang chạy chuyến' }] : []),
                { value: 'AVAILABLE', label: 'Sẵn sàng', disabled: inspectionExpired },
                { value: 'MAINTENANCE', label: 'Bảo dưỡng / Sửa chữa' },
                { value: 'INACTIVE', label: 'Ngưng hoạt động' }
              ]}
            />
          </Form.Item>
        </div>

        <div className="flex justify-end gap-2 pt-4 border-t border-slate-100">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 text-sm font-semibold cursor-pointer"
          >
            Đóng
          </button>
          {!isReadOnly && (
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 rounded-xl bg-blue-600 text-white font-semibold text-sm hover:bg-blue-700 cursor-pointer shadow-sm"
            >
              {submitting ? 'Đang lưu...' : 'Lưu thông số xe'}
            </button>
          )}
        </div>
      </Form>
    </Modal>
  );
}

export function FleetDriverModal({
  open,
  onCancel,
  editingDriver,
  form,
  onFinish,
  submitting,
  isReadOnly = false
}) {
  const watchedExpiry = Form.useWatch('expiry', form);
  const watchedDriverStatus = Form.useWatch('status', form);
  const licenseExpired = Boolean(watchedExpiry) && dayjs(watchedExpiry).isBefore(dayjs(), 'day');
  return (
    <Modal
      title={
        <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
          <span className="material-symbols-outlined text-emerald-600">badge</span>
          <span className="font-bold text-slate-900 text-base">
            {editingDriver ? `Hồ sơ tài xế: ${editingDriver.full_name || editingDriver.name}` : 'Thêm tài xế mới'}
          </span>
        </div>
      }
      open={open}
      onCancel={onCancel}
      footer={null}
      forceRender
    >
      <Form form={form} layout="vertical" onFinish={onFinish} disabled={isReadOnly} className="mt-4">
        <Form.Item
          name="full_name"
          label={<span className="font-semibold text-slate-700">Họ và tên tài xế</span>}
          rules={editingDriver ? [] : [
            { required: true, message: 'Vui lòng nhập họ tên' },
            { max: 100, message: 'Họ và tên tối đa 100 ký tự' }
          ]}
        >
          <Input placeholder="Nguyễn Văn A" maxLength={100} disabled={Boolean(editingDriver)} className="h-10 rounded-lg" />
        </Form.Item>

        <Form.Item
          name="phone"
          label={<span className="font-semibold text-slate-700">Số điện thoại liên lạc</span>}
          rules={editingDriver ? [] : [
            { required: true, message: 'Vui lòng nhập SĐT' },
            { pattern: /^[0-9+() -]{9,15}$/, message: 'Số điện thoại không hợp lệ (9-15 ký tự số)' }
          ]}
        >
          <Input placeholder="0912345678" maxLength={15} disabled={Boolean(editingDriver)} className="h-10 rounded-lg" />
        </Form.Item>

        <Form.Item
          name="email"
          label={<span className="font-semibold text-slate-700">Email (Tùy chọn)</span>}
          rules={editingDriver ? [] : [
            { type: 'email', message: 'Email không đúng định dạng' },
            { max: 100, message: 'Email tối đa 100 ký tự' }
          ]}
          extra={editingDriver ? "Họ tên, SĐT và email tài khoản chỉ đọc tại hồ sơ tài xế." : "Nếu để trống, hệ thống sẽ tự sinh email đăng nhập theo số điện thoại."}
        >
          <Input placeholder="taixe@nexlog.vn" maxLength={100} disabled={Boolean(editingDriver)} className="h-10 rounded-lg" />
        </Form.Item>

        <div className="grid grid-cols-2 gap-3">
          <Form.Item
            name="license_number"
            label={<span className="font-semibold text-slate-700">Số GPLX</span>}
            rules={[
              { required: true, message: 'Nhập số bằng lái' },
              { max: 20, message: 'Số GPLX tối đa 20 ký tự' }
            ]}
          >
            <Input placeholder="GPLX-012345" maxLength={20} className="h-10 rounded-lg font-mono font-bold" />
          </Form.Item>

          <Form.Item
            name="license_class"
            label={<span className="font-semibold text-slate-700">Hạng bằng lái</span>}
            rules={[{ required: true }]}
          >
            <Select
              className="h-10"
              options={[
                { value: 'B2', label: 'B2' },
                { value: 'C', label: 'C' },
                { value: 'FC', label: 'FC' }
              ]}
            />
          </Form.Item>
        </div>

        <Form.Item
          name="expiry"
          label={<span className="font-semibold text-slate-700">Ngày hết hạn GPLX</span>}
          rules={[{ required: true, message: 'Vui lòng chọn ngày hết hạn GPLX' }]}
        >
          <DatePicker className="w-full h-10 rounded-lg" format="DD/MM/YYYY" placeholder="Chọn ngày hết hạn" />
        </Form.Item>

        {licenseExpired && watchedDriverStatus !== 'INACTIVE' && watchedDriverStatus !== 'RESTING' && (
          <Alert
            type="warning"
            showIcon
            className="mb-4"
            title="Giấy phép lái xe đã hết hạn"
            description="Tài xế không được lái xe khi GPLX hết hạn. Hãy cập nhật ngày hết hạn mới hoặc chuyển hồ sơ sang Tạm dừng."
          />
        )}

        {editingDriver && (
          <Form.Item
            name="status"
            label={<span className="font-semibold text-slate-700">Trạng thái hồ sơ</span>}
          >
            <Select
              className="h-10"
              options={[
                { value: 'ACTIVE', label: 'Hoạt động' },
                { value: 'INACTIVE', label: 'Tạm dừng' },
                { value: 'RESTING', label: 'Đang nghỉ' },
                ...(String(editingDriver?.status || '').trim().toUpperCase().replace(/\s+/g, '_') === 'ON_TRIP'
                  ? [{ value: 'ON_TRIP', label: 'Đang chạy chuyến', disabled: true }]
                  : [])
              ]}
            />
          </Form.Item>
        )}

        <div className="flex justify-end gap-2 pt-4 border-t border-slate-100">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 text-sm font-semibold cursor-pointer"
          >
            Đóng
          </button>
          {!isReadOnly && (
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 rounded-xl bg-emerald-600 text-white font-semibold text-sm hover:bg-emerald-700 cursor-pointer shadow-sm"
            >
              {submitting ? 'Đang lưu...' : 'Lưu hồ sơ tài xế'}
            </button>
          )}
        </div>
      </Form>
    </Modal>
  );
}

