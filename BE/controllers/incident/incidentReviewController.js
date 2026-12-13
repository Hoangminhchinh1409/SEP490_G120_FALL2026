const prisma = require('../../config/prisma');
const { serializePrisma, formatDateOnly } = require('../../utils/prismaHelper');
const claimService = require('../../services/claimService');
const {
  INCIDENT_SAFE_SELECT,
  parseIncidentIdParam
} = require('./incidentHelper');

const resolveIncident = async (req, res) => {
  try {
    const { id } = req.params;
    const numId = parseIncidentIdParam(id);
    if (!numId) {
      return res.status(400).json({ message: 'Mã sự cố không hợp lệ.' });
    }
    const { fault, compensation_amount, resolution_note } = req.body || {};
    const managerId = req.user?.id || null;

    if (!fault) {
      return res.status(400).json({ message: 'Vui lòng xác định bên có lỗi (Công ty, Khách hàng, Bên thứ ba).' });
    }

    const hasCompAmount =
      compensation_amount !== undefined &&
      compensation_amount !== null &&
      String(compensation_amount).trim() !== '';
    const amountNum = hasCompAmount ? Number(compensation_amount) : 0;
    if (!Number.isFinite(amountNum) || amountNum < 0) {
      return res.status(400).json({ message: 'Số tiền bồi thường không hợp lệ (>= 0).' });
    }

    const existingInc = await prisma.incidents.findUnique({
      where: { id: BigInt(numId) },
      select: { id: true, status: true, trip_id: true, trip_stop_id: true, reported_by: true }
    });
    if (!existingInc) {
      return res.status(404).json({ message: 'Không tìm thấy thông tin sự cố.' });
    }
    const existingStatusUpper = String(existingInc.status || '').toUpperCase();
    if (['DONE', 'CLOSED', 'PAID', 'RESOLVED'].includes(existingStatusUpper)) {
      return res.status(400).json({ message: 'Sự cố này đã được giải quyết hoặc đóng hồ sơ trước đó.' });
    }

    const nowDate = new Date();
    const actorBigId = managerId ? BigInt(managerId) : null;

    const updatedIncRow = await prisma.incidents.update({
      where: { id: BigInt(numId) },
      data: {
        fault: fault,
        resolution_note: resolution_note || 'Quản lý đã thẩm định và giải quyết sự cố.',
        status: 'RESOLVED',
        resolved_by: actorBigId,
        resolved_time: nowDate,
        ...(amountNum === 0 ? { closed_by: actorBigId, closed_at: nowDate } : {}),
        updated_at: nowDate
      },
      select: INCIDENT_SAFE_SELECT
    });
    const updatedInc = serializePrisma(updatedIncRow);

    //: Nếu số tiền bồi thường > 0, tự động sinh Yêu cầu bồi thường (Compensation Claim) ở trạng thái PENDING
    let createdClaim = null;
    let claimWarning = null;
    if (amountNum > 0) {
      const existingClaim = await prisma.compensation_claims.findFirst({
        where: { incident_id: BigInt(numId) },
        select: { id: true }
      });

      if (!existingClaim) {
        // Xác định đúng đơn bị ảnh hưởng (điểm dừng của sự cố / chuyến 1 đơn); chuyến gom nhiều đơn thì không tự đoán
        const { orderId, reason: orderReason } = await claimService.resolveIncidentOrderId(existingInc);

        if (!orderId) {
          claimWarning = `${orderReason} Chưa tự tạo yêu cầu bồi thường — cần Điều phối viên tạo cho đúng đơn hàng.`;
          console.warn(`[resolveIncident] Sự cố #${numId}: ${claimWarning}`);
        } else {
          try {
            const newClaimRow = await prisma.compensation_claims.create({
              data: {
                incident_id: BigInt(numId),
                order_id: BigInt(orderId),
                source: 'INCIDENT',
                amount: BigInt(Math.round(amountNum)),
                reason: `Bồi thường phát sinh từ sự cố INC-${String(numId).padStart(3, '0')}: ${resolution_note || updatedInc.description || 'Lỗi vận hành'}`,
                status: 'PENDING',
                created_by: actorBigId
              }
            });
            createdClaim = serializePrisma(newClaimRow);
          } catch (claimErr) {
            console.error('Tự động tạo compensation_claim thất bại:', claimErr);
          }
        }
      }
    }

    try {
      await prisma.activity_logs.create({
        data: {
          actor_id: actorBigId,
          actor_type: 'MANAGER',
          action: 'RESOLVE_INCIDENT',
          target_type: 'INCIDENT',
          target_id: BigInt(numId),
          changes: { fault, compensation_amount: amountNum, status: 'RESOLVED' },
          reason: resolution_note || null,
          created_time: nowDate
        }
      });
    } catch (logErr) {
      console.warn('activity_logs warning:', logErr.message);
    }

    if (existingInc.reported_by) {
      try {
        const driverProfile = await prisma.driver_profiles.findUnique({
          where: { id: BigInt(existingInc.reported_by) },
          select: { user_account_id: true }
        });
        if (driverProfile?.user_account_id) {
          const incidentCode = `INC-${String(numId).padStart(3, '0')}`;
          await prisma.notifications.create({
            data: {
              user_account_id: driverProfile.user_account_id,
              target_type: 'INCIDENT',
              target_id: BigInt(numId),
              message: `[${incidentCode}] Sự cố bạn báo cáo đã được Quản lý xử lý${resolution_note ? `: ${String(resolution_note).trim()}` : '.'}`,
              created_time: nowDate
            }
          });
        }
      } catch (notifyErr) {
        console.warn('notify driver resolveIncident warning:', notifyErr.message);
      }
    }

    return res.json({
      message: claimWarning ? `Đã giải quyết sự cố. Lưu ý: ${claimWarning}` : 'Đã giải quyết sự cố thành công.',
      incident: updatedInc,
      claim: createdClaim,
      ...(claimWarning ? { claim_warning: claimWarning } : {})
    });
  } catch (error) {
    console.error('resolveIncident Error:', error);
    return res.status(500).json({ message: 'Lỗi khi giải quyết sự cố', error: error.message });
  }
};

