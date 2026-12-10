import React, { useEffect, useState } from 'react';
import { Modal, Form, InputNumber, DatePicker, Checkbox, Segmented, Alert, message } from 'antd';
import dayjs from 'dayjs';
import { managerApi } from '../../../api/managerApi';
import { Pill } from './FleetUi';
import { fmtNumber, formatDate, getMaintenanceMeta, formatDowntime, normalizeStatus, getExpiryInfo } from './fleetUtils';

// Số km mới cao hơn số hiện tại quá mức này thì hỏi lại, vì sau khi lưu không nhập lùi được
const ODOMETER_JUMP_WARNING_KM = 10000;

const confirmOdometerJump = (newKm, currentKm) =>
  new Promise((resolve) => {
    Modal.confirm({
      title: 'Kiểm tra lại số km',
      content: `Số km nhập (${fmtNumber(newKm)} km) cao hơn số km hiện tại ${fmtNumber(newKm - currentKm)} km. Sau khi lưu sẽ không nhập lại số nhỏ hơn được.`,
      okText: 'Đúng, lưu số này',
      cancelText: 'Nhập lại',
      onOk: () => resolve(true),
      onCancel: () => resolve(false)
    });
  });

const numberFormatter = (v) => (v == null || v === '' ? '' : `${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, '.'));
const numberParser = (v) => (v ? v.replace(/\./g, '') : '');

function InfoCell({ label, value, sub }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] text-slate-500">{label}</div>
      <div className="text-sm font-semibold text-slate-900 tabular-nums truncate">{value}</div>
      {sub && <div className="text-[11px] text-slate-400 truncate">{sub}</div>}
    </div>
  );
}

export default function FleetMaintenanceModal({ open, truck, onClose, onSaved, isReadOnly = false }) {
  // Component được mount lại theo từng xe (key) nên chế độ mặc định lấy thẳng từ dữ liệu xe
  const [mode, setMode] = useState(() => (truck?.current_odometer_km == null ? 'ODOMETER' : 'RECORD'));
  const [submitting, setSubmitting] = useState(false);
  const [recordForm] = Form.useForm();
  const [odoForm] = Form.useForm();

  const inShop = normalizeStatus(truck?.status, '') === 'MAINTENANCE';
  const inspectionExpired = getExpiryInfo(truck?.inspection_expiry).level === 'EXPIRED';

  useEffect(() => {
    if (!open || !truck) return;
    recordForm.resetFields();
    odoForm.resetFields();
    recordForm.setFieldsValue({
      odometer_km: truck.current_odometer_km ?? undefined,
      performed_at: dayjs(),
      return_to_service: inShop && !inspectionExpired
    });
    odoForm.setFieldsValue({
      odometer_km: truck.current_odometer_km ?? undefined,
      maintenance_interval_km: truck.maintenance_interval_km ?? 10000
    });
  }, [open, truck, inShop, inspectionExpired, recordForm, odoForm]);

  if (!truck) return null;

  const meta = getMaintenanceMeta(truck);
  const interval = truck.maintenance_interval_km ?? 10000;
  const readingKm = truck.odometer_km ?? null;
  const minOdo = Math.max(truck.last_maintenance_km ?? 0, readingKm ?? 0);

  // Bảo dưỡng trước ngày nhập số km gần nhất là nhập bù: số km nằm giữa lần bảo dưỡng trước và số đã nhập
  const validateRecordKm = (km, performedAt) => {
    if (km == null) return null;
    const isBackdated =
      readingKm != null && truck.odometer_recorded_at && performedAt?.isBefore(dayjs(truck.odometer_recorded_at), 'day');
    if (!isBackdated) {
      return km < minOdo ? `Không được nhỏ hơn số km đã ghi nhận gần nhất (${fmtNumber(minOdo)} km)` : null;
    }
    if (km < (truck.last_maintenance_km ?? 0)) {
      return `Không được nhỏ hơn lần bảo dưỡng trước (${fmtNumber(truck.last_maintenance_km)} km)`;
    }
    return km > readingKm ? `Không được lớn hơn số km đã nhập sau đó (${fmtNumber(readingKm)} km)` : null;
  };

  const confirmIfJump = async (km) => {
    const currentKm = truck.current_odometer_km;
    if (km == null || currentKm == null || km - currentKm <= ODOMETER_JUMP_WARNING_KM) return true;
    return confirmOdometerJump(km, currentKm);
  };

  const submit = async () => {
    try {
      setSubmitting(true);
      if (mode === 'RECORD') {
        const v = await recordForm.validateFields();
        if (!(await confirmIfJump(v.odometer_km))) return;
        const res = await managerApi.recordTruckMaintenance(truck.id, {
          odometer_km: v.odometer_km,
          performed_at: v.performed_at.format('YYYY-MM-DD'),
          return_to_service: Boolean(v.return_to_service)
        });
        message.success(res?.message || 'Đã ghi nhận bảo dưỡng.');
      } else {
        const v = await odoForm.validateFields();
        // Ô được điền sẵn số ước tính: chỉ gửi khi người dùng đổi, tránh lưu số ước tính thành số đồng hồ
        const odometerChanged = v.odometer_km != null && v.odometer_km !== truck.current_odometer_km;
        if (odometerChanged && !(await confirmIfJump(v.odometer_km))) return;
        const res = await managerApi.updateTruckOdometer(truck.id, {
          ...(odometerChanged ? { odometer_km: v.odometer_km } : {}),
          maintenance_interval_km: v.maintenance_interval_km
        });
        message.success(res?.message || 'Đã cập nhật số km.');
      }
      onSaved?.();
      onClose();
    } catch (err) {
      if (err?.errorFields) return; // lỗi nhập liệu đã hiện dưới ô
      message.error(err?.message || 'Không thể lưu thông tin bảo dưỡng.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      width={600}
      title={
        <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
          <span className="material-symbols-outlined text-amber-600">build</span>
          <span className="font-bold text-slate-900 text-base">Bảo dưỡng xe {truck.plate_number}</span>
        </div>
      }
      okText={mode === 'RECORD' ? 'Lưu lần bảo dưỡng' : 'Lưu số km'}
      cancelText="Đóng"
      onOk={submit}
      confirmLoading={submitting}
      okButtonProps={{ style: isReadOnly ? { display: 'none' } : undefined }}
      forceRender
    >
      {/* Tóm tắt hiện trạng */}
      <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
        <div className="flex items-center justify-between gap-2 mb-3">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">Hiện trạng</span>
          <Pill tone={meta.tone} dot>{meta.label}</Pill>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <InfoCell
            label="Số km hiện tại"
            value={truck.current_odometer_km != null ? `${fmtNumber(truck.current_odometer_km)} km` : '—'}
            sub={truck.odometer_recorded_at ? `Nhập lúc ${formatDate(truck.odometer_recorded_at)}` : 'Chưa nhập'}
          />
          <InfoCell label="Chu kỳ" value={`${fmtNumber(interval)} km`} />
          <InfoCell
            label="Lần gần nhất"
            value={truck.last_maintenance_km != null ? `${fmtNumber(truck.last_maintenance_km)} km` : '—'}
            sub={truck.last_maintenance_at ? formatDate(truck.last_maintenance_at) : 'Chưa có'}
          />
          <InfoCell
            label="Kỳ kế tiếp"
            value={truck.next_maintenance_km != null ? `${fmtNumber(truck.next_maintenance_km)} km` : '—'}
            sub={
              truck.km_until_maintenance == null
                ? undefined
                : truck.km_until_maintenance > 0
                  ? `Còn ${fmtNumber(truck.km_until_maintenance)} km`
                  : `Quá ${fmtNumber(Math.abs(truck.km_until_maintenance))} km`
            }
          />
        </div>
        {inShop && truck.downtime_hours != null && (
          <div className="mt-3 text-xs text-amber-800 flex items-center gap-1">
            <span className="material-symbols-outlined text-[15px]">schedule</span>
            Xe đã nằm xưởng {formatDowntime(truck.downtime_hours)}
          </div>
        )}
        <div className="mt-3 text-[11px] text-slate-400">
          Số km hiện tại = số km nhập gần nhất + quãng đường các chuyến đã hoàn thành sau đó.
        </div>
      </div>

      {!isReadOnly && (
        <>
          <Segmented
            block
            className="mt-4"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'RECORD', label: 'Ghi nhận đã bảo dưỡng' },
              { value: 'ODOMETER', label: 'Cập nhật số km / chu kỳ' }
            ]}
          />

          <Form form={recordForm} layout="vertical" className={mode === 'RECORD' ? 'mt-4' : 'hidden'} requiredMark={false}>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
                <Form.Item
                  name="odometer_km"
                  dependencies={['performed_at']}
                  label={<span className="font-semibold text-slate-700">Số km trên đồng hồ lúc bảo dưỡng</span>}
                  rules={[
                    { required: true, message: 'Nhập số km trên đồng hồ' },
                    ({ getFieldValue }) => ({
                      validator: (_, v) => {
                        const error = validateRecordKm(v, getFieldValue('performed_at'));
                        return error ? Promise.reject(new Error(error)) : Promise.resolve();
                      }
                    })
                  ]}
                >
                  <InputNumber className="!w-full" min={0} max={5000000} precision={0} suffix="km" formatter={numberFormatter} parser={numberParser} placeholder="VD: 52.300" />
                </Form.Item>
                <Form.Item
                  name="performed_at"
                  label={<span className="font-semibold text-slate-700">Ngày bảo dưỡng</span>}
                  rules={[{ required: true, message: 'Chọn ngày bảo dưỡng' }]}
                >
                  <DatePicker
                    className="w-full"
                    format="DD/MM/YYYY"
                    disabledDate={(d) =>
                      d.isAfter(dayjs(), 'day') || (truck.last_maintenance_at && d.isBefore(dayjs(truck.last_maintenance_at), 'day'))
                    }
                  />
                </Form.Item>
              </div>
              {inShop && (
                <Form.Item name="return_to_service" valuePropName="checked" className="mb-1">
                  <Checkbox disabled={inspectionExpired}>Đưa xe về trạng thái Sẵn sàng sau khi lưu</Checkbox>
                </Form.Item>
              )}
              {inShop && inspectionExpired && (
                <Alert type="warning" showIcon title="Đăng kiểm đã hết hạn nên xe chưa thể về Sẵn sàng. Hãy gia hạn đăng kiểm trước." />
              )}
              <div className="text-xs text-slate-500">
                Kỳ kế tiếp sẽ được tính lại từ số km này cộng {fmtNumber(interval)} km.
              </div>
            </Form>
          <Form form={odoForm} layout="vertical" className={mode === 'ODOMETER' ? 'mt-4' : 'hidden'} requiredMark={false}>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
                <Form.Item
                  name="odometer_km"
                  label={<span className="font-semibold text-slate-700">Số km đang hiện trên đồng hồ</span>}
                  extra="Dùng khi số km tự cộng dồn lệch với đồng hồ thực tế."
                  rules={[
                    {
                      validator: (_, v) =>
                        v == null || v >= minOdo
                          ? Promise.resolve()
                          : Promise.reject(new Error(`Không được nhỏ hơn số km đã ghi nhận gần nhất (${fmtNumber(minOdo)} km)`))
                    }
                  ]}
                >
                  <InputNumber className="!w-full" min={0} max={5000000} precision={0} suffix="km" formatter={numberFormatter} parser={numberParser} placeholder="VD: 48.000" />
                </Form.Item>
                <Form.Item
                  name="maintenance_interval_km"
                  label={<span className="font-semibold text-slate-700">Chu kỳ bảo dưỡng</span>}
                  extra="Thường 5.000 – 15.000 km tùy hãng xe."
                  rules={[{ required: true, message: 'Nhập chu kỳ bảo dưỡng' }]}
                >
                  <InputNumber className="!w-full" min={1000} max={100000} step={1000} precision={0} suffix="km" formatter={numberFormatter} parser={numberParser} />
                </Form.Item>
              </div>
              {truck.last_maintenance_km == null && (
                <Alert
                  type="info"
                  showIcon
                  title="Xe chưa có lần bảo dưỡng nào được ghi nhận"
                  description='Sau khi nhập số km, hãy dùng "Ghi nhận đã bảo dưỡng" để hệ thống biết kỳ kế tiếp.'
                />
              )}
            </Form>
        </>
      )}
    </Modal>
  );
}
