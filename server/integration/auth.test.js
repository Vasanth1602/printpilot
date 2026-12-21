import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { randomBytes, randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import request from "supertest";
import { app } from "../app.js";
import { database, closeDatabase } from "../database.js";
import { DEMO_SHOP } from "../models/order.js";
import { defaults, quote } from "../../shared/quote.js";

const name = "printpilot_auth_test_" + randomBytes(8).toString("hex");
const credentials = {
  email: "owner@example.test",
  password: randomBytes(18).toString("hex"),
};
const registration = {
  ...credentials,
  name: "Test owner",
  setupCode: randomBytes(12).toString("hex"),
};
let db;

before(async () => {
  // Keep the real demo owner, uploads and signing key out of the test.
  process.env.NODE_ENV = "test";
  process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/" + name;
  process.env.SHOP_SETUP_CODE = registration.setupCode;
  process.env.JWT_SECRET = randomBytes(32).toString("hex");
  db = await database();
  assert.equal(db.connection.name, name);
});

beforeEach(async () => {
  assert.equal(db.connection.name, name);
  await db.Shopkeeper.deleteOne({ shop: DEMO_SHOP });
});

after(async () => {
  try {
    if (db?.connection.name === name) await db.connection.dropDatabase();
  } finally {
    await closeDatabase();
  }
});

function register(input = registration) {
  return request(app).post("/api/auth/register").send(input);
}

function cookie(response) {
  return response.headers["set-cookie"][0].split(";")[0];
}

test("customer API is open but shop and session endpoints require a cookie", async () => {
  await request(app).get("/api/health").expect(200);
  await request(app).get("/api/auth/me").expect(401);
  await request(app).get("/api/shopkeeper/orders").expect(401);
  await request(app).post("/api/auth/logout").send({}).expect(401);
});

test("invalid registration, wrong setup code and cross-origin requests fail", async () => {
  await register({ ...registration, password: "abc" }).expect(422);
  await register({ ...registration, password: "🙂".repeat(20) }).expect(422);
  await register({ ...registration, email: "invalid" }).expect(422);
  await register({ ...registration, setupCode: "invalid" }).expect(403);
  await request(app)
    .post("/api/auth/register")
    .set("Origin", "https://another.example")
    .send(registration)
    .expect(403);
  assert.equal(await db.Shopkeeper.countDocuments(), 0);
});

test("concurrent registrations cannot claim the same shop twice", async () => {
  const pair = await Promise.all([
    register(),
    register({ ...registration, email: "another@example.test" }),
  ]);
  assert.deepEqual(pair.map((r) => r.status).sort(), [201, 409]);
  assert.equal(await db.Shopkeeper.countDocuments(), 1);
});

test("owner registration hashes the password and never returns secrets", async () => {
  const response = await register({
    ...registration,
    email: " OWNER@example.test ",
  }).expect(201);
  const owner = await db.Shopkeeper.findOne()
    .select("+passwordHash +sessionId")
    .lean();
  assert.equal(owner.email, credentials.email);
  assert.ok(await bcrypt.compare(credentials.password, owner.passwordHash));
  assert.deepEqual(Object.keys(response.body.user).sort(), [
    "email",
    "id",
    "name",
    "shop",
  ]);
  assert.equal(response.body.user.shop, DEMO_SHOP);
  assert.match(response.headers["set-cookie"][0], /HttpOnly/i);
  assert.match(response.headers["set-cookie"][0], /SameSite=Strict/i);
  assert.match(response.headers["set-cookie"][0], /Path=\/api/i);
  const me = await request(app)
    .get("/api/auth/me")
    .set("Cookie", cookie(response))
    .expect(200);
  assert.deepEqual(me.body, response.body);
  assert.equal(me.headers["cache-control"], "no-store");
});

test("invalid passwords and unknown emails return the same error", async () => {
  await register().expect(201);
  const wrong = await request(app)
    .post("/api/auth/login")
    .send({ ...credentials, password: "incorrect password" })
    .expect(401);
  const unknown = await request(app)
    .post("/api/auth/login")
    .send({ ...credentials, email: "unknown@example.test" })
    .expect(401);
  assert.deepEqual(wrong.body, unknown.body);
});

test("a new login revokes the old cookie and logout revokes the current cookie", async () => {
  const old = cookie(await register().expect(201));
  const current = cookie(
    await request(app)
      .post("/api/auth/login")
      .send({ ...credentials, email: credentials.email.toUpperCase() })
      .expect(200),
  );
  await request(app).get("/api/auth/me").set("Cookie", old).expect(401);
  await request(app).get("/api/auth/me").set("Cookie", current).expect(200);
  await request(app)
    .post("/api/auth/logout")
    .set("Cookie", current)
    .send({})
    .expect(204);
  await request(app)
    .get("/api/shopkeeper/orders")
    .set("Cookie", current)
    .expect(401);
});

test("tampered and expired cookies cannot access the shop", async () => {
  const valid = cookie(await register().expect(201));
  const [key, token] = valid.split("=");
  const { sid, sub, aud, iss } = jwt.verify(token, process.env.JWT_SECRET);
  const expired = jwt.sign({ sid, sub, aud, iss }, process.env.JWT_SECRET, {
    expiresIn: -60,
  });
  await request(app)
    .get("/api/shopkeeper/orders")
    .set("Cookie", valid + "bad")
    .expect(401);
  await request(app)
    .get("/api/shopkeeper/orders")
    .set("Cookie", key + "=" + expired)
    .expect(401);
});

test("the dashboard counts only orders belonging to the signed-in shop", async () => {
  const owner = cookie(await register().expect(201));
  for (const shop of [DEMO_SHOP, "other-shop", "other-shop"]) {
    await db.Order.create({
      shop,
      orderNumber: randomUUID(),
      tokenHash: randomUUID(),
      requestHash: randomUUID(),
      document: {
        name: "sample.pdf",
        storageKey: randomUUID() + ".pdf",
        size: 42,
        expiresAt: new Date(Date.now() + 3600000),
      },
      settings: defaults,
      pricing: quote(5, defaults),
    });
  }
  const response = await request(app)
    .get("/api/shopkeeper/orders")
    .set("Cookie", owner)
    .expect(200);
  assert.equal(response.body.summary.pending, 1);
  assert.equal(response.body.items.length, 1);
});
