/**
 * Order Controller Barrel Export
 * Phân chia trách nhiệm các luồng nghiệp vụ Order:
 * - Query: BE/controllers/order/orderQueryController.js
 * - Creation: BE/controllers/order/orderCreationController.js
 * - Document & Pricing: BE/controllers/order/orderDocumentController.js
 * - Workflow (Confirm, Cancel, Close, Assign): BE/controllers/order/orderWorkflowController.js
 * - Helper Service: BE/services/orderHelperService.js
 */

const {
  mapDbStatusToFe,
  generateTrackingToken,
  getOrCreateLocation
} = require('../../services/orderHelperService');

const {
  getAllOrders,
  getOrderByToken,
  publicQuickLookupOrder,
  sendTrackingLinkFromLookup,
  submitGuestClaimByToken,
  confirmGuestClaimPayment,
  supplementGuestClaim,
  getPublicCaptcha
} = require('./orderQueryController');

const {
  createConsultationOrder,
  createDirectOrder
} = require('./orderCreationController');

const {
  updateAgreedPrice,
  customerAgreeOrderPrice,
  customerUploadDocuments,
  rejectOrderDocument,
  approveWebOrderDocuments,
  uploadContractFile,
  customerUploadContractFile,
  uploadOrderDocuments,
  issueInvoiceToAccounting,
  sendContractToCustomer,
  confirmHardcopyContractReceived
} = require('./orderDocumentController');

const {
  confirmOrder,
  assignTrip,
  cancelOrder,
  getCancellationFeeSuggestion,
  closeOrder,
  splitOrder,
  redirectOrderToAlsWarehouse,
  updateVendorOrderStatus,
  handleVendorStatusWebhook,
  recordDispatcherExtraFee
} = require('./orderWorkflowController');

const {
  getWaitingFeeEstimate,
  putOrderOnCustomsHold,
  resumeOrderFromHoldOrWarehouse
} = require('./orderExtraFeeWarehouseController');

module.exports = {
  // Helpers
  mapDbStatusToFe,
  generateTrackingToken,
  getOrCreateLocation,

  // Query
  getAllOrders,
  getOrderByToken,
  publicQuickLookupOrder,
  sendTrackingLinkFromLookup,
  submitGuestClaimByToken,
  confirmGuestClaimPayment,
  supplementGuestClaim,
  getPublicCaptcha,

  // Creation
  createConsultationOrder,
  createDirectOrder,

  // Documents & Pricing
  updateAgreedPrice,
  customerAgreeOrderPrice,
  customerUploadDocuments,
  rejectOrderDocument,
  approveWebOrderDocuments,
  uploadContractFile,
  customerUploadContractFile,
  uploadOrderDocuments,
  issueInvoiceToAccounting,
  sendContractToCustomer,
  confirmHardcopyContractReceived,

  // Workflow
  confirmOrder,
  assignTrip,
  cancelOrder,
  getCancellationFeeSuggestion,
  closeOrder,
  splitOrder,
  redirectOrderToAlsWarehouse,
  updateVendorOrderStatus,
  handleVendorStatusWebhook,
  recordDispatcherExtraFee,
  getWaitingFeeEstimate,
  putOrderOnCustomsHold,
  resumeOrderFromHoldOrWarehouse
};
