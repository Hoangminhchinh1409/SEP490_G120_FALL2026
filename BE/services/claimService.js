const {
  formatPublicClaim,
  formatDetailedClaim,
  getClaimWindowDays
} = require('./claim/claimHelper');

const {
  createDispatcherClaim,
  getOrderClaimsForTracking,
  createGuestClaimByToken,
  supplementGuestClaimByToken,
  supplementDispatcherClaim,
  getAllClaimsForPortal,
  getClaimById
} = require('./claim/claimQueryService');

const {
  decideClaim,
  recordDispatcherCall,
  recordManagerPayment,
  confirmCustomerMoneyReceived,
  autoCloseOverduePaidClaims,
  getProtectedClaimOrderAndTripIds
} = require('./claim/claimWorkflowService');

const {
  resolveIncidentOrderId,
  getOrCreateOpenIncidentClaim,
  getApprovedIncidentClaimId
} = require('./claim/claimIncidentLinkService');

module.exports = {
  resolveIncidentOrderId,
  getOrCreateOpenIncidentClaim,
  getApprovedIncidentClaimId,
  createDispatcherClaim,
  getOrderClaimsForTracking,
  createGuestClaimByToken,
  supplementGuestClaimByToken,
  supplementDispatcherClaim,
  getAllClaimsForPortal,
  getClaimById,
  decideClaim,
  recordDispatcherCall,
  recordManagerPayment,
  confirmCustomerMoneyReceived,
  autoCloseOverduePaidClaims,
  getProtectedClaimOrderAndTripIds,
  formatPublicClaim,
  formatDetailedClaim,
  getClaimWindowDays
};
