import mongoose from "mongoose";
import orderSchema from "./models/order.js";
import shopkeeperSchema from "./models/shopkeeper.js";

let pending;

async function openDatabase() {
  const uri = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/printpilot";
  const connection = mongoose.createConnection(uri, {
    serverSelectionTimeoutMS: 3000,
    maxPoolSize: 10,
  });
  try {
    await connection.asPromise();
    const Order = connection.model("Order", orderSchema);
    const Shopkeeper = connection.model("Shopkeeper", shopkeeperSchema);
    // Wait for unique indexes before accepting concurrent submissions.
    await Promise.all([Order.init(), Shopkeeper.init()]);
    return { connection, Order, Shopkeeper };
  } catch (error) {
    await connection.close().catch(() => {});
    throw error;
  }
}

export function database() {
  // Share one pool. Retry a failed first connection on the next request.
  if (!pending) {
    pending = openDatabase().catch((error) => {
      pending = undefined;
      throw error;
    });
  }
  return pending;
}

export async function closeDatabase() {
  if (pending) {
    const { connection } = await pending;
    pending = undefined;
    await connection.close();
  }
}
