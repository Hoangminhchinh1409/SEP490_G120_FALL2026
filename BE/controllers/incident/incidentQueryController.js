const prisma = require('../../config/prisma');
const { serializePrisma } = require('../../utils/prismaHelper');
const incidentService = require('../../services/incidentService');
const claimService = require('../../services/claimService');
const { parseOrderMeta } = require('../../services/orderHelperService');
const {
  INCIDENT_SAFE_SELECT,
  parseIncidentIdParam,
  INCIDENT_TYPE_MAP,
  mapOrderSummaryAliases,
  mapIncidentRelations
} = require('./incidentHelper');
const {
  MAJOR_INCIDENT_GROUPS,
  getMajorIncidentGroup,
  getIncidentCompensationGroup,
  MANAGER_HANDLED_PRISMA_WHERE
} = require('../../utils/incidentTypeHelper');
const { parsePeriodRange } = require('../../services/oversight/managerKpiService');
const { parseSurveyReportField } = require('../../utils/surveyReportHelper');

const PICKUP_EVIDENCE_TYPES = new Set([
  'PICKUP', 'CHECKIN', 'CARGOPHOTO', 'CARGO_PHOTO', 'LOADEDCARGO', 'LOADED_CARGO'
]);
const SEAL_EVIDENCE_TYPES = new Set([
  'SEAL', 'TRANSITSEAL', 'TRANSIT_SEAL', 'CUTSEAL', 'CUT_SEAL'
]);
const DELIVERY_EVIDENCE_TYPES = new Set([
  'DELIVERY', 'DAMAGE', 'POD', 'UNLOADED', 'RETURNWAREHOUSE', 'RETURN_WAREHOUSE'
]);

const summarizeOrderCargos = (rawCargos) => {
  const cargos = Array.isArray(rawCargos)
    ? rawCargos.filter(Boolean)
    : rawCargos
      ? [rawCargos]
      : [];
  if (cargos.length === 0) {
    return { declared_value: null, cargo_description: null };
  }
  const declaredValues = cargos
    .map((c) => c.declared_value)
    .filter((v) => v !== null && v !== undefined && Number.isFinite(Number(v)))
    .map(Number);
  const declared_value = declaredValues.length > 0
    ? declaredValues.reduce((sum, v) => sum + v, 0)
    : null;
  const cargo_description = cargos
    .map(
      (c) =>
        `${c.cargo_name || 'Hàng hóa'}${c.quantity ? ` - ${c.quantity} ${c.unit || 'kiện'}` : ''}${c.actual_weight_kg ? ` - ${c.actual_weight_kg} kg` : ''}`
    )
    .join('; ');
  return { declared_value, cargo_description };
};

const resolveIncidentSourceType = (incident, claim) => {
  const claimSource = String(claim?.source || '').toUpperCase();
  if (claimSource === 'CUSTOMER_CLAIM') return 'CUSTOMER_CLAIM';
  const escReason = String(incident?.escalation_reason || '');
  const desc = String(incident?.description || '');
  if (
    /khách hàng.*(khiếu nại|bồi thường|trang tra cứu)/i.test(escReason) ||
    /guest claim/i.test(desc)
  ) {
    return 'CUSTOMER_CLAIM';
  }
  return 'DISPATCHER_ESCALATED';
};

const resolveIncidentSourceDisplay = (incident, claim) => {
  if (resolveIncidentSourceType(incident, claim) === 'CUSTOMER_CLAIM') {
    return 'Khách hàng khiếu nại';
  }
  const driverName = incident?.driver?.user?.full_name;
  if (driverName) {
    return `Điều phối viên chuyển lên (Tài xế báo cáo: ${driverName})`;
  }
  return 'Điều phối viên chuyển lên';
};

// ==========================================
// A. DISPATCHER INCIDENT OPERATIONS
// ==========================================

const getAllIncidents = async (req, res) => {
  try {
    const formatted = await incidentService.getAllIncidents();
    const isDispatcher =
      Boolean(req.user?.id) &&
      (Number(req.user.role_id) === 3 || String(req.user.role || '').toUpperCase() === 'DISPATCHER');
    if (isDispatcher) {
      const dispatcherId = Number(req.user.id);
      const scoped = (formatted || []).filter((inc) => {
        const dispIds = Array.isArray(inc.dispatcher_ids) ? inc.dispatcher_ids.map(Number) : [];
        if (dispIds.length > 0) {
          return dispIds.includes(dispatcherId);
        }
        return Number(inc.trip_created_by) === dispatcherId;
      });
      return res.json({ incidents: scoped });
    }
    return res.json({ incidents: formatted });
  } catch (err) {
    console.error('getAllIncidents error:', err);
    return res.status(500).json({ message: 'Lỗi tải danh sách sự cố', error: err.message });
  }
};

const createIncident = async (req, res) => {
  try {
    const userId = req.user?.id || 1;
    const newInc = await incidentService.createIncident(req.body, userId);
    return res.status(201).json({ message: 'Đã báo cáo sự cố thành công', incident: newInc });
  } catch (err) {
    console.error('createIncident error:', err);
    return res.status(err.statusCode || 400).json({ message: err.message || 'Lỗi tạo sự cố', error: err.message });
  }
};

const updateIncidentStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const updated = await incidentService.updateIncidentStatus(id, req.body, req.user?.id || 1);
    return res.json({ message: 'Đã cập nhật sự cố thành công', incident: updated });
  } catch (err) {
    console.error('updateIncidentStatus error:', err);
    return res.status(err.statusCode || 400).json({ message: err.message || 'Lỗi cập nhật sự cố', error: err.message });
  }
};

// ==========================================
// B. MANAGER MAJOR INCIDENTS QUERIES
// ==========================================

