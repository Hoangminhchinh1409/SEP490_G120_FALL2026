import React from 'react';
import { Input, Select, Button, Tooltip } from 'antd';
import { Package, Plus, Trash2 } from 'lucide-react';
import {
  CARGO_NAME_MAX_LENGTH,
  CARGO_DIMENSION_LIMITS_CM,
  DECLARED_VALUE_MAX_VND,
  CARGO_PACKAGE_COUNT_MAX,
  CARGO_UNIT_WEIGHT_MAX_KG,
  CARGO_UNIT_OPTIONS,
  clampPackageCount,
  getItemUnitLabel,
  summarizeQuantitiesByUnit
} from '../../home/consultation/cargoValidation';
import NumericInput from '../../home/consultation/NumericInput';

const { Option } = Select;

const FieldError = ({ message }) =>
  message ? <div className="text-[10px] text-red-500 mt-0.5 leading-tight">{message}</div> : null;

export default function OrderFormCargoSection({
  cargoItems,
  updateCargoItem,
  removeCargoItem,
  addCargoItem,
  totals,
  cargoErrors = {}
}) {
  return (
    <>
      <div className="flex items-center justify-between mb-2">
        <div className="text-xs font-bold text-gray-700 uppercase tracking-wider flex items-center gap-1.5">
          <Package size={15} className="text-indigo-600" />
          4. Danh mục hàng hóa &amp; quy cách ({cargoItems.length} mặt hàng)
        </div>
        <Button
          type="dashed"
          size="small"
          icon={<Plus size={13} />}
          onClick={addCargoItem}
          className="text-indigo-600 border-indigo-300 hover:text-indigo-700 text-xs font-medium"
        >
          Thêm hàng hóa
        </Button>
      </div>

      <div className="space-y-3 mb-4">
        {cargoItems.map((item, idx) => {
          const isBulk = item.cargo_type === 'BULK';
          const errs = cargoErrors[item.id] || {};
          const st = (field) => (errs[field] ? 'error' : undefined);
          const unitLabel = getItemUnitLabel(item);
          const qty = clampPackageCount(item.package_count);
          const volM3 =
            !isBulk && item.length_cm && item.width_cm && item.height_cm
              ? ((Number(item.length_cm) * Number(item.width_cm) * Number(item.height_cm)) / 1000000).toFixed(2)
              : null;
          const dimWeightKg = volM3 ? (Number(volM3) * 200).toFixed(1) : null;

          return (
            <div key={item.id} className="p-3 bg-white border border-indigo-200/80 rounded-xl relative shadow-xs">
              <div className="flex items-center justify-between mb-2 pb-1.5 border-b border-gray-100">
                <div className="flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-indigo-100 text-indigo-700 font-bold text-[11px] flex items-center justify-center">
                    {idx + 1}
                  </span>
                  <span className="text-xs font-bold text-gray-800">
                    Mặt hàng #{idx + 1}
                  </span>
                </div>
                {cargoItems.length > 1 && (
                  <Tooltip title="Xóa mặt hàng này">
                    <Button
                      type="text"
                      danger
                      size="small"
                      icon={<Trash2 size={13} />}
                      onClick={() => removeCargoItem(item.id)}
                      className="p-1 h-auto"
                    />
                  </Tooltip>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 mb-2.5">
                <div>
                  <div className="text-[11px] font-medium text-gray-600 mb-1">
                    Tên hàng hóa <span className="text-red-500">*</span>
                  </div>
                  <Input
                    placeholder="VD: Linh kiện, Nông sản..."
                    maxLength={CARGO_NAME_MAX_LENGTH}
                    value={item.cargo_name}
                    status={st('cargo_name')}
                    onChange={(e) => updateCargoItem(item.id, 'cargo_name', e.target.value)}
                    className="text-xs"
                  />
                  <FieldError message={errs.cargo_name} />
                </div>

                <div>
                  <div className="text-[11px] font-medium text-gray-600 mb-1">
                    Loại hàng <span className="text-red-500">*</span>
                  </div>
                  <Select
                    placeholder="Chọn loại hàng..."
                    value={item.cargo_type}
                    status={st('cargo_type')}
                    onChange={(val) => updateCargoItem(item.id, 'cargo_type', val)}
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
                      onChange={(val) => updateCargoItem(item.id, 'package_count', val)}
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
                      onChange={(val) => updateCargoItem(item.id, 'package_unit', val || '')}
                      allowClear
                      className="text-xs w-full"
                      popupMatchSelectWidth={false}
                      options={CARGO_UNIT_OPTIONS.map((u) => ({ value: u, label: u }))}
                    />
                    <FieldError message={errs.package_unit} />
                  </div>
                </div>

                <div>
                  <div className="text-[11px] font-medium text-gray-600 mb-1">
                    {isBulk ? 'Trọng tải hàng rời (kg)' : `Trọng lượng (kg/${unitLabel})`}{' '}
                    <span className="text-red-500">*</span>
                  </div>
                  <NumericInput
                    max={CARGO_UNIT_WEIGHT_MAX_KG}
                    decimals={2}
                    value={item.weight}
                    status={st('weight')}
                    onChange={(val) => updateCargoItem(item.id, 'weight', val)}
                    placeholder={`VD: 150 kg/${unitLabel}`}
                    className="w-full text-xs font-semibold text-indigo-700"
                  />
                  <FieldError message={errs.weight} />
                  {qty > 1 && Number(item.weight) > 0 && (
                    <div className="text-[10px] text-gray-500 mt-0.5">
                      Tổng lô: {qty.toLocaleString('vi-VN')} {unitLabel} × {Number(item.weight).toLocaleString('vi-VN')} kg ={' '}
                      <b className="text-indigo-700">{(qty * Number(item.weight)).toLocaleString('vi-VN')} kg</b>
                    </div>
                  )}
                </div>
              </div>

              {!isBulk ? (
                <div className="pt-2 border-t border-gray-150">
                  {volM3 && (
                    <div className="flex justify-end mb-1">
                      <span className="text-[10px] text-indigo-600 font-medium">
                        Thể tích: <b>{volM3} m³</b> • Quy đổi thể tích (÷5000): <b>{dimWeightKg} kg</b>
                      </span>
                    </div>
                  )}
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <span className="text-[10px] text-gray-500">Dài (cm):</span>
                      <NumericInput
                        max={CARGO_DIMENSION_LIMITS_CM.length_cm}
                        decimals={1}
                        placeholder="Dài..."
                        value={item.length_cm}
                        status={st('dimensions')}
                        onChange={(val) => updateCargoItem(item.id, 'length_cm', val)}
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
                        onChange={(val) => updateCargoItem(item.id, 'width_cm', val)}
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
                        onChange={(val) => updateCargoItem(item.id, 'height_cm', val)}
                        className="w-full text-xs"
                      />
                    </div>
                  </div>
                  {errs.dimensions && <FieldError message={errs.dimensions} />}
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
                  const hasVal =
                    item.declared_value !== null &&
                    item.declared_value !== undefined &&
                    String(item.declared_value).trim() !== '';
                  const numVal = Number(item.declared_value);
                  const liveErr =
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
                        status={liveErr ? 'error' : undefined}
                        onChange={(val) => updateCargoItem(item.id, 'declared_value', val)}
                        className="w-full text-xs"
                      />
                      <FieldError message={liveErr} />
                    </div>
                  );
                })()}
              </div>
            </div>
          );
        })}

        <div className="text-[11px] text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
          Lưu ý: Hệ thống <b>không nhận vận chuyển hàng nguy hiểm / chất dễ cháy nổ</b>. Lô hàng khối lượng lớn vượt tải 01 xe hoặc cần xe nhỏ vào ngõ hẹp có thể tách nhiều xe.
        </div>

        {/* Tổng kết */}
        <div className="bg-indigo-50/70 p-2.5 rounded-xl border border-indigo-100 flex flex-wrap items-center justify-between text-xs">
          <div>
            <span className="text-gray-600">Tổng số lượng: </span>
            <b className="text-gray-900">{summarizeQuantitiesByUnit(cargoItems) || `${totals.totalCount} kiện`}</b>
          </div>
          <div>
            <span className="text-gray-600">Tổng trọng lượng thực: </span>
            <b className="text-indigo-700">{totals.actualWeight} kg</b>
          </div>
          <div>
            <span className="text-gray-600">Tải trọng tính cước ước tính: </span>
            <b className="text-amber-700 font-bold">{totals.chargeableWeight} kg</b>
          </div>
        </div>
      </div>
    </>
  );
}

