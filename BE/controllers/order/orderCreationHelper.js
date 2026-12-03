/**
 * Order Creation Helper Barrel Export
 * - Location & Vehicle Payload Helpers: ./helpers/orderLocationHelper.js
 * - Input Validation Helpers: ./helpers/orderValidationHelper.js
 * - Cargo Row & Metric Builders: ./helpers/orderCargoBuilder.js
 */

const {
  toDateObj,
  VEHICLE_MAX_PAYLOAD,
  getVehicleMaxPayload,
  resolveAlsLocationIdIfValid,
  getOrCreateLocation,
  getNextDispatcherForWebOrder,
  resolveOrderPickupAndDeliveryLocations,
  toDeclaredValueBigInt,
} = require("./helpers/orderLocationHelper");

const {
  normalizeCargoType,
  parseStrictDimension,
  parseStrictPackageCount,
  isValidCalendarDateYmd,
  parseFlightDatetime,
  DANGEROUS_CARGO_REGEX,
  containsDangerousCargo,
  validateConsultationOrderInput,
  CONSULTATION_CUSTOMS_FEE_VND,
  estimateRoadRoute,
  validateDirectOrderInput,
} = require("./helpers/orderValidationHelper");

const {
  buildConsultationCargoRows,
  calculateConsultationCargoMetrics,
  buildDirectOrderCargoRows,
} = require("./helpers/orderCargoBuilder");

module.exports = {
  toDateObj,
  VEHICLE_MAX_PAYLOAD,
  getVehicleMaxPayload,
  resolveAlsLocationIdIfValid,
  getOrCreateLocation,
  getNextDispatcherForWebOrder,
  resolveOrderPickupAndDeliveryLocations,
  toDeclaredValueBigInt,
  normalizeCargoType,
  parseStrictDimension,
  parseStrictPackageCount,
  isValidCalendarDateYmd,
  parseFlightDatetime,
  DANGEROUS_CARGO_REGEX,
  containsDangerousCargo,
  validateConsultationOrderInput,
  CONSULTATION_CUSTOMS_FEE_VND,
  estimateRoadRoute,
  buildConsultationCargoRows,
  calculateConsultationCargoMetrics,
  validateDirectOrderInput,
  buildDirectOrderCargoRows,
};