const getIncidents = async (req, res) => {
  try {
    const { status, type, period } = req.query;

    // Kỳ báo cáo (tuỳ chọn, vd. từ Dashboard ?period=2026-11): lọc theo created_at giống Dashboard
    let dateRange = null;
    try {
      dateRange = period ? parsePeriodRange(period) : null;
    } catch (periodErr) {
      return res.status(periodErr.statusCode || 400).json({ message: periodErr.message });
    }

    // Loại sự cố KHÔNG lọc bằng so chuỗi thô trong DB (DB có nhiều cách viết: "Cargo Damage",
    // "Cargo Damaged", "Traffic Accident"...) — lọc bằng getIncidentCompensationGroup() sau khi tải
    // (xét cả hậu quả: cargo_affected = true thì loại khác vẫn thuộc diện bồi thường).
    const baseWhere = {
      AND: [
        MANAGER_HANDLED_PRISMA_WHERE,
        ...(dateRange ? [{ created_at: { gte: new Date(dateRange.start), lt: new Date(dateRange.end) } }] : [])
      ]
    };

    const rawIncidentsAll = await prisma.incidents.findMany({
      where: baseWhere,
      orderBy: { id: 'desc' },
      select: {
        ...INCIDENT_SAFE_SELECT,
        trip_stops: {
          select: {
            id: true,
            order_id: true,
            orders: { select: { id: true, order_code: true } }
          }
        },
        trips: {
          select: {
            id: true,
            trip_code: true,
            status: true,
            trip_trucks: { select: { released_time: true, trucks: { select: { plate_number: true } } } },
            trip_drivers: {
              select: {
                released_time: true,
                driver_profiles: {
                  select: { users: { select: { full_name: true, phone: true } } }
                }
              }
            }
          }
        },
        driver_profiles: {
          select: {
            id: true,
            users: { select: { id: true, full_name: true, phone: true } }
          }
        },
        compensation_claims: {
          select: {
            id: true,
            order_id: true,
            orders: { select: { id: true, order_code: true } },
            amount: true,
            approved_amount: true,
            status: true,
            reason: true,
            evidence: true,
            assessment_result: true,
            review_comment: true,
            payment_proof_url: true,
            transaction_code: true,
            payment_date: true,
            called_at: true,
            paid_at: true,
            source: true
          },
          orderBy: { id: 'desc' }
        }
      }
    });

    const rawIncidents = (rawIncidentsAll || []).filter((i) => getIncidentCompensationGroup(i) !== null);
    const incidents = rawIncidents.map(mapIncidentRelations);
    const tripIds = incidents.map((i) => i.trip_id).filter(Boolean);
    const incidentIds = incidents.map((i) => Number(i.id)).filter(Boolean);
    const orderMapByTrip = {};
    if (tripIds.length > 0) {
      const tripStops = await prisma.trip_stops.findMany({
        where: {
          trip_id: { in: tripIds.map((tId) => BigInt(tId)) },
          order_id: { not: null }
        },
        select: {
          trip_id: true,
          orders: { select: { id: true, order_code: true } }
        }
      });
      const codesByTrip = {};
      (tripStops || []).forEach((ts) => {
        if (ts.trip_id && ts.orders?.order_code) {
          const tid = Number(ts.trip_id);
          if (!codesByTrip[tid]) codesByTrip[tid] = new Set();
          codesByTrip[tid].add(ts.orders.order_code);
        }
      });
      Object.entries(codesByTrip).forEach(([tid, codeSet]) => {
        if (codeSet.size === 1) {
          orderMapByTrip[Number(tid)] = [...codeSet][0];
        }
      });
    }

    // Lấy activity_logs liên quan để khôi phục thông tin duyệt/chi tiền
    const logsByIncidentId = {};
    if (incidentIds.length > 0) {
      try {
        const rawLogs = await prisma.activity_logs.findMany({
          where: {
            target_type: 'INCIDENT',
            target_id: { in: incidentIds.map((incId) => BigInt(incId)) }
          },
          select: {
            target_id: true,
            action: true,
            changes: true,
            reason: true,
            created_time: true
          },
          orderBy: { id: 'desc' }
        });
        (serializePrisma(rawLogs) || []).forEach((lg) => {
          const tid = Number(lg.target_id);
          if (!logsByIncidentId[tid]) logsByIncidentId[tid] = [];
          logsByIncidentId[tid].push(lg);
        });
      } catch (logErr) {
        console.warn('getIncidents activity_logs warning:', logErr.message);
      }
    }

    const allFormatted = (incidents || []).map((i) => {
      const claim = Array.isArray(i.compensation_claims)
        ? i.compensation_claims[0]
        : i.compensation_claims;
      const incLogs = logsByIncidentId[Number(i.id)] || [];
      const closeLog = incLogs.find(
        (l) => l.action === 'CLOSE_INCIDENT_CASE_DONE' || l.action === 'RECORD_INCIDENT_PAYMENT'
      );
      const approveLog = incLogs.find((l) => l.action === 'APPROVE_INCIDENT_COMPENSATION');
      const rejectLog = incLogs.find((l) => l.action === 'REJECT_INCIDENT_COMPENSATION');

      const rawStatus = (i.status || '').toUpperCase();
      const claimStatusUpper = String(claim?.status || '').toUpperCase();
      const isCaseRejected =
        Boolean(i.rejection_reason) ||
        Boolean(rejectLog) ||
        claimStatusUpper === 'REJECTED' ||
        claimStatusUpper === 'CLOSED_REJECTED' ||
        rawStatus === 'REJECTED' ||
        Boolean(i.resolution_note && i.resolution_note.includes('Từ chối bồi thường'));
      const isPaid = !isCaseRejected && (claimStatusUpper === 'PAID' || rawStatus === 'PAID');
      const isClosedCase =
        claimStatusUpper === 'CLOSED_COMPENSATED' ||
        claimStatusUpper === 'CLOSED_REJECTED' ||
        (['DONE', 'RESOLVED', 'CLOSED'].includes(rawStatus) &&
          claimStatusUpper !== 'APPROVED' &&
          claimStatusUpper !== 'PAID' &&
          claimStatusUpper !== 'PENDING') ||
        (isCaseRejected && !claim);
      const isApproved =
        !isCaseRejected &&
        !isPaid &&
        !isClosedCase &&
        (rawStatus === 'APPROVED' || claimStatusUpper === 'APPROVED' || Boolean(approveLog));

      let normStatus = 'REPORTED';
      let statusDisplay = 'Đã báo';
      if (isClosedCase) {
        normStatus = 'RESOLVED';
        statusDisplay = isCaseRejected ? 'Đã từ chối (Đóng)' : 'Đã hoàn tất (Đóng)';
      } else if (isPaid) {
        normStatus = 'PAID';
        statusDisplay = 'Đã chi trả (Chờ khách xác nhận)';
      } else if (isCaseRejected) {
        normStatus = 'REJECTED';
        statusDisplay = 'Đã từ chối (Chờ ĐPV gọi khách)';
      } else if (isApproved) {
        normStatus = 'APPROVED';
        statusDisplay = 'Đã duyệt (Chờ thanh toán)';
      } else if (rawStatus === 'ESCALATED' || rawStatus === 'IN_PROGRESS' || claimStatusUpper === 'PENDING') {
        normStatus = 'ESCALATED';
        statusDisplay = rawStatus === 'IN_PROGRESS' ? 'Chờ bổ sung hồ sơ' : 'Chờ Quản lý xử lý';
      }

      const majorGroup = getIncidentCompensationGroup(i);
      const isMajor = majorGroup !== null || normStatus === 'ESCALATED';

      const orderCode =
        claim?.orders?.order_code ||
        i.trip_stops?.orders?.order_code ||
        orderMapByTrip[i.trip_id] ||
        null;
      const activeTruckAssign =
        (i.trip?.trip_trucks || []).find((tt) => !tt.released_time && tt.truck) ||
        i.trip?.trip_trucks?.[0];
      const activeDriverAssign =
        (i.trip?.trip_drivers || []).find((td) => !td.released_time && td.driver?.user) ||
        i.trip?.trip_drivers?.[0];
      const tripTruck = activeTruckAssign?.truck?.plate_number || null;
      const tripDriver = activeDriverAssign?.driver?.user?.full_name || null;
      const tripDriverPhone = activeDriverAssign?.driver?.user?.phone || null;

      const noteAmountMatch = typeof i.resolution_note === 'string'
        ? i.resolution_note.match(/([\d.,]+)\s*(?:VNĐ|đ)/i)
        : null;
      const parsedNoteAmount = noteAmountMatch ? Number(noteAmountMatch[1].replace(/[.,]/g, '')) : 0;
      const resolvedApprovedAmount = Number(
        claim?.approved_amount ||
        i.approved_compensation_amount ||
        approveLog?.changes?.approved_compensation_amount ||
        ((claimStatusUpper === 'APPROVED' || claimStatusUpper === 'PAID' || claimStatusUpper === 'CLOSED_COMPENSATED') ? claim?.amount : 0) ||
        (normStatus === 'RESOLVED' && !isCaseRejected && parsedNoteAmount >= 1000 ? parsedNoteAmount : 0) ||
        0
      );

      const txSourceText = `${closeLog?.changes?.close_note || ''} ${claim?.review_comment || ''} ${i.resolution_note || ''}`;
      const txMatch = txSourceText.match(/Mã GD:\s*([A-Za-z0-9_-]+)/i);
      const resolvedTxCode =
        claim?.transaction_code ||
        closeLog?.changes?.transaction_code ||
        (txMatch ? txMatch[1] : null);
      const resolvedPaymentDate = claim?.payment_date
        ? new Date(claim.payment_date).toISOString().split('T')[0]
        : (closeLog?.changes?.payment_date || null);

      return {
        id: i.id,
        code: `INC-${String(i.id).padStart(3, '0')}`,
        trip_id: i.trip_id,
        trip_code: i.trip?.trip_code || (i.trip_id ? `TRIP-${i.trip_id}` : null),
        order_code: orderCode,
        truck_plate: tripTruck || null,
        driver_name: tripDriver || i.driver?.user?.full_name || null,
        driver_phone: tripDriverPhone || i.driver?.user?.phone || null,
        type: i.type,
        type_group: majorGroup,
        // Loại không thuộc diện bồi thường nhưng hàng bị ảnh hưởng (vd. Hỏng xe) → ghi rõ hậu quả
        type_display: `${INCIDENT_TYPE_MAP[i.type] || MAJOR_INCIDENT_GROUPS[majorGroup]?.label || i.type || 'Khác'}${
          majorGroup && !getMajorIncidentGroup(i.type) ? ' (hàng bị ảnh hưởng)' : ''
        }`,
        is_major: isMajor,
        description: i.description,
        photos: i.photos || [],
        fault: i.fault,
        cargo_affected: i.cargo_affected !== undefined ? i.cargo_affected : null,
        status: normStatus,
        status_display: statusDisplay,
        raw_status: i.status,
        reported_time: i.reported_time || i.created_at,
        escalated_time: i.escalated_time,
        escalation_reason: i.escalation_reason,
        resolution_note: i.resolution_note,
        resolved_time: i.resolved_time,
        reporter_name: i.driver?.user?.full_name || null,
        damage_percentage: i.damage_percentage ?? approveLog?.changes?.damage_percentage ?? null,
        goods_handling_method: i.goods_handling_method || approveLog?.changes?.goods_handling_method || null,
        contract_clause_ref: i.contract_clause_ref || approveLog?.changes?.contract_clause_ref || rejectLog?.changes?.contract_clause_ref || null,
        ...parseSurveyReportField(claim?.assessment_result),
        proposed_compensation_amount: Number(i.proposed_compensation_amount || 0),
        approved_compensation_amount: resolvedApprovedAmount,
        rejection_reason: i.rejection_reason || (isCaseRejected ? (rejectLog?.reason || claim?.review_comment || i.resolution_note) : null),
        contact_hotline: i.contact_hotline || '1900 1234',
        payment_proof_url:
          (isPaid || isClosedCase) && !isCaseRejected
            ? (claim?.payment_proof_url || i.payment_proof_url || closeLog?.changes?.payment_proof_url || null)
            : null,
        transaction_code: resolvedTxCode,
        payment_date: resolvedPaymentDate,
        called_at: claim?.called_at || null,
        paid_at: claim?.paid_at || null,
        incident_lat: i.incident_lat != null ? Number(i.incident_lat) : null,
        incident_lng: i.incident_lng != null ? Number(i.incident_lng) : null,
        is_on_route: i.is_on_route !== false,
        route_deviation_km: i.route_deviation_km ? Number(i.route_deviation_km) : 0,
        claim_id: claim?.id || null,
        claim_code: claim?.id ? `CLM-${String(claim.id).padStart(4, '0')}` : null,
        claim_amount: claim ? Number(claim.amount || 0) : 0,
        claim_status: claim?.status || null,
        claim_source: claim?.source || null,
        claim_review_comment: claim?.review_comment || null,
        source_type: resolveIncidentSourceType(i, claim),
        source_display: resolveIncidentSourceDisplay(i, claim)
      };
    });

    // Bộ đếm KPI tính trên toàn bộ danh sách chưa lọc (BUG-UI-10 / UI-48)
    const summary = {
      total: allFormatted.length,
      escalated: allFormatted.filter((x) => x.status === 'ESCALATED').length,
      approved: allFormatted.filter((x) => x.status === 'APPROVED').length,
      paid: allFormatted.filter((x) => x.status === 'PAID').length,
      rejected: allFormatted.filter((x) => x.status === 'REJECTED').length,
      pending: allFormatted.filter((x) => x.status === 'ESCALATED' || x.status === 'REPORTED').length,
      resolved: allFormatted.filter((x) => x.status === 'RESOLVED').length
    };

    let filtered = allFormatted;
    if (status && status !== 'ALL') {
      const s = status.toUpperCase();
      if (s === 'ESCALATED') {
        filtered = filtered.filter((x) => x.status === 'ESCALATED');
      } else if (s === 'APPROVED') {
        filtered = filtered.filter((x) => x.status === 'APPROVED');
      } else if (s === 'PAID') {
        filtered = filtered.filter((x) => x.status === 'PAID');
      } else if (s === 'REJECTED') {
        filtered = filtered.filter((x) => x.status === 'REJECTED');
      } else if (s === 'RESOLVED') {
        filtered = filtered.filter((x) => x.status === 'RESOLVED');
      } else if (s === 'REPORTED') {
        filtered = filtered.filter((x) => x.status === 'REPORTED');
      } else {
        filtered = filtered.filter((x) => String(x.raw_status || '').toUpperCase() === s || x.status === s);
      }
    }

    if (type && type !== 'ALL') {
      const t = type.toUpperCase();
      // DAMAGED_CARGO giữ làm alias cũ của nhóm hàng hư hỏng/mất
      const wantedGroup = t === 'DAMAGED_CARGO' ? 'DAMAGED_LOST_CARGO' : t;
      filtered = MAJOR_INCIDENT_GROUPS[wantedGroup]
        ? filtered.filter((x) => x.type_group === wantedGroup)
        : [];
    }

    return res.json({
      incidents: filtered,
      summary
    });
  } catch (error) {
    console.error('getIncidents Error:', error);
    return res.status(500).json({ message: 'Lỗi khi lấy danh sách sự cố', error: error.message });
  }
};

