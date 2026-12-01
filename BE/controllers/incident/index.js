const {
  getAllIncidents,
  createIncident,
  updateIncidentStatus,
  getIncidents,
  getIncidentById
} = require('./incidentQueryController');

const {
  resolveIncident,
  decideIncidentCompensation,
  closeIncidentCase
} = require('./incidentReviewController');

const {
  createDispatcherClaim,
  getClaims,
  getClaimById,
  decideClaim,
  recordDispatcherClaimCall,
  recordManagerClaimPayment,
  sendIncidentDecisionEmail
} = require('./incidentClaimController');

module.exports = {
  getAllIncidents,
  createIncident,
  updateIncidentStatus,
  createDispatcherClaim,
  getIncidents,
  getIncidentById,
  resolveIncident,
  decideIncidentCompensation,
  sendIncidentDecisionEmail,
  closeIncidentCase,
  getClaims,
  getClaimById,
  decideClaim,
  recordDispatcherClaimCall,
  recordManagerClaimPayment,
  getApprovals: getClaims,
  decideApproval: decideClaim
};
