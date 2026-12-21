import express from "express";
import { scheduleCleanup } from "./services/order-files.js";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import { app } from "./app.js";
import { attachLiveOrders } from "./live.js";
import { startPhone } from "./phone.js";

const root = fileURLToPath(new URL("../client", import.meta.url));
const server = createServer(app);
attachLiveOrders(server, app);
server.once("listening", scheduleCleanup);
const port = Number(process.env.PORT || 5173);
if (process.argv.includes("--production")) {
  app.use(express.static(root + "/dist"));
  if (process.argv.includes("--phone")) startPhone(app, root + "/dist");
} else {
  const { createServer: createVite } = await import("vite");
  const vite = await createVite({
    root,
    server: { middlewareMode: true, hmr: { server } },
  });
  app.use(vite.middlewares);
}
server.listen(port, "127.0.0.1", () =>
  console.log("PrintPilot at http://127.0.0.1:" + port),
);