const getIncidentById = async (req, res) => {
  try {
    const { id } = req.params;
    const numId = parseIncidentIdParam(id);
    if (!numId) {
      return res.status(400).json({ message: 'Mã sự cố không hợp lệ.' });
    }
    const rawIncident = await prisma.incidents.findUnique({
      where: { id: BigInt(numId) },
      select: {
        ...INCIDENT_SAFE_SELECT,
        trip_stops: {
          select: {
            id: true,
            locations: { select: { name: true, address: true } }
          }
        },
        trips: {
          select: {
            id: true,
            trip_code: true,
            status: true,
            trip_trucks: {
              select: { released_time: true, trucks: { select: { id: true, plate_number: true } } }
            },
            trip_drivers: {
              select: {
                released_time: true,
                driver_profiles: {
                  select: {
                    id: true,
                    users: { select: { id: true, full_name: true, phone: true } }
                  }
                }
              }
            }
          }
        },
        driver_profiles: {
          select: {
            id: true,
            users: { select: { id: true, full_name: true, phone: true } }
          }
        },
        compensation_claims: { orderBy: { id: 'desc' } }
      }
    });

    const incident = mapIncidentRelations(rawIncident);
    if (!incident) {
      return res.status(404).json({ message: 'Không tìm thấy thông tin sự cố.' });
    }

    const claim = Array.isArray(incident.compensation_claims)
      ? incident.compensation_claims[0]
      : incident.compensation_claims;

    // Lấy thông tin đơn hàng, khách hàng, hàng hóa & hợp đồng theo đúng đơn bị ảnh hưởng
    // (ưu tiên claim.order_id -> trip_stop_id -> chuyến 1 đơn; chuyến gom nhiều đơn không đoán bừa)
    let orderInfo = null;
    let contractInfo = null;
    let pickupPhotos = [];
    let sealPhotos = [];
    let deliveryPhotos = [];
    let allEvidences = [];
    let tripStopsDetail = [];
    let tripIncidentsList = [];
    let sealNumber = null;
    let receiverName = null;

    let targetOrderId = claim?.order_id ? BigInt(claim.order_id) : null;
    if (!targetOrderId && incident.trip_id) {
      const resolvedOrder = await claimService.resolveIncidentOrderId(rawIncident);
      if (resolvedOrder?.orderId) {
        targetOrderId = BigInt(resolvedOrder.orderId);
      }
    }

    if (targetOrderId) {
      const orderRow = await prisma.orders.findUnique({
        where: { id: targetOrderId },
        select: {
          id: true,
          order_code: true,
          order_type: true,
          status: true,
          is_closed: true,
          document_status: true,
          agreed_price: true,
          created_at: true,
          updated_at: true,
          ready_for_planning_at: true,
          customer_id: true,
          contract_id: true,
          signed_order_contract_file: true,
          receiver_name: true,
          receiver_phone: true,
          locations_orders_pickup_location_idTolocations: {
            select: { id: true, name: true, address: true }
          },
          locations_orders_delivery_location_idTolocations: {
            select: { id: true, name: true, address: true }
          },
          users_orders_responsible_dispatcher_idTousers: {
            select: { id: true, full_name: true, username: true, phone: true }
          },
          order_status_history: {
            orderBy: { changed_at: 'asc' },
            select: { status: true, changed_at: true }
          },
          order_notes: true,
          customers: {
            select: {
              id: true,
              company_name: true,
              contact_person: true,
              phone: true,
              email: true,
              tax_code: true,
              registered_address: true
            }
          },
          order_cargos: {
            select: {
              cargo_name: true,
              quantity: true,
              unit: true,
              actual_weight_kg: true,
              chargeable_weight_kg: true,
              length_cm: true,
              width_cm: true,
              height_cm: true,
              declared_value: true
            }
          }
        }
      });

      if (orderRow) {
        orderInfo = mapOrderSummaryAliases(orderRow);
        const cargoSummary = summarizeOrderCargos(orderInfo.order_cargos);
        orderInfo.declared_value = cargoSummary.declared_value;
        if (cargoSummary.cargo_description) {
          orderInfo.cargo_description = cargoSummary.cargo_description;
        }
        const pAddr = orderInfo.pickup_location?.name || orderInfo.pickup_location?.address;
        const dAddr = orderInfo.delivery_location?.name || orderInfo.delivery_location?.address;
        if (pAddr && dAddr) {
          orderInfo.route_display = `${pAddr} → ${dAddr}`;
        }
        orderInfo.contact_person = orderInfo.customer?.contact_person || orderInfo.receiver_name || null;
        orderInfo.contact_phone = orderInfo.customer?.phone || orderInfo.receiver_phone || null;
        receiverName = orderInfo.receiver_name || null;

        try {
          const meta = parseOrderMeta(orderInfo);
          orderInfo.order_contract = {
            contract_file: meta.contract_file || orderInfo.signed_order_contract_file || null,
            contract_file_data: meta.contract_file_data || null,
            contract_details: meta.contract_details || {},
            contract_custom_terms: meta.contract_custom_terms || [],
            contract_uploaded_at: meta.contract_uploaded_at || null,
            signed_contract: meta.web_workflow?.signed_contract || null,
            contract_hardcopy_received: Boolean(meta.contract_hardcopy_received),
            contract_postal_code: meta.contract_postal_code || null
          };
        } catch (mErr) {
          console.warn('parseOrderMeta for incident order warning:', mErr.message);
        }
      }
    }

    // Tra cứu hợp đồng vận chuyển tương ứng (chỉ dùng hợp đồng thật từ DB, không bịa)
    if (orderInfo?.contract_id) {
      const contract = await prisma.transport_contracts.findUnique({
        where: { id: BigInt(orderInfo.contract_id) },
        select: {
          id: true,
          contract_number: true,
          liability_cap: true,
          attachment_link: true,
          compensation_terms: true,
          terms_and_responsibilities: true
        }
      });
      if (contract) {
        contractInfo = serializePrisma(contract);
      }
    } else if (orderInfo?.customer_id) {
      const activeContract = await prisma.transport_contracts.findFirst({
        where: {
          customer_id: BigInt(orderInfo.customer_id),
          status: { in: ['ACTIVE', 'Active'] }
        },
        orderBy: { id: 'desc' },
        select: {
          id: true,
          contract_number: true,
          liability_cap: true,
          attachment_link: true,
          compensation_terms: true,
          terms_and_responsibilities: true
        }
      });
      if (activeContract) {
        contractInfo = serializePrisma(activeContract);
      }
    }

    // Lấy bằng chứng ảnh lúc nhận hàng (Pickup/CargoPhoto/LoadedCargo), ảnh niêm chì (Seal/TransitSeal/CutSeal) và giao hàng (POD/Unloaded/ReturnWarehouse)
    const evidenceWhere = orderInfo?.id
      ? incident.trip_stop_id
        ? { OR: [{ order_id: BigInt(orderInfo.id) }, { trip_stop_id: BigInt(incident.trip_stop_id), order_id: null }] }
        : { order_id: BigInt(orderInfo.id) }
      : incident.trip_stop_id
        ? { trip_stop_id: BigInt(incident.trip_stop_id) }
        : null;

    if (evidenceWhere) {
      const rawEvidences = await prisma.delivery_evidences.findMany({
        where: evidenceWhere,
        orderBy: { captured_time: 'asc' },
        select: {
          id: true,
          type: true,
          file_link: true,
          seal_number: true,
          receiver_name: true,
          captured_time: true
        }
      });
      const evidences = serializePrisma(rawEvidences) || [];

      const pushUnique = (list, url) => {
        if (url && !list.includes(url)) list.push(url);
      };

      (evidences || []).forEach((e) => {
        const t = String(e.type || '').trim().toUpperCase();
        if (e.seal_number && !sealNumber) sealNumber = e.seal_number;
        if (e.receiver_name && !receiverName) receiverName = e.receiver_name;

        let stage = 'OTHER';
        if (SEAL_EVIDENCE_TYPES.has(t)) {
          stage = 'SEAL';
          pushUnique(sealPhotos, e.file_link);
        } else if (PICKUP_EVIDENCE_TYPES.has(t)) {
          stage = 'PICKUP';
          pushUnique(pickupPhotos, e.file_link);
        } else if (DELIVERY_EVIDENCE_TYPES.has(t)) {
          stage = 'DELIVERY';
          pushUnique(deliveryPhotos, e.file_link);
        }

        if (e.file_link) {
          allEvidences.push({
            id: e.id,
            type: e.type,
            stage,
            file_link: e.file_link,
            seal_number: e.seal_number || null,
            receiver_name: e.receiver_name || null,
            captured_time: e.captured_time || null
          });
        }
      });
    }

    if (incident.trip_id) {
      try {
        const [rawStops, rawTripIncidents] = await Promise.all([
          prisma.trip_stops.findMany({
            where: { trip_id: BigInt(incident.trip_id) },
            orderBy: { sequence: 'asc' },
            select: {
              id: true,
              sequence: true,
              stop_type: true,
              status: true,
              order_id: true,
              planned_arrival: true,
              actual_arrival: true,
              loaded_quantity: true,
              loaded_weight: true,
              delivered_quantity: true,
              delivered_weight: true,
              locations: { select: { name: true, address: true } }
            }
          }),
          prisma.incidents.findMany({
            where: { trip_id: BigInt(incident.trip_id) },
            orderBy: { reported_time: 'asc' },
            select: {
              id: true,
              type: true,
              status: true,
              description: true,
              photos: true,
              cargo_affected: true,
              reported_by: true,
              reported_time: true,
              escalation_reason: true,
              resolution_note: true,
              compensation_claims: { select: { source: true } }
            }
          })
        ]);

        tripStopsDetail = (serializePrisma(rawStops) || []).map((st) => ({
          id: st.id,
          sequence: st.sequence,
          stop_type: st.stop_type,
          status: st.status,
          order_id: st.order_id,
          planned_arrival: st.planned_arrival || null,
          actual_arrival: st.actual_arrival || null,
          loaded_quantity: st.loaded_quantity ?? null,
          loaded_weight: st.loaded_weight != null ? Number(st.loaded_weight) : null,
          delivered_quantity: st.delivered_quantity ?? null,
          delivered_weight: st.delivered_weight != null ? Number(st.delivered_weight) : null,
          location_name: st.locations?.name || null,
          location_address: st.locations?.address || null
        }));

        // Chỉ đưa vào danh sách sự cố trên chuyến những sự cố thực tế phát sinh do tài xế / vận hành báo cáo (loại bỏ khiếu nại do khách hàng tạo sau giao hàng)
        tripIncidentsList = (serializePrisma(rawTripIncidents) || [])
          .filter((ti) => {
            const firstClaim = Array.isArray(ti.compensation_claims) ? ti.compensation_claims[0] : null;
            return resolveIncidentSourceType(ti, firstClaim) !== 'CUSTOMER_CLAIM';
          })
          .map((ti) => ({
            id: ti.id,
            code: `INC-${String(ti.id).padStart(3, '0')}`,
            type: ti.type,
            type_display: INCIDENT_TYPE_MAP[ti.type] || ti.type || 'Khác',
            status: ti.status,
            description: ti.description || '',
            cargo_affected: ti.cargo_affected !== undefined ? ti.cargo_affected : null,
            reported_by: ti.reported_by || null,
            reported_time: ti.reported_time || null,
            resolution_note: ti.resolution_note || null,
            photos: Array.isArray(ti.photos) ? ti.photos.filter(Boolean) : []
          }));
      } catch (tripExtraErr) {
        console.warn('getIncidentById trip_stops/trip_incidents warning:', tripExtraErr.message);
      }
    }

    const activeTruckAssign =
      (incident.trip?.trip_trucks || []).find((tt) => !tt.released_time && tt.truck) ||
      incident.trip?.trip_trucks?.[0];
    const activeDriverAssign =
      (incident.trip?.trip_drivers || []).find((td) => !td.released_time && td.driver?.user) ||
      incident.trip?.trip_drivers?.[0];
    const truckPlate = activeTruckAssign?.truck?.plate_number || null;
    const driverName = activeDriverAssign?.driver?.user?.full_name || incident.driver?.user?.full_name || null;
    const driverPhone = activeDriverAssign?.driver?.user?.phone || incident.driver?.user?.phone || null;
    const stopLocation = incident.trip_stops?.locations || null;
    const derivedLocation =
      stopLocation?.name ||
      stopLocation?.address ||
      (incident.incident_lat != null && incident.incident_lng != null
        ? `${Number(incident.incident_lat).toFixed(5)}, ${Number(incident.incident_lng).toFixed(5)}`
        : null);

    // Xử lý ảnh sự cố hiện trường từ tài xế và ảnh bằng chứng từ khách hàng (chỉ trả ảnh thật)
    const parsePhotoArray = (rawVal) => {
      if (!rawVal) return [];
      if (Array.isArray(rawVal)) return rawVal.map((v) => String(v || '').trim()).filter(Boolean);
      if (typeof rawVal === 'string') {
        try {
          const parsed = JSON.parse(rawVal);
          return Array.isArray(parsed)
            ? parsed.map((v) => String(v || '').trim()).filter(Boolean)
            : [rawVal.trim()].filter(Boolean);
        } catch {
          return [rawVal.trim()].filter(Boolean);
        }
      }
      return [];
    };

    const incidentPhotos = [...new Set(parsePhotoArray(incident.photos))];
    const claimEvidencePhotos = [...new Set(parsePhotoArray(claim?.evidence_photos))];

    const compensationEvidencePhotos = [];
    const seenEvidenceUrls = new Set();
    for (const url of claimEvidencePhotos) {
      if (!seenEvidenceUrls.has(url)) {
        seenEvidenceUrls.add(url);
        compensationEvidencePhotos.push({
          url,
          source: 'CUSTOMER',
          source_label: 'Khách hàng gửi'
        });
      }
    }
    for (const url of incidentPhotos) {
      if (!seenEvidenceUrls.has(url)) {
        seenEvidenceUrls.add(url);
        compensationEvidencePhotos.push({
          url,
          source: 'DRIVER',
          source_label: 'Tài xế báo cáo'
        });
      }
    }

    // Truy vấn chuỗi sự kiện chuyến thực tế quanh thời điểm sự cố
    let tripEventsTimeline = null;
    if (incident.trip_id) {
      try {
        const events = await prisma.trip_events.findMany({
          where: { trip_id: BigInt(incident.trip_id) },
          orderBy: { phone_time: 'asc' },
          take: 20,
          select: { event_type: true, phone_time: true, received_time: true }
        });
        if (events && events.length > 0) {
          tripEventsTimeline = events
            .map((ev) => {
              const t = ev.phone_time || ev.received_time;
              const timeStr = t ? new Date(t).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : '';
              return timeStr ? `${timeStr} ${ev.event_type}` : ev.event_type;
            })
            .join(' · ');
        }
      } catch (evErr) {
        console.warn('getIncidentById trip_events warning:', evErr.message);
      }
    }

    // Lấy activity_logs gần nhất để đọc dữ liệu duyệt & giao dịch chi tiền
    let incLogs = [];
    try {
      const rawLogs = await prisma.activity_logs.findMany({
        where: {
          target_type: 'INCIDENT',
          target_id: BigInt(numId)
        },
        select: { action: true, changes: true, reason: true, created_time: true },
        orderBy: { id: 'desc' },
        take: 15
      });
      incLogs = serializePrisma(rawLogs) || [];
    } catch (logErr) {
      console.warn('getIncidentById activity_logs warning:', logErr.message);
    }

    const closeLog = incLogs.find(
      (l) => l.action === 'CLOSE_INCIDENT_CASE_DONE' || l.action === 'RECORD_INCIDENT_PAYMENT'
    );
    const approveLog = incLogs.find((l) => l.action === 'APPROVE_INCIDENT_COMPENSATION');
    const rejectLog = incLogs.find((l) => l.action === 'REJECT_INCIDENT_COMPENSATION');
    const sendEmailLog = incLogs.find((l) => l.action === 'SEND_INCIDENT_DECISION_EMAIL');

    const rawStatusUpper = String(incident.status || '').toUpperCase();
    const claimStatusUpper = String(claim?.status || '').toUpperCase();

    const isRejected =
      claimStatusUpper === 'REJECTED' ||
      claimStatusUpper === 'CLOSED_REJECTED' ||
      Boolean(incident.rejection_reason) ||
      Boolean(rejectLog) ||
      rawStatusUpper === 'REJECTED' ||
      Boolean(incident.resolution_note && incident.resolution_note.includes('Từ chối bồi thường'));
    const rejectionReason = isRejected
      ? (incident.rejection_reason || rejectLog?.reason || claim?.review_comment || incident.resolution_note || null)
      : null;

    const logPaymentProof = closeLog?.changes?.payment_proof_url || null;

    const txSourceText = `${closeLog?.changes?.close_note || ''} ${claim?.review_comment || ''} ${incident.resolution_note || ''}`;
    const txMatch = txSourceText.match(/Mã GD:\s*([A-Za-z0-9_-]+)/i);
    const transactionCode = claim?.transaction_code || closeLog?.changes?.transaction_code || (txMatch ? txMatch[1] : null);

    const isPaid = !isRejected && (claimStatusUpper === 'PAID' || rawStatusUpper === 'PAID');
    const isDone =
      claimStatusUpper === 'CLOSED_COMPENSATED' ||
      claimStatusUpper === 'CLOSED_REJECTED' ||
      (['DONE', 'RESOLVED', 'CLOSED'].includes(rawStatusUpper) &&
        claimStatusUpper !== 'APPROVED' &&
        claimStatusUpper !== 'PAID' &&
        claimStatusUpper !== 'PENDING') ||
      (isRejected && !claim);
    const isApproved =
      !isDone &&
      !isPaid &&
      !isRejected &&
      (rawStatusUpper === 'APPROVED' || claimStatusUpper === 'APPROVED' || Boolean(approveLog));

    const rawPaymentProofUrl = (isPaid || isDone) && !isRejected
      ? (claim?.payment_proof_url || incident.payment_proof_url || logPaymentProof || null)
      : null;

    const closedAt = isDone
      ? (claim?.closed_at || incident.closed_at || closeLog?.created_time || claim?.updated_at || incident.resolved_time || incident.updated_at)
      : null;

    const noteAmountMatch = typeof incident.resolution_note === 'string'
      ? incident.resolution_note.match(/([\d.,]+)\s*(?:VNĐ|đ)/i)
      : null;
    const parsedNoteAmount = noteAmountMatch ? Number(noteAmountMatch[1].replace(/[.,]/g, '')) : 0;

    const proposedAmount = Number(
      incident.proposed_compensation_amount ||
      claim?.amount ||
      0
    );

    const approvedAmount = Number(
      claim?.approved_amount ||
      incident.approved_compensation_amount ||
      closeLog?.changes?.approved_amount ||
      approveLog?.changes?.approved_compensation_amount ||
      ((claimStatusUpper === 'APPROVED' || claimStatusUpper === 'PAID' || claimStatusUpper === 'CLOSED_COMPENSATED' || (isDone && !isRejected)) ? claim?.amount : 0) ||
      (isDone && !isRejected && parsedNoteAmount >= 1000 ? parsedNoteAmount : 0) ||
      0
    );

    const dateMatch = txSourceText.match(/ngày\s*(\d{4}-\d{2}-\d{2}|\d{2}\/\d{2}\/\d{4})/i);
    const paymentDate = claim?.payment_date
      ? new Date(claim.payment_date).toISOString().split('T')[0]
      : (closeLog?.changes?.payment_date || (dateMatch ? dateMatch[1] : null));

    const paymentProofUrl = rawPaymentProofUrl || null;

    const paymentNote =
      claim?.payment_note ||
      closeLog?.changes?.close_note ||
      claim?.review_comment ||
      null;

    const normalizedStatus = isRejected
      ? ((claimStatusUpper === 'CLOSED_REJECTED' || ['DONE', 'CLOSED'].includes(rawStatusUpper)) ? 'CLOSED_REJECTED' : 'REJECTED')
      : isDone
        ? 'DONE'
        : isPaid
          ? 'PAID'
          : isApproved
            ? 'APPROVED'
            : claimStatusUpper === 'PENDING'
              ? 'ESCALATED'
              : incident.status;

    const emailLogRef = sendEmailLog || (rejectLog?.changes?.email_sent ? rejectLog : null) || (approveLog?.changes?.email_sent ? approveLog : null);

    const enriched = {
      ...incident,
      status: normalizedStatus,
      raw_status: incident.status,
      code: `INC-${String(incident.id).padStart(3, '0')}`,
      type_display: INCIDENT_TYPE_MAP[incident.type] || incident.type || 'Khác',
      truck_plate: truckPlate,
      driver_name: driverName,
      driver_phone: driverPhone,
      cargo_affected: incident.cargo_affected !== undefined ? incident.cargo_affected : null,
      order: orderInfo,
      contract: contractInfo || null,
      // Bằng chứng 4 cụm ảnh đối chiếu (chỉ dữ liệu thật, rỗng nếu chưa có)
      pickup_photos: pickupPhotos,
      seal_photos: sealPhotos,
      incident_photos: incidentPhotos,
      claim_evidence_photos: claimEvidencePhotos,
      compensation_evidence_photos: compensationEvidencePhotos,
      delivery_photos: deliveryPhotos,
      all_evidences: allEvidences,
      trip_stops_detail: tripStopsDetail,
      trip_incidents: tripIncidentsList,
      seal_number: sealNumber,
      receiver_name: receiverName,
      // Metadata GPS hiện trường & Kiểm tra lộ trình
      incident_lat: incident.incident_lat != null ? Number(incident.incident_lat) : null,
      incident_lng: incident.incident_lng != null ? Number(incident.incident_lng) : null,
      incident_location: derivedLocation,
      is_on_route: incident.is_on_route !== false,
      route_deviation_km: incident.route_deviation_km ? Number(incident.route_deviation_km) : 0,
      gps_timestamp: incident.reported_time || incident.created_at,
      trip_events_timeline: tripEventsTimeline,
      // Dữ liệu bồi thường & giao dịch chi trả chuẩn hóa
      damage_percentage: incident.damage_percentage ?? approveLog?.changes?.damage_percentage ?? claim?.damage_percentage ?? null,
      goods_handling_method: incident.goods_handling_method || approveLog?.changes?.goods_handling_method || claim?.outcome || null,
      contract_clause_ref: incident.contract_clause_ref || approveLog?.changes?.contract_clause_ref || rejectLog?.changes?.contract_clause_ref || claim?.contract_clause_ref || null,
      ...parseSurveyReportField(claim?.assessment_result),
      proposed_compensation_amount: proposedAmount,
      approved_compensation_amount: approvedAmount,
      rejection_reason: rejectionReason,
      contact_hotline: incident.contact_hotline || claim?.contact_hotline || '1900 1234',
      payment_proof_url: paymentProofUrl,
      transaction_code: transactionCode,
      payment_date: paymentDate,
      payment_note: paymentNote,
      claim_id: claim?.id || null,
      claim_code: claim?.id ? `CLM-${String(claim.id).padStart(4, '0')}` : null,
      claim_amount: claim ? Number(claim.amount || 0) : 0,
      claim_status: claim?.status || null,
      claim_source: claim?.source || null,
      claim_review_comment: claim?.review_comment || null,
      // Nội dung khách khai + các lần khách bổ sung hồ sơ (mô tả sự cố chỉ giữ 500 ký tự đầu)
      claim_reason: claim?.reason || null,
      source_type: resolveIncidentSourceType(incident, claim),
      source_display: resolveIncidentSourceDisplay(incident, claim),
      called_at: claim?.called_at || null,
      paid_at: claim?.paid_at || null,
      email_sent: Boolean(emailLogRef?.changes?.email_sent),
      customer_email:
        emailLogRef?.changes?.customer_email ||
        orderInfo?.customer?.email ||
        orderInfo?.order_contract?.contract_details?.customer_email ||
        null,
      email_sent_at: emailLogRef?.changes?.email_sent_at || null,
      email_type: emailLogRef?.changes?.email_type || (rejectLog ? 'REJECTION' : approveLog ? 'APPROVAL' : null),
      closed_by: incident.closed_by || incident.resolved_by || null,
      closed_at: closedAt
    };

    return res.json({ incident: enriched });
  } catch (error) {
    console.error('getIncidentById Error:', error);
    return res.status(500).json({ message: 'Lỗi khi lấy chi tiết sự cố', error: error.message });
  }
};

module.exports = {
  getAllIncidents,
  createIncident,
  updateIncidentStatus,
  getIncidents,
  getIncidentById
};
