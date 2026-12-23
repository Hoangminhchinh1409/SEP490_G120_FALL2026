/**
 * Order Workflow Controller Barrel Export
 * - Lifecycle (confirm, assign, cancel, close): ./workflow/orderLifecycleController.js
 * - Split Order: ./workflow/orderSplitController.js
 * - Vendor Status & Webhook: ./workflow/orderVendorStatusController.js
 * - Warehouse Redirect & Extra Fees: ./workflow/orderExtraFeeController.js
 */

const {
  buildOrderWhere,
  serializeOrderRow,
  confirmOrder,
  assignTrip,
  cancelOrder,
  getCancellationFeeSuggestion,
  closeOrder,
} = require("./workflow/orderLifecycleController");

const { splitOrder } = require("./workflow/orderSplitController");

const {
  normalizeVendorTargetStatus,
  updateVendorOrderStatus,
  handleVendorStatusWebhook,
} = require("./workflow/orderVendorStatusController");

const {
  normalizeExtraFeeType,
  redirectOrderToAlsWarehouse,
  getExtraFeesForDispatcher,
  reviewExtraFee,
  recordDispatcherExtraFee,
} = require("./workflow/orderExtraFeeController");

module.exports = {
  buildOrderWhere,
  serializeOrderRow,
  confirmOrder,
  assignTrip,
  cancelOrder,
  getCancellationFeeSuggestion,
  closeOrder,
  splitOrder,
  normalizeVendorTargetStatus,
  updateVendorOrderStatus,
  handleVendorStatusWebhook,
  normalizeExtraFeeType,
  redirectOrderToAlsWarehouse,
  getExtraFeesForDispatcher,
  reviewExtraFee,
  recordDispatcherExtraFee,
};
