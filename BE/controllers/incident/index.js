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
  recordDispatcherClaimCall,
  supplementDispatcherClaim,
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
  recordDispatcherClaimCall,
  supplementDispatcherClaim,
  getApprovals: getClaims
};
