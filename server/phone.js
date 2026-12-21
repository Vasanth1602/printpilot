import express from "express";
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { attachLiveOrders } from "./live.js";

const routes = new Set([
  "GET /api/shop",
  "GET /api/sample.pdf",
  "GET /api/orders/receipt",
  "POST /api/quote",
  "POST /api/orders",
]);

export function phoneApp(app, dist) {
  const phone = express();
  phone.disable("x-powered-by");
  phone.use((req, res, next) => {
    if (routes.has(req.method + " " + req.path)) return app(req, res);
    if (req.path.startsWith("/api")) return res.sendStatus(404);
    next();
  });
  phone.use(express.static(dist));
  return phone;
}

export function startPhone(app, dist) {
  const interfaces = networkInterfaces();
  const privateIps = (entries) =>
    entries
      .filter((entry) => entry.family === "IPv4" && !entry.internal)
      .map((entry) => entry.address)
      .filter((ip) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip));
  const addresses = privateIps(Object.values(interfaces).flat());
  // Windows often lists Docker and WSL adapters alongside the Wi-Fi card.
  const wifi = privateIps(
    Object.entries(interfaces)
      .filter(([name]) => /^(wi-?fi|wlan)\d*$/i.test(name))
      .flatMap(([, entries]) => entries),
  );
  const candidates = wifi.length === 1 ? wifi : addresses;
  const host =
    process.env.PRINTPILOT_PHONE_IP ||
    (candidates.length === 1 && candidates[0]);
  if (!addresses.includes(host))
    throw new Error(
      "Set PRINTPILOT_PHONE_IP to the Wi-Fi IPv4 address. Available private addresses: " +
        addresses.join(", "),
    );
  const server = createServer(phoneApp(app, dist));
  attachLiveOrders(server, app, { receiptsOnly: true });
  server.listen(5174, host, () => {
    app.locals.customerUrl = "http://" + host + ":5174/";
    console.log(
      "Customer demo on trusted Wi-Fi only: " + app.locals.customerUrl,
    );
  });
  return server;
}
