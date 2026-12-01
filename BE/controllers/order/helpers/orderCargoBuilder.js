const { toDeclaredValueBigInt } = require("./orderLocationHelper");

const buildConsultationCargoRows = (
  orderId,
  normalizedItems,
  { declared_value, declared_value_usd, notes } = {},
) => {
  const rows = [];
  for (let i = 0; i < normalizedItems.length; i += 1) {
    const it = normalizedItems[i];
    const itemDeclaredVnd = it.declared_value ?? (i === 0 ? declared_value : null);
    const itemDeclaredUsd = it.declared_value_usd ?? (i === 0 ? declared_value_usd : null);
    rows.push({
      order_id: orderId,
      cargo_type: it.cargo_type,
      cargo_name: it.cargo_name,
      quantity: it.package_count,
      unit: it.package_unit,
      actual_weight_kg: it.actual_weight_kg,
      length_cm: it.length_cm,
      width_cm: it.width_cm,
      height_cm: it.height_cm,
      stackable: it.stackable,
      chargeable_weight_kg: it.chargeable_weight_kg,
      declared_value: toDeclaredValueBigInt(itemDeclaredVnd, itemDeclaredUsd),
      special_request_note: it.note || (notes ? String(notes).trim() : null),
    });
  }
  return rows;
};

const calculateConsultationCargoMetrics = ({
  weight,
  cargo_name,
  cargo_type,
  package_count,
  length_cm,
  width_cm,
  height_cm,
  items,
}) => {
  let actualWeight = parseFloat(weight) || 0;
  let chargeableWeight = 0;
  let finalCargoDesc = cargo_name || "Hàng bách hóa / Linh kiện";
  let totalPackages = parseInt(package_count, 10) || 1;
  let l = parseFloat(length_cm) || null;
  let w = parseFloat(width_cm) || null;
  let h = parseFloat(height_cm) || null;

  if (items && Array.isArray(items) && items.length > 0) {
    totalPackages = items.reduce(
      (sum, it) => sum + (parseInt(it.package_count, 10) || 1),
      0,
    );
    actualWeight = items.reduce((sum, it) => {
      const unitW = parseFloat(it.weight) || 0;
      const cnt = parseInt(it.package_count, 10) || 1;
      return sum + unitW * cnt;
    }, 0);
    chargeableWeight = items.reduce((sum, it) => {
      const unitW = parseFloat(it.weight) || 0;
      const cnt = parseInt(it.package_count, 10) || 1;
      const totalItemW = unitW * cnt;
      if (it.cargo_type === "BULK") return sum + totalItemW;
      const il = parseFloat(it.length_cm) || 0;
      const iw = parseFloat(it.width_cm) || 0;
      const ih = parseFloat(it.height_cm) || 0;
      const unitVol = il > 0 && iw > 0 && ih > 0 ? (il * iw * ih) / 5000 : 0;
      const totalItemVol = unitVol * cnt;
      return sum + Math.max(totalItemW, totalItemVol);
    }, 0);
    finalCargoDesc = items
      .map(
        (it) =>
          `${it.cargo_name || "Hàng"} (${it.package_count || 1} ${it.package_unit || "kiện"})`,
      )
      .join(", ");
    l = parseFloat(items[0]?.length_cm) > 0 ? parseFloat(items[0].length_cm) : null;
    w = parseFloat(items[0]?.width_cm) > 0 ? parseFloat(items[0].width_cm) : null;
    h = parseFloat(items[0]?.height_cm) > 0 ? parseFloat(items[0].height_cm) : null;
  } else {
    const isBulk = cargo_type === "BULK";
    l = !isBulk && parseFloat(length_cm) > 0 ? parseFloat(length_cm) : null;
    w = !isBulk && parseFloat(width_cm) > 0 ? parseFloat(width_cm) : null;
    h = !isBulk && parseFloat(height_cm) > 0 ? parseFloat(height_cm) : null;
    actualWeight = actualWeight || 0;
    const volWeight = !isBulk && l && w && h ? (l * w * h) / 5000 : 0;
    chargeableWeight = isBulk
      ? actualWeight
      : Math.max(actualWeight, volWeight);
  }

  return {
    actualWeight,
    chargeableWeight,
    finalCargoDesc,
    totalPackages,
    l,
    w,
    h,
  };
};