/**
 * Manager quyết định Duyệt / Từ chối / Yêu cầu bổ sung bồi thường từ màn "Sự cố lớn".
 * Toàn bộ quy tắc nghiệp vụ (BF-04, hạn mức BR-27, MSG63, email, thông báo Điều phối) nằm trong
 * claimService.decideClaim — dùng chung với màn "Phê duyệt bồi thường" (POST /manager/claims/:id/decide).
 * Controller này chỉ: kiểm tra đầu vào cơ bản → tìm/tạo đúng claim của sự cố → gọi claimService →
 * ghi các trường chỉ có ở sự cố (bên có lỗi, ghi chú giải quyết) + activity log + báo tài xế.
 */
const decideIncidentCompensation = async (req, res) => {
  try {
    const { id } = req.params;
    const numId = parseIncidentIdParam(id);
    if (!numId) {
      return res.status(400).json({ message: 'Mã sự cố không hợp lệ.' });
    }
    const {
      action, // 'APPROVE' | 'REJECT' | 'REQUEST_MORE_INFO' | 'NEED_INFO'
      fault,
      approved_amount,
      damage_percentage,
      goods_handling_method,
      contract_clause_ref,
      survey_org_name,
      survey_report_number,
      survey_org_report,
      survey_report_file_url,
      rejection_reason,
      contact_hotline,
      resolution_note,
      comment
    } = req.body || {};
    const managerId = req.user?.id || 1;

    const normalizedAction = String(action || '').trim().toUpperCase();
    const isNeedInfo = normalizedAction === 'REQUEST_MORE_INFO' || normalizedAction === 'NEED_INFO';
    const isApprove = normalizedAction === 'APPROVE';
    if (!isApprove && !isNeedInfo && normalizedAction !== 'REJECT') {
      return res.status(400).json({
        message: 'Hành động xét duyệt không hợp lệ (chỉ nhận APPROVE, REJECT hoặc REQUEST_MORE_INFO).'
      });
    }

    // Chặn sớm đầu vào không hợp lệ để không tạo claim rỗng (claimService cũng kiểm tra lại)
    if (isApprove) {
      const hasAmount = approved_amount !== undefined && approved_amount !== null && String(approved_amount).trim() !== '';
      const amountNum = hasAmount ? Number(approved_amount) : NaN;
      if (!hasAmount || !Number.isFinite(amountNum) || amountNum <= 0) {
        return res.status(400).json({ message: 'Số tiền phê duyệt bồi thường phải lớn hơn 0 VNĐ.' });
      }
    } else if (normalizedAction === 'REJECT') {
      const cleanReason = String(rejection_reason || comment || resolution_note || '').trim();
      if (!cleanReason) {
        return res.status(400).json({ message: 'Bắt buộc nhập lý do chi tiết khi từ chối bồi thường.' });
      }
      const cleanClause = String(contract_clause_ref || '').trim();
      if (!cleanClause) {
        return res.status(400).json({ message: 'Bắt buộc viện dẫn điều khoản hợp đồng áp dụng khi từ chối bồi thường.' });
      }
    }

    const bigIncId = BigInt(numId);
    const existingInc = await prisma.incidents.findUnique({
      where: { id: bigIncId },
      select: { id: true, reported_by: true }
    });
    if (!existingInc) {
      return res.status(404).json({ message: 'Không tìm thấy thông tin sự cố.' });
    }

    const { claimId, created } = await claimService.getOrCreateOpenIncidentClaim(numId, {
      requestedAmount: isApprove ? approved_amount : 0,
      actorId: managerId
    });

    const noteText = String(resolution_note || comment || '').trim();
    let decision;
    try {
      decision = await claimService.decideClaim(
        claimId,
        {
          action: isNeedInfo ? 'NEED_INFO' : normalizedAction,
          approved_amount,
          comment: noteText,
          damage_percentage,
          goods_handling_method,
          contract_clause_ref,
          survey_org_name,
          survey_report_number,
          survey_org_report,
          survey_report_file_url,
          assessment_result: survey_org_report,
          rejection_reason,
          contact_hotline
        },
        managerId
      );
    } catch (decideErr) {
      // Claim vừa tạo chỉ để xét duyệt mà quyết định bị từ chối (VD: vượt hạn mức) → xoá để không sót claim rỗng
      if (created) {
        await prisma.compensation_claims.delete({ where: { id: BigInt(claimId) } }).catch(() => {});
      }
      throw decideErr;
    }

    const { claim, email_result: emailResult, code, suggested_amount: suggestedAmount } = decision;
    const nowDate = new Date();
    const managerBigId = BigInt(Number(managerId || 1));

    // Các trường chỉ có ở sự cố (claimService đã đồng bộ trạng thái, số tiền, điều khoản, % hư hỏng)
    if (!isNeedInfo) {
      await prisma.incidents.update({
        where: { id: bigIncId },
        data: {
          fault: fault || (isApprove ? 'COMPANY' : 'CUSTOMER'),
          resolution_note: String(claim.review_comment || noteText || '').slice(0, 500) || null,
          contact_hotline: claim.contact_hotline || contact_hotline || '1900 1234',
          updated_at: nowDate
        },
        select: { id: true }
      });
    }

    try {
      await prisma.activity_logs.create({
        data: {
          actor_id: managerBigId,
          actor_type: 'MANAGER',
          action: isApprove
            ? 'APPROVE_INCIDENT_COMPENSATION'
            : isNeedInfo
              ? 'REQUEST_MORE_INFO_INCIDENT'
              : 'REJECT_INCIDENT_COMPENSATION',
          target_type: 'INCIDENT',
          target_id: bigIncId,
          changes: {
            claim_id: claimId,
            claim_status: claim.status,
            suggested_amount: suggestedAmount ?? null,
            approved_amount: Number(claim.approved_amount || 0),
            fault: fault || null,
            survey_org_name: claim.survey_org_name || null,
            survey_report_number: claim.survey_report_number || null,
            survey_org_report: claim.survey_org_report || null,
            survey_report_file_url: claim.survey_report_file_url || null,
            email_sent: Boolean(emailResult?.sent),
            customer_email: emailResult?.customer_email || null
          },
          reason: String(claim.review_comment || noteText || rejection_reason || '').slice(0, 255),
          created_time: nowDate
        }
      });
    } catch (logErr) {
      console.warn('activity_logs warning:', logErr.message);
    }

    // claimService đã báo Điều phối viên; báo thêm tài xế đã báo cáo sự cố
    if (existingInc.reported_by) {
      try {
        const driverProfile = await prisma.driver_profiles.findUnique({
          where: { id: BigInt(existingInc.reported_by) },
          select: { user_account_id: true }
        });
        if (driverProfile?.user_account_id) {
          const incidentCode = `INC-${String(numId).padStart(3, '0')}`;
          await prisma.notifications.create({
            data: {
              user_account_id: driverProfile.user_account_id,
              target_type: 'INCIDENT',
              target_id: bigIncId,
              message: isApprove
                ? `[${incidentCode}] Quản lý đã phê duyệt bồi thường cho sự cố bạn báo cáo.`
                : isNeedInfo
                  ? `[${incidentCode}] Quản lý yêu cầu bổ sung hồ sơ/minh chứng cho sự cố bạn báo cáo.`
                  : `[${incidentCode}] Quản lý đã từ chối bồi thường cho sự cố bạn báo cáo.`,
              created_time: nowDate
            }
          });
        }
      } catch (notifyErr) {
        console.warn('notify driver decideIncidentCompensation warning:', notifyErr.message);
      }
    }

    const updatedIncRow = await prisma.incidents.findUnique({
      where: { id: bigIncId },
      select: INCIDENT_SAFE_SELECT
    });

    const msg = isNeedInfo
      ? `Đã chuyển hồ sơ ${claim.claim_code} sang trạng thái Cần bổ sung thông tin.`
      : isApprove
        ? `Đã phê duyệt bồi thường ${Number(claim.approved_amount || 0).toLocaleString('vi-VN')} đ${emailResult?.sent ? ` và gửi email tới ${emailResult.customer_email}` : ''} — Chờ Điều phối viên gọi khách, sau đó ghi nhận chuyển khoản.`
        : `Đã từ chối bồi thường${emailResult?.sent ? ` và gửi email thông báo tới ${emailResult.customer_email}` : ''} — Hồ sơ đã được đóng (kết thúc xử lý).`;

    return res.json({
      message: msg,
      ...(code ? { code } : {}),
      incident: { ...serializePrisma(updatedIncRow), claim_id: claimId },
      claim,
      email_result: emailResult
    });
  } catch (error) {
    console.error('decideIncidentCompensation Error:', error);
    return res
      .status(error.statusCode || 500)
      .json({ message: error.statusCode ? error.message : 'Lỗi khi ra quyết định bồi thường sự cố', error: error.message });
  }
};

