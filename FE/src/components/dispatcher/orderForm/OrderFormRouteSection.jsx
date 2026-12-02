import React from 'react';
import { Form, Input, Select, Checkbox, DatePicker } from 'antd';
import dayjs from 'dayjs';
import { PlaneTakeoff, Calendar } from 'lucide-react';
import RouteMapPicker from '../../common/maps/RouteMapPicker';
import LocationSearchInput, { validateVietnamAddressText } from '../../common/inputs/LocationSearchInput';

const validateRouteAddressRule = (_, val) => {
  const res = validateVietnamAddressText(val, { requireVietmap: true });
  return res.valid ? Promise.resolve() : Promise.reject(new Error(res.reason));
};
import { DEFAULT_ALS_WAREHOUSE, formatAlsWarehouseOptionLabel } from '../../../data/dispatcherPresets';

const { Option } = Select;

export default function OrderFormRouteSection({
  form,
  shippingDirection,
  applyDirectionPreset,
  pickupMode,
  deliveryMode,
  selectedPickupPreset,
  selectedDeliveryPreset,
  handleSelectPickupPreset,
  handleSelectDeliveryPreset,
  pickupCoords,
  deliveryCoords,
  setPickupCoords,
  setDeliveryCoords,
  dbLocations,
  routeInfo,
  exportPickupSuggestion
}) {
  const watchedPickupAddress = Form.useWatch('pickup_address', form);
  const watchedDeliveryAddress = Form.useWatch('delivery_address', form);
  const alsWarehouses = (dbLocations || []).filter((loc) => loc.is_als_hub === true);

  return (
    <>
      <div className="flex items-center justify-between mb-2">
        <div className="text-xs font-bold text-gray-700 uppercase tracking-wider">
          2. Điểm lấy hàng &amp; Điểm giao hàng
        </div>
        <Form.Item name="address_same_as_customer" valuePropName="checked" className="mb-0">
          <Checkbox 
            className="text-xs font-semibold text-indigo-600"
            onChange={(e) => {
              if (e.target.checked) {
                const custAddr = form.getFieldValue('customer_address') || form.getFieldValue('customer_name');
                if (custAddr) {
                  if (shippingDirection === 'IMPORT') form.setFieldsValue({ delivery_address: custAddr });
                  else form.setFieldsValue({ pickup_address: custAddr });
                }
              }
            }}
          >
            {shippingDirection === 'IMPORT' ? 'Địa điểm nhận hàng trùng với địa chỉ của khách' : 'Địa điểm lấy hàng trùng với địa chỉ của khách'}
          </Checkbox>
        </Form.Item>
      </div>

      <div className="bg-gradient-to-r from-blue-50/40 via-white to-indigo-50/40 p-3.5 rounded-xl border border-blue-100 mb-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-150 pb-2.5">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-bold text-gray-700">Chiều vận chuyển:</span>
            <span className="text-[11px] text-gray-500">
              {shippingDirection === 'IMPORT' ? 'Từ Sân Bay Nội Bài về kho khách' : 'Từ kho khách đến Sân Bay Nội Bài'}
            </span>
          </div>
          <div className="flex items-center gap-1 bg-white p-1 rounded-lg border border-gray-200 shadow-xs">
            <button 
              type="button" 
              onClick={() => applyDirectionPreset('IMPORT')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${shippingDirection === 'IMPORT' ? 'bg-blue-600 text-white shadow-sm' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
            >
              <span>🛬</span><span>Nhập khẩu</span>
            </button>
            <button 
              type="button" 
              onClick={() => applyDirectionPreset('EXPORT')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${shippingDirection === 'EXPORT' ? 'bg-indigo-600 text-white shadow-sm' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
            >
              <span>🛫</span><span>Xuất khẩu</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          {/* Điểm lấy hàng */}
          <div className="p-3 bg-blue-50/70 rounded-lg border border-blue-200">
            <div className="text-[11px] font-bold text-blue-900 uppercase flex items-center justify-between mb-2">
              <span className="flex items-center gap-1">
                <span className="w-4 h-4 rounded-full bg-blue-600 text-white flex items-center justify-center text-[10px]">A</span>
                Điểm lấy hàng {shippingDirection === 'IMPORT' ? '(Kho/Cảng nhập)' : ''}
              </span>
              {shippingDirection === 'IMPORT' && (
                <span className="text-[10px] bg-blue-100 text-blue-700 px-1.5 py-0.5 rounded font-medium">Hệ thống kho</span>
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
                  <Form.Item name="pickup_address" rules={[{ validator: validateRouteAddressRule }]} className="mb-0">
                    <LocationSearchInput
                      label="Địa chỉ kho bên ngoài của khách"
                      markerLetter="A"
                      markerColor="#2563eb"
                      placeholder="Nhập số nhà, tên đường, KCN, cổng kho..."
                      value={watchedPickupAddress}
                      onChange={(val) => { form.setFieldsValue({ pickup_address: val }); setPickupCoords(null); }}
                      onSelectLocation={(loc) => { if (loc?.lat && loc?.lng) { setPickupCoords({ lat: loc.lat, lng: loc.lng }); form.setFieldsValue({ pickup_address: loc.address }); } else { setPickupCoords(null); } }}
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
                <Form.Item name="pickup_address" rules={[{ validator: validateRouteAddressRule }]} className="mb-0">
                  <LocationSearchInput
                    label="Địa chỉ kho lấy hàng của khách"
                    markerLetter="A"
                    markerColor="#2563eb"
                    placeholder="Nhập số nhà, tên đường, KCN, cổng kho lấy hàng..."
                    value={watchedPickupAddress}
                    onChange={(val) => { form.setFieldsValue({ pickup_address: val }); setPickupCoords(null); }}
                    onSelectLocation={(loc) => { if (loc?.lat && loc?.lng) { setPickupCoords({ lat: loc.lat, lng: loc.lng }); form.setFieldsValue({ pickup_address: loc.address }); } else { setPickupCoords(null); } }}
                    required
                  />
                </Form.Item>
              </div>
            )}

            {/* Thời gian hàng hạ cánh (Nhập khẩu) hoặc Lịch bay (Xuất khẩu) */}
            <div className="mt-2.5 pt-2.5 border-t border-blue-200">
              {shippingDirection === 'IMPORT' ? (
                <div>
                  <div className="text-[11px] font-semibold text-blue-900 mb-1.5 flex items-center gap-1">
                    <span>🛬</span>
                    <span>Thời gian hàng xuống khỏi máy bay <span className="text-red-500">*</span></span>
                  </div>
                  <Form.Item
                    name="flight_arrival_date"
                    rules={[{ required: true, message: 'Vui lòng chọn ngày & giờ máy bay hạ cánh' }]}
                    className="mb-0"
                  >
                    <DatePicker
                      showTime={{ format: 'HH:mm' }}
                      format="DD/MM/YYYY HH:mm"
                      value={
                        form.getFieldValue('flight_arrival_date') &&
                        dayjs(`${form.getFieldValue('flight_arrival_date')} ${form.getFieldValue('flight_arrival_time') || '09:00'}`).isValid()
                          ? dayjs(`${form.getFieldValue('flight_arrival_date')} ${form.getFieldValue('flight_arrival_time') || '09:00'}`)
                          : null
                      }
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
                    rules={[{ required: true, message: 'Nhập giờ hạ cánh' }]}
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
                    <span>Lịch bay dự kiến của hàng xuất <span className="text-red-500">*</span></span>
                  </div>
                  <Form.Item
                    name="flight_datetime"
                    rules={[{ required: true, message: 'Vui lòng chọn ngày giờ bay dự kiến' }]}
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

                  <div className="mt-2 pt-2 border-t border-dashed border-blue-200">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[11px] font-semibold text-blue-900 flex items-center gap-1">
                        <Calendar size={12} className="text-blue-600" /> Lịch chốt xe đến lấy hàng tại kho khách:
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <Form.Item
                        name="required_pickup_date"
                        rules={[{ required: true, message: 'Chọn ngày lấy hàng' }]}
                        getValueProps={(val) => ({
                          value: val && dayjs(val).isValid() ? dayjs(val) : null
                        })}
                        getValueFromEvent={(dt) => (dt && dt.isValid() ? dt.format('YYYY-MM-DD') : undefined)}
                        className="mb-0"
                      >
                        <DatePicker
                          format="DD/MM/YYYY"
                          disabledDate={(current) => current && current < dayjs().startOf('day')}
                          placeholder="Chọn ngày lấy hàng..."
                          className="w-full text-xs bg-white"
                        />
                      </Form.Item>
                      <Form.Item
                        name="operating_time_slot"
                        className="mb-0"
                      >
                        <Select className="text-xs w-full bg-white">
                          <Option value="FULL_DAY">☀️ Ca ngày (8:00 - 17:00)</Option>
                          <Option value="AFTERNOON">🌤️ Ca chiều (12:00 - 17:00)</Option>
                        </Select>
                      </Form.Item>
                    </div>
                  </div>

                  {exportPickupSuggestion && (
                    <div className="mt-1.5 p-1.5 bg-amber-50 rounded border border-amber-200 text-[10px] text-amber-900">
                      ⏱️ <b>Khuyến nghị lấy trước {exportPickupSuggestion.latestPickupFormatted}</b> (cách {routeInfo.distanceKm} km, đã gồm {exportPickupSuggestion.travelHours}h xe chạy + 4h cut-off kho). Khách tự chịu phí nếu chốt muộn hơn.
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Điểm giao hàng */}
          <div className="p-3 bg-indigo-50/70 rounded-lg border border-indigo-200">
            <div className="text-[11px] font-bold text-indigo-900 uppercase flex items-center justify-between mb-2">
              <span className="flex items-center gap-1">
                <span className="w-4 h-4 rounded-full bg-indigo-600 text-white flex items-center justify-center text-[10px]">B</span>
                Điểm giao hàng {shippingDirection === 'EXPORT' ? '(Kho/Cảng xuất)' : ''}
              </span>
              {shippingDirection === 'EXPORT' && (
                <span className="text-[10px] bg-indigo-100 text-indigo-700 px-1.5 py-0.5 rounded font-medium">Hệ thống kho</span>
              )}
            </div>

            {shippingDirection === 'EXPORT' ? (
              <div className="space-y-2">
                <Select
                  className="w-full text-xs"
                  value={selectedDeliveryPreset}
                  onChange={handleSelectDeliveryPreset}
                  placeholder="Chọn kho ALS giao hàng..."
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
                  <Form.Item name="delivery_address" rules={[{ validator: validateRouteAddressRule }]} className="mb-0">
                    <LocationSearchInput
                      label="Địa chỉ kho giao ngoài của khách"
                      markerLetter="B"
                      markerColor="#4f46e5"
                      placeholder="Nhập số nhà, tên đường, KCN, cổng kho..."
                      value={watchedDeliveryAddress}
                      onChange={(val) => { form.setFieldsValue({ delivery_address: val }); setDeliveryCoords(null); }}
                      onSelectLocation={(loc) => { if (loc?.lat && loc?.lng) { setDeliveryCoords({ lat: loc.lat, lng: loc.lng }); form.setFieldsValue({ delivery_address: loc.address }); } else { setDeliveryCoords(null); } }}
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
                <Form.Item name="delivery_address" rules={[{ validator: validateRouteAddressRule }]} className="mb-0">
                  <LocationSearchInput
                    label="Địa chỉ kho giao hàng của khách"
                    markerLetter="B"
                    markerColor="#4f46e5"
                    placeholder="Nhập số nhà, tên đường, KCN, cổng kho giao hàng..."
                    value={watchedDeliveryAddress}
                    onChange={(val) => { form.setFieldsValue({ delivery_address: val }); setDeliveryCoords(null); }}
                    onSelectLocation={(loc) => { if (loc?.lat && loc?.lng) { setDeliveryCoords({ lat: loc.lat, lng: loc.lng }); form.setFieldsValue({ delivery_address: loc.address }); } else { setDeliveryCoords(null); } }}
                    required
                  />
                </Form.Item>
              </div>
            )}
          </div>
        </div>

        {/* Bản đồ định tuyến */}
        <div className="bg-white p-2 rounded-lg border border-gray-200">
          <RouteMapPicker
            pickupAddress={form.getFieldValue('pickup_address') || (shippingDirection === 'IMPORT' ? DEFAULT_ALS_WAREHOUSE.address : '')}
            deliveryAddress={form.getFieldValue('delivery_address') || (shippingDirection === 'EXPORT' ? DEFAULT_ALS_WAREHOUSE.address : '')}
            pickupCoords={pickupCoords || (shippingDirection === 'IMPORT' ? { lat: 21.2187, lng: 105.8042 } : null)}
            deliveryCoords={deliveryCoords || (shippingDirection === 'EXPORT' ? { lat: 21.2187, lng: 105.8042 } : null)}
            height={220}
          />
        </div>
      </div>
    </>
  );
}

