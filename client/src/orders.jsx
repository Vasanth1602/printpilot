import React, { createContext, useContext, useEffect, useState } from "react";
import { createPendingOrder } from "./pendingOrder.js";
import { ArrowRight, Clock3, Copy, Printer, RefreshCw } from "lucide-react";
import "./orders.css";
import { money } from "./format.js";
import { useLiveOrders } from "./useLiveOrders.js";
import Shopkeeper from "./Shopkeeper.jsx";
import { useShop, customerOnly } from "./ShopContext.jsx";
import { receiptLabels } from "../../shared/order-status.js";

const PendingOrder = createContext(null);

function openReceipt(order, token) {
  if (order.token !== token) return;
  window.location.hash = "order/" + token;
  order.clear(token);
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
  if (!response.ok) {
    const error = new Error(result.error || "Please retry.");
    error.status = response.status;
    throw error;
  }
  if (!result?.orderNumber)
    throw new Error("Could not confirm the order. Retry here.");
  return result;
}

function RecoverQuote({ order, children }) {
  const [state, setState] = useState(order.token ? "checking" : "idle");
  useEffect(() => {
    if (state !== "checking") return;
    const token = order.token;
    const controller = new AbortController();
    const hash = window.location.hash;
    const active = () =>
      !controller.signal.aborted && hash === window.location.hash;
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(10000),
    ]);
    requestOrder(token, undefined, signal)
      .then(() => {
        if (active()) openReceipt(order, token);
      })
      .catch((err) => {
        if (active()) setState(err.status === 404 ? "missing" : "offline");
      });
    return () => controller.abort();
  }, [order, state]);

  return (
    <PendingOrder.Provider value={order}>
      {state !== "idle" && (
        <section className="recovery">
          {state === "checking" ? (
            <p role="status">Checking your previous order…</p>
          ) : state === "offline" ? (
            <>
              <p role="alert">
                We couldn't check your last order. Check your connection before
                trying again.
              </p>
              <button onClick={() => setState("checking")}>Check again</button>
            </>
          ) : (
            <>
              <p>
                No order found yet. Reselect the same PDF and settings to retry.
                Your previous request could still finish.
              </p>
              <button
                onClick={() => {
                  if (
                    !window.confirm(
                      "The previous order could still complete. Stop tracking it and start a different order?",
                    )
                  )
                    return;
                  order.clear(order.token);
                  setState("idle");
                }}
              >
                Start a different order
              </button>
            </>
          )}
        </section>
      )}
      {(state === "idle" || state === "missing") && children}
    </PendingOrder.Provider>
  );
}

export function PlaceOrder({ file, settings, onDone, total }) {
  const { refresh } = useShop();
  const order = useContext(PendingOrder);
  const [conflict, setConflict] = useState(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function submit(event) {
    if (pending || conflict) return;
    const dialog = event.currentTarget.closest("dialog");
    const keepOpen = (e) => e.preventDefault();
    dialog.addEventListener("cancel", keepOpen);
    setPending(true);
    setError("");
    const route = window.location.hash;
    const { token, stored } = order.begin();
    try {
      const body = new FormData();
      body.append("document", file);
      body.append("settings", JSON.stringify(settings));
      await requestOrder(token, body, AbortSignal.timeout(30000), total);
      if (dialog.isConnected && window.location.hash === route)
        openReceipt(order, token);
    } catch (err) {
      refresh();
      if (err.status === 409) {
        setConflict({ token, message: err.message });
        return;
      }
      const message =
        err.name === "TypeError" || err.name === "TimeoutError"
          ? "Could not confirm the submission. Retry here to avoid a duplicate."
          : err.message;
      setError(
        stored
          ? message
          : message +
              " Storage is blocked. Retry in this tab without reloading.",
      );
    } finally {
      dialog.removeEventListener("cancel", keepOpen);
      setPending(false);
    }
  }

  useEffect(() => {
    if (!conflict || conflict.found) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(10000),
    ]);
    requestOrder(conflict.token, undefined, signal)
      .then(() => {
        if (!controller.signal.aborted)
          setConflict({ ...conflict, found: true });
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        if (err.status === 404) {
          setError(conflict.message);
          setConflict(null);
        } else setError("Could not check your earlier order.");
      });
    return () => controller.abort();
  }, [conflict]);

  return (
    <div className="order-actions">
      <p>
        The shop can access your PDF for 24 hours after you place an order.
        Payment is handled separately.
      </p>
      {error && <p role="alert">{error}</p>}
      {conflict?.found ? (
        <>
          <p>
            Your earlier order was saved. The changed settings were not
            submitted.
          </p>
          <button
            className="primary"
            onClick={() => openReceipt(order, conflict.token)}
          >
            Open earlier receipt
          </button>
        </>
      ) : conflict ? (
        <button
          className="primary"
          disabled={!error}
          onClick={() => {
            setError("");
            setConflict({ ...conflict });
          }}
        >
          {error ? "Check again" : "Checking earlier order…"}
        </button>
      ) : (
        <button className="primary" onClick={submit} disabled={pending}>
          {pending ? "Placing order…" : "Place order"} <ArrowRight />
        </button>
      )}
      <button className="quote-close" disabled={pending} onClick={onDone}>
        Done
      </button>
    </div>
  );
}

function Receipt({ token }) {
  const [copyMessage, setCopyMessage] = useState("");
  async function copyNumber() {
    try {
      await navigator.clipboard.writeText(order.orderNumber);
      setCopyMessage("Order number copied.");
    } catch {
      setCopyMessage("Select the order number above to copy it manually.");
    }
  }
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
      .then((result) => {
        if (!controller.signal.aborted) setOrder(result);
      })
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
              <div className="receipt-number">
                <span className="reference">{order.orderNumber}</span>
                <button onClick={copyNumber} aria-label="Copy order number">
                  <Copy /> Copy
                </button>
              </div>
              <span aria-live="polite">{copyMessage}</span>
              <p>{live.label}</p>
              {live.retry && (
                <button onClick={live.retry}>Reconnect live updates</button>
              )}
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
  const [order] = useState(createPendingOrder);
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    let title = "Print quote";
    if (!customerOnly && hash === "#shopkeeper") title = "Shopkeeper";
    if (hash.startsWith("#order/")) title = "Order status";
    document.title = "PrintPilot · " + title;
  }, [hash]);
  useEffect(() => {
    if (order.token && hash === "#order/" + order.token)
      order.clear(order.token);
  }, [hash, order]);
  useEffect(() => {
    const update = () => setHash(window.location.hash);
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  if (!customerOnly && hash === "#shopkeeper") return <Shopkeeper />;
  if (!hash.startsWith("#order/"))
    return (
      <RecoverQuote key={hash} order={order}>
        {children}
      </RecoverQuote>
    );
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
