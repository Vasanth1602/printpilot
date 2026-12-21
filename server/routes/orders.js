import { Router } from "express";
import { database } from "../database.js";
import { digest, placeOrder, receipt } from "../services/orders.js";

function unavailable(res, error) {
  console.error("Order storage unavailable", error.code || error.name);
  return res.status(503).json({
    error:
      "Order storage is unavailable. Check MongoDB and retry the same order.",
  });
}

function requireToken(req, res, next) {
  res.set("Cache-Control", "no-store");
  const token = req.get("X-Order-Token");
  if (!token || !/^[a-f0-9]{64}$/.test(token)) {
    return res.status(400).json({ error: "A valid order token is required." });
  }
  res.locals.tokenHash = digest(token);
  next();
}

export function orderRoutes(upload, readSubmission) {
  const router = Router();

  router.get("/health/db", async (_req, res) => {
    try {
      const { connection } = await database();
      await connection.db.command({ ping: 1 });
      res.json({ status: "ok", database: "connected" });
    } catch (error) {
      unavailable(res, error);
    }
  });

  router.post("/orders", requireToken, upload, async (req, res) => {
    const submission = await readSubmission(req);
    try {
      const result = await placeOrder({
        ...submission,
        expectedTotal: req.get("X-Quote-Paise"),
        file: req.file,
        tokenHash: res.locals.tokenHash,
      });
      if (result.status === 201)
        void req.app.locals.orderChanged?.({ shop: result.shop });
      res.status(result.status).json(result.body);
    } catch (error) {
      unavailable(res, error);
    }
  });

  // Order numbers are for pickup. The private token is required to read a receipt.
  router.get("/orders/receipt", requireToken, async (_req, res) => {
    try {
      const { Order } = await database();
      const order = await Order.findOne({
        tokenHash: res.locals.tokenHash,
      }).lean();
      if (!order) return res.status(404).json({ error: "Order not found." });
      res.json(receipt(order));
    } catch (error) {
      unavailable(res, error);
    }
  });
  return router;
}
