import React from 'react';
import { Form, Input, Select, Button, Tooltip, Checkbox } from 'antd';
import { Package, Plus, Trash2, Split, Info } from 'lucide-react';
import {
  CARGO_NAME_MAX_LENGTH,
  CARGO_DIMENSION_LIMITS_CM,
  DECLARED_VALUE_MAX_VND,
  CARGO_PACKAGE_COUNT_MAX,
  CARGO_UNIT_WEIGHT_MAX_KG,
  CARGO_UNIT_OPTIONS,
  clampPackageCount,
  getItemUnitLabel,
  summarizeQuantitiesByUnit,
  hasMeaningfulLetters,
} from './cargoValidation';
import { normalizePhoneInput } from './inputNormalizers';
import NumericInput from './NumericInput';

const { Option } = Select;

// BR-01 / MSG52: form công khai nhận tối đa 30.000 kg (30 tấn) khối lượng thực (khớp BE orderValidationHelper)
export const PUBLIC_FORM_MAX_ACTUAL_WEIGHT_KG = 30000;
export const MSG52_TEXT = 'Đơn hàng trên 30.000 kg (30 tấn). Vui lòng liên hệ trực tiếp điều phối viên để bố trí phương án vận chuyển.';

const FieldError = ({ message }) =>
  message ? <div className="text-[10px] text-red-500 mt-0.5 leading-tight">{message}</div> : null;

// Chỉ các loại xe BE nhận (VEHICLE_MAX_PAYLOAD)
const CONSULTATION_VEHICLE_OPTIONS = [
  { value: 'TRUCK_1.25T', label: 'Xe tải 1.25 tấn', icon: '🚐' },
  { value: 'TRUCK_2.5T', label: 'Xe tải 2.5 tấn', icon: '🚛' },
  { value: 'TRUCK_3.5T', label: 'Xe tải 3.5 tấn', icon: '🚛' },
  { value: 'TRUCK_5T', label: 'Xe tải 5 tấn', icon: '🚛' },
  { value: 'CONTAINER_20', label: 'Container 20ft', icon: '📦' },
  { value: 'CONTAINER_40', label: 'Container 40ft', icon: '📦' }
];
const renderVehicleOptions = (withIcon = false) =>
  CONSULTATION_VEHICLE_OPTIONS.map((v) => (
    <Option key={v.value} value={v.value}>{withIcon ? `${v.icon} ${v.label}` : v.label}</Option>
  ));