/**
 * Manager ghi nhận đã thanh toán bồi thường từ màn "Sự cố lớn" (APPROVED -> PAID, chờ khách xác nhận).
 * Dùng chung claimService.recordManagerPayment với POST /manager/claims/:id/record-payment.
 */
const closeIncidentCase = async (req, res) => {
  try {
    const { id } = req.params;
    const numId = parseIncidentIdParam(id);
    if (!numId) {
      return res.status(400).json({ message: 'Mã sự cố không hợp lệ.' });
    }
    const { payment_proof_url, close_note, payment_date, transaction_code } = req.body || {};
    const managerId = req.user?.id || 1;

    // Tương thích dữ liệu cũ: cho phép ghi mã GD / ngày trong ghi chú ("Mã GD: FT..., ngày 2026-11-27")
    const noteInput = String(close_note || '').trim();
    const txMatch = noteInput.match(/Mã GD:\s*([A-Za-z0-9_-]+)/i);
    const dateMatch = noteInput.match(/ngày\s*(\d{4}-\d{2}-\d{2})/i);

    const claimId = await claimService.getApprovedIncidentClaimId(numId);
    const { claim, email_result: emailResult } = await claimService.recordManagerPayment(
      claimId,
      {
        transaction_code: transaction_code || (txMatch ? txMatch[1] : ''),
        payment_proof_url,
        payment_date: payment_date || (dateMatch ? dateMatch[1] : undefined),
        payment_note: noteInput || undefined
      },
      managerId
    );

    const nowDate = new Date();
    const existingInc = await prisma.incidents.findUnique({
      where: { id: BigInt(numId) },
      select: { resolution_note: true }
    });
    const prevNote = existingInc?.resolution_note ? `${existingInc.resolution_note} | ` : '';
    const paidDate = formatDateOnly(claim.payment_date) || claim.payment_date || '';
    await prisma.incidents.update({
      where: { id: BigInt(numId) },
      data: {
        resolution_note: `${prevNote}[ĐÃ CHI TIỀN - Ngày: ${paidDate} | Mã GD: ${claim.transaction_code}]`.slice(0, 500),
        updated_at: nowDate
      },
      select: { id: true }
    });

    try {
      await prisma.activity_logs.create({
        data: {
          actor_id: BigInt(Number(managerId || 1)),
          actor_type: 'MANAGER',
          action: 'RECORD_INCIDENT_PAYMENT',
          target_type: 'INCIDENT',
          target_id: BigInt(numId),
          changes: {
            claim_id: claimId,
            status: 'PAID',
            transaction_code: claim.transaction_code,
            approved_amount: Number(claim.approved_amount || 0)
          },
          reason: String(noteInput || `Mã GD: ${claim.transaction_code}`).slice(0, 255),
          created_time: nowDate
        }
      });
    } catch (logErr) {
      console.warn('activity_logs warning:', logErr.message);
    }

    const updatedIncRow = await prisma.incidents.findUnique({
      where: { id: BigInt(numId) },
      select: INCIDENT_SAFE_SELECT
    });

    return res.json({
      message: `Đã ghi nhận thanh toán bồi thường ${claim.claim_code} (PAID)${emailResult?.sent ? ` và gửi email tới ${emailResult.customer_email}` : ''}. Đang chờ khách hàng xác nhận nhận tiền (tự đóng sau 7 ngày).`,
      incident: {
        ...serializePrisma(updatedIncRow),
        claim_id: claimId,
        claim_status: claim.status,
        payment_date: claim.payment_date,
        transaction_code: claim.transaction_code,
        payment_proof_url: claim.payment_proof_url,
        payment_note: claim.payment_note,
        approved_compensation_amount: Number(claim.approved_amount || 0)
      },
      claim,
      email_result: emailResult
    });
  } catch (error) {
    console.error('closeIncidentCase Error:', error);
    return res
      .status(error.statusCode || 500)
      .json({ message: error.message || 'Lỗi khi ghi nhận thanh toán bồi thường', error: error.message });
  }
};

module.exports = {
  resolveIncident,
  decideIncidentCompensation,
  closeIncidentCase
};
