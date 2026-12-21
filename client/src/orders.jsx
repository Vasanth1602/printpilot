import React, { useEffect, useState } from "react";
import { ArrowRight, Clock3, Printer, RefreshCw } from "lucide-react";
import "./orders.css";
import { money } from "./format.js";
import { useLiveOrders } from "./useLiveOrders.js";
import Shopkeeper from "./Shopkeeper.jsx";
import { useShop, customerOnly } from "./ShopContext.jsx";
import { receiptLabels } from "../../shared/order-status.js";

function newToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

async function requestOrder(token, body, signal, total) {
  const response = await fetch(body ? "/api/orders" : "/api/orders/receipt", {
    method: body ? "POST" : "GET",
    headers: {
      "X-Order-Token": token,
      ...(body && { "X-Quote-Paise": String(total) }),
    },
    body,
    signal,
    cache: "no-store",
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Please retry.");
  return result;
}

export function PlaceOrder({ file, settings, onDone, total }) {
  const { refresh } = useShop();
  // The parent remounts this component for a changed selection. A network
  // retry of the same selection must reuse the original submission token.
  const [token] = useState(newToken);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function submit(event) {
    if (pending) return;
    const dialog = event.currentTarget.closest("dialog");
    const keepOpen = (e) => e.preventDefault();
    dialog.addEventListener("cancel", keepOpen);
    setPending(true);
    setError("");
    try {
      const body = new FormData();
      body.append("document", file);
      body.append("settings", JSON.stringify(settings));
      await requestOrder(token, body, AbortSignal.timeout(30000), total);
      // A fragment keeps the receipt secret out of normal page requests.
      window.location.hash = "order/" + token;
    } catch (err) {
      refresh();
      setError(
        err.name === "TypeError" || err.name === "TimeoutError"
          ? "Could not confirm the submission. Retry here to avoid a duplicate."
          : err.message,
      );
    } finally {
      dialog.removeEventListener("cancel", keepOpen);
      setPending(false);
    }
  }

  return (
    <div className="order-actions">
      <p>
        The shop can access your PDF for 24 hours after you place an order.
        Payment is handled separately.
      </p>
      {error && <p role="alert">{error}</p>}
      <button className="primary" onClick={submit} disabled={pending}>
        {pending ? "Placing order…" : "Place order"} <ArrowRight />
      </button>
      <button className="quote-close" disabled={pending} onClick={onDone}>
        Done
      </button>
    </div>
  );
}

function Receipt({ token }) {
  const { shop } = useShop();
  const [order, setOrder] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const live = useLiveOrders(setAttempt, token);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    requestOrder(token, undefined, controller.signal)
      .then(setOrder)
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [token, attempt]);

  return (
    <>
      <header>
        <div className="bar">
          <div className="brand">
            <span>
              <Printer size={21} />
            </span>
            PrintPilot
          </div>
          <div className="shop">
            <span title={shop.name}>{shop.name}</span>
          </div>
        </div>
      </header>
      <main className="receipt">
        <section>
          {loading && <p role="status">Checking order…</p>}
          {error && <p role="alert">{error}</p>}
          {order && (
            <>
              <div className="pending" aria-live="polite">
                <Clock3 size={16} />
                {receiptLabels[order.status] ?? order.status}
              </div>
              <h1>Order received</h1>
              <p className="reference">{order.orderNumber}</p>
              <p>{live}</p>
              {order.status === "REJECTED" && order.rejectionReason && (
                <p role="alert">
                  Reason from the shop: {order.rejectionReason}
                </p>
              )}
              <dl>
                <dt>Document</dt>
                <dd>{order.document.name}</dd>
                <dt>Page selection</dt>
                <dd>{order.settings.range || "All pages"}</dd>
                <dt>Copies</dt>
                <dd>{order.settings.copies}</dd>
                <dt>Printing</dt>
                <dd>
                  {order.settings.mode === "mono" ? "B&W" : "Colour"} ·{" "}
                  {order.settings.duplex ? "Double-sided" : "Single-sided"} · A4
                </dd>
                <dt>Sheets</dt>
                <dd>{order.pricing.sheets}</dd>
                <dt>Total</dt>
                <dd>{money(order.pricing.totalPaise)}</dd>
              </dl>
              <p>
                {order.document.expired
                  ? "The document has expired."
                  : "PDF expires " +
                    new Date(order.document.expiresAt).toLocaleString("en-IN") +
                    "."}
              </p>
              <p>
                Keep this link private. Anyone with it can see your order
                details.
              </p>
            </>
          )}
          <button
            className="primary"
            disabled={loading}
            onClick={() => setAttempt((n) => n + 1)}
          >
            <RefreshCw /> {error ? "Retry" : "Check status"}
          </button>
          <a href="#">Start another quote</a>
        </section>
      </main>
    </>
  );
}

export function OrderFlow({ children }) {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const update = () => setHash(window.location.hash);
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  if (!customerOnly && hash === "#shopkeeper") return <Shopkeeper />;
  if (!hash.startsWith("#order/")) return children;
  const token = hash.slice("#order/".length);
  if (!/^[a-f0-9]{64}$/.test(token)) {
    return (
      <main>
        <p role="alert">Invalid order link.</p>
        <a href="#">Start a new quote</a>
      </main>
    );
  }
  return <Receipt key={token} token={token} />;
}
