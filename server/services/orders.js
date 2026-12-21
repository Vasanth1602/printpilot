import { createHash, randomBytes } from "node:crypto";
import { database } from "../database.js";
import { savePdf, removePdf, retentionMs } from "./order-files.js";

export function digest(value) {
  return createHash("sha256").update(value).digest("hex");
}

// Explicitly whitelist fields returned to receipt holders.
export function receipt(order) {
  const { orderNumber, status, createdAt, document, pricing, settings } = order;
  return {
    orderNumber,
    status,
    ...(status === "REJECTED"
      ? { rejectionReason: order.rejectionReason }
      : {}),
    createdAt,
    document: {
      name: document.name,
      expiresAt: document.expiresAt,
      expired:
        !!document.removedAt || Date.now() >= document.expiresAt.getTime(),
    },
    settings,
    pricing,
  };
}

function replay(existing, requestHash) {
  if (existing.requestHash !== requestHash) {
    return {
      status: 409,
      body: { error: "This submission already belongs to a different order." },
    };
  }
  return { status: 200, body: receipt(existing) };
}

export async function placeOrder({
  file,
  settings,
  pricing,
  tokenHash,
  expectedTotal,
}) {
  const { Order } = await database();
  const name =
    file.originalname
      .replace(/[\\/\x00-\x1f]/g, "_")
      .trim()
      .slice(0, 200) || "document.pdf";
  const requestHash = digest(
    JSON.stringify([
      digest(file.buffer),
      name,
      pricing.pages,
      settings.copies,
      settings.mode,
      settings.duplex,
    ]),
  );
  const existing = await Order.findOne({ tokenHash }).lean();
  if (existing) return replay(existing, requestHash);
  if (
    expectedTotal !== undefined &&
    expectedTotal !== String(pricing.totalPaise)
  )
    return {
      status: 409,
      body: {
        error:
          "The shop rate changed. Close this dialog and review the new quote.",
      },
    };

  const storageKey = await savePdf(file.buffer);
  try {
    const order = await Order.create({
      orderNumber: "PP-" + randomBytes(5).toString("hex").toUpperCase(),
      tokenHash,
      requestHash,
      document: {
        name,
        storageKey,
        size: file.size,
        expiresAt: new Date(Date.now() + retentionMs),
      },
      settings,
      pricing,
    });
    return { status: 201, shop: order.shop, body: receipt(order.toObject()) };
  } catch (error) {
    // Another request may have won the unique-index race. Check the committed
    // record before discarding anything if the database reply was interrupted.
    let winner;
    if (error.name !== "ValidationError") {
      winner = await Order.findOne({ tokenHash }).lean();
    }
    if (winner?.document.storageKey !== storageKey) await removePdf(storageKey);
    if (winner) return replay(winner, requestHash);
    throw error;
  }
}
