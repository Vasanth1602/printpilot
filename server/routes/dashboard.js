import express from "express";
import cookieParser from "cookie-parser";
import { z } from "zod";
import { database } from "../database.js";
import { installPrintRoutes, noPendingPrint } from "./printing.js";
import { shopSchema } from "../../shared/shop.js";
import {
  requireLocalForm,
  requireShopkeeper,
  requireSigningKey,
} from "../middleware/shopkeeper.js";
import { isPdfAvailable, readPdfFile } from "../services/order-files.js";
import { listOrders, ownerDetails } from "../services/dashboard.js";
import {
  orderStatuses,
  queues,
  transitions,
} from "../../shared/order-status.js";

const router = express.Router();
router.use(requireSigningKey, cookieParser(), requireShopkeeper);

router.get("/customer-link", (req, res) => {
  res.json({ url: req.app.locals.customerUrl || null });
});

router.put(
  "/settings",
  requireLocalForm,
  express.json({ limit: "4kb" }),
  async (req, res) => {
    const parsed = shopSchema.safeParse(req.body);
    if (!parsed.success)
      return res.status(422).json({
        error: "Enter a shop name and rates between ₹0.01 and ₹1,000.",
      });
    const { Shopkeeper } = await database();
    const result = await Shopkeeper.updateOne(
      {
        _id: res.locals.owner.id,
        shop: res.locals.owner.shop,
        sessionId: res.locals.sessionId,
      },
      { $set: { profile: parsed.data } },
    );
    if (!result.matchedCount)
      return res.status(401).json({ error: "Please sign in again." });
    res.json(parsed.data);
  },
);

const listQuery = z
  .object({
    scope: z.enum(["all", "active", "history"]).default("all"),
    status: z.enum(orderStatuses).optional(),
    q: z.string().trim().max(100).default(""),
    page: z.coerce.number().int().min(1).max(100000).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(10),
  })
  .strict()
  .refine(
    (input) => !input.status || queues[input.scope].includes(input.status),
  );

const change = z
  .object({
    from: z.enum(orderStatuses),
    status: z.enum(orderStatuses),
    reason: z.string().trim().max(240).optional(),
  })
  .strict();

router.get("/orders", async (req, res) => {
  const parsed = listQuery.safeParse(req.query);
  if (!parsed.success)
    return res.status(400).json({ error: "Check your search and filters." });
  const { Order } = await database();
  res.json(await listOrders(Order, res.locals.owner.shop, parsed.data));
});

// Never accept a shop ID or a filesystem path from the browser.
router.param("reference", async (_req, res, next, reference) => {
  if (!/^PP-[A-F0-9]{10}$/.test(reference)) {
    return res.status(404).json({ error: "Order not found." });
  }
  const { Order } = await database();
  const filter = { orderNumber: reference, shop: res.locals.owner.shop };
  const order = await Order.findOne(filter).lean();
  if (!order) return res.status(404).json({ error: "Order not found." });
  res.locals.order = order;
  next();
});

router.get("/orders/:reference", (_req, res) => {
  res.json(ownerDetails(res.locals.order));
});

installPrintRoutes(router);

const missingDocument = "The PDF has expired or is no longer available.";

function expired(document) {
  return document.removedAt || document.expiresAt.getTime() <= Date.now();
}

router.get("/orders/:reference/document", async (_req, res) => {
  const { document, orderNumber } = res.locals.order;
  if (expired(document))
    return res.status(410).json({ error: missingDocument });
  try {
    const pdf = await readPdfFile(document.storageKey);
    res
      .set({
        "Content-Type": "application/pdf",
        "Content-Disposition": 'inline; filename="' + orderNumber + '.pdf"',
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
        "Content-Security-Policy": "sandbox",
      })
      .send(pdf);
  } catch (error) {
    if (error.code === "ENOENT")
      return res.status(410).json({ error: missingDocument });
    throw error;
  }
});

router.patch(
  "/orders/:reference/status",
  requireLocalForm,
  express.json({ limit: "4kb" }),
  async (req, res) => {
    const parsed = change.safeParse(req.body);
    if (!parsed.success)
      return res.status(422).json({ error: "Invalid order update." });
    const { from, status, reason } = parsed.data;
    if (!transitions[from].includes(status)) {
      return res.status(422).json({ error: "This change is not allowed." });
    }
    if (status === "REJECTED" && !reason) {
      return res.status(422).json({
        error: "Give the customer a reason for rejecting this order.",
      });
    }
    if (status !== "REJECTED" && reason !== undefined) {
      return res
        .status(422)
        .json({ error: "A reason is only used for rejections." });
    }

    const { order, owner } = res.locals;
    const conflict = () =>
      res.status(409).json({
        error:
          "The order changed in another window. Reopen it to review its latest status.",
      });
    if (order.status !== from) return conflict();

    // Compare the prior state in the write itself. Two tabs cannot both
    // approve the same order or silently overwrite a rejection.
    const filter = { _id: order._id, shop: owner.shop, status: from };
    if (from === "APPROVED") Object.assign(filter, noPendingPrint);
    if (status === "APPROVED") {
      if (
        expired(order.document) ||
        !(await isPdfAvailable(order.document.storageKey))
      ) {
        return res.status(410).json({ error: missingDocument });
      }
      filter["document.removedAt"] = null;
      filter["document.expiresAt"] = { $gt: new Date() };
    }
    const { Order } = await database();
    const update =
      status === "REJECTED" ? { status, rejectionReason: reason } : { status };
    if (status === "APPROVED") update.printAttempts = [];
    const updated = await Order.findOneAndUpdate(
      filter,
      {
        $set: update,
        $push: {
          statusHistory: { from, to: status, at: new Date(), owner: owner.id },
        },
      },
      { returnDocument: "after", runValidators: true },
    ).lean();
    if (!updated) return conflict();
    void req.app.locals.orderChanged?.(updated);
    res.json(ownerDetails(updated));
  },
);

router.use((error, _req, res, _next) => {
  if (error.status >= 400 && error.status < 500) {
    return res
      .status(error.status)
      .json({ error: "Check the request format." });
  }
  console.error("Dashboard request failed", error.name);
  res
    .status(503)
    .json({ error: "Could not access the order. Check the server and retry." });
});

export default router;
