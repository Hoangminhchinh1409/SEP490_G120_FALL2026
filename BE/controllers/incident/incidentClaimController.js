const prisma = require('../../config/prisma');
const claimService = require('../../services/claimService');
const { serializePrisma } = require('../../utils/prismaHelper');
const { parseOrderMeta } = require('../../services/orderHelperService');
const {
  sendIncidentCompensationApprovalEmail,
  sendIncidentCompensationRejectionEmail
} = require('../../services/emailService');
const {
  INCIDENT_SAFE_SELECT,
  parseIncidentIdParam,
  mapOrderSummaryAliases,
  mapIncidentRelations
} = require('./incidentHelper');
const { parseSurveyReportField } = require('../../utils/surveyReportHelper');

const getClaims = async (req, res) => {
  try {
    const { claims: formattedClaims, summary } = await claimService.getAllClaimsForPortal();

    let extraFees = [];
    try {
      const rawExtraFees = await prisma.extra_fees.findMany({
        orderBy: { id: 'desc' },
        include: {
          orders: { select: { id: true, order_code: true, receiver_name: true } },
          trips: { select: { id: true, trip_code: true } }
        }
      });
      extraFees = (serializePrisma(rawExtraFees) || []).map((ef) => ({
        ...ef,
        id: ef.id,
        type: 'EXTRA_FEE',
        fee_type: ef.fee_type,
        order_id: ef.order_id,
        order_code: ef.orders?.order_code || 'N/A',
        trip_id: ef.trip_id,
        trip_code: ef.trips?.trip_code || null,
        amount: Number(ef.amount || 0),
        reason: ef.reason,
        status: ef.status || 'Proposed'
      }));
    } catch (efErr) {
      console.warn('getClaims extra_fees query warning:', efErr.message);
    }

    return res.json({
      claims: formattedClaims,
      extra_fees: extraFees,
      approvals: [...extraFees, ...formattedClaims],
      summary
    });
  } catch (error) {
    console.error('getClaims Error:', error);
    return res.status(500).json({ message: 'Lỗi khi lấy danh sách khiếu nại bồi thường', error: error.message });
  }
};

