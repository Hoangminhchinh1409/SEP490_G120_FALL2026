import React from 'react';
import { Form, Select, Input, DatePicker } from 'antd';
import dayjs from 'dayjs';
import { MapPin, PlaneLanding, PlaneTakeoff } from 'lucide-react';
import LocationSearchInput, { validateVietnamAddressText } from '../../common/inputs/LocationSearchInput';

import { formatAlsWarehouseOptionLabel } from '../../../data/dispatcherPresets';

const validateConsultationAddressRule = (_, val) => {
  const res = validateVietnamAddressText(val, { requireVietmap: true });
  return res.valid ? Promise.resolve() : Promise.reject(new Error(res.reason));
};

const pad2 = (n) => String(n).padStart(2, '0');
// Ngày/giờ theo múi giờ máy người dùng (toISOString() là UTC, lệch 7 tiếng ở VN)
export const getLocalTodayYmd = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};

const validateArrivalDateRule = (_, val) => {
  if (!val) return Promise.resolve();
  return String(val) < getLocalTodayYmd()
    ? Promise.reject(new Error('Ngày hạ cánh không được ở quá khứ'))
    : Promise.resolve();
};

const validateFlightDatetimeRule = (_, val) => {
  if (!val) return Promise.resolve();
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return Promise.reject(new Error('Ngày giờ bay không hợp lệ'));
  return dt.getTime() < Date.now()
    ? Promise.reject(new Error('Lịch bay dự kiến không được ở quá khứ'))
    : Promise.resolve();
};

const { Option } = Select;

