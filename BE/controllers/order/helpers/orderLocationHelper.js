const {
  resolveAlsLocationIdIfValid,
  getOrCreateLocation,
  getNextDispatcherForWebOrder,
} = require("../../../services/orderHelperService");

const toDateObj = (val) => {
  if (!val) return null;
  if (val instanceof Date) return val;
  const s = String(val).split("T")[0].trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  return new Date(`${s}T00:00:00.000Z`);
};

// Bảng thông số tải trọng xe chuẩn ALS
const VEHICLE_MAX_PAYLOAD = {
  "TRUCK_1.25T": 1250,
  "TRUCK_2.5T": 2500,
  "TRUCK_3.5T": 3500,
  TRUCK_5T: 5000,
  CONTAINER_20: 12000,
  CONTAINER_40: 25000,
};

const getVehicleMaxPayload = (vKey) => {
  if (!vKey) return 2500;
  const normalized = String(vKey).toUpperCase().trim();
  if (VEHICLE_MAX_PAYLOAD[normalized]) return VEHICLE_MAX_PAYLOAD[normalized];
  if (VEHICLE_MAX_PAYLOAD[`TRUCK_${normalized}`])
    return VEHICLE_MAX_PAYLOAD[`TRUCK_${normalized}`];
  if (normalized.includes("1.25")) return 1250;
  if (normalized.includes("2.5")) return 2500;
  if (normalized.includes("3.5")) return 3500;
  if (normalized.includes("5")) return 5000;
  if (normalized.includes("20")) return 12000;
  if (normalized.includes("40")) return 25000;
  return 2500;
};

const resolveOrderPickupAndDeliveryLocations = async ({
  pickupLocationIdInput,
  deliveryLocationIdInput,
  finalPickupAddress,
  finalDeliveryAddress,
  pickupCustomerId = null,
  deliveryCustomerId = null,
  pickupCoords,
  deliveryCoords,
  contactName,
  contactPhone,
  isNewCustomer,
  db,
  throwOnError = false,
}) => {
  const validatedPickupAlsId = await resolveAlsLocationIdIfValid(
    pickupLocationIdInput,
    db,
  );
  const pickupLocationId =
    validatedPickupAlsId ||
    (await getOrCreateLocation({
      name: finalPickupAddress,
      address: finalPickupAddress,
      customerId: pickupCustomerId,
      type: "CUSTOMER_SITE",
      lat: pickupCoords?.lat,
      lng: pickupCoords?.lng,
      contactName,
      contactPhone,
      isNewCustomer,
      db,
      throwOnError,
    }));

  const validatedDeliveryAlsId = await resolveAlsLocationIdIfValid(
    deliveryLocationIdInput,
    db,
  );
  const deliveryLocationId =
    validatedDeliveryAlsId ||
    (await getOrCreateLocation({
      name: finalDeliveryAddress,
      address: finalDeliveryAddress,
      customerId: deliveryCustomerId,
      type: "CUSTOMER_SITE",
      lat: deliveryCoords?.lat,
      lng: deliveryCoords?.lng,
      contactName,
      contactPhone,
      isNewCustomer,
      db,
      throwOnError,
    }));

  return { pickupLocationId, deliveryLocationId };
};

const toDeclaredValueBigInt = (vndInput, usdInput) => {
  if (vndInput !== undefined && vndInput !== null && String(vndInput).trim() !== "") {
    const vnd = Number(String(vndInput).replace(/,/g, ""));
    if (Number.isFinite(vnd) && vnd > 0) return BigInt(Math.round(vnd));
  }
  if (usdInput !== undefined && usdInput !== null && String(usdInput).trim() !== "") {
    const usd = Number(usdInput);
    if (Number.isFinite(usd) && usd > 0) return BigInt(Math.round(usd * 25000));
  }
  return 0n;
};

module.exports = {
  toDateObj,
  VEHICLE_MAX_PAYLOAD,
  getVehicleMaxPayload,
  resolveAlsLocationIdIfValid,
  getOrCreateLocation,
  getNextDispatcherForWebOrder,
  resolveOrderPickupAndDeliveryLocations,
  toDeclaredValueBigInt,
};
