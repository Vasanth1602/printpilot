import jwt from "jsonwebtoken";
import { database } from "../database.js";

const cookieName = "printpilot_owner";
const lifetimeSeconds = 8 * 60 * 60;
const issuer = "printpilot";
const audience = "shopkeeper";

export function requireLocalForm(req, res, next) {
  const origin = req.get("Origin");
  if (origin && origin !== req.protocol + "://" + req.get("Host")) {
    return res.status(403).json({ error: "Use the shop's own page." });
  }
  if (!req.is("application/json")) {
    return res.status(415).json({ error: "Expected a JSON request." });
  }
  next();
}

function cookieOptions() {
  return {
    path: "/api",
    sameSite: "strict",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
  };
}

export function requireSigningKey(_req, res, next) {
  res.set("Cache-Control", "no-store");
  const key = process.env.JWT_SECRET;
  if (!key || key.trim().length < 32) {
    return res.status(503).json({
      error:
        "Authentication isn't configured. Run npm run setup:auth and restart the server.",
    });
  }
  next();
}

export function setSessionCookie(res, owner, sid) {
  const token = jwt.sign({ sid }, process.env.JWT_SECRET, {
    subject: String(owner._id),
    algorithm: "HS256",
    issuer,
    audience,
    expiresIn: lifetimeSeconds,
  });
  res.cookie(cookieName, token, {
    ...cookieOptions(),
    maxAge: lifetimeSeconds * 1000,
  });
}

export function clearSessionCookie(res) {
  res.clearCookie(cookieName, cookieOptions());
}

export function publicOwner(owner) {
  return {
    id: String(owner._id),
    name: owner.name,
    email: owner.email,
    shop: owner.shop,
  };
}

// Signature verification checks the cookie. The database check also rejects
// previously issued cookies after logout or a new login on another device.
export async function ownerSession(req) {
  const token = req.cookies?.[cookieName];
  if (!token || (process.env.JWT_SECRET?.trim().length ?? 0) < 32) return null;

  let claims;
  try {
    claims = jwt.verify(token, process.env.JWT_SECRET, {
      algorithms: ["HS256"],
      issuer,
      audience,
    });
  } catch {
    return null;
  }
  if (
    typeof claims.sub !== "string" ||
    !/^[0-9a-f]{24}$/.test(claims.sub) ||
    typeof claims.sid !== "string" ||
    !claims.sid ||
    !claims.exp
  ) {
    return null;
  }

  const { Shopkeeper } = await database();
  const owner = await Shopkeeper.findOne({
    _id: claims.sub,
    sessionId: claims.sid,
  }).lean();
  if (!owner) return null;
  return {
    owner: publicOwner(owner),
    sessionId: claims.sid,
    expires: claims.exp,
  };
}

export async function requireShopkeeper(req, res, next) {
  const session = await ownerSession(req);
  if (!session) return res.status(401).json({ error: "Please sign in again." });
  res.locals.owner = session.owner;
  res.locals.sessionId = session.sessionId;
  next();
}