const sendIncidentDecisionEmail = async (req, res) => {
  try {
    const { id } = req.params;
    const numId = parseIncidentIdParam(id);
    if (!numId) {
      return res.status(400).json({ message: 'Mã sự cố không hợp lệ.' });
    }
    const {
      email_type, // 'APPROVAL' | 'REJECTION'
      customer_email: bodyCustomerEmail,
      approved_amount,
      damage_percentage,
      goods_handling_method,
      contract_clause_ref,
      survey_org_report,
      survey_report_file_url,
      resolution_note,
      rejection_reason,
      contact_hotline
    } = req.body || {};
    const managerId = req.user?.id || 1;
    const bigIncId = BigInt(numId);

    const rawIncident = await prisma.incidents.findUnique({
      where: { id: bigIncId },
      select: {
        ...INCIDENT_SAFE_SELECT,
        trips: { select: { id: true, trip_code: true } },
        compensation_claims: { orderBy: { id: 'desc' } }
      }
    });

    if (!rawIncident) {
      return res.status(404).json({ message: 'Không tìm thấy thông tin sự cố.' });
    }
    const incident = mapIncidentRelations(rawIncident);

    // Đơn của khách nhận email: đơn trong claim của sự cố; chưa có claim thì xác định từ điểm dừng / chuyến 1 đơn.
    // Không lấy "đơn đầu tiên trên chuyến" vì chuyến gom nhiều đơn sẽ gửi nhầm khách.
    const latestClaim = (rawIncident.compensation_claims || [])[0] || null;
    const targetOrderId = latestClaim?.order_id
      || (await claimService.resolveIncidentOrderId(rawIncident)).orderId;

    let orderForEmail = null;
    if (targetOrderId) {
      const ord = await prisma.orders.findUnique({
        where: { id: BigInt(targetOrderId) },
        select: {
          id: true,
          order_code: true,
          agreed_price: true,
          tracking_token: true,
          receiver_name: true,
          order_notes: true,
          customers: { select: { company_name: true, contact_person: true, email: true, phone: true } },
          order_cargos: { select: { cargo_name: true, quantity: true, unit: true, actual_weight_kg: true, declared_value: true } }
        }
      });
      orderForEmail = ord ? mapOrderSummaryAliases(ord) : null;
    }

    const meta = orderForEmail ? parseOrderMeta(orderForEmail) : {};
    const firstCargo = Array.isArray(orderForEmail?.order_cargos)
      ? orderForEmail.order_cargos[0]
      : orderForEmail?.order_cargos;
    const claim = Array.isArray(incident.compensation_claims)
      ? incident.compensation_claims[0]
      : incident.compensation_claims;

    const customerEmail =
      (bodyCustomerEmail && String(bodyCustomerEmail).trim()) ||
      orderForEmail?.customer?.email ||
      meta?.customer_email ||
      meta?.contract_details?.customer_email ||
      null;
    if (!customerEmail) {
      return res.status(400).json({ message: 'Đơn hàng chưa có email khách hàng để gửi thông báo.' });
    }

    const customerName =
      orderForEmail?.customer?.company_name ||
      orderForEmail?.receiver_name ||
      'Quý khách hàng';
    const contactPerson =
      orderForEmail?.customer?.contact_person ||
      orderForEmail?.receiver_name ||
      '';
    const orderCode = orderForEmail?.order_code || `NEX-${numId}`;
    const tripCode = incident.trip?.trip_code || `TRIP-${incident.trip_id}`;
    const cargoDescription = firstCargo?.cargo_name
      ? `${firstCargo.cargo_name}${firstCargo.quantity ? ` - ${firstCargo.quantity} ${firstCargo.unit || 'kiện'}` : ''}${firstCargo.actual_weight_kg ? ` - ${firstCargo.actual_weight_kg} kg` : ''}`
      : 'Hàng hóa theo vận đơn';
    const declaredValue = Number(firstCargo?.declared_value || 0);
    const incidentCode = `INC-${String(numId).padStart(3, '0')}`;
    const claimCode = claim?.id
      ? `CLM-${String(claim.id).padStart(4, '0')}`
      : incidentCode;
    const clientOrigin = process.env.FRONTEND_URL || process.env.CLIENT_URL || 'http://localhost:3000';
    const trackingToken = (orderForEmail?.tracking_token || orderCode || '').trim();
    const trackingUrl = trackingToken ? `${clientOrigin}/t/${trackingToken}` : null;

    const isRejectType =
      String(email_type || '').toUpperCase() === 'REJECTION' ||
      (!email_type && (Boolean(incident.rejection_reason) || String(claim?.status || '').toUpperCase() === 'REJECTED'));

    const finalAmount = Number(
      approved_amount ??
      incident.approved_compensation_amount ??
      claim?.approved_amount ??
      claim?.amount ??
      0
    );
    const finalDamagePct = damage_percentage ?? incident.damage_percentage ?? 0;

    const parsedClaimSurvey = parseSurveyReportField(claim?.assessment_result);
    const resolvedSurveyText = survey_org_report || parsedClaimSurvey.survey_org_report || '';
    const resolvedSurveyFileUrl = survey_report_file_url || parsedClaimSurvey.survey_report_file_url || '';

    let sendRes;
    if (isRejectType) {
      sendRes = await sendIncidentCompensationRejectionEmail({
        customerEmail,
        customerName,
        contactPerson,
        orderCode,
        tripCode,
        incidentCode,
        claimCode,
        incidentType: incident.type || 'Sự cố vận chuyển hàng hóa',
        cargoDescription,
        rejectionReason: rejection_reason || incident.rejection_reason || incident.resolution_note,
        rejectionClause: contract_clause_ref || incident.contract_clause_ref || 'Điều 4.2 - Miễn trừ trách nhiệm theo Hợp đồng',
        resolutionNote: resolution_note || incident.resolution_note,
        surveyOrgReport: resolvedSurveyText,
        surveyReportFileUrl: resolvedSurveyFileUrl,
        contactHotline: contact_hotline || incident.contact_hotline || '1900 1234',
        trackingUrl
      });
    } else {
      sendRes = await sendIncidentCompensationApprovalEmail({
        customerEmail,
        customerName,
        contactPerson,
        orderCode,
        tripCode,
        incidentCode,
        claimCode,
        incidentType: incident.type || 'Sự cố vận chuyển hàng hóa',
        cargoDescription,
        declaredValue,
        damagePercentage: finalDamagePct,
        approvedAmount: finalAmount,
        goodsHandlingMethod: goods_handling_method || incident.goods_handling_method || 'CUSTOMER_RETAIN',
        contractClauseRef: contract_clause_ref || incident.contract_clause_ref || 'Điều 8.2 - Bồi thường thiệt hại hàng hóa',
        resolutionNote: resolution_note || incident.resolution_note,
        surveyOrgReport: resolvedSurveyText,
        surveyReportFileUrl: resolvedSurveyFileUrl,
        contactHotline: contact_hotline || incident.contact_hotline || '1900 1234',
        trackingUrl
      });
    }

    const nowDate = new Date();
    const now = nowDate.toISOString();
    const resolvedType = isRejectType ? 'REJECTION' : 'APPROVAL';
    if (sendRes?.success) {
      try {
        await prisma.activity_logs.create({
          data: {
            actor_id: BigInt(managerId || 1),
            actor_type: 'MANAGER',
            action: 'SEND_INCIDENT_DECISION_EMAIL',
            target_type: 'INCIDENT',
            target_id: bigIncId,
            changes: {
              email_sent: true,
              customer_email: customerEmail,
              email_type: resolvedType,
              email_sent_at: now,
              message_id: sendRes.messageId || null,
              approved_compensation_amount: finalAmount,
              damage_percentage: finalDamagePct,
              goods_handling_method: goods_handling_method || incident.goods_handling_method || 'CUSTOMER_RETAIN',
              contract_clause_ref: contract_clause_ref || incident.contract_clause_ref || null
            },
            reason: `Gửi email thông báo ${isRejectType ? 'từ chối' : 'phê duyệt'} bồi thường tới ${customerEmail}`.slice(0, 255),
            created_time: nowDate
          }
        });
      } catch (logErr) {
        console.warn('sendIncidentDecisionEmail activity_logs warning:', logErr.message);
      }
    }

    if (!sendRes?.success) {
      return res.status(500).json({
        success: false,
        message: sendRes?.error || 'Không thể gửi email tới khách hàng.'
      });
    }

    return res.json({
      success: true,
      message: `Đã gửi email thông báo tới ${customerEmail} thành công!`,
      email_result: {
        sent: true,
        customer_email: customerEmail,
        email_type: resolvedType,
        email_sent_at: now,
        message_id: sendRes.messageId || null
      }
    });
  } catch (error) {
    console.error('sendIncidentDecisionEmail Error:', error);
    return res.status(500).json({ message: 'Lỗi khi gửi email cho khách hàng', error: error.message });
  }
};

