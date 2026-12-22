import express from "express";
import { z } from "zod";
import { database } from "../database.js";
import { requireLocalForm } from "../middleware/shopkeeper.js";
import { isPdfAvailable } from "../services/order-files.js";
import { blockedPrintStates, nextPrint } from "../../shared/printing.js";

export const noPendingPrint = {
  "printAttempts.state": { $nin: blockedPrintStates },
};
const reservation = z
  .object({
    id: z.string().uuid(),
    intent: z.enum(["initial", "retry", "reprint"]),
    count: z.number().int().nonnegative(),
    confirmed: z.boolean().default(false),
  })
  .strict();
const outcome = z
  .object({
    state: z.enum([
      "submitted",
      "failed_before_dispatch",
      "uncertain",
      "verified_sent",
      "cleared_for_retry",
    ]),
  })
  .strict();
const conflict = (res) =>
  res.status(409).json({
    error:
      "Print history or order status changed. Review the latest order before continuing.",
  });

function replay(res, history, { id, count, intent }) {
  const previous = history[count];
  if (previous?.id !== id || previous.intent !== intent) return conflict(res);
  return res.json({ id, granted: false, state: previous.state });
}

async function reserve(req, res) {
  const parsed = reservation.safeParse(req.body);
  if (!parsed.success)
    return res.status(422).json({ error: "Invalid print request." });
  const { id, count, intent, confirmed } = parsed.data;
  const { order, owner } = res.locals;
  const history = order.printAttempts ?? [];
  if (history.some((a) => a.id === id))
    return replay(res, history, parsed.data);
  if (
    order.status !== "APPROVED" ||
    count !== history.length ||
    nextPrint(history) !== intent
  )
    return conflict(res);
  if ((!order.printAttempts || intent !== "initial") && !confirmed)
    return res.status(409).json({
      error: "Confirm the previous print history before printing again.",
    });
  const { document } = order;
  if (
    document.removedAt ||
    document.expiresAt <= new Date() ||
    !(await isPdfAvailable(document.storageKey))
  )
    return res
      .status(410)
      .json({ error: "The PDF has expired or is unavailable." });

  const { Order } = await database();
  const scope = { _id: order._id, shop: owner.shop };
  const now = new Date();
  const dispatchBy = new Date(
    Math.min(now.getTime() + 30000, document.expiresAt.getTime()),
  );
  // History is append-only. Compare the observed length in the write itself.
  const result = await Order.updateOne(
    {
      ...scope,
      status: "APPROVED",
      ...noPendingPrint,
      "document.removedAt": null,
      "document.expiresAt": { $gt: now },
      "printAttempts.id": { $ne: id },
      $expr: { $eq: [{ $size: { $ifNull: ["$printAttempts", []] } }, count] },
    },
    {
      $push: {
        printAttempts: {
          id,
          intent,
          state: "reserved",
          reservedAt: now,
          updatedAt: now,
          dispatchBy,
          reservedBy: owner.id,
        },
      },
    },
    { runValidators: true },
  );
  if (!result.modifiedCount) {
    const current = await Order.findOne(scope).select("printAttempts").lean();
    return replay(res, current?.printAttempts ?? [], parsed.data);
  }
  void req.app.locals.orderChanged?.({ shop: owner.shop });
  res.status(201).json({ id, granted: true, dispatchBy });
}

async function report(req, res) {
  const parsed = outcome.safeParse(req.body);
  const { id } = req.params;
  if (!parsed.success || !z.string().uuid().safeParse(id).success)
    return res.status(422).json({ error: "Invalid print result." });
  const { order, owner } = res.locals;
  const { state } = parsed.data;
  const now = new Date();
  const manual = ["verified_sent", "cleared_for_retry"].includes(state);
  const match = { id };
  const fields = {
    "printAttempts.$.state": state,
    "printAttempts.$.updatedAt": now,
  };
  if (manual) {
    match.$or = [
      { state: "uncertain" },
      { state: "reserved", dispatchBy: { $lte: now } },
    ];
    fields["printAttempts.$.resolvedAt"] = now;
    fields["printAttempts.$.resolvedBy"] = owner.id;
  } else {
    match.reservedBy = owner.id;
    match.state =
      state === "submitted" ? { $in: blockedPrintStates } : "reserved";
    if (state === "submitted") fields["printAttempts.$.submittedAt"] = now;
  }
  const { Order } = await database();
  const scope = { _id: order._id, shop: owner.shop };
  const result = await Order.updateOne(
    { ...scope, status: "APPROVED", printAttempts: { $elemMatch: match } },
    { $set: fields },
    { runValidators: true },
  );
  if (!result.modifiedCount) {
    if (
      !(await Order.exists({
        ...scope,
        printAttempts: { $elemMatch: { id, state } },
      }))
    )
      return conflict(res);
  } else void req.app.locals.orderChanged?.({ shop: owner.shop });
  res.json({ id, state });
}

export function installPrintRoutes(router) {
  const path = "/orders/:reference/print-attempts";
  const form = [requireLocalForm, express.json({ limit: "2kb" })];
  router.post(path, ...form, reserve);
  router.patch(path + "/:id", ...form, report);
}
