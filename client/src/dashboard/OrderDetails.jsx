import React, { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, FileText, X } from "lucide-react";
import { orderLabels, transitions } from "../../../shared/order-status.js";
import { money, shortDate, time } from "../format.js";
import { ordersApi } from "./orders.js";
import { sendVirtualPrint } from "./print.js";
import PrintPanel from "./PrintPanel.jsx";
import { nextPrint } from "../../../shared/printing.js";
import { closePdf, openPdf, PdfPage } from "../PdfPage.jsx";

export function Status({ value }) {
  return (
    <span className={"status-pill state-" + value}>{orderLabels[value]}</span>
  );
}

// Fetch through the authenticated API. Never expose a disk path or render
// customer-supplied markup in the shopkeeper's page.
function PdfPreview({ order, onExpired }) {
  const [doc, setDoc] = useState(null);
  const [index, setIndex] = useState(0);
  const [error, setError] = useState("");
  const pages = order.pricing.pages;
  const number = pages[index];
  const unavailable = order.document.expired;

  useEffect(() => {
    if (unavailable) return;
    const controller = new AbortController();
    let pdf;
    async function load() {
      const data = await ordersApi("/" + order.orderNumber + "/document", {
        signal: controller.signal,
        document: true,
      });
      if (controller.signal.aborted) return;
      pdf = await openPdf(data);
      if (controller.signal.aborted) await closePdf(pdf);
      else setDoc(pdf);
    }
    load().catch((err) => {
      if (controller.signal.aborted) return;
      if (err.status === 401) onExpired();
      else
        setError(
          err.status
            ? err.message
            : "PDF preview unavailable. Reopen the order to retry.",
        );
    });
    return () => {
      controller.abort();
      void closePdf(pdf);
    };
  }, [order.orderNumber, unavailable, onExpired]);

  const ready = !!doc && !error && !unavailable;
  return (
    <div className="proof">
      <div className="proof-heading">
        <FileText size={16} /> Original PDF · Selected pages
      </div>
      <div className="proof-paper">
        {unavailable ? (
          <p>PDF expired. Order details are still available.</p>
        ) : error ? (
          <p>{error}</p>
        ) : ready ? (
          <PdfPage
            doc={doc}
            number={number}
            label={"Original PDF page " + number}
          />
        ) : (
          <p>Loading page…</p>
        )}
      </div>
      {!unavailable && !error && (
        <div className="proof-nav">
          <button
            aria-label="Previous selected page"
            disabled={!ready || index === 0}
            onClick={() => setIndex(index - 1)}
          >
            <ChevronLeft />
          </button>
          <span>
            Page {number} of {order.pricing.totalPages}
          </span>
          <button
            aria-label="Next selected page"
            disabled={!ready || index + 1 >= pages.length}
            onClick={() => setIndex(index + 1)}
          >
            <ChevronRight />
          </button>
        </div>
      )}
    </div>
  );
}

const actions = {
  APPROVED: "Approve order",
  READY: "Mark ready",
  COLLECTED: "Mark collected",
};

