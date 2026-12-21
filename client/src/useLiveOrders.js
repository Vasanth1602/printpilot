import { useEffect, useState } from "react";
import { io } from "socket.io-client";

// Pass a stable React state setter so ordinary renders never reopen the socket.
export function useLiveOrders(setRevision, token) {
  const [label, setLabel] = useState("Connecting…");
  useEffect(() => {
    const socket = io({
      path: "/api/live",
      transports: ["websocket"],
      auth: token ? { role: "receipt", token } : { role: "owner" },
      autoConnect: false,
    });
    const refresh = () => setRevision((n) => n + 1);
    socket.on("connect", () => {
      setLabel("Live updates on");
      // Cover changes between the first HTTP read and joining, or while offline.
      refresh();
    });
    socket.on("order:changed", refresh);
    socket.on("connect_error", () => {
      setLabel(socket.active ? "Reconnecting…" : "Manual refresh");
    });
    socket.on("disconnect", (reason) => {
      setLabel(socket.active ? "Reconnecting…" : "Manual refresh");
      if (reason === "io server disconnect") refresh();
    });
    socket.connect();
    return () => {
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [setRevision, token]);
  return label;
}
