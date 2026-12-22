import { randomUUID, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import cookieParser from "cookie-parser";
import express from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { database } from "../database.js";
import { DEMO_SHOP } from "../models/order.js";
import {
  clearSessionCookie,
  publicOwner,
  requireLocalForm,
  requireShopkeeper,
  requireSigningKey,
  setSessionCookie,
} from "../middleware/shopkeeper.js";

const email = z.string().trim().toLowerCase().email().max(254);
const password = z
  .string()
  .min(12)
  .max(72)
  .refine(
    (value) => Buffer.byteLength(value, "utf8") <= 72,
    "Use at most 72 bytes.",
  );
const registration = z
  .object({
    name: z.string().trim().min(1).max(80),
    email,
    password,
    setupCode: z.string().trim().min(1).max(256),
  })
  .strict();
const login = z
  .object({
    email,
    password: z
      .string()
      .min(1)
      .max(72)
      .refine((value) => Buffer.byteLength(value, "utf8") <= 72),
  })
  .strict();

const limitAttempts = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many attempts. Please try again in 15 minutes." },
});

const authRoutes = express.Router();
authRoutes.use("/auth", requireSigningKey, cookieParser());
const form = [requireLocalForm, express.json({ limit: "8kb" })];

authRoutes.post("/auth/register", limitAttempts, ...form, async (req, res) => {
  const parsed = registration.safeParse(req.body);
  if (!parsed.success) {
    return res.status(422).json({
      error:
        "Enter your name, email, setup code and a password of at least 12 characters (up to 72 bytes).",
    });
  }
  const { name, email, password, setupCode } = parsed.data;
  const configured = process.env.SHOP_SETUP_CODE;
  if (!configured || configured.trim().length < 12) {
    return res
      .status(503)
      .json({ error: "Shop registration is disabled. Check the local setup." });
  }
  const actual = Buffer.from(setupCode);
  const expected = Buffer.from(configured);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return res.status(403).json({ error: "The shop setup code is incorrect." });
  }

  const { Shopkeeper } = await database();
  const sessionId = randomUUID();
  try {
    const owner = await Shopkeeper.create({
      name,
      email,
      shop: DEMO_SHOP,
      sessionId,
      passwordHash: await bcrypt.hash(password, 12),
    });
    setSessionCookie(res, owner, sessionId);
    return res.status(201).json({ user: publicOwner(owner) });
  } catch (error) {
    if (error.code !== 11000) throw error;
    return res
      .status(409)
      .json({ error: "This shop already has an owner. Sign in instead." });
  }
});

let dummyHash;
authRoutes.post("/auth/login", limitAttempts, ...form, async (req, res) => {
  const parsed = login.safeParse(req.body);
  if (!parsed.success) {
    return res.status(422).json({ error: "Enter a valid email and password." });
  }
  const { Shopkeeper } = await database();
  const owner = await Shopkeeper.findOne({ email: parsed.data.email }).select(
    "+passwordHash",
  );
  // Keep the expensive password comparison even for an unknown account.
  if (!owner) dummyHash ??= bcrypt.hash(randomUUID(), 12);
  const valid = await bcrypt.compare(
    parsed.data.password,
    owner?.passwordHash ?? (await dummyHash),
  );
  if (!owner || !valid) {
    return res.status(401).json({ error: "Incorrect email or password." });
  }
  const sessionId = randomUUID();
  // Capture exactly the session replaced by this login, even during concurrent logins.
  const previous = await Shopkeeper.findOneAndUpdate(
    { _id: owner._id },
    { $set: { sessionId } },
    { returnDocument: "before" },
  ).select("+sessionId");
  if (!previous)
    return res.status(401).json({ error: "Please sign in again." });
  req.app.locals.disconnectSession?.(previous.sessionId);
  setSessionCookie(res, owner, sessionId);
  res.json({ user: publicOwner(owner) });
});

authRoutes.get("/auth/me", requireShopkeeper, (_req, res) => {
  res.json({ user: res.locals.owner });
});

authRoutes.post(
  "/auth/logout",
  ...form,
  requireShopkeeper,
  async (req, res) => {
    const { Shopkeeper } = await database();
    await Shopkeeper.updateOne(
      { _id: res.locals.owner.id, sessionId: res.locals.sessionId },
      { $set: { sessionId: null } },
    );
    req.app.locals.disconnectSession?.(res.locals.sessionId);
    clearSessionCookie(res);
    res.status(204).end();
  },
);

authRoutes.use((err, _req, res, _next) => {
  if (err.type === "entity.too.large") {
    return res.status(413).json({ error: "Request too large." });
  }
  if (err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ error: "Check the request format." });
  }
  console.error("Shopkeeper request failed", err.name);
  res
    .status(503)
    .json({ error: "Shop access unavailable. Check MongoDB and try again." });
});

export default authRoutes;
