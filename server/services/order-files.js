import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, stat, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { database } from "../database.js";

export const retentionMs = 24 * 60 * 60 * 1000;

function directory() {
  return (
    process.env.PRINTPILOT_UPLOAD_DIR ||
    path.join(homedir(), ".printpilot", "uploads")
  );
}

function location(key) {
  if (!/^[a-f0-9-]{36}\.pdf$/.test(key)) throw new Error("Invalid storage key");
  return path.join(directory(), key);
}

export async function readPdfFile(key) {
  return readFile(location(key));
}

export async function isPdfAvailable(key) {
  try {
    const file = await stat(location(key));
    return file.isFile() && file.size > 0;
  } catch (err) {
    if (err.code === "ENOENT") return false;
    throw err;
  }
}

export async function removePdf(key) {
  try {
    await unlink(location(key));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

export async function savePdf(buffer) {
  const key = randomUUID() + ".pdf";
  await mkdir(directory(), { recursive: true, mode: 0o700 });
  const file = await open(location(key), "wx", 0o600);
  try {
    try {
      await file.writeFile(buffer);
    } finally {
      await file.close();
    }
    return key;
  } catch (error) {
    await removePdf(key);
    throw error;
  }
}

// Remove only the file for an expired order. Keep the order and its price.
export async function cleanExpired(now = new Date()) {
  const { Order } = await database();
  const expired = Order.find({
    "document.expiresAt": { $lte: now },
    "document.removedAt": null,
  })
    .select("document.storageKey")
    .lean()
    .cursor();
  for await (const order of expired) {
    try {
      await removePdf(order.document.storageKey);
      await Order.updateOne(
        { _id: order._id },
        { $set: { "document.removedAt": now } },
      );
    } catch (error) {
      console.warn("PDF cleanup will retry", error.code || error.name);
    }
  }
}

export function scheduleCleanup() {
  async function run() {
    try {
      await cleanExpired();
    } catch (error) {
      console.warn("PDF cleanup unavailable. Check MongoDB.", error.name);
    } finally {
      setTimeout(run, 10 * 60 * 1000).unref();
    }
  }
  void run();
}
