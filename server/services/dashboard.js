import { queues } from "../../shared/order-status.js";
import { receipt } from "./orders.js";

export function ownerDetails(order) {
  const attempts = order.printAttempts ?? [];
  return {
    ...receipt(order),
    legacyApproval: order.status === "APPROVED" && !order.printAttempts,
    attemptCount: attempts.length,
    printAttempts: attempts.map(
      ({
        id,
        intent,
        state,
        reservedAt,
        dispatchBy,
        updatedAt,
        submittedAt,
        resolvedAt,
      }) => ({
        id,
        intent,
        reservedAt,
        dispatchBy,
        updatedAt,
        submittedAt,
        resolvedAt,
        state:
          state === "reserved" && dispatchBy <= new Date()
            ? "uncertain"
            : state,
      }),
    ),
    history: (order.statusHistory || []).map(({ from, to, at }) => ({
      from,
      to,
      at,
    })),
  };
}

function matchOrders(shop, { scope, status, q }) {
  const match = { shop };
  if (status) match.status = status;
  else if (scope !== "all") match.status = { $in: queues[scope] };
  if (q) {
    // Treat filenames and order references as literal substrings.
    const search = new RegExp(RegExp.escape(q), "i");
    match.$or = [{ orderNumber: search }, { "document.name": search }];
  }
  return match;
}

async function shopTotals(Order, shop) {
  const grouped = await Order.aggregate([
    { $match: { shop } },
    {
      $group: {
        _id: "$status",
        count: { $sum: 1 },
        amount: { $sum: "$pricing.totalPaise" },
      },
    },
  ]);
  const totals = {
    total: 0,
    pending: 0,
    active: 0,
    collected: 0,
    collectedPaise: 0,
  };
  for (const group of grouped) {
    totals.total += group.count;
    if (queues.active.includes(group._id)) totals.active += group.count;
    if (group._id === "PENDING") totals.pending = group.count;
    if (group._id === "COLLECTED") {
      totals.collected = group.count;
      totals.collectedPaise = group.amount;
    }
  }
  return totals;
}

export async function listOrders(Order, shop, query) {
  const match = matchOrders(shop, query);
  const { page, limit } = query;
  const [rows, count, summary] = await Promise.all([
    Order.find(match)
      .select(
        "orderNumber status createdAt settings pricing document.name document.expiresAt document.removedAt rejectionReason",
      )
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Order.countDocuments(match),
    shopTotals(Order, shop),
  ]);
  return { items: rows.map(receipt), count, page, limit, summary };
}