export function ConsultationRouteSection({
  shippingDirection,
  handleDirectionChange,
  selectedPickupPreset,
  handleSelectPickupPreset,
  dbLocations,
  pickupMode,
  form,
  setPickupCoords,
  selectedDeliveryPreset,
  handleSelectDeliveryPreset,
  deliveryMode,
  setDeliveryCoords
}) {
  const watchedPickupAddress = Form.useWatch('pickup_address', form);
  const watchedDeliveryAddress = Form.useWatch('delivery_address', form);
  const watchedArrivalDate = Form.useWatch('flight_arrival_date', form);
  const watchedArrivalTime = Form.useWatch('flight_arrival_time', form);
  const arrivalDayjsValue =
    watchedArrivalDate && dayjs(`${watchedArrivalDate} ${watchedArrivalTime || '09:00'}`).isValid()
      ? dayjs(`${watchedArrivalDate} ${watchedArrivalTime || '09:00'}`)
      : null;
  const alsWarehouses = (dbLocations || []).filter((loc) => loc.is_als_hub === true);

  return (
    <div>
      <div className="text-xs font-bold text-gray-700 uppercase mb-2 flex items-center gap-1.5">
        <MapPin size={14} className="text-blue-600" /> 2. Luồng vận chuyển &amp; Địa điểm giao nhận
      </div>

      <div className="bg-gray-50 p-3.5 rounded-xl border border-gray-100 mb-4">
        {/* Chọn chiều Nhập khẩu / Xuất khẩu */}
        <div className="mb-3 p-2 bg-white rounded-lg border border-gray-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="text-xs font-semibold text-gray-700">
            Chiều vận chuyển:
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleDirectionChange('IMPORT')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
                shippingDirection === 'IMPORT' 
                  ? 'bg-blue-600 text-white shadow-sm' 
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              <span>🛬</span>
              <span>Nhập khẩu</span>
            </button>
            <button
              type="button"
              onClick={() => handleDirectionChange('EXPORT')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
                shippingDirection === 'EXPORT' 
                  ? 'bg-indigo-600 text-white shadow-sm' 
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              <span>🛫</span>
              <span>Xuất khẩu</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {/* Điểm lấy hàng */}
          <div className="p-3 bg-blue-50/50 rounded-xl border border-blue-200">
            <div className="text-[11px] font-bold text-blue-900 uppercase flex items-center justify-between mb-2">
              <span className="flex items-center gap-1.5">
                <span className="w-4 h-4 rounded-full bg-blue-600 text-white flex items-center justify-center text-[10px]">A</span>
                Điểm lấy hàng {shippingDirection === 'IMPORT' ? '(Kho/Cảng nhập khẩu)' : ''}
              </span>
              {shippingDirection === 'IMPORT' && (
                <span className="text-[10px] text-blue-600 bg-blue-100 px-1.5 py-0.5 rounded font-medium">Hệ thống kho</span>
              )}
            </div>

            {shippingDirection === 'IMPORT' ? (
              <div className="space-y-2">
                <Select
                  className="w-full text-xs"
                  value={selectedPickupPreset}
                  onChange={handleSelectPickupPreset}
                  placeholder="Chọn kho ALS lấy hàng..."
                >
                  <Select.OptGroup label="Hệ thống Kho &amp; Ga hàng không kéo dài ALS">
                    {alsWarehouses.map(loc => (
                      <Option key={loc.raw_id || loc.id} value={loc.raw_id || loc.id}>
                        {formatAlsWarehouseOptionLabel(loc)}
                      </Option>
                    ))}
                  </Select.OptGroup>
                </Select>

                {pickupMode === 'CUSTOM' ? (
                  <Form.Item name="pickup_address" rules={[{ validator: validateConsultationAddressRule }]} className="mb-0">
                    <LocationSearchInput
                      label="Địa chỉ kho bên ngoài của bạn"
                      markerLetter="A"
                      markerColor="#2563eb"
                      placeholder="Nhập số nhà, tên đường, KCN, cổng kho..."
                      value={watchedPickupAddress}
                      onChange={(val) => {
                        form.setFieldsValue({ pickup_address: val });
                        setPickupCoords(null);
                      }}
                      onSelectLocation={(loc) => {
                        if (loc?.lat && loc?.lng) {
                          setPickupCoords({ lat: loc.lat, lng: loc.lng });
                          form.setFieldsValue({ pickup_address: loc.address });
                        } else {
                          setPickupCoords(null);
                        }
                      }}
                      required
                    />
                  </Form.Item>
                ) : (
                  <Form.Item name="pickup_address" hidden>
                    <Input />
                  </Form.Item>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <Form.Item name="pickup_address" rules={[{ validator: validateConsultationAddressRule }]} className="mb-0">
                  <LocationSearchInput
                    label="Địa chỉ lấy hàng của khách"
                    markerLetter="A"
                    markerColor="#2563eb"
                    placeholder="Nhập số nhà, tên đường, KCN, cổng kho lấy hàng..."
                    value={watchedPickupAddress}
                    onChange={(val) => {
                      form.setFieldsValue({ pickup_address: val });
                      setPickupCoords(null);
                    }}
                    onSelectLocation={(loc) => {
                      if (loc?.lat && loc?.lng) {
                        setPickupCoords({ lat: loc.lat, lng: loc.lng });
                        form.setFieldsValue({ pickup_address: loc.address });
                      } else {
                        setPickupCoords(null);
                      }
                    }}
                    required
                  />
                </Form.Item>
              </div>
            )}

            {/* Lịch trình hàng hóa */}
            <div className="mt-2.5 pt-2 border-t border-blue-100">
              {shippingDirection === 'IMPORT' ? (
                <div>
                  <div className="text-[11px] font-semibold text-blue-900 mb-1.5 flex items-center gap-1">
                    <PlaneLanding size={13} className="text-blue-600" />
                    <span>Thời gian hàng xuống khỏi máy bay <span className="text-red-500">*</span></span>
                  </div>
                  <Form.Item
                    name="flight_arrival_date"
                    rules={[
                      { required: true, message: 'Vui lòng chọn ngày & giờ máy bay hạ cánh' },
                      { validator: validateArrivalDateRule }
                    ]}
                    getValueProps={() => ({ value: arrivalDayjsValue })}
                    getValueFromEvent={(dt) => (dt && dt.isValid() ? dt.format('YYYY-MM-DD') : undefined)}
                    className="mb-0"
                  >
                    <DatePicker
                      showTime={{ format: 'HH:mm' }}
                      format="DD/MM/YYYY HH:mm"
                      disabledDate={(current) => current && current < dayjs().startOf('day')}
                      placeholder="Chọn ngày & giờ máy bay hạ cánh..."
                      className="w-full text-xs bg-white"
                      onChange={(dt) => {
                        if (dt && dt.isValid()) {
                          form.setFieldsValue({
                            flight_arrival_date: dt.format('YYYY-MM-DD'),
                            flight_arrival_time: dt.format('HH:mm')
                          });
                        } else {
                          form.setFieldsValue({
                            flight_arrival_date: undefined,
                            flight_arrival_time: undefined
                          });
                        }
                      }}
                    />
                  </Form.Item>
                  <Form.Item
                    name="flight_arrival_time"
                    rules={[{ required: true, message: 'Vui lòng chọn giờ máy bay hạ cánh' }]}
                    hidden
                  >
                    <Input />
                  </Form.Item>
                  <div className="mt-1.5 p-1.5 bg-blue-100/60 rounded text-[10px] text-blue-800 flex items-center gap-1">
                    <span>ℹ️</span> Điều phối sẽ tự động điều xe đến cửa kho ALS lấy hàng ngay sau khi hàng hoàn tất dỡ khỏi máy bay và nhập kho.
                  </div>
                </div>
              ) : (
                <div>
                  <div className="text-[11px] font-semibold text-indigo-900 mb-1.5 flex items-center gap-1">
                    <PlaneTakeoff size={13} className="text-indigo-600" />
                    <span>Lịch bay dự kiến của lô hàng xuất khẩu <span className="text-red-500">*</span></span>
                  </div>
                  <Form.Item
                    name="flight_datetime"
                    rules={[
                      { required: true, message: 'Vui lòng chọn ngày giờ bay dự kiến' },
                      { validator: validateFlightDatetimeRule }
                    ]}
                    getValueProps={(val) => ({
                      value: val && dayjs(val).isValid() ? dayjs(val) : null
                    })}
                    getValueFromEvent={(dt) => (dt && dt.isValid() ? dt.format('YYYY-MM-DDTHH:mm') : undefined)}
                    className="mb-1"
                  >
                    <DatePicker
                      showTime={{ format: 'HH:mm' }}
                      format="DD/MM/YYYY HH:mm"
                      disabledDate={(current) => current && current < dayjs().startOf('day')}
                      placeholder="Chọn ngày & giờ bay dự kiến..."
                      className="w-full text-xs bg-white"
                    />
                  </Form.Item>

                  <div className="mt-1.5 p-1.5 bg-indigo-50 rounded text-[10px] text-indigo-900 flex items-center gap-1">
                    <span>ℹ️</span> Điều phối sẽ căn cứ khoảng cách để liên hệ chốt giờ lấy hàng phù hợp với lịch bay.
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Điểm giao hàng */}
          <div className="p-3 bg-indigo-50/50 rounded-xl border border-indigo-200">
            <div className="text-[11px] font-bold text-indigo-900 uppercase flex items-center justify-between mb-2">
              <span className="flex items-center gap-1.5">
                <span className="w-4 h-4 rounded-full bg-indigo-600 text-white flex items-center justify-center text-[10px]">B</span>
                Điểm nhận hàng {shippingDirection === 'EXPORT' ? '(Kho/Cảng xuất khẩu)' : ''}
              </span>
              {shippingDirection === 'EXPORT' && (
                <span className="text-[10px] text-indigo-600 bg-indigo-100 px-1.5 py-0.5 rounded font-medium">Hệ thống kho</span>
              )}
            </div>

            {shippingDirection === 'EXPORT' ? (
              <div className="space-y-2">
                <Select
                  className="w-full text-xs"
                  value={selectedDeliveryPreset}
                  onChange={handleSelectDeliveryPreset}
                  placeholder="Chọn kho ALS giao hàng xuất..."
                >
                  <Select.OptGroup label="Hệ thống Kho &amp; Ga hàng không kéo dài ALS">
                    {alsWarehouses.map(loc => (
                      <Option key={loc.raw_id || loc.id} value={loc.raw_id || loc.id}>
                        {formatAlsWarehouseOptionLabel(loc)}
                      </Option>
                    ))}
                  </Select.OptGroup>
                </Select>

                {deliveryMode === 'CUSTOM' ? (
                  <Form.Item name="delivery_address" rules={[{ validator: validateConsultationAddressRule }]} className="mb-0">
                    <LocationSearchInput
                      label="Địa chỉ kho bên ngoài của bạn"
                      markerLetter="B"
                      markerColor="#10b981"
                      placeholder="Nhập số nhà, tên đường, KCN, cổng kho..."
                      value={watchedDeliveryAddress}
                      onChange={(val) => {
                        form.setFieldsValue({ delivery_address: val });
                        setDeliveryCoords(null);
                      }}
                      onSelectLocation={(loc) => {
                        if (loc?.lat && loc?.lng) {
                          setDeliveryCoords({ lat: loc.lat, lng: loc.lng });
                          form.setFieldsValue({ delivery_address: loc.address });
                        } else {
                          setDeliveryCoords(null);
                        }
                      }}
                      required
                    />
                  </Form.Item>
                ) : (
                  <Form.Item name="delivery_address" hidden>
                    <Input />
                  </Form.Item>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <Form.Item name="delivery_address" rules={[{ validator: validateConsultationAddressRule }]} className="mb-0">
                  <LocationSearchInput
                    label="Địa chỉ nhận hàng của khách"
                    markerLetter="B"
                    markerColor="#10b981"
                    placeholder="Nhập số nhà, tên đường, KCN, cổng kho nhận hàng..."
                    value={watchedDeliveryAddress}
                    onChange={(val) => {
                      form.setFieldsValue({ delivery_address: val });
                      setDeliveryCoords(null);
                    }}
                    onSelectLocation={(loc) => {
                      if (loc?.lat && loc?.lng) {
                        setDeliveryCoords({ lat: loc.lat, lng: loc.lng });
                        form.setFieldsValue({ delivery_address: loc.address });
                      } else {
                        setDeliveryCoords(null);
                      }
                    }}
                    required
                  />
                </Form.Item>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

