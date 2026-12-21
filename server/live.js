import { Server } from "socket.io";
import cookieParser from "cookie-parser";
import { ownerSession } from "./middleware/shopkeeper.js";
import { database } from "./database.js";
import { digest } from "./services/orders.js";

export function attachLiveOrders(server, app, { receiptsOnly = false } = {}) {
  const io = new Server(server, {
    // The owner cookie is scoped to /api. Leave Vite's HMR socket alone.
    path: "/api/live",
    destroyUpgrade: false,
    transports: ["websocket"],
    serveClient: false,
    allowRequest(req, done) {
      const protocol = req.socket.encrypted ? "https" : "http";
      done(null, req.headers.origin === protocol + "://" + req.headers.host);
    },
  });
  io.engine.use(cookieParser());

  io.use(async (socket, next) => {
    const denied = () => next(new Error("Subscription unavailable"));
    try {
      const { role, token } = socket.handshake.auth;
      if (role === "owner" && !receiptsOnly) {
        const session = await ownerSession(socket.request);
        if (!session) return denied();
        socket.data.session = session;
      } else if (
        role === "receipt" &&
        typeof token === "string" &&
        /^[a-f0-9]{64}$/.test(token)
      ) {
        const tokenHash = digest(token);
        const { Order } = await database();
        if (!(await Order.exists({ tokenHash }))) return denied();
        socket.data.receipt = tokenHash;
      } else return denied();
      next();
    } catch {
      denied();
    }
  });

  io.on("connection", (socket) => {
    const session = socket.data.session;
    if (!session) {
      socket.join("receipt:" + socket.data.receipt);
      return;
    }
    socket.join("shop:" + session.owner.shop);
    const timer = setTimeout(
      () => socket.disconnect(true),
      session.expires * 1000 - Date.now(),
    );
    socket.once("disconnect", () => clearTimeout(timer));
  });

  if (receiptsOnly) {
    app.locals.phoneReceipts = io;
    return io;
  }

  // Send only an invalidation. All data still comes from protected HTTP routes.
  app.locals.orderChanged = async ({ shop, tokenHash }) => {
    try {
      if (tokenHash) io.to("receipt:" + tokenHash).emit("order:changed");
      if (tokenHash)
        app.locals.phoneReceipts
          ?.to("receipt:" + tokenHash)
          .emit("order:changed");
      const sockets = await io.in("shop:" + shop).fetchSockets();
      if (!sockets.length) return;
      const { Shopkeeper } = await database();
      const current = await Shopkeeper.findOne({ shop })
        .select("+sessionId")
        .lean();
      for (const socket of sockets) {
        const { sessionId, expires } = socket.data.session;
        if (current?.sessionId === sessionId && expires * 1000 > Date.now())
          socket.emit("order:changed");
        else socket.disconnect(true);
      }
    } catch {
      // The order write already committed. Manual refresh remains available.
      console.warn("Live update unavailable.");
    }
  };
  return io;
}