const createDispatcherClaim = async (req, res) => {
  return res.status(403).json({
    message:
      'Theo quy trình BF-04, Điều phối viên không được phép tự tạo yêu cầu bồi thường. Chỉ khách hàng tạo khiếu nại từ trang tra cứu đơn hàng; Điều phối viên chỉ chuyển tiếp sự cố/khiếu nại lên Quản lý.'
  });
};

const getClaimById = async (req, res) => {
  try {
    const claim = await claimService.getClaimById(req.params.id);
    return res.json({ claim });
  } catch (error) {
    console.error('getClaimById Error:', error);
    return res.status(error.statusCode || 500).json({ message: error.message || 'Lỗi khi lấy chi tiết yêu cầu bồi thường', error: error.message });
  }
};

const recordDispatcherClaimCall = async (req, res) => {
  try {
    const { id } = req.params;
    const dispatcherId = req.user?.id || 1;
    const claim = await claimService.recordDispatcherCall(id, req.body, dispatcherId);
    const msg = claim.status === 'CLOSED_REJECTED'
      ? `Đã ghi nhận cuộc gọi thông báo từ chối cho khách và đóng hồ sơ ${claim.claim_code}.`
      : `Đã ghi nhận cuộc gọi với khách hàng cho ${claim.claim_code} — Quản lý có thể tiến hành ghi nhận thanh toán.`;
    return res.json({ message: msg, claim });
  } catch (error) {
    console.error('recordDispatcherClaimCall Error:', error);
    return res.status(error.statusCode || 500).json({ message: error.message || 'Lỗi khi ghi nhận cuộc gọi khách hàng', error: error.message });
  }
};

const supplementDispatcherClaim = async (req, res) => {
  try {
    const { id } = req.params;
    const dispatcherId = req.user?.id || 1;
    const claim = await claimService.supplementDispatcherClaim(id, req.body || {}, dispatcherId);
    return res.json({
      message: `Đã bổ sung chứng từ/hồ sơ cho yêu cầu bồi thường ${claim.claim_code}.`,
      claim
    });
  } catch (error) {
    console.error('supplementDispatcherClaim Error:', error);
    return res.status(error.statusCode || 500).json({
      message: error.message || 'Lỗi khi bổ sung chứng từ cho yêu cầu bồi thường'
    });
  }
};

module.exports = {
  createDispatcherClaim,
  getClaims,
  getClaimById,
  recordDispatcherClaimCall,
  supplementDispatcherClaim,
  sendIncidentDecisionEmail
};
