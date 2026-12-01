import { useState, useEffect } from 'react';
import { Modal, Button, Input, InputNumber, Tag, Select, Checkbox, Radio, Upload, Image, message } from 'antd';
import { AlertTriangle, ArrowUpRight, RotateCcw, Camera, CheckCircle2, FilePlus2, PhoneCall, Upload as UploadIcon } from 'lucide-react';
import { dispatcherApi } from '../../../api/dispatcherApi';
import { uploadApi } from '../../../api/uploadApi';

const { Option } = Select;

const INCIDENT_TYPE_OPTIONS = [
  { value: 'Mechanical Breakdown', label: 'Hỏng xe giữa đường (Mechanical Breakdown)' },
  { value: 'Traffic Accident', label: 'Tai nạn giao thông (Traffic Accident)' },
  { value: 'Cargo Damage', label: 'Hư hỏng hàng hóa (Cargo Damage)' },
  { value: 'Cargo Theft/Loss', label: 'Thất thoát / Mất cắp hàng hóa (Cargo Theft/Loss)' },
  { value: 'Traffic Congestion', label: 'Ùn tắc / Cấm đường (Traffic Congestion)' },
  { value: 'Weather Delay', label: 'Chậm trễ do thời tiết (Weather Delay)' },
  { value: 'Delivery Delay', label: 'Giao trễ gây thiệt hại cho khách (Delivery Delay)' },
  { value: 'Wrong Delivery', label: 'Giao nhầm / sai địa chỉ / sai người nhận (Wrong Delivery)' },
  { value: 'Other', label: 'Sự cố khác (Other)' }
];

const normalizeTypeCode = (rawType) => {
  const norm = String(rawType || 'OTHER').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_');
  if (norm === 'MECHANICAL_BREAKDOWN' || norm === 'BREAKDOWN' || norm === 'VEHICLE_ISSUE' || norm === 'ENGINE_BREAKDOWN') return 'Mechanical Breakdown';
  if (norm === 'TRAFFIC_ACCIDENT' || norm === 'ACCIDENT') return 'Traffic Accident';
  if (norm === 'CARGO_DAMAGE' || norm === 'CARGO_DAMAGED' || norm === 'DAMAGED_CARGO' || norm === 'DAMAGED_LOST_CARGO') return 'Cargo Damage';
  if (norm === 'CARGO_THEFT_LOSS' || norm === 'CARGO_LOST') return 'Cargo Theft/Loss';
  if (norm === 'TRAFFIC_CONGESTION' || norm === 'TRAFFIC' || norm === 'ROAD_BAN' || norm === 'CARGO_HELD' || norm === 'HELD_BY_AUTHORITIES' || norm === 'SEIZED_BY_AUTHORITY') return 'Traffic Congestion';
  if (norm === 'WEATHER_DELAY') return 'Weather Delay';
  if (norm === 'DELIVERY_DELAY' || norm === 'DELIVERY_DELAY_DAMAGE' || norm === 'LATE_DELIVERY') return 'Delivery Delay';
  if (norm === 'WRONG_DELIVERY' || norm === 'MISDELIVERY' || norm === 'MIS_DELIVERY') return 'Wrong Delivery';
  return 'Other';
};

// Loại tự động thuộc diện bồi thường (khớp BE utils/incidentTypeHelper.js).
// Loại khác vẫn được chuyển Quản lý nếu Điều phối viên xác nhận HÀNG CỦA KHÁCH BỊ ẢNH HƯỞNG.
const ESCALATION_ELIGIBLE_TYPES = [
  'Cargo Damage',
  'Cargo Theft/Loss',
  'Traffic Accident',
  'Delivery Delay',
  'Wrong Delivery'
];

const IncidentDetailsModal = ({ open, incident, onCancel, onResolveSuccess, onClaimCreated, isReadOnly = false }) => {
  if (!open || !incident) return null;
  return (
    <IncidentDetailsModalContent
      key={incident.raw_id || incident.id}
      open={open}
      incident={incident}
      onCancel={onCancel}
      onResolveSuccess={onResolveSuccess}
      onClaimCreated={onClaimCreated}
      isReadOnly={isReadOnly}
    />
  );
};