export function ConsultationReceiverSection({
  watchedValues,
  totals,
  vehicleRecommendation,
  form
}) {
  return (
    <div>
      <div className="text-xs font-bold text-gray-700 uppercase mb-2 flex items-center gap-1.5">
        <span>👤</span> 3. Thông tin người nhận &amp; Loại xe yêu cầu
      </div>
      <div className="bg-emerald-50/40 p-3.5 rounded-xl border border-emerald-100 mb-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          <Form.Item
            label={<span className="text-xs font-semibold">Tên người nhận hàng <span className="text-red-500">*</span></span>}
            name="receiver_name"
            rules={[
              { required: true, whitespace: true, message: 'Nhập tên người nhận' },
              { max: 100, message: 'Tên người nhận tối đa 100 ký tự' },
              {
                validator: (_, val) =>
                  !val || hasMeaningfulLetters(val)
                ? Promise.resolve()
                : Promise.reject(new Error('Tên người nhận cần có ít nhất 2 chữ cái'))
              }
            ]}
            className="mb-0"
          >
            <Input placeholder="Người nhận tại điểm giao" maxLength={100} className="text-xs" />
          </Form.Item>

          <Form.Item
            label={<span className="text-xs font-semibold">SĐT người nhận <span className="text-red-500">*</span></span>}
            name="receiver_phone"
            normalize={normalizePhoneInput}
            rules={[
              { required: true, message: 'Nhập SĐT người nhận' },
              {
                validator: (_, val) => {
                  if (!val) return Promise.resolve();
                  const clean = String(val).trim().replace(/[\s.-]/g, '');
                  return /^(0[35789])[0-9]{8}$/.test(clean)
                    ? Promise.resolve()
                    : Promise.reject(new Error('SĐT gồm 10 số, bắt đầu bằng 03/05/07/08/09'));
                }
              }
            ]}
            className="mb-0"
          >
            <Input
              placeholder="SĐT liên hệ khi giao"
              type="tel"
              inputMode="numeric"
              className="text-xs"
            />
          </Form.Item>

          <Form.Item
            label={<span className="text-xs font-semibold">Loại xe yêu cầu</span>}
            name="vehicle_type_required"
            className="mb-0"
          >
            <Select className="text-xs w-full" placeholder="Chọn loại xe">
              {renderVehicleOptions(true)}
            </Select>
          </Form.Item>
        </div>

        {/* TUỲ CHỌN TÁCH NHIỀU XE (NGÕ NHỎ / CẤM TẢI / HÀNG SIÊU TRỌNG VƯỢT TẢI 1 XE) */}
        <div className="mt-3 p-3 bg-slate-50 rounded-xl border border-indigo-200 space-y-2.5">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <Form.Item name="request_split_trucks" valuePropName="checked" className="mb-0">
              <Checkbox className="text-xs font-bold text-indigo-950">
                  <span className="flex items-center gap-1.5">
                  <Split size={14} className="text-indigo-600 inline" />
                  Yêu cầu tách nhiều xe
                </span>
              </Checkbox>
            </Form.Item>
          </div>

          <Form.Item
            noStyle
            shouldUpdate={(prev, cur) =>
              prev.request_split_trucks !== cur.request_split_trucks ||
              prev.split_truck_count !== cur.split_truck_count ||
              prev.split_target_vehicle !== cur.split_target_vehicle
            }
          >
            {({ getFieldValue }) => {
              const isSplitting = getFieldValue('request_split_trucks');
              if (!isSplitting) return null;
              const splitCnt = Math.max(2, Math.min(10, Number(getFieldValue('split_truck_count')) || 2));
              const defaultVeh = getFieldValue('split_target_vehicle') || 'TRUCK_2.5T';

              return (
                <div className="pt-2 border-t border-indigo-150 space-y-2.5 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <Form.Item
                      label={<span className="text-xs font-semibold">Số lượng xe cần tách:</span>}
                      name="split_truck_count"
                      initialValue={2}
                      rules={[
                        { required: true, message: 'Nhập số xe cần tách' },
                        {
                          validator: (_, v) =>
                            v === null || v === undefined || (v >= 2 && v <= 10)
                              ? Promise.resolve()
                              : Promise.reject(new Error('Số xe từ 2 đến 10'))
                        }
                      ]}
                      className="mb-0"
                    >
                      <NumericInput max={10} className="w-full text-xs" />
                    </Form.Item>

                    <Form.Item
                      label={<span className="text-xs font-semibold">Loại xe mặc định áp nhanh:</span>}
                      name="split_target_vehicle"
                      initialValue="TRUCK_2.5T"
                      className="mb-0"
                    >
                      <Select
                        className="text-xs w-full"
                        onChange={(val) => {
                          const nextArr = Array.from({ length: splitCnt }, () => val);
                          form.setFieldsValue({ split_vehicles: nextArr });
                        }}
                      >
                        {renderVehicleOptions()}
                      </Select>
                    </Form.Item>
                  </div>

                  {/* Chọn loại xe độc lập cho từng xe #1 .. #N */}
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-indigo-950">
                      Chọn loại xe cho từng xe tách:
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {Array.from({ length: splitCnt }).map((_, vIdx) => (
                        <Form.Item
                          key={vIdx}
                          label={<span className="text-[11px] font-semibold">Xe #{vIdx + 1}:</span>}
                          name={['split_vehicles', vIdx]}
                          initialValue={defaultVeh}
                          className="mb-0"
                        >
                          <Select className="text-xs w-full">
                            {renderVehicleOptions()}
                          </Select>
                        </Form.Item>
                      ))}
                    </div>
                  </div>

                  <Form.Item
                    label={<span className="text-xs font-semibold">Lý do tách nhiều xe:</span>}
                    name="split_reason"
                    initialValue="Cổng kho / cung đường vào kho hẹp, xe to không vào được"
                    className="mb-0"
                  >
                    <Select className="text-xs w-full">
                      <Option value="Cổng kho / cung đường vào kho hẹp, xe to không vào được">
                        Ngõ nhỏ / cổng kho hẹp, xe lớn không vào được
                      </Option>
                      <Option value="Khối lượng lô hàng lớn vượt tải trọng tối đa 1 xe/container">
                        Khối lượng hàng lớn vượt tải trọng 1 xe
                      </Option>
                      <Option value="Tuyến đường có biển giới hạn tải trọng xe trên 2.5T - 5T">
                        Tuyến đường giới hạn tải trọng
                      </Option>
                      <Option value="Quy định khung giờ cấm xe tải trọng lớn vào khu vực nội thành">
                        Khung giờ cấm xe tải trọng lớn vào nội thành
                      </Option>
                      <Option value="Cần giao hàng chia nhỏ về các kho nhánh khác nhau">
                        Cần chia nhỏ giao về nhiều kho nhánh khác nhau
                      </Option>
                    </Select>
                  </Form.Item>

                  <div className="p-2 bg-indigo-100/70 rounded-lg text-[11px] text-indigo-900 flex items-start gap-1.5">
                    <Info size={14} className="text-indigo-600 shrink-0 mt-0.5" />
                    <span>
                      Hệ thống sẽ chuyển phương án tách <b>N xe</b> sang Điều phối viên ALS để hiển thị đủ N sơ đồ xếp hàng 3D, phân bổ N xe và N tài xế tương ứng.
                    </span>
                  </div>
                </div>
              );
            }}
          </Form.Item>
        </div>

        <div className="mt-2 text-[11px] text-emerald-700 bg-emerald-50 px-2 py-1.5 rounded-lg border border-emerald-100">
          ℹ️ <b>Lưu ý:</b> Điều phối viên ALS sẽ tiếp nhận yêu cầu, phân tích phương án chọn xe tối ưu theo kích thước/tải trọng và liên hệ thống nhất cả loại xe &amp; giá cước với quý khách.
        </div>
      </div>
    </div>
  );
}

export function ConsultationCargoSection({
  cargoItems,
  totals,
  handleAddCargoItem,
  handleRemoveCargoItem,
  handleUpdateCargoItem,
  cargoErrors = {}
}) {
  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <div className="text-xs font-bold text-gray-700 uppercase flex items-center gap-1.5">
          <Package size={14} className="text-emerald-600" /> 4. Danh mục hàng hóa &amp; Quy cách ({cargoItems.length} mặt hàng)
        </div>
        <Button 
          type="dashed"
          size="small"
          icon={<Plus size={13} className="text-indigo-600" />}
          className="text-xs font-semibold text-indigo-600 border-indigo-300 hover:border-indigo-500"
          onClick={handleAddCargoItem}
        >
          Thêm hàng hóa
        </Button>
      </div>

      <div className="space-y-3 mb-4">
        {cargoItems.map((item, index) => {
          const isBulk = item.cargo_type === 'BULK';
          const errs = cargoErrors[item.id] || {};
          const st = (key) => (errs[key] ? 'error' : undefined);
          const hasErrors = Object.keys(errs).length > 0;
          const unitLabel = getItemUnitLabel(item);
          const qty = clampPackageCount(item.package_count);
          return (
            <div
              key={item.id}
              id={`cargo-item-${item.id}`}
              className={`bg-gray-50/90 p-3 rounded-xl border relative transition-all hover:border-indigo-200 ${hasErrors ? 'border-red-300' : 'border-gray-200'}`}
            >
              <div className="flex items-center justify-between pb-2 mb-2 border-b border-gray-200/80">
                <div className="flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-indigo-100 text-indigo-700 font-bold text-xs flex items-center justify-center">
                    {index + 1}
                  </span>
                  <span className="text-xs font-bold text-gray-800">
                    Mặt hàng #{index + 1}
                  </span>
                </div>
                {cargoItems.length > 1 && (
                  <Tooltip title="Xóa mặt hàng này">
                    <Button 
                      type="text" 
                      danger 
                      size="small" 
                      icon={<Trash2 size={13} />} 
                      onClick={() => handleRemoveCargoItem(item.id)} 
                      className="p-1 h-auto"
                    />
                  </Tooltip>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 mb-2.5">
                <div>
                  <div className="text-[11px] font-medium text-gray-600 mb-1">Tên hàng hóa *</div>
                  <Input 
                    placeholder="VD: Linh kiện, Nông sản..."
                    maxLength={CARGO_NAME_MAX_LENGTH}
                    value={item.cargo_name}
                    status={st('cargo_name')}
                    onChange={(e) => handleUpdateCargoItem(item.id, 'cargo_name', e.target.value)}
                    className="text-xs"
                  />
                  <FieldError message={errs.cargo_name} />
                </div>

                <div>
                  <div className="text-[11px] font-medium text-gray-600 mb-1">Loại hàng *</div>
                  <Select 
                    placeholder="Chọn loại hàng..."
                    value={item.cargo_type}
                    status={st('cargo_type')}
                    onChange={(val) => handleUpdateCargoItem(item.id, 'cargo_type', val)}
                    className="text-xs w-full"
                    allowClear
                  >
                    <Option value="GENERAL">📦 Hàng bách hóa / Kiện thông thường</Option>
                    <Option value="PALLET">🪵 Hàng đóng Pallet tiêu chuẩn</Option>
                    <Option value="BULK">🚛 Hàng rời / Hàng xao (nguyên xe)</Option>
                    <Option value="FRAGILE">🍶 Hàng điện tử dễ vỡ / Thiết bị đo</Option>
                    <Option value="VALUABLE">🔒 Hàng giá trị cao (Niêm chì)</Option>
                    <Option value="PERISHABLE">❄️ Hàng thực phẩm / Bảo quản lạnh</Option>
                  </Select>
                  <FieldError message={errs.cargo_type} />
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <div className="text-[11px] font-medium text-gray-600 mb-1">Số lượng</div>
                    <NumericInput
                      max={CARGO_PACKAGE_COUNT_MAX}
                      placeholder="Số lượng"
                      value={item.package_count}
                      status={st('package_count')}
                      onChange={(val) => handleUpdateCargoItem(item.id, 'package_count', val)}
                      className="w-full text-xs"
                    />
                    <FieldError message={errs.package_count} />
                  </div>
                  <div>
                    <div className="text-[11px] font-medium text-gray-600 mb-1">Đơn vị</div>
                    <Select
                      placeholder="Chọn..."
                      value={item.package_unit || undefined}
                      status={st('package_unit')}
                      onChange={(val) => handleUpdateCargoItem(item.id, 'package_unit', val || '')}
                      allowClear
                      className="text-xs w-full"
                      popupMatchSelectWidth={false}
                      options={CARGO_UNIT_OPTIONS.map((u) => ({ value: u, label: u }))}
                    />
                    <FieldError message={errs.package_unit} />
                  </div>
                </div>

                <div>
                  <div className="text-[11px] font-medium text-gray-600 mb-1">Trọng lượng (kg/{unitLabel}) *</div>
                  <NumericInput
                    max={CARGO_UNIT_WEIGHT_MAX_KG}
                    decimals={2}
                    value={item.weight}
                    status={st('weight')}
                    onChange={(val) => handleUpdateCargoItem(item.id, 'weight', val)}
                    placeholder={`VD: 150 kg/${unitLabel}`}
                    className="w-full text-xs font-semibold text-emerald-700"
                  />
                  <FieldError message={errs.weight} />
                  {qty > 1 && Number(item.weight) > 0 && (
                    <div className="text-[10px] text-gray-500 mt-0.5">
                      Tổng lô: {qty.toLocaleString('vi-VN')} {unitLabel} × {Number(item.weight).toLocaleString('vi-VN')} kg ={' '}
                      <b className="text-emerald-700">{(qty * Number(item.weight)).toLocaleString('vi-VN')} kg</b>
                    </div>
                  )}
                </div>
              </div>

              {!isBulk ? (
                <div className="pt-2 border-t border-gray-150 grid grid-cols-3 gap-2">
                  <div>
                    <span className="text-[10px] text-gray-500">Dài (cm):</span>
                    <NumericInput
                      max={CARGO_DIMENSION_LIMITS_CM.length_cm}
                      decimals={1}
                      placeholder="Dài..."
                      value={item.length_cm}
                      status={st('dimensions')}
                      onChange={(val) => handleUpdateCargoItem(item.id, 'length_cm', val)}
                      className="w-full text-xs"
                    />
                  </div>
                  <div>
                    <span className="text-[10px] text-gray-500">Rộng (cm):</span>
                    <NumericInput
                      max={CARGO_DIMENSION_LIMITS_CM.width_cm}
                      decimals={1}
                      placeholder="Rộng..."
                      value={item.width_cm}
                      status={st('dimensions')}
                      onChange={(val) => handleUpdateCargoItem(item.id, 'width_cm', val)}
                      className="w-full text-xs"
                    />
                  </div>
                  <div>
                    <span className="text-[10px] text-gray-500">Cao (cm):</span>
                    <NumericInput
                      max={CARGO_DIMENSION_LIMITS_CM.height_cm}
                      decimals={1}
                      placeholder="Cao..."
                      value={item.height_cm}
                      status={st('dimensions')}
                      onChange={(val) => handleUpdateCargoItem(item.id, 'height_cm', val)}
                      className="w-full text-xs"
                    />
                  </div>
                  {errs.dimensions && (
                    <div className="col-span-3">
                      <FieldError message={errs.dimensions} />
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-2 bg-emerald-50 rounded text-[11px] text-emerald-800">
                  ✓ Hàng rời xếp theo trọng tải xe (Không đo kích thước DxRxC)
                </div>
              )}

              <div className="mt-2 pt-2 border-t border-gray-100">
                <span className="text-[10px] text-gray-500 block mb-1">
                  Giá trị hàng khai báo (VNĐ - tùy chọn, từ 100.000 đ đến 100 tỷ đ):
                </span>
                {(() => {
                  const hasVal = item.declared_value !== null && item.declared_value !== undefined && String(item.declared_value).trim() !== '';
                  const numVal = Number(item.declared_value);
                  const liveDeclaredError =
                    errs.declared_value ||
                    (hasVal && (!Number.isFinite(numVal) || !Number.isInteger(numVal))
                      ? 'Giá trị hàng khai báo phải là số nguyên VNĐ hợp lệ'
                      : hasVal && numVal < 100000
                        ? 'Giá trị khai báo tối thiểu 100.000 VNĐ (hoặc để trống)'
                        : hasVal && numVal > DECLARED_VALUE_MAX_VND
                          ? 'Giá trị khai báo tối đa 100 tỷ VNĐ'
                          : '');
                  return (
                    <div className="w-full sm:max-w-xs">
                      <NumericInput
                        max={DECLARED_VALUE_MAX_VND}
                        thousands
                        placeholder="VD: 100.000.000"
                        value={item.declared_value}
                        status={liveDeclaredError ? 'error' : undefined}
                        onChange={(val) => handleUpdateCargoItem(item.id, 'declared_value', val)}
                        className="w-full text-xs"
                      />
                      <FieldError message={liveDeclaredError} />
                    </div>
                  );
                })()}
              </div>
            </div>
          );
        })}

        <div className="text-[11px] text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
          Lưu ý: NEXLOG không nhận vận chuyển hàng nguy hiểm hoặc chất dễ cháy nổ. Đối với lô hàng khối lượng lớn vượt tải trọng 01 phương tiện hoặc địa điểm có ngõ hẹp, hệ thống hỗ trợ tách nhiều xe và phân bổ sơ đồ xếp hàng riêng cho từng xe.
        </div>

        {/* Tổng kết quy cách toàn bộ lô hàng */}
        <div className="p-3 bg-indigo-50/70 rounded-xl border border-indigo-100 flex flex-wrap items-center justify-between text-xs text-indigo-900">
          <div>
            Tổng số lượng: <b>{summarizeQuantitiesByUnit(cargoItems)}</b>
            {cargoItems.length > 1 && <span className="text-indigo-700"> ({cargoItems.length} mặt hàng)</span>}
          </div>
          <div>
            Tổng trọng lượng thực: <b>{totals.actualWeight} kg</b>
          </div>
          <div>
            Tải trọng tính cước ước tính: <b className="text-amber-700 text-sm font-bold">{totals.chargeableWeight} kg</b>
          </div>
        </div>
        {(parseFloat(totals.actualWeight) || 0) > PUBLIC_FORM_MAX_ACTUAL_WEIGHT_KG && (
          <div role="alert" className="mt-2 p-2.5 rounded-lg border border-red-200 bg-red-50 text-xs font-semibold text-red-700">
            {MSG52_TEXT}
          </div>
        )}
      </div>
    </div>
  );
}

export function ConsultationVehicleRecommendationCard({
  totals,
  vehicleRecommendation,
  watchedValues,
  form
}) {
  if (!(parseFloat(totals?.actualWeight) > 0) || !vehicleRecommendation) return null;
  const currentSelected = watchedValues?.vehicle_type_required || 'TRUCK_2.5T';
  const isUnder = vehicleRecommendation.status === 'UNDER_CAPACITY';

  return (
    <div
      className={`mb-4 p-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2.5 ${
        isUnder
          ? 'bg-amber-50 border-amber-300 text-amber-950 shadow-xs'
          : 'bg-emerald-50/50 border-emerald-200 text-emerald-900'
      }`}
    >
      <div className="flex-1 min-w-[240px]">
        <div className="flex items-center gap-1.5 font-bold flex-wrap">
          {isUnder ? (
            <span className="text-amber-700 flex items-center gap-1">⚠️ KHUYẾN NGHỊ CHỌN LOẠI XE:</span>
          ) : (
            <span>💡 Gợi ý xếp xe theo hàng hóa:</span>
          )}
          <b className="text-indigo-700">{vehicleRecommendation.recommendedSpec.label}</b>
        </div>
        <div className="text-[11px] text-gray-600 mt-0.5">
          Quy cách thùng: {vehicleRecommendation.recommendedSpec.boxDimText} • Tải tối đa:{' '}
          <b>{vehicleRecommendation.recommendedSpec.maxPayloadKg.toLocaleString('vi-VN')} kg</b>
        </div>
        {vehicleRecommendation.reason && (
          <div
            className={`text-[11px] font-medium mt-1.5 p-2 rounded-lg border leading-relaxed ${
              isUnder
                ? 'text-amber-900 bg-amber-100/70 border-amber-200'
                : 'text-emerald-900 bg-white/80 border-emerald-200'
            }`}
          >
            ℹ️ {vehicleRecommendation.reason}
          </div>
        )}
      </div>
      {!vehicleRecommendation.isMultiTruck &&
        vehicleRecommendation.recommendedVehicleKey !== currentSelected && (
          <Button
            size="small"
            type="primary"
            className="text-xs font-semibold h-8 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg shrink-0"
            onClick={() =>
              form.setFieldsValue({
                vehicle_type_required: vehicleRecommendation.recommendedVehicleKey
              })
            }
          >
            Chọn {vehicleRecommendation.recommendedSpec.shortLabel}
          </Button>
        )}
    </div>
  );
}