function Details({ order, change, locked, print }) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const { document, settings, pricing, status } = order;
  const blocked = !nextPrint(order.printAttempts);
  const options = transitions[status] || [];
  const advance = options.find((value) => value !== "REJECTED");
  return (
    <div className="detail-pane">
      <div className="detail-title">
        <h3>{document.name}</h3>
        <Status value={status} />
      </div>
      <dl>
        <dt>Pages</dt>
        <dd>{settings.range || "All " + pricing.totalPages}</dd>
        <dt>Copies</dt>
        <dd>{settings.copies}</dd>
        <dt>Colour</dt>
        <dd>{settings.mode === "mono" ? "Black & white" : "Colour"}</dd>
        <dt>Paper</dt>
        <dd>
          {settings.paperSize} ·{" "}
          {settings.duplex ? "Double-sided" : "Single-sided"}
        </dd>
        <dt>Printed sides</dt>
        <dd>
          {pricing.sides} × {money(pricing.unitPaise)}
        </dd>
        <dt>Sheets</dt>
        <dd>{pricing.sheets}</dd>
        <dt>Total</dt>
        <dd className="detail-price">{money(pricing.totalPaise)}</dd>
      </dl>
      {order.rejectionReason && (
        <p className="reason">Reason: {order.rejectionReason}</p>
      )}
      <h4>Order activity</h4>
      <ol className="order-events">
        {[{ to: "PENDING", at: order.createdAt }, ...order.history].map(
          (event) => (
            <li key={event.to}>
              <span>{orderLabels[event.to]}</span>
              <time dateTime={event.at}>
                {shortDate(event.at)} · {time(event.at)}
              </time>
            </li>
          ),
        )}
      </ol>
      {rejecting ? (
        <form
          className="reject-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (reason.trim()) change("REJECTED", reason.trim());
          }}
        >
          <label htmlFor="reject-reason">Reason shown to customer</label>
          <textarea
            id="reject-reason"
            autoFocus
            rows={3}
            maxLength={240}
            required
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
          <div className="detail-actions">
            <button
              type="button"
              disabled={locked}
              onClick={() => setRejecting(false)}
            >
              Cancel
            </button>
            <button
              className="reject"
              type="submit"
              disabled={locked || blocked || !reason.trim()}
            >
              Confirm rejection
            </button>
          </div>
        </form>
      ) : (
        <>
          {status === "PENDING" && (
            <p>
              {document.expired
                ? "Expired PDFs cannot be approved."
                : "Approval records your decision. It does not start printing."}
            </p>
          )}
          <PrintPanel order={order} locked={locked} run={print} />
          {status === "READY" && (
            <p>
              Confirm collection after handing the printout to the customer.
            </p>
          )}
          {!blocked && options.length > 0 && (
            <div className="detail-actions">
              {options.includes("REJECTED") && (
                <button
                  className="reject"
                  disabled={locked}
                  onClick={() => setRejecting(true)}
                >
                  Reject
                </button>
              )}
              {advance && (
                <button
                  className="primary"
                  disabled={
                    locked || (advance === "APPROVED" && document.expired)
                  }
                  onClick={() => change(advance)}
                >
                  {actions[advance]}
                </button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function OrderDetails({
  reference,
  revision,
  onClose,
  onUpdated,
  onExpired,
  onRefresh,
}) {
  const dialog = useRef(null);
  const [order, setOrder] = useState(null);
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const printing = useRef(false);
  const [reload, setReload] = useState(0);
  const [readError, setReadError] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    ordersApi("/" + reference, { signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        setOrder(result);
        setReadError("");
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        if (err.status === 401) onExpired();
        else setReadError(err.message);
      });
    return () => {
      controller.abort();
    };
  }, [reference, onExpired, revision, reload]);

  const active = order?.printAttempts?.at(-1);
  useEffect(() => {
    if (active?.state !== "reserved") return;
    const timer = setTimeout(
      () => setReload((n) => n + 1),
      Math.max(1000, Date.parse(active.dispatchBy) - Date.now() + 250),
    );
    return () => clearTimeout(timer);
  }, [active]);

  async function print(action) {
    if (busy || stale || printing.current) return;
    printing.current = true;
    setBusy(true);
    setError("");
    try {
      if (action.state)
        await ordersApi("/" + reference + "/print-attempts/" + action.id, {
          update: { state: action.state },
          signal: AbortSignal.timeout(10000),
        });
      else await sendVirtualPrint(reference, action);
    } catch (err) {
      if (err.status === 401) return onExpired();
      setError(err.message);
    } finally {
      printing.current = false;
      setReload((n) => n + 1);
      setBusy(false);
    }
  }

  async function change(status, reason) {
    if (busy || stale) return;
    setBusy(true);
    setError("");
    try {
      const updated = await ordersApi("/" + reference + "/status", {
        update: { from: order.status, status, reason },
      });
      onUpdated(updated);
    } catch (err) {
      if (err.status === 401) return onExpired();
      if (err.status === 409) {
        setStale(true);
        onRefresh();
      }
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      className="order-modal"
      ref={dialog}
      aria-labelledby="order-heading"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <div className="modal-top">
        <h2 id="order-heading">Order {reference}</h2>
        <button aria-label="Close order" disabled={busy} onClick={onClose}>
          <X />
        </button>
      </div>
      {error && <div role="alert">{error}</div>}
      {readError && (
        <div role="alert">
          {readError}{" "}
          <button onClick={() => setReload((n) => n + 1)}>
            Retry loading order
          </button>
        </div>
      )}
      {order ? (
        <div className="order-split">
          <PdfPreview order={order} onExpired={onExpired} />
          <Details
            order={order}
            change={change}
            locked={busy || stale}
            print={print}
          />
        </div>
      ) : (
        !readError && <p className="dash-empty">Loading order…</p>
      )}
    </dialog>
  );
}
