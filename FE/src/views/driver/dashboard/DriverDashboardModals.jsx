import React from 'react';
import { Modal, Upload, Input, InputNumber, Checkbox, Select, Button, App, theme } from 'antd';
import { Camera, Ban, DollarSign, FileText } from 'lucide-react';
import { uploadApi } from '../../../api/uploadApi';

const buildPhotoUploadProps = ({ value, setter, folder, name, uid, messageApi }) => ({
  listType: 'picture-card',
  maxCount: 1,
  accept: 'image/*',
  fileList: value ? [{ uid, name, status: 'done', url: value }] : [],
  customRequest: async ({ file, onSuccess, onError }) => {
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const dataUrl = await uploadApi.fileToDataUrl(file);
        setter(dataUrl);
        onSuccess?.({ url: dataUrl });
        messageApi?.info('Đã lưu ảnh tạm ngoại tuyến, sẽ đẩy lên Cloudinary khi đồng bộ.');
        return;
      }
      const uploaded = await uploadApi.uploadToCloudinary(file, folder);
      setter(uploaded.url);
      onSuccess?.({ url: uploaded.url });
      messageApi?.success('Đã tải ảnh lên Cloudinary thành công.');
    } catch (err) {
      messageApi?.error(err.message || 'Lỗi tải ảnh lên Cloudinary');
      onError?.(err);
    }
  },
  onRemove: () => {
    setter('');
    return true;
  }
});

const darkModalStyles = {
  container: {
    backgroundColor: '#0f1d36',
    border: '1px solid #263b63',
    borderRadius: '1.5rem',
    color: '#eaf1ff',
    padding: '1.25rem'
  },
  content: {
    backgroundColor: '#0f1d36',
    border: '1px solid #263b63',
    borderRadius: '1.5rem',
    color: '#eaf1ff',
    padding: '1.25rem'
  },
  header: {
    backgroundColor: 'transparent',
    borderBottom: '1px solid #1e3358',
    paddingBottom: '0.75rem',
    marginBottom: '0.75rem'
  }
};

const lightModalStyles = {
  container: {
    backgroundColor: '#ffffff',
    border: '1px solid #e2e8f0',
    borderRadius: '1.5rem',
    color: '#0f172a',
    padding: '1.25rem'
  },
  content: {
    backgroundColor: '#ffffff',
    border: '1px solid #e2e8f0',
    borderRadius: '1.5rem',
    color: '#0f172a',
    padding: '1.25rem'
  },
  header: {
    backgroundColor: 'transparent',
    borderBottom: '1px solid #e2e8f0',
    paddingBottom: '0.75rem',
    marginBottom: '0.75rem'
  }
};