function IncidentDetailsModalContent({ open, incident, onCancel, onResolveSuccess, onClaimCreated, isReadOnly = false }) {
  const initialType = normalizeTypeCode(incident.raw_type || incident.type);
  const initialFirstTripOrder = Array.isArray(incident.trip_orders) && incident.trip_orders.length > 0 ? incident.trip_orders[0] : null;
  const hasPendingCallClaim = (Array.isArray(incident.claims) ? incident.claims : []).some(
    (cl) => ['APPROVED', 'REJECTED'].includes(String(cl.status || '').toUpperCase()) && !cl.called_at
  );

  const [resolutionNote, setResolutionNote] = useState(incident.resolution_note || '');
  const [escalationReason, setEscalationReason] = useState(
    incident.escalation_reason ||
      'Sự cố nghiêm trọng vượt thẩm quyền Điều phối viên, đề xuất Quản lý phê duyệt phương án xử lý / bồi thường.'
  );
  const [cargoAffectedOnEscalate, setCargoAffectedOnEscalate] = useState(
    typeof incident.cargo_affected === 'boolean' ? incident.cargo_affected : null
  );
  const [selectedType, setSelectedType] = useState(initialType);
  const [mode, setMode] = useState(hasPendingCallClaim ? 'RECORD_CALL' : 'RESOLVE'); // 'RESOLVE' | 'REPLACE' | 'ESCALATE' | 'CREATE_CLAIM' | 'RECORD_CALL'
  const [replacementTruck, setReplacementTruck] = useState(null);
  const [replacementDriver, setReplacementDriver] = useState(null);
  const [newSealNumber, setNewSealNumber] = useState('');
  const [replacementReason, setReplacementReason] = useState('Hỏng xe giữa đường cần chuyển tải gấp');
  const [claimOrderId, setClaimOrderId] = useState(initialFirstTripOrder ? initialFirstTripOrder.id : null);
  const [claimType, setClaimType] = useState('Damage');
  const [claimAmount, setClaimAmount] = useState(0);
  const [claimReason, setClaimReason] = useState(incident.description || '');
  const [customerInformed, setCustomerInformed] = useState(false);
  const [claimFileList, setClaimFileList] = useState([]);
  const [callContactPhone, setCallContactPhone] = useState(initialFirstTripOrder?.contact_phone || '');
  const [callNote, setCallNote] = useState('');
  const [trucks, setTrucks] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      dispatcherApi.getTrucks().catch(() => []),
      dispatcherApi.getDrivers().catch(() => [])
    ]).then(([tList, dList]) => {
      if (!active) return;
      const availableTrucks = (Array.isArray(tList) ? tList : []).filter(
        (t) =>
          (t.status === 'AVAILABLE' || t.status === 'Available') &&
          t.plate !== incident.truck &&
          !t.is_inspection_expired
      );
      setTrucks(availableTrucks);
      setReplacementTruck(availableTrucks[0]?.plate || null);

      const availableDrivers = (Array.isArray(dList) ? dList : []).filter(
        (d) =>
          d.status === 'AVAILABLE' &&
          !d.has_active_trip &&
          d.name !== incident.driver
      );
      setDrivers(availableDrivers);
      setReplacementDriver(availableDrivers[0]?.name || null);
    });
    return () => { active = false; };
  }, [incident]);

  const isAlreadyResolved = incident.status === 'RESOLVED';
  const isDecisionLocked = ['RESOLVED', 'APPROVED', 'REJECTED', 'PAID'].includes(incident.status);
  const isEligibleByType = ESCALATION_ELIGIBLE_TYPES.includes(selectedType);
  // Loại không thuộc diện bồi thường (vd. Hỏng xe) nhưng hàng khách bị ảnh hưởng → vẫn chuyển Quản lý
  const canEscalateToManager = isEligibleByType || cargoAffectedOnEscalate === true;
  const pendingCallClaim = (Array.isArray(incident.claims) ? incident.claims : []).find(
    (cl) => ['APPROVED', 'REJECTED'].includes(String(cl.status || '').toUpperCase()) && !cl.called_at
  );

  const handleSaveReclassifyOnly = async () => {
    setSubmitting(true);
    try {
      await onResolveSuccess?.(incident.raw_id || incident.id, { type: selectedType });
      if (!onResolveSuccess) {
        message.success('Đã cập nhật phân loại sự cố.');
      }
    } catch (err) {
      if (!err?._handledToast) {
        message.error(err.message || 'Lỗi khi cập nhật phân loại sự cố');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDispatchReplacement = async () => {
    if (!replacementTruck) {
      message.error('Không có xe sẵn sàng hợp lệ để điều thay thế!');
      return;
    }
    if (!replacementDriver) {
      message.error('Không có tài xế rảnh hợp lệ để điều thay thế!');
      return;
    }
    if (!replacementReason.trim()) {
      message.error('Vui lòng nhập lý do thay đổi xe!');
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        status: 'RESOLVED_REPLACED',
        type: selectedType,
        new_truck: replacementTruck,
        new_driver: replacementDriver,
        new_seal_number: newSealNumber.trim() || undefined,
        replacement_reason: replacementReason.trim()
      };
      await onResolveSuccess?.(incident.raw_id || incident.id, payload);
      onCancel();
    } catch (err) {
      if (!err?._handledToast) {
        message.error(err.message || 'Lỗi khi phát lệnh điều xe thay thế');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleEscalateToManager = async () => {
    if (!escalationReason.trim()) {
      message.error('Vui lòng nhập lý do chuyển tiếp lên Quản lý!');
      return;
    }
    if (cargoAffectedOnEscalate === null) {
      message.warning('Vui lòng xác nhận hàng của khách hàng có bị ảnh hưởng hay không!');
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        status: 'ESCALATED',
        type: selectedType,
        cargo_affected: cargoAffectedOnEscalate,
        escalation_reason: escalationReason.trim()
      };
      if (cargoAffectedOnEscalate) {
        await dispatcherApi.updateIncidentStatus(incident.raw_id || incident.id, payload);
        message.success('Đã chuyển tiếp sự cố lên Quản lý. Tiếp tục thông báo khách hàng và tạo yêu cầu bồi thường.');
        await onClaimCreated?.();
        setMode('CREATE_CLAIM');
      } else {
        await onResolveSuccess?.(incident.raw_id || incident.id, payload);
        onCancel();
      }
    } catch (err) {
      if (!err?._handledToast) {
        message.error(err.message || 'Lỗi khi chuyển tiếp sự cố lên Quản lý');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateClaim = async () => {
    if (!claimOrderId) {
      message.error('Vui lòng chọn đơn hàng bị ảnh hưởng!');
      return;
    }
    if (!customerInformed) {
      message.warning('Vui lòng xác nhận đã thông báo tình hình sự cố cho khách hàng.');
      return;
    }
    if (!claimReason.trim()) {
      message.error('Vui lòng nhập mô tả thiệt hại / lý do tạo yêu cầu bồi thường!');
      return;
    }
    setSubmitting(true);
    try {
      const evidencePhotos = claimFileList
        .map((f) => f.url || f.response?.url)
        .filter(Boolean);
      const res = await dispatcherApi.createClaim({
        incident_id: incident.raw_id || incident.id,
        order_id: claimOrderId,
        claim_type: claimType,
        amount: Number(claimAmount || 0),
        reason: claimReason.trim(),
        evidence_photos: evidencePhotos
      });
      message.success(res?.message || 'Đã tạo yêu cầu bồi thường và gửi cảnh báo cho Quản lý!');
      await onClaimCreated?.();
      onCancel();
    } catch (err) {
      message.error(err.message || 'Lỗi khi tạo yêu cầu bồi thường');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecordCustomerCall = async () => {
    if (!pendingCallClaim) return;
    if (!callNote.trim()) {
      message.warning('Vui lòng nhập nội dung trao đổi & kết quả cuộc gọi với khách hàng.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await dispatcherApi.recordClaimCall(pendingCallClaim.id, {
        call_contact_phone: callContactPhone.trim(),
        call_note: callNote.trim()
      });
      message.success(res?.message || 'Đã ghi nhận cuộc gọi thông báo khách hàng!');
      await onClaimCreated?.();
      onCancel();
    } catch (err) {
      message.error(err.message || 'Không thể ghi nhận cuộc gọi');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEndTripTotalLoss = () => {
    Modal.confirm({
      title: 'Xác nhận kết thúc chuyến (Tổn thất 100%)?',
      content: 'Chuyến xe sẽ chuyển sang Hoàn thành, đơn hàng chuyển sang Giao hàng ngoại lệ (Delivered Exception), xe/tài xế được giải phóng và hồ sơ sự cố sẽ chuyển lên Quản lý (BR-25).',
      okText: 'Xác nhận kết thúc chuyến',
      okType: 'danger',
      cancelText: 'Hủy',
      onOk: async () => {
        setSubmitting(true);
        try {
          const noteText =
            escalationReason.trim() ||
            resolutionNote.trim() ||
            'Tổn thất toàn bộ hàng hóa - kết thúc chuyến khẩn cấp (BR-25)';
          const payload = {
            status: 'END_TRIP_TOTAL_LOSS',
            type: selectedType,
            reason: noteText,
            resolution_note: noteText
          };
          await onResolveSuccess?.(incident.raw_id || incident.id, payload);
          onCancel();
        } catch (err) {
          if (!err?._handledToast) {
            message.error(err.message || 'Lỗi khi kết thúc chuyến khẩn cấp');
          }
        } finally {
          setSubmitting(false);
        }
      }
    });
  };

  const handleMarkResolved = async () => {
    if (!resolutionNote.trim()) {
      message.error('Vui lòng nhập phương án xử lý!');
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        status: 'RESOLVED',
        type: selectedType,
        resolution_note: resolutionNote.trim()
      };
      await onResolveSuccess?.(incident.raw_id || incident.id, payload);
      onCancel();
    } catch (err) {
      if (!err?._handledToast) {
        message.error(err.message || 'Lỗi khi xác nhận xử lý sự cố');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title={
        <div className="flex items-center gap-2 pb-2 border-b border-gray-100">
          <div className="p-2 bg-red-50 text-red-600 rounded-lg">
            <AlertTriangle size={20} />
          </div>
          <div>
            <h3 className="text-lg font-bold text-gray-800">Xử lý sự cố hiện trường</h3>
            <p className="text-xs text-gray-500 font-normal">
              Mã sự cố: <b className="text-red-600 font-mono">{incident.id || '—'}</b> | Chuyến xe: <b className="font-mono text-[#7367f0]">{incident.trip_code || '—'}</b>
            </p>
          </div>
        </div>
      }
      open={open}
      onCancel={onCancel}
      width={780}
      footer={isReadOnly ? [
        <Button key="back" type="primary" onClick={onCancel}>Đóng</Button>
      ] : [
        <Button key="back" onClick={onCancel}>Đóng</Button>,
        pendingCallClaim && mode !== 'RECORD_CALL' && (
          <Button
            key="recordCallMode"
            icon={<PhoneCall size={14} />}
            className="border-amber-500 text-amber-700 hover:bg-amber-50 font-semibold"
            onClick={() => setMode('RECORD_CALL')}
          >
            Ghi nhận gọi khách ({pendingCallClaim.claim_code})
          </Button>
        ),
        pendingCallClaim && mode === 'RECORD_CALL' && (
          <Button
            key="confirmRecordCall"
            type="primary"
            loading={submitting}
            icon={<PhoneCall size={14} />}
            className="bg-amber-600 hover:bg-amber-700 font-bold"
            onClick={handleRecordCustomerCall}
          >
            Lưu nhật ký cuộc gọi
          </Button>
        ),
        !isDecisionLocked && canEscalateToManager && mode !== 'ESCALATE' && (
          <Button
            key="escalateMode"
            danger
            icon={<ArrowUpRight size={14} />}
            onClick={() => setMode('ESCALATE')}
          >
            Chuyển tiếp Quản lý
          </Button>
        ),
        !isDecisionLocked && canEscalateToManager && mode === 'ESCALATE' && (
          <Button
            key="confirmEscalate"
            type="primary"
            danger
            loading={submitting}
            icon={<ArrowUpRight size={14} />}
            onClick={handleEscalateToManager}
          >
            {cargoAffectedOnEscalate ? 'Chuyển Quản lý & Tạo Claim' : 'Xác nhận chuyển Quản lý'}
          </Button>
        ),
        !isDecisionLocked && canEscalateToManager && mode !== 'CREATE_CLAIM' && (
          <Button
            key="createClaimMode"
            icon={<FilePlus2 size={14} />}
            className="border-orange-500 text-orange-600 hover:bg-orange-50"
            onClick={() => setMode('CREATE_CLAIM')}
          >
            Hàng ảnh hưởng → Tạo Claim
          </Button>
        ),
        !isDecisionLocked && canEscalateToManager && mode === 'CREATE_CLAIM' && (
          <Button
            key="confirmCreateClaim"
            type="primary"
            loading={submitting}
            className="bg-orange-600 hover:bg-orange-700 font-bold"
            icon={<FilePlus2 size={14} />}
            onClick={handleCreateClaim}
          >
            Tạo yêu cầu bồi thường (Pending)
          </Button>
        ),
        !isDecisionLocked && canEscalateToManager && (
          <Button
            key="endTripTotalLoss"
            danger
            loading={submitting}
            onClick={handleEndTripTotalLoss}
          >
            Kết thúc chuyến (Tổn thất 100%)
          </Button>
        ),
        !isDecisionLocked && mode !== 'REPLACE' && (
          <Button
            key="replaceMode"
            type="primary"
            className="bg-amber-600 hover:bg-amber-700"
            onClick={() => setMode('REPLACE')}
          >
            Điều xe thay thế
          </Button>
        ),
        !isDecisionLocked && mode === 'REPLACE' && (
          <Button
            key="confirmReplace"
            type="primary"
            loading={submitting}
            className="bg-red-600 hover:bg-red-700 font-bold"
            onClick={handleDispatchReplacement}
          >
            Phát lệnh điều xe mới &amp; Cấp lại Vận đơn V2
          </Button>
        ),
        !isDecisionLocked && mode !== 'RESOLVE' && (
          <Button key="backResolve" onClick={() => setMode('RESOLVE')}>
            Xử lý tại chỗ
          </Button>
        ),
        !isDecisionLocked && mode === 'RESOLVE' && (
          <Button
            key="resolve"
            type="primary"
            loading={submitting}
            className="bg-emerald-600 hover:bg-emerald-700"
            onClick={handleMarkResolved}
          >
            Xác nhận đã xử lý
          </Button>
        )
      ].filter(Boolean)}
    >
      <div className="py-2 space-y-4">
        {/* Thông tin sự cố */}
        <div className="p-4 bg-red-50/60 rounded-xl border border-red-200">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <Tag color="red" className="font-bold text-xs">{incident.type || 'SỰ CỐ'}</Tag>
              <span className="text-xs font-semibold text-gray-700">
                Xe: <b className="font-mono">{incident.truck || 'Chưa cập nhật'}</b> · Tài xế: <b>{incident.driver || 'Chưa cập nhật'}</b>{incident.phone ? ` - ${incident.phone}` : ''}
              </span>
            </div>
            <span className="text-[11px] text-gray-400">Báo lúc: {incident.reported_at || '—'}</span>
          </div>
          <div className="text-xs text-red-900 font-medium">
            {incident.description || 'Chưa có mô tả chi tiết'}
          </div>
          <div className="mt-3 flex items-center gap-2 text-xs text-gray-600">
            <Camera size={14} className="text-gray-400" />
            <span>Vị trí ghi nhận: <b>{incident.location || 'Chưa có vị trí'}</b></span>
          </div>
          {Array.isArray(incident.photos) && incident.photos.length > 0 && (
            <div className="mt-3 pt-3 border-t border-red-200/70">
              <div className="text-[11px] font-bold text-red-900 mb-1.5">
                Ảnh hiện trường tài xế gửi ({incident.photos.length}):
              </div>
              <Image.PreviewGroup>
                <div className="flex flex-wrap gap-2">
                  {incident.photos.map((photoUrl, idx) => (
                    <Image
                      key={idx}
                      src={photoUrl}
                      alt={`Ảnh hiện trường ${idx + 1}`}
                      width={72}
                      height={72}
                      className="rounded-lg object-cover border border-red-200"
                    />
                  ))}
                </div>
              </Image.PreviewGroup>
            </div>
          )}
          {Array.isArray(incident.claims) && incident.claims.length > 0 && (
            <div className="mt-3 pt-2 border-t border-red-200/70 flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="font-bold text-red-900">Claim đã tạo:</span>
              {incident.claims.map((cl) => (
                <Tag key={cl.id} color="orange" className="font-mono font-bold m-0">
                  {cl.claim_code} ({cl.status})
                </Tag>
              ))}
            </div>
          )}
        </div>

        {/* Phân loại lại sự cố (TC_IC_02-02 / UI-35 / BUG-SYS-22) */}
        {!isDecisionLocked && !isReadOnly && (
          <div className="p-3 bg-gray-50 rounded-xl border border-gray-200 flex flex-col sm:flex-row sm:items-end justify-between gap-2 text-xs">
            <div className="flex-1">
              <label className="font-bold text-gray-700 block mb-1">
                Phân loại sự cố (Xác nhận hoặc phân loại lại sau khi kiểm tra bằng chứng):
              </label>
              <Select className="w-full text-xs" value={selectedType} onChange={setSelectedType}>
                {INCIDENT_TYPE_OPTIONS.map((opt) => (
                  <Option key={opt.value} value={opt.value}>{opt.label}</Option>
                ))}
              </Select>
              {!isEligibleByType && (
                <Checkbox
                  className="mt-2 text-xs"
                  checked={cargoAffectedOnEscalate === true}
                  onChange={(e) => setCargoAffectedOnEscalate(e.target.checked ? true : null)}
                >
                  Hàng của khách bị ảnh hưởng (hư hỏng / mất / quá hạn) do sự cố này — cần chuyển Quản lý xét bồi thường
                </Checkbox>
              )}
            </div>
            {selectedType !== initialType && (
              <Button size="small" loading={submitting} onClick={handleSaveReclassifyOnly}>
                Lưu phân loại
              </Button>
            )}
          </div>
        )}

        {mode === 'RECORD_CALL' && pendingCallClaim ? (
          <div className="p-4 bg-amber-50/70 rounded-xl border border-amber-300 space-y-3 text-xs">
            <div className="font-bold text-amber-950 uppercase flex items-center gap-1.5">
              <PhoneCall size={15} /> Ghi nhận cuộc gọi thông báo khách hàng ({pendingCallClaim.claim_code} · {pendingCallClaim.status})
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="font-bold text-gray-700 block mb-1">Số điện thoại đã gọi</label>
                <Input
                  value={callContactPhone}
                  onChange={(e) => setCallContactPhone(e.target.value)}
                  placeholder="SĐT khách hàng"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="font-bold text-gray-700 block mb-1">Nội dung trao đổi / Kết quả cuộc gọi *</label>
                <Input.TextArea
                  rows={2}
                  value={callNote}
                  onChange={(e) => setCallNote(e.target.value)}
                  placeholder="Ghi nhận kết quả gọi điện thông báo khách hàng..."
                />
              </div>
            </div>
          </div>
        ) : isAlreadyResolved ? (
          <div className="p-4 bg-emerald-50 rounded-xl border border-emerald-200 space-y-2 text-xs">
            <div className="font-bold text-emerald-800 flex items-center gap-1.5">
              <CheckCircle2 size={16} className="text-emerald-600" />
              Sự cố này đã được giải quyết hoàn tất
            </div>
            <div className="text-emerald-900">
              <b>Biên bản / Phương án xử lý:</b> {incident.resolution_note || 'Đã xử lý xong.'}
            </div>
          </div>
        ) : isDecisionLocked ? (
          <div className="p-4 bg-blue-50/70 rounded-xl border border-blue-200 space-y-2 text-xs">
            <div className="font-bold text-blue-900 flex items-center gap-1.5">
              <CheckCircle2 size={16} className="text-blue-600" />
              {incident.status === 'APPROVED'
                ? 'Quản lý đã phê duyệt bồi thường'
                : incident.status === 'REJECTED'
                  ? 'Quản lý đã từ chối bồi thường'
                  : 'Quản lý đã ghi nhận thanh toán bồi thường (Chờ khách xác nhận)'}
            </div>
            {incident.resolution_note && (
              <div className="text-blue-900">
                <b>Ghi chú thẩm định:</b> {incident.resolution_note}
              </div>
            )}
            {pendingCallClaim && !isReadOnly && (
              <div className="text-amber-800 font-semibold">
                Vui lòng bấm nút &quot;Ghi nhận gọi khách ({pendingCallClaim.claim_code})&quot; bên dưới để hoàn tất bước liên hệ khách hàng.
              </div>
            )}
          </div>
        ) : isReadOnly ? (
          <div className="p-4 bg-blue-50/70 rounded-xl border border-blue-200 text-xs space-y-2">
            <div className="font-bold text-blue-900 flex items-center gap-1.5">
              <AlertTriangle size={15} className="text-blue-600" />
              Chi tiết sự cố hiện trường (Chế độ Chỉ xem)
            </div>
            <p className="text-blue-800">
              Chuyến xe đang chờ Điều phối viên phát lệnh điều xe cứu hộ hoặc xử lý tại hiện trường. Quản lý có quyền theo dõi chi tiết diễn biến sự cố.
            </p>
          </div>
        ) : mode === 'REPLACE' ? (
          <div className="p-4 bg-amber-50/70 rounded-xl border border-amber-300 space-y-3">
            <div className="font-bold text-amber-900 text-xs uppercase flex items-center gap-1.5">
              <RotateCcw size={16} /> Phương án điều xe &amp; tài xế thay thế:
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">Xe thay thế (Sẵn sàng):</label>
                <Select
                  className="w-full text-xs"
                  value={replacementTruck}
                  onChange={setReplacementTruck}
                  placeholder={trucks.length === 0 ? 'Không có xe sẵn sàng' : 'Chọn xe thay thế...'}
                  disabled={trucks.length === 0}
                >
                  {trucks.map((t) => (
                    <Option key={t.id} value={t.plate}>
                      {t.plate}{t.model ? ` (${t.model}` : ' ('}{t.payload_kg ? `${t.payload_kg} kg)` : ')'}
                    </Option>
                  ))}
                </Select>
              </div>

              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">Tài xế thay thế (Đang rảnh):</label>
                <Select
                  className="w-full text-xs"
                  value={replacementDriver}
                  onChange={setReplacementDriver}
                  placeholder={drivers.length === 0 ? 'Không có tài xế rảnh' : 'Chọn tài xế thay thế...'}
                  disabled={drivers.length === 0}
                >
                  {drivers.map((d) => (
                    <Option key={d.id} value={d.name}>
                      {d.name}{d.phone ? ` - ${d.phone}` : ''}
                    </Option>
                  ))}
                </Select>
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-gray-700 block mb-1">Số niêm phong chì mới khi chuyển tải (nếu có):</label>
              <Input
                className="text-xs font-mono"
                value={newSealNumber}
                onChange={e => setNewSealNumber(e.target.value)}
                placeholder="VD: SEAL-2026-9988"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-gray-700 block mb-1">Lý do thay đổi xe / tài xế:</label>
              <Input.TextArea
                rows={2}
                className="text-xs"
                value={replacementReason}
                onChange={e => setReplacementReason(e.target.value)}
                placeholder="Nhập lý do điều xe cứu hộ chuyển tải..."
              />
            </div>
          </div>
        ) : mode === 'ESCALATE' ? (
          <div className="p-4 bg-red-50/50 rounded-xl border border-red-200 space-y-3">
            <div>
              <label className="text-xs font-bold text-red-800 block mb-1">
                Lý do chuyển tiếp sự cố nghiêm trọng lên Quản lý:
              </label>
              <Input.TextArea
                rows={3}
                placeholder="Mô tả mức độ thiệt hại / nguy cơ trễ toàn tuyến cần Quản lý phê duyệt..."
                value={escalationReason}
                onChange={e => setEscalationReason(e.target.value)}
                className="text-xs"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-red-900 block mb-1.5">
                Hàng của khách hàng có bị ảnh hưởng không? *
              </label>
              <Radio.Group
                value={cargoAffectedOnEscalate}
                onChange={(e) => setCargoAffectedOnEscalate(e.target.value)}
                className="flex flex-col gap-1.5 text-xs"
              >
                <Radio value={true}>
                  <b>Có</b> — Hàng khách bị ảnh hưởng (chuyển tiếp xong sẽ mở form thông báo khách &amp; tạo Claim)
                </Radio>
                {/* Loại không tự thuộc diện bồi thường chỉ được chuyển khi hàng bị ảnh hưởng (BE cũng kiểm tra) */}
                {isEligibleByType && (
                  <Radio value={false}>
                    <b>Không</b> — Hàng khách không bị ảnh hưởng (chỉ chuyển Quản lý xác định lỗi)
                  </Radio>
                )}
              </Radio.Group>
              {!isEligibleByType && (
                <div className="mt-1.5 text-[11px] text-red-800/80">
                  Loại sự cố này chỉ được chuyển Quản lý khi hàng của khách bị ảnh hưởng.
                </div>
              )}
            </div>
          </div>
        ) : mode === 'CREATE_CLAIM' ? (
          <div className="p-4 bg-orange-50/60 rounded-xl border border-orange-200 space-y-3 text-xs">
            <div className="font-bold text-orange-900 uppercase flex items-center gap-1.5">
              <FilePlus2 size={15} /> Thông báo khách hàng &amp; Tạo Yêu cầu Bồi thường (BF-04)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-bold text-gray-700 block mb-1">Đơn hàng bị ảnh hưởng *</label>
                <Select
                  className="w-full"
                  placeholder="Chọn đơn hàng trên chuyến..."
                  value={claimOrderId}
                  onChange={setClaimOrderId}
                >
                  {(incident.trip_orders || []).map((ord) => (
                    <Option key={ord.id} value={ord.id}>
                      {ord.order_code} · {ord.customer_name}{ord.contact_phone ? ` (${ord.contact_phone})` : ''}
                    </Option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="font-bold text-gray-700 block mb-1">Loại thiệt hại *</label>
                <Select className="w-full" value={claimType} onChange={setClaimType}>
                  <Option value="Damage">Hư hỏng hàng hóa (Damage)</Option>
                  <Option value="Shortage">Thiếu hụt hàng hóa (Shortage)</Option>
                  <Option value="Loss">Thất lạc / Mất hàng (Loss)</Option>
                </Select>
              </div>
            </div>
            <div>
              <label className="font-bold text-gray-700 block mb-1">Số tiền bồi thường ước tính (VNĐ)</label>
              <InputNumber
                className="w-full"
                min={0}
                step={100000}
                value={claimAmount}
                onChange={(v) => setClaimAmount(v ?? 0)}
                formatter={(v) => (v ? `${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : '')}
                parser={(v) => (v ? v.replace(/,/g, '') : '')}
              />
            </div>
            <div>
              <label className="font-bold text-gray-700 block mb-1">Mô tả thiệt hại &amp; Lý do tạo Claim *</label>
              <Input.TextArea
                rows={3}
                value={claimReason}
                onChange={(e) => setClaimReason(e.target.value)}
                placeholder="Ghi rõ tình trạng hàng hóa bị ảnh hưởng và nội dung đã trao đổi với khách hàng..."
              />
            </div>
            <div>
              <label className="font-bold text-gray-700 block mb-1">Ảnh bằng chứng đính kèm (Tối đa 5 ảnh)</label>
              <Upload
                listType="picture-card"
                maxCount={5}
                multiple
                accept="image/*"
                fileList={claimFileList}
                onChange={({ fileList }) => setClaimFileList(fileList)}
                customRequest={async ({ file, onSuccess, onError }) => {
                  try {
                    const uploaded = await uploadApi.uploadToCloudinary(file, 'nexlog/claims');
                    onSuccess?.({ url: uploaded.url });
                    message.success('Đã tải ảnh bằng chứng lên Cloudinary.');
                  } catch (err) {
                    message.error(err?.message || 'Lỗi tải ảnh lên Cloudinary');
                    onError?.(err);
                  }
                }}
              >
                <div className="flex flex-col items-center text-gray-500">
                  <UploadIcon size={16} />
                  <span className="text-[11px] mt-1">Tải ảnh</span>
                </div>
              </Upload>
            </div>
            <Checkbox
              checked={customerInformed}
              onChange={(e) => setCustomerInformed(e.target.checked)}
              className="text-xs font-semibold text-orange-950"
            >
              Đã thông báo sự cố ảnh hưởng hàng hóa cho khách hàng liên quan
            </Checkbox>
          </div>
        ) : (
          <div>
            <label className="text-xs font-bold text-gray-700 block mb-1">Phương án xử lý tại chỗ:</label>
            <Input.TextArea
              rows={3}
              placeholder="Nhập hướng dẫn cho tài xế khắc phục sự cố hoặc phương án cứu hộ tại chỗ..."
              value={resolutionNote}
              onChange={e => setResolutionNote(e.target.value)}
              className="text-xs"
            />
          </div>
        )}
      </div>
    </Modal>
  );
};

export default IncidentDetailsModal;
