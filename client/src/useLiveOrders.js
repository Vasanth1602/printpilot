import { useEffect, useState } from "react";
import { io } from "socket.io-client";

// Pass a stable React state setter so ordinary renders never reopen the socket.
export function useLiveOrders(setRevision, token, onExpired) {
  const [label, setLabel] = useState("Connecting…");
  const [retry, setRetry] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    let timer;
    let attempts = 0;
    setLabel("Connecting…");
    setRetry(null);
    const socket = io({
      path: "/api/live",
      transports: ["websocket"],
      auth: token ? { role: "receipt", token } : { role: "owner" },
      autoConnect: false,
    });
    const refresh = () => setRevision((n) => n + 1);
    socket.on("connect", () => {
      attempts = 0;
      clearTimeout(timer);
      setRetry(null);
      setLabel("Live updates on");
      // Cover changes between the first HTTP read and joining, or while offline.
      refresh();
    });
    socket.on("order:changed", refresh);
    function offerRetry() {
      setLabel("Manual refresh");
      setRetry(() => () => {
        if (socket.active || controller.signal.aborted) return;
        attempts = 0;
        setRetry(null);
        setLabel("Connecting…");
        socket.connect();
      });
    }
    async function checkSession() {
      setLabel("Manual refresh");
      if (!onExpired) return;
      try {
        const response = await fetch("/api/auth/me", {
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(8000),
          ]),
          cache: "no-store",
        });
        if (controller.signal.aborted) return;
        if (response.status === 401) return onExpired();
      } catch {
        if (controller.signal.aborted) return;
      }
      offerRetry();
    }
    socket.on("connect_error", (error) => {
      // Socket.IO already retries transport failures. Only retry explicit lookup failures here.
      if (socket.active) return setLabel("Reconnecting…");
      if (error.data?.code !== "LOOKUP_UNAVAILABLE") return checkSession();
      if (attempts >= 3) return offerRetry();
      setLabel("Reconnecting…");
      timer = setTimeout(() => socket.connect(), 500 * 2 ** attempts++);
    });
    socket.on("disconnect", (reason) => {
      setLabel(socket.active ? "Reconnecting…" : "Manual refresh");
      if (reason === "io server disconnect") checkSession();
    });
    socket.connect();
    return () => {
      controller.abort();
      clearTimeout(timer);
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [setRevision, token, onExpired]);
  return { label, retry };
}