export default function DriverDashboardModals({
  trip,
  tripData,
  stops,
  truck,
  activeStopTarget,
  actionLoading,
  // Accept Modal
  acceptModalOpen,
  setAcceptModalOpen,
  handleAcceptTrip,
  // Seal / Pickup Modal
  sealModalOpen,
  setSealModalOpen,
  handleSubmitPickup,
  cargoPhotoUrl,
  setCargoPhotoUrl,
  loadedCargoPhotoUrl,
  setLoadedCargoPhotoUrl,
  sealPhotoUrl,
  setSealPhotoUrl,
  sealNumber,
  setSealNumber,
  loadedPackages,
  setLoadedPackages,
  loadedWeight,
  setLoadedWeight,
  // POD / Delivery Modal
  podModalOpen,
  setPodModalOpen,
  handleSubmitDelivery,
  podPhotoUrl,
  setPodPhotoUrl,
  cutSealPhotoUrl,
  setCutSealPhotoUrl,
  unloadedCargoPhotoUrl,
  setUnloadedCargoPhotoUrl,
  receiverName,
  setReceiverName,
  deliveredPackages,
  setDeliveredPackages,
  docsHandedOver,
  setDocsHandedOver,
  // Refusal Modal
  refusalModalOpen,
  setRefusalModalOpen,
  handleSubmitRefusal,
  refusalReason,
  setRefusalReason,
  refusalCargoPhoto,
  setRefusalCargoPhoto,
  refusalNote,
  setRefusalNote,
  // Extra Fee Modal
  extraFeeModalOpen,
  setExtraFeeModalOpen,
  handleSubmitExtraFee,
  feeType,
  setFeeType,
  feeAmount,
  setFeeAmount,
  feeReason,
  setFeeReason,
  feePhotoUrl,
  setFeePhotoUrl,
  // Docs Modal
  docsModalOpen,
  setDocsModalOpen
}) {
  const { message } = App.useApp();
  const { token } = theme.useToken();
  const isDark = token.colorBgElevated === '#0f1d36';
  const modalStyles = isDark ? darkModalStyles : lightModalStyles;
  const titleCls = isDark ? 'text-white' : 'text-slate-900';
  const labelCls = isDark ? 'text-slate-200' : 'text-slate-800';
  const mutedCls = isDark ? 'text-slate-400' : 'text-slate-600';
  const subMutedCls = isDark ? 'text-slate-400' : 'text-slate-500';
  const infoBoxCls = isDark ? 'bg-slate-800/80 border-slate-700/80' : 'bg-slate-50 border-slate-200';
  const infoTextCls = isDark ? 'text-slate-300' : 'text-slate-700';
  const amberBoxCls = isDark ? 'bg-amber-500/15 border-amber-500/30 text-amber-200' : 'bg-amber-50 border-amber-200 text-amber-900';
  const amberTitleCls = isDark ? 'text-amber-300' : 'text-amber-800';
  const amberBodyCls = isDark ? 'text-amber-100/90' : 'text-amber-800';
  const exportHintCls = isDark ? 'text-blue-400' : 'text-blue-700';
  const importHintCls = isDark ? 'text-emerald-400' : 'text-emerald-700';
  const redTitleCls = isDark ? 'text-red-400' : 'text-red-600';
  const amberModalTitleCls = isDark ? 'text-amber-400' : 'text-amber-600';
  const blueIconCls = isDark ? 'text-blue-400' : 'text-blue-600';
  const activeOrderCargos =
    Array.isArray(activeStopTarget?.order?.order_cargos) &&
    activeStopTarget.order.order_cargos.length > 0
      ? activeStopTarget.order.order_cargos
      : activeStopTarget?.order?.cargos
        ? [activeStopTarget.order.cargos]
        : [];
  const orderTotalPackages = activeOrderCargos.reduce(
    (sum, c) => sum + Number(c?.quantity || 0),
    0,
  );
  const maxPackages = orderTotalPackages > 0 ? orderTotalPackages : 9999;
  return (
    <>
      {/* MODAL 0: XÁC NHẬN NHẬN CHUYẾN */}
      <Modal
        centered
        open={acceptModalOpen}
        onCancel={() => setAcceptModalOpen(false)}
        title={<span className={`font-bold ${titleCls}`}>Xác nhận nhận chuyến xe</span>}
        styles={modalStyles}
        okText="Tôi đồng ý nhận chuyến"
        cancelText="Đóng"
        confirmLoading={actionLoading}
        okButtonProps={{ className: "!bg-blue-600 hover:!bg-blue-500 !border-none !rounded-xl !font-bold" }}
        cancelButtonProps={{ className: "!rounded-xl" }}
        onOk={() => handleAcceptTrip(trip?.id)}
      >
        <p className={`text-sm ${infoTextCls} my-2`}>
          Bạn có chắc chắn muốn nhận chuyến xe <b>{trip?.trip_code}</b> không?
        </p>
        <p className={`text-xs ${subMutedCls}`}>
          Sau khi xác nhận, chuyến xe sẽ chuyển sang trạng thái Đã nhận chuyến.
        </p>
      </Modal>

      {/* MODAL 1: BỐC HÀNG & NIÊM CHÌ 3 BƯỚC */}
      <Modal
        centered 
        open={sealModalOpen} 
        onCancel={() => setSealModalOpen(false)} 
        title={<span className={`font-bold ${titleCls}`}>Lấy hàng &amp; Niêm chì 3 Bước</span>}
        styles={modalStyles} 
        okText="Lưu lấy hàng"
        confirmLoading={actionLoading}
        okButtonProps={{ className: "!bg-emerald-600 hover:!bg-emerald-500 !border-none !rounded-xl !font-bold" }}
        cancelButtonProps={{ className: "!rounded-xl" }}
        onOk={handleSubmitPickup}
      >
        <div className={`space-y-3 py-2 text-xs ${labelCls}`}>
          <p className={`${mutedCls}`}>
            Bắt buộc chụp đủ 3 ảnh: Hàng trước bốc, Hàng trong thùng xe, và Niêm chì kèm biển số xe.
          </p>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className={`font-bold ${labelCls} block mb-1`}>1. Hàng trước bốc (*)</label>
              <Upload
                {...buildPhotoUploadProps({
                  value: cargoPhotoUrl,
                  setter: setCargoPhotoUrl,
                  folder: 'nexlog/driver/pickup',
                  name: 'cargo.jpg',
                  uid: '-1',
                  messageApi: message
                })}
              >
                {!cargoPhotoUrl && (
                  <div className={`flex flex-col items-center ${subMutedCls}`}>
                    <Camera size={16}/>
                    <span className="text-[10px]">Trước bốc</span>
                  </div>
                )}
              </Upload>
            </div>

            <div>
              <label className={`font-bold ${labelCls} block mb-1`}>2. Hàng trên xe (*)</label>
              <Upload
                {...buildPhotoUploadProps({
                  value: loadedCargoPhotoUrl,
                  setter: setLoadedCargoPhotoUrl,
                  folder: 'nexlog/driver/pickup',
                  name: 'loaded.jpg',
                  uid: '-2',
                  messageApi: message
                })}
              >
                {!loadedCargoPhotoUrl && (
                  <div className={`flex flex-col items-center ${subMutedCls}`}>
                    <Camera size={16}/>
                    <span className="text-[10px]">Trong thùng</span>
                  </div>
                )}
              </Upload>
            </div>

            <div>
              <label className={`font-bold ${labelCls} block mb-1`}>3. Chì &amp; Biển số (*)</label>
              <Upload
                {...buildPhotoUploadProps({
                  value: sealPhotoUrl,
                  setter: setSealPhotoUrl,
                  folder: 'nexlog/driver/pickup',
                  name: 'seal.jpg',
                  uid: '-3',
                  messageApi: message
                })}
              >
                {!sealPhotoUrl && (
                  <div className={`flex flex-col items-center ${subMutedCls}`}>
                    <Camera size={16}/>
                    <span className="text-[10px]">Chì &amp; biển</span>
                  </div>
                )}
              </Upload>
            </div>
          </div>

          <div>
            <label className={`font-bold ${labelCls} block mb-1`}>Số chì niêm phong (*)</label>
            <Input 
              value={sealNumber} 
              onChange={(e) => setSealNumber(e.target.value)} 
              placeholder="VD: SEAL-998811" 
              className="py-1.5 font-mono font-bold"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={`font-bold ${labelCls} block mb-1`}>Số kiện bốc (*)</label>
              <InputNumber 
                min={1} 
                max={maxPackages}
                precision={0}
                maxLength={4}
                placeholder={orderTotalPackages > 0 ? `Tối đa ${orderTotalPackages}` : "VD: 20"}
                parser={(val) => String(val || '').replace(/[^\d]/g, '').slice(0, 4)}
                value={loadedPackages} 
                onChange={setLoadedPackages} 
                className="w-full"
              />
            </div>
            <div>
              <label className={`font-bold ${labelCls} block mb-1`}>Khối lượng (kg) (*)</label>
              <InputNumber 
                min={1} 
                max={Number(tripData?.trip?.truck?.allowed_payload) || 4000}
                precision={2}
                maxLength={6}
                placeholder="VD: 850"
                parser={(val) => {
                  const cleaned = String(val || '').replace(/[^0-9.]/g, '');
                  const [intPart = '', decPart] = cleaned.split('.');
                  return decPart !== undefined ? `${intPart.slice(0, 5)}.${decPart.slice(0, 2)}` : intPart.slice(0, 5);
                }}
                value={loadedWeight} 
                onChange={setLoadedWeight} 
                className="w-full"
              />
            </div>
          </div>
          <div className={`space-y-0.5 text-[11px] ${mutedCls}`}>
            {orderTotalPackages > 0 && (
              <span className="block">
                Số kiện theo đơn hàng: <b>{orderTotalPackages} kiện</b>
              </span>
            )}
            {tripData?.trip?.truck && (
              <span className="block">
                Tải trọng cho phép của xe: <b>{tripData.trip.truck.allowed_payload} kg</b>
              </span>
            )}
          </div>
        </div>
      </Modal>

      {/* MODAL 2: GIAO HÀNG & BIÊN BẢN POD (HOẶC HẠ HÀNG HOÀN TẠI KHO ALS) */}
      {(() => {
        const rawStopType = String(
          activeStopTarget?.raw_stop_type || activeStopTarget?.stop_type || ''
        )
          .trim()
          .toUpperCase();
        const isReturnToAls =
          rawStopType === 'RETURN' ||
          rawStopType === 'RETURN_TO_WAREHOUSE' ||
          rawStopType === 'HOÀN KHO';

        return (
          <Modal
            centered
            open={podModalOpen}
            onCancel={() => setPodModalOpen(false)}
            title={
              <span className={`font-bold ${titleCls}`}>
                {isReturnToAls
                  ? 'Hạ hàng hoàn tại Kho ALS & Đóng đơn'
                  : 'Biên bản Giao nhận Hàng POD'}
              </span>
            }
            styles={modalStyles}
            okText={
              isReturnToAls
                ? 'Xác nhận hạ kho ALS & Đóng đơn'
                : 'Lưu giao hàng'
            }
            confirmLoading={actionLoading}
            okButtonProps={{
              className:
                '!bg-emerald-600 hover:!bg-emerald-500 !border-none !rounded-xl !font-bold'
            }}
            cancelButtonProps={{ className: '!rounded-xl' }}
            onOk={handleSubmitDelivery}
          >
            <div className={`space-y-3 py-2 text-xs ${labelCls}`}>
              {isReturnToAls ? (
                <div className="space-y-3">
                  <div className={`p-2.5 rounded-xl border ${amberBoxCls}`}>
                    <p className={`font-bold mb-0.5 ${amberTitleCls}`}>
                      Điểm hạ hàng hoàn lưu giữ tại Kho ALS
                    </p>
                    <p className={`text-[11px] ${amberBodyCls}`}>
                      Kho tiếp nhận:{' '}
                      <b>
                        {activeStopTarget?.location?.name ||
                          activeStopTarget?.location?.address ||
                          'Kho ALS'}
                      </b>
                      . Sau khi chụp ảnh xác nhận dỡ hàng vào kho, đơn hàng sẽ
                      được đóng và hoàn tất chuyến xe.
                    </p>
                  </div>
                  <div>
                    <label className={`font-bold ${labelCls} block mb-1`}>
                      Ảnh hàng hóa đã dỡ vào Kho ALS lưu giữ (*)
                    </label>
                    <Upload
                      {...buildPhotoUploadProps({
                        value: unloadedCargoPhotoUrl || podPhotoUrl,
                        setter: (val) => {
                          setUnloadedCargoPhotoUrl(val);
                          setPodPhotoUrl(val);
                        },
                        folder: 'nexlog/driver/return_warehouse',
                        name: 'als_warehouse_unload.jpg',
                        uid: '-1',
                        messageApi: message
                      })}
                    >
                      {!(unloadedCargoPhotoUrl || podPhotoUrl) && (
                        <div className={`flex flex-col items-center ${subMutedCls}`}>
                          <Camera size={16} />
                          <span className="text-[10px]">Ảnh hạ kho ALS</span>
                        </div>
                      )}
                    </Upload>
                  </div>
                  <div>
                    <label className={`font-bold ${labelCls} block mb-1`}>
                      Thủ kho ALS tiếp nhận / Ghi chú (Tùy chọn)
                    </label>
                    <Input
                      value={receiverName}
                      onChange={(e) => setReceiverName(e.target.value)}
                      placeholder="VD: Thủ kho ALS Nội Bài - Đã nhập kho lưu giữ"
                      className="py-1.5"
                    />
                  </div>
                </div>
              ) : String(activeStopTarget?.order?.order_type || '').toUpperCase() === 'EXPORT' ? (
                <div className="space-y-2">
                  <p className={`font-bold mb-1 ${exportHintCls}`}>
                    Đơn hàng Xuất Khẩu: Chụp ảnh niêm chì tại điểm giao &amp; ảnh dỡ hàng
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className={`font-bold ${labelCls} block mb-1`}>
                        Ảnh dỡ hàng (*)
                      </label>
                      <Upload
                        {...buildPhotoUploadProps({
                          value: unloadedCargoPhotoUrl,
                          setter: setUnloadedCargoPhotoUrl,
                          folder: 'nexlog/driver/delivery',
                          name: 'unloaded.jpg',
                          uid: '-1',
                          messageApi: message
                        })}
                      >
                        {!unloadedCargoPhotoUrl && (
                          <div className={`flex flex-col items-center ${subMutedCls}`}>
                            <Camera size={16} />
                            <span className="text-[10px]">Dỡ hàng</span>
                          </div>
                        )}
                      </Upload>
                    </div>
                    <div>
                      <label className={`font-bold ${labelCls} block mb-1`}>
                        Ảnh niêm chì tại điểm giao (*)
                      </label>
                      <Upload
                        {...buildPhotoUploadProps({
                          value: cutSealPhotoUrl,
                          setter: setCutSealPhotoUrl,
                          folder: 'nexlog/driver/delivery',
                          name: 'seal.jpg',
                          uid: '-2',
                          messageApi: message
                        })}
                      >
                        {!cutSealPhotoUrl && (
                          <div className={`flex flex-col items-center ${subMutedCls}`}>
                            <Camera size={16} />
                            <span className="text-[10px]">Niêm chì</span>
                          </div>
                        )}
                      </Upload>
                    </div>
                  </div>
                  <div>
                    <label className={`font-bold ${labelCls} block mb-1`}>
                      Người tiếp nhận kho ALS (Tùy chọn)
                    </label>
                    <Input
                      value={receiverName}
                      onChange={(e) => setReceiverName(e.target.value)}
                      placeholder="VD: Thủ kho ALS Nội Bài"
                      className="py-1.5"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <p className={`font-bold mb-1 ${importHintCls}`}>
                    Đơn hàng Nhập Khẩu: Bắt buộc đủ 3 ảnh (Cắt chì, Dỡ hàng, POD ký nhận)
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className={`font-bold ${labelCls} block mb-1`}>
                        Ảnh cắt chì (*)
                      </label>
                      <Upload
                        {...buildPhotoUploadProps({
                          value: cutSealPhotoUrl,
                          setter: setCutSealPhotoUrl,
                          folder: 'nexlog/driver/delivery',
                          name: 'cut.jpg',
                          uid: '-1',
                          messageApi: message
                        })}
                      >
                        {!cutSealPhotoUrl && (
                          <div className={`flex flex-col items-center ${subMutedCls}`}>
                            <Camera size={16} />
                            <span className="text-[10px]">Cắt chì</span>
                          </div>
                        )}
                      </Upload>
                    </div>
                    <div>
                      <label className={`font-bold ${labelCls} block mb-1`}>
                        Ảnh dỡ hàng (*)
                      </label>
                      <Upload
                        {...buildPhotoUploadProps({
                          value: unloadedCargoPhotoUrl,
                          setter: setUnloadedCargoPhotoUrl,
                          folder: 'nexlog/driver/delivery',
                          name: 'unloaded.jpg',
                          uid: '-2',
                          messageApi: message
                        })}
                      >
                        {!unloadedCargoPhotoUrl && (
                          <div className={`flex flex-col items-center ${subMutedCls}`}>
                            <Camera size={16} />
                            <span className="text-[10px]">Dỡ hàng</span>
                          </div>
                        )}
                      </Upload>
                    </div>
                    <div>
                      <label className={`font-bold ${labelCls} block mb-1`}>
                        Ảnh POD (*)
                      </label>
                      <Upload
                        {...buildPhotoUploadProps({
                          value: podPhotoUrl,
                          setter: setPodPhotoUrl,
                          folder: 'nexlog/driver/delivery',
                          name: 'pod.jpg',
                          uid: '-3',
                          messageApi: message
                        })}
                      >
                        {!podPhotoUrl && (
                          <div className={`flex flex-col items-center ${subMutedCls}`}>
                            <Camera size={16} />
                            <span className="text-[10px]">Chụp POD</span>
                          </div>
                        )}
                      </Upload>
                    </div>
                  </div>
                  <div>
                    <label className={`font-bold ${labelCls} block mb-1 mt-2`}>
                      Họ tên người nhận hàng (*)
                    </label>
                    <Input
                      value={receiverName}
                      onChange={(e) => setReceiverName(e.target.value)}
                      placeholder="VD: Nguyễn Văn C"
                      className="py-1.5"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className={`font-bold ${labelCls} block mb-1`}>
                  {isReturnToAls
                    ? 'Số kiện hạ kho ALS thực tế'
                    : 'Số kiện đã giao thực tế'}
                </label>
                <InputNumber
                  min={1}
                  max={maxPackages}
                  precision={0}
                  maxLength={4}
                  placeholder={orderTotalPackages > 0 ? `Tối đa ${orderTotalPackages}` : "VD: 20"}
                  parser={(val) => String(val || '').replace(/[^\d]/g, '').slice(0, 4)}
                  value={deliveredPackages}
                  onChange={setDeliveredPackages}
                  className="w-full"
                />
              </div>

              {!isReturnToAls && (
                <div className="pt-1">
                  <Checkbox
                    checked={docsHandedOver}
                    onChange={(e) => setDocsHandedOver(e.target.checked)}
                    className={`font-bold ${labelCls}`}
                  >
                    Đã bàn giao đủ chứng từ
                  </Checkbox>
                </div>
              )}
            </div>
          </Modal>
        );
      })()}

      {/* MODAL 3: KHÁCH CHƯA NHẬN ĐƯỢC HÀNG — LƯU XE CHỜ TẠI KHO KHÁCH */}
      <Modal
        centered
        open={refusalModalOpen}
        onCancel={() => setRefusalModalOpen(false)}
        title={<span className={`font-bold flex items-center gap-1.5 text-amber-700`}><Ban size={18}/> Khách chưa nhận được hàng</span>}
        styles={modalStyles}
        okText="Xác nhận lưu xe chờ tại kho khách"
        cancelText="Đóng"
        confirmLoading={actionLoading}
        okButtonProps={{ className: "!bg-amber-600 hover:!bg-amber-500 !border-none !rounded-xl !font-bold !text-white" }}
        cancelButtonProps={{ className: "!rounded-xl !bg-white !text-slate-700 !border-slate-300" }}
        onOk={handleSubmitRefusal}
      >
        <div className={`space-y-3 py-2 text-xs ${labelCls}`}>
          <p className={`${mutedCls}`}>
            Ghi nhận khách chưa thể nhận hàng ngay. <b>Xe sẽ để lại chờ tại kho của khách</b> cho đến khi khách nhận hàng xong; miễn phí chờ đến 17:00, sau 17:00 tính phí chờ theo hợp đồng và phụ cấp tài xế nghỉ gần đó cho khách.
          </p>

          <div>
            <label className={`font-bold ${labelCls} block mb-1`}>Lý do khách chưa nhận hàng (*) (Bắt buộc)</label>
            <Input 
              value={refusalReason} 
              onChange={(e) => setRefusalReason(e.target.value)} 
              placeholder="VD: Kho khách hết giờ nhận hàng, thủ kho đi vắng, hẹn sáng mai dỡ hàng..." 
              className="py-1.5"
              style={{ backgroundColor: "#ffffff", color: "#0f172a", borderColor: "#cbd5e1" }}
            />
          </div>

          <div>
            <label className={`font-bold ${labelCls} block mb-1`}>Ảnh hiện trường xe/hàng tại kho khách (*) (Bắt buộc)</label>
            <Upload
              {...buildPhotoUploadProps({
                value: refusalCargoPhoto,
                setter: setRefusalCargoPhoto,
                folder: 'nexlog/driver/refusal',
                name: 'refusal.jpg',
                uid: '-1',
                messageApi: message
              })}
            >
              {!refusalCargoPhoto && (
                <div className={`flex flex-col items-center ${subMutedCls}`}>
                  <Camera size={16}/>
                  <span className="text-[10px]">Ảnh hàng</span>
                </div>
              )}
            </Upload>
          </div>

          <div>
            <label className={`font-bold ${labelCls} block mb-1`}>Ghi chú bổ sung (Tùy chọn)</label>
            <Input.TextArea 
              rows={2}
              value={refusalNote} 
              onChange={(e) => setRefusalNote(e.target.value)} 
              placeholder="Ý kiến của khách, thời gian chờ..." 
              style={{ backgroundColor: "#ffffff", color: "#0f172a", borderColor: "#cbd5e1" }}
            />
          </div>
        </div>
      </Modal>

      {/* MODAL 4: ĐỀ XUẤT PHỤ PHÍ */}
      <Modal
        centered
        open={extraFeeModalOpen}
        onCancel={() => setExtraFeeModalOpen(false)}
        title={<span className={`font-bold flex items-center gap-1.5 ${amberModalTitleCls}`}><DollarSign size={18}/> Đề xuất Phụ phí</span>}
        styles={modalStyles}
        okText="Gửi đề xuất phí"
        confirmLoading={actionLoading}
        okButtonProps={{ className: "!bg-amber-600 hover:!bg-amber-500 !border-none !rounded-xl !font-bold" }}
        cancelButtonProps={{ className: "!rounded-xl" }}
        onOk={handleSubmitExtraFee}
      >
        <div className={`space-y-3 py-2 text-xs ${labelCls}`}>
          <p className={`${mutedCls}`}>
            Phụ phí đề xuất sẽ ở trạng thái <b>Proposed</b>. Điều phối viên sẽ nhận được thông báo để xác nhận hoặc từ chối.
          </p>

          <div>
            <label className={`font-bold ${labelCls} block mb-1`}>Loại phụ phí (*) (Bắt buộc)</label>
            <Select 
              value={feeType} 
              onChange={setFeeType} 
              className="w-full"
            >
              <Select.Option value="SURCHARGE">SURCHARGE — Phụ phí bốc xếp / nâng hạ / phát sinh</Select.Option>
              <Select.Option value="WAITING">WAITING — Phí chờ đợi quá giờ miễn phí</Select.Option>
              <Select.Option value="COLLECTION_ON_BEHALF">COLLECTION_ON_BEHALF — Trả kho / chi hộ khách</Select.Option>
            </Select>
          </div>

          <div>
            <label className={`font-bold ${labelCls} block mb-1`}>Số tiền đề xuất (VND) (*)</label>
            <InputNumber 
              min={1000} 
              step={10000} 
              value={feeAmount} 
              onChange={setFeeAmount} 
              formatter={(val) => `${val}`.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}
              className="w-full"
            />
          </div>

          <div>
            <label className={`font-bold ${labelCls} block mb-1`}>Lý do phát sinh (*) (Bắt buộc)</label>
            <Input 
              value={feeReason} 
              onChange={(e) => setFeeReason(e.target.value)} 
              placeholder="VD: Không có xe nâng, phải thuê nhân công bốc dỡ ngoài..." 
              className="py-1.5"
            />
          </div>

          <div>
            <label className={`font-bold ${labelCls} block mb-1`}>Ảnh chứng từ / Biên lai (*) (Bắt buộc)</label>
            <Upload
              {...buildPhotoUploadProps({
                value: feePhotoUrl,
                setter: setFeePhotoUrl,
                folder: 'nexlog/driver/extra-fees',
                name: 'receipt.jpg',
                uid: '-1',
                messageApi: message
              })}
            >
              {!feePhotoUrl && (
                <div className={`flex flex-col items-center ${subMutedCls}`}>
                  <Camera size={16}/>
                  <span className="text-[10px]">Chứng từ</span>
                </div>
              )}
            </Upload>
          </div>
        </div>
      </Modal>

      {/* MODAL 5: CHỨNG TỪ CHUYẾN XE */}
      <Modal
        centered
        open={docsModalOpen}
        onCancel={() => setDocsModalOpen(false)}
        title={<span className={`font-bold flex items-center gap-1.5 ${titleCls}`}><FileText size={18} className={blueIconCls}/> Chứng từ chuyến xe</span>}
        styles={modalStyles}
        footer={[
          <Button key="close" type="primary" onClick={() => setDocsModalOpen(false)} className="!bg-blue-600 hover:!bg-blue-500 !border-none !rounded-xl !font-bold !px-5">
            Đóng
          </Button>
        ]}
      >
        <div className={`py-2 text-xs space-y-3 ${labelCls}`}>
          <div className={`p-3 rounded-xl border ${infoBoxCls}`}>
            <span className={`font-bold block mb-1 ${titleCls}`}>1. Giấy vận tải điện tử</span>
            <p className={infoTextCls}>Mã chuyến: <b>{trip?.trip_code}</b></p>
            <p className={infoTextCls}>Xe phụ trách: <b>{truck?.plate_number}</b> ({truck?.model})</p>
            <p className={infoTextCls}>Lộ trình: {stops.length} điểm dừng</p>
          </div>

          <div className={`p-3 rounded-xl border ${infoBoxCls}`}>
            <span className={`font-bold block mb-1 ${titleCls}`}>2. Chứng từ khách hàng đính kèm</span>
            {stops.map((s) => (
              <div key={s.id} className={`py-1 border-b last:border-0 ${isDark ? 'border-slate-700/80' : 'border-slate-200'}`}>
                <span className={`font-semibold ${labelCls}`}>Điểm #{s.sequence} - Đơn {s.order?.order_code || 'N/A'}:</span>
                <p className={`text-[11px] ${mutedCls}`}>Người nhận: {s.order?.receiver_name || 'Khách hàng'} • ĐT: {s.order?.receiver_phone || 'N/A'}</p>
              </div>
            ))}
          </div>

          <p className={`text-[11px] italic ${subMutedCls}`}>
            Chứng từ chuyến xe đã được lưu đệm trên thiết bị để bạn có thể xem lại ngay cả khi mất sóng.
          </p>
        </div>
      </Modal>
    </>
  );
}

