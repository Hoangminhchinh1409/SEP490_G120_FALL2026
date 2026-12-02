const {
  sendConsultationReceivedEmail,
  sendOrderPriceConfirmationEmail,
  sendDocumentRejectionEmail,
  sendContractSigningEmail,
  sendPasswordResetEmail,
  sendContractToCustomerEmail,
  sendOrderCancellationEmail,
  sendExtraFeeNotificationEmail
} = require('./email/emailOrderTemplates');

const {
  sendIncidentCompensationApprovalEmail,
  sendIncidentCompensationRejectionEmail,
  sendClaimPaymentRecordedEmail,
  sendIncidentCargoAffectedEmail,
  sendTrackingLinkEmail
} = require('./email/emailClaimTemplates');

module.exports = {
  sendConsultationReceivedEmail,
  sendOrderPriceConfirmationEmail,
  sendDocumentRejectionEmail,
  sendContractSigningEmail,
  sendContractToCustomerEmail,
  sendPasswordResetEmail,
  sendIncidentCompensationApprovalEmail,
  sendIncidentCompensationRejectionEmail,
  sendClaimPaymentRecordedEmail,
  sendIncidentCargoAffectedEmail,
  sendTrackingLinkEmail,
  sendOrderCancellationEmail,
  sendExtraFeeNotificationEmail
};
