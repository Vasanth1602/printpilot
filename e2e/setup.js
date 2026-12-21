import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import express from "express";
import { app } from "../server/app.js";
import { attachLiveOrders } from "../server/live.js";
import { database, closeDatabase } from "../server/database.js";

// The test server never loads .env or starts the normal upload cleanup task.
export default async function setup(config) {
  const databaseName =
    "printpilot_browser_test_" + randomBytes(8).toString("hex");
  const directory = await mkdtemp(path.join(tmpdir(), "printpilot-browser-"));
  process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/" + databaseName;
  process.env.PRINTPILOT_UPLOAD_DIR = directory;
  process.env.SHOP_SETUP_CODE = randomBytes(12).toString("hex");
  process.env.JWT_SECRET = randomBytes(32).toString("hex");
  process.env.NODE_ENV = "test";

  let server, db, io;
  async function cleanup() {
    if (io) await io.close();
    if (server?.listening) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
    try {
      if (db?.connection.name === databaseName)
        await db.connection.dropDatabase();
    } finally {
      await closeDatabase();
      await rm(directory, { recursive: true, force: true });
    }
  }
  try {
    db = await database();
    const { port } = new URL(config.projects[0].use.baseURL);
    app.use(express.static("client/dist"));
    server = app.listen(Number(port), "127.0.0.1");
    io = attachLiveOrders(server, app);
    await once(server, "listening");
    return cleanup;
  } catch (error) {
    await cleanup();
    throw error;
  }
}
