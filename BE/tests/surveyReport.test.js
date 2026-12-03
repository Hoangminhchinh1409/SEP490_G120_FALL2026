const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const prisma = require('../config/prisma');
const {
  parseSurveyReportField,
  serializeSurveyReportField,
  validateSurveyReportForApproval
} = require('../utils/surveyReportHelper');
const claimWorkflowService = require('../services/claim/claimWorkflowService');
const incidentQueryController = require('../controllers/incident/incidentQueryController');

const restorers = [];
const stub = (obj, prop, replacement) => {
  const original = obj[prop];
  obj[prop] = replacement;
  restorers.push(() => {
    obj[prop] = original;
  });
};

afterEach(() => {
  while (restorers.length > 0) restorers.pop()();
});

describe('Survey report helper & Option B mandatory validation', () => {
  it('parses and serializes org name, report number, and attached file URL cleanly', () => {
    const serialized = serializeSurveyReportField({
      displayText: 'Vinacontrol - BB-2026-118',
      fileUrl: 'https://res.cloudinary.com/demo/raw/upload/bb-118.pdf'
    });
    assert.equal(serialized, 'Vinacontrol - BB-2026-118 [FILE:https://res.cloudinary.com/demo/raw/upload/bb-118.pdf]');

    const parsed = parseSurveyReportField(serialized);
    assert.equal(parsed.survey_org_name, 'Vinacontrol');
    assert.equal(parsed.survey_report_number, 'BB-2026-118');
    assert.equal(parsed.survey_org_report, 'Vinacontrol - BB-2026-118');
    assert.equal(parsed.survey_report_file_url, 'https://res.cloudinary.com/demo/raw/upload/bb-118.pdf');
  });

  it('requires only a valid survey report file URL for APPROVE (org name and report number optional)', () => {
    const missingFile = validateSurveyReportForApproval({
      survey_org_name: '',
      survey_report_number: '',
      survey_report_file_url: ''
    });
    assert.equal(missingFile.valid, false);
    assert.match(missingFile.message, /tệp hoặc ảnh Biên bản giám định/i);

    const invalidFile = validateSurveyReportForApproval({
      survey_report_file_url: 'not-a-url'
    });
    assert.equal(invalidFile.valid, false);
    assert.match(invalidFile.message, /không hợp lệ/i);

    const fileOnlyValid = validateSurveyReportForApproval({
      survey_report_file_url: 'https://res.cloudinary.com/demo/raw/upload/bb-file-only.pdf'
    });
    assert.equal(fileOnlyValid.valid, true);
    assert.equal(fileOnlyValid.fileUrl, 'https://res.cloudinary.com/demo/raw/upload/bb-file-only.pdf');
    assert.equal(fileOnlyValid.displayText, null);

    const withOptionalMeta = validateSurveyReportForApproval({
      survey_org_name: 'SGS Việt Nam',
      survey_report_number: 'BB-2026-201',
      survey_report_file_url: 'https://res.cloudinary.com/demo/raw/upload/bb-201.pdf'
    });
    assert.equal(withOptionalMeta.valid, true);
    assert.equal(withOptionalMeta.displayText, 'SGS Việt Nam - BB-2026-201');
  });

  it('claimWorkflowService.decideClaim blocks APPROVE without survey report and preserves existing survey on REJECT', async () => {
    const baseClaim = {
      id: 901n,
      order_id: 501n,
      incident_id: 701n,
      status: 'PENDING',
      amount: 3000000n,
      approved_amount: 0n,
      source: 'INCIDENT',
      claim_type: 'Damage',
      reason: 'Hư hỏng hàng',
      evidence_photos: [],
      assessment_result: 'Vinacontrol - BB-OLD-01 [FILE:https://res.cloudinary.com/demo/raw/upload/old.pdf]',
      orders: {
        id: 501n,
        order_code: 'NEX-501',
        customer_id: 10n,
        customers: { id: 10n, company_name: 'Công ty Test', email: null, phone: '0900000000' },
        order_cargos: [{ declared_value: 10000000n, cargo_name: 'Linh kiện' }],
        order_notes: []
      },
      incidents: { id: 701n, trip_id: 801n, type: 'CARGO_DAMAGED', photos: [], trips: { id: 801n, trip_code: 'TRIP-801' } }
    };

    const claimWithoutSurvey = { ...baseClaim, assessment_result: null };

    stub(prisma.compensation_claims, 'findUnique', async () => claimWithoutSurvey);
    stub(prisma.transport_contracts, 'findMany', async () => []);

    await assert.rejects(
      () => claimWorkflowService.decideClaim(901, {
        action: 'APPROVE',
        approved_amount: 2000000,
        survey_org_name: 'Vinacontrol',
        survey_report_number: 'BB-2026-300'
      }, 2),
      (err) => err.statusCode === 400 && /tệp hoặc ảnh Biên bản giám định/i.test(err.message)
    );

    let capturedUpdateData = null;
    stub(prisma.compensation_claims, 'findUnique', async () => baseClaim);
    stub(prisma.compensation_claims, 'update', async ({ data }) => {
      capturedUpdateData = data;
      return { ...baseClaim, ...data };
    });
    stub(prisma.incidents, 'update', async () => ({ id: 701n }));
    stub(prisma.activity_logs, 'create', async () => ({ id: 1n }));
    stub(prisma.users, 'findMany', async () => []);

    const rejected = await claimWorkflowService.decideClaim(901, {
      action: 'REJECT',
      rejection_reason: 'Đóng gói không đúng quy cách',
      contract_clause_ref: 'Điều 4.2'
    }, 2);

    assert.equal(capturedUpdateData.assessment_result, baseClaim.assessment_result);
    assert.equal(rejected.claim.survey_org_name, 'Vinacontrol');
    assert.equal(rejected.claim.survey_report_number, 'BB-OLD-01');
    assert.equal(rejected.claim.survey_org_report, 'Vinacontrol - BB-OLD-01');
    assert.equal(rejected.claim.survey_report_file_url, 'https://res.cloudinary.com/demo/raw/upload/old.pdf');
  });

  it('incidentQueryController.getIncidentById strips raw [FILE:...] marker and returns structured survey fields', async () => {
    stub(prisma.incidents, 'findUnique', async () => ({
      id: 702n,
      trip_id: 802n,
      trip_stop_id: null,
      type: 'CARGO_DAMAGED',
      description: 'Hư hỏng thùng hàng',
      photos: [],
      fault: 'COMPANY',
      status: 'APPROVED',
      reported_by: null,
      reported_time: new Date('2026-12-01T10:00:00Z'),
      escalated_by: null,
      escalated_time: null,
      escalation_reason: null,
      cargo_affected: true,
      resolution_note: 'Đã duyệt',
      resolved_by: 2n,
      resolved_time: new Date('2026-12-01T11:00:00Z'),
      created_at: new Date('2026-12-01T10:00:00Z'),
      updated_at: new Date('2026-12-01T11:00:00Z'),
      damage_percentage: 20,
      goods_handling_method: 'CUSTOMER_RETAIN',
      contract_clause_ref: 'Điều 8.2',
      proposed_compensation_amount: 0n,
      approved_compensation_amount: 2000000n,
      rejection_reason: null,
      contact_hotline: '1900 1234',
      payment_proof_url: null,
      incident_lat: null,
      incident_lng: null,
      is_on_route: true,
      route_deviation_km: null,
      closed_by: null,
      closed_at: null,
      trip_stops: null,
      trips: { id: 802n, trip_code: 'TRIP-802', status: 'Completed', trip_trucks: [], trip_drivers: [], trip_stops: [] },
      driver_profiles: null,
      compensation_claims: [
        {
          id: 902n,
          order_id: 502n,
          status: 'APPROVED',
          amount: 2000000n,
          approved_amount: 2000000n,
          source: 'INCIDENT',
          assessment_result: 'SGS Việt Nam - BB-902 [FILE:https://res.cloudinary.com/demo/raw/upload/bb-902.pdf]',
          review_comment: 'Đã duyệt',
          damage_percentage: 20,
          outcome: 'CUSTOMER_RETAIN',
          contract_clause_ref: 'Điều 8.2',
          contact_hotline: '1900 1234',
          evidence_photos: []
        }
      ]
    }));
    stub(prisma.orders, 'findUnique', async () => null);
    stub(prisma.delivery_evidences, 'findMany', async () => []);
    stub(prisma.trip_events, 'findMany', async () => []);
    stub(prisma.activity_logs, 'findMany', async () => []);

    const res = {
      statusCode: 200,
      body: null,
      status(code) { this.statusCode = code; return this; },
      json(data) { this.body = data; return this; }
    };

    await incidentQueryController.getIncidentById({ params: { id: '702' } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.incident.survey_org_name, 'SGS Việt Nam');
    assert.equal(res.body.incident.survey_report_number, 'BB-902');
    assert.equal(res.body.incident.survey_org_report, 'SGS Việt Nam - BB-902');
    assert.equal(res.body.incident.survey_report_file_url, 'https://res.cloudinary.com/demo/raw/upload/bb-902.pdf');
  });
});