const buildDirectOrderCargoRows = (orderId, body, parsedWeight) => {
  const {
    items,
    cargo_type,
    cargo_name,
    package_count,
    package_unit,
    length_cm,
    width_cm,
    height_cm,
    declared_value_usd,
    order_notes,
  } = body;

  const cargoRows = [];
  if (Array.isArray(items) && items.length > 0) {
    for (const it of items) {
      const itBulk = it.cargo_type === "BULK" || it.cargo_type === "Bulk";
      const itActualWeight =
        parseFloat(it.weight_kg || it.actual_weight || it.weight) || 0;
      let itLength = null;
      let itWidth = null;
      let itHeight = null;
      let itStackable = true;
      let itChargeable = itActualWeight;

      if (itBulk) {
        itStackable = false;
      } else {
        const hasDimensions =
          (it.length_cm && parseFloat(it.length_cm) > 0) ||
          (it.width_cm && parseFloat(it.width_cm) > 0) ||
          (it.height_cm && parseFloat(it.height_cm) > 0);
        if (hasDimensions) {
          itLength = parseFloat(it.length_cm) || 0;
          itWidth = parseFloat(it.width_cm) || 0;
          itHeight = parseFloat(it.height_cm) || 0;
          const itQty = parseInt(it.package_count || it.quantity, 10) || 1;
          const volWeight = ((itLength * itWidth * itHeight) / 5000) * itQty;
          itChargeable = Math.max(itActualWeight, volWeight);
          itStackable = it.stackable !== false;
        } else {
          itStackable = it.stackable !== false;
        }
      }

      cargoRows.push({
        order_id: orderId,
        cargo_type: itBulk
          ? "Bulk"
          : it.cargo_type === "PALLET" || it.cargo_type === "Pallet"
            ? "Pallet"
            : "General",
        cargo_name: it.cargo_name || "Hàng hóa",
        quantity: parseInt(it.package_count || it.quantity, 10) || 1,
        unit: it.package_unit || (itBulk ? "Chuyến" : "Kiện"),
        actual_weight_kg: itActualWeight,
        length_cm: itLength,
        width_cm: itWidth,
        height_cm: itHeight,
        stackable: itStackable,
        chargeable_weight_kg: parseFloat(itChargeable.toFixed(2)),
        declared_value: toDeclaredValueBigInt(
          it.declared_value ?? body.declared_value,
          it.declared_value_usd ?? declared_value_usd,
        ),
        special_request_note: it.note || order_notes || null,
      });
    }
  } else {
    const isBulk = cargo_type === "BULK" || cargo_type === "Bulk";
    let l = null;
    let w = null;
    let h = null;
    let stackable = true;
    let chargeable = parsedWeight;

    if (isBulk) {
      stackable = false;
    } else {
      const hasDims =
        (length_cm && parseFloat(length_cm) > 0) ||
        (width_cm && parseFloat(width_cm) > 0) ||
        (height_cm && parseFloat(height_cm) > 0);
      if (hasDims) {
        l = parseFloat(length_cm) || 0;
        w = parseFloat(width_cm) || 0;
        h = parseFloat(height_cm) || 0;
        const singleQty = parseInt(package_count, 10) || 1;
        const volWeight = ((l * w * h) / 5000) * singleQty;
        chargeable = Math.max(parsedWeight, volWeight);
      }
    }

    cargoRows.push({
      order_id: orderId,
      cargo_type: isBulk
        ? "Bulk"
        : cargo_type === "PALLET" || cargo_type === "Pallet"
          ? "Pallet"
          : "General",
      cargo_name:
        cargo_name ||
        (isBulk ? "Hàng rời tính theo trọng tải" : "Hàng bách hóa / Linh kiện"),
      quantity: parseInt(package_count, 10) || 1,
      unit: package_unit || (isBulk ? "Chuyến" : "Kiện"),
      actual_weight_kg: parsedWeight,
      length_cm: l,
      width_cm: w,
      height_cm: h,
      stackable,
      chargeable_weight_kg: parseFloat(chargeable.toFixed(2)),
      declared_value: toDeclaredValueBigInt(body.declared_value, declared_value_usd),
      special_request_note: order_notes || null,
    });
  }

  return cargoRows;
};

module.exports = {
  buildConsultationCargoRows,
  calculateConsultationCargoMetrics,
  buildDirectOrderCargoRows,
};
