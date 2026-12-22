import React from "react";
import { nextPrint } from "../../../shared/printing.js";
import { shortDate, time } from "../format.js";

const labels = {
  reserved: "Awaiting QZ result",
  uncertain: "Needs verification",
  verified_sent: "Verified sent",
  cleared_for_retry: "Cleared for retry",
  failed_before_dispatch: "Stopped before sending",
  submitted: "Sent to QZ Tray",
};

export default function PrintPanel({ order, locked, run }) {
  const history = order.printAttempts || [];
  const last = history.at(-1);
  const intent = nextPrint(history);
  const approved = order.status === "APPROVED";
  if (!approved && !last) return null;
  function start() {
    const confirmed = order.legacyApproval || intent !== "initial";
    if (
      confirmed &&
      !window.confirm(
        "Check the print queue and saved output first. Send another job for " +
          order.orderNumber +
          "?",
      )
    )
      return;
    run({ count: history.length, intent, confirmed });
  }
  function resolve(state) {
    const message =
      state === "verified_sent"
        ? "I verified the job reached the queue or produced output."
        : "I checked all prompts, the queue and output. Nothing was sent or is still pending.";
    if (window.confirm(message + " Record this decision?"))
      run({ id: last.id, state });
  }
  return (
    <>
      <h4>Print attempts ({history.length})</h4>
      {order.legacyApproval && (
        <p>
          Older order with no print record. Check for existing output first.
        </p>
      )}
      {!!last && (
        <ol className="order-events">
          {history.map((a) => (
            <li key={a.id}>
              <span>
                {labels[a.state]} · {a.id.slice(0, 8)}
              </span>
              <time dateTime={a.updatedAt}>
                {shortDate(a.updatedAt)} · {time(a.updatedAt)}
              </time>
            </li>
          ))}
        </ol>
      )}
      {approved &&
        (last?.state === "uncertain" ? (
          <>
            <p role="status">
              Check the original QZ and Windows prompts, print queue and saved
              output. Leave this blocked if unsure.
            </p>
            <div className="detail-actions">
              <button
                disabled={locked}
                onClick={() => resolve("verified_sent")}
              >
                Verify sent
              </button>
              <button
                disabled={locked}
                onClick={() => resolve("cleared_for_retry")}
              >
                Clear for retry
              </button>
            </div>
          </>
        ) : !intent ? (
          <p role="status">
            Print reserved. Waiting for a result before further changes.
          </p>
        ) : (
          <>
            <div className="detail-actions">
              <button
                disabled={locked || order.document.expired}
                onClick={start}
              >
                {
                  {
                    initial: "Print to PDF",
                    retry: "Retry print",
                    reprint: "Reprint",
                  }[intent]
                }
              </button>
            </div>
            <p>
              {order.document.expired
                ? "The PDF has expired."
                : "Microsoft Print to PDF · Check the saved output before marking ready."}
            </p>
          </>
        ))}
    </>
  );
}
