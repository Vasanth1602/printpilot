import React, { useCallback, useEffect, useState } from "react";
import {
  ArrowUpRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock3,
  FileText,
  History,
  Inbox,
  IndianRupee,
  LayoutDashboard,
  LogOut,
  Printer,
  RefreshCw,
  Search,
  Settings,
  Store,
} from "lucide-react";
import { orderLabels, queues } from "../../../shared/order-status.js";
import { useShop } from "../ShopContext.jsx";
import ShopSettings from "./ShopSettings.jsx";
import { money, shortDate, time } from "../format.js";
import { ordersApi } from "./orders.js";
import { useLiveOrders } from "../useLiveOrders.js";
import OrderDetails, { Status } from "./OrderDetails.jsx";
import "./dashboard.css";

const tabs = [
  ["all", "Dashboard", LayoutDashboard],
  ["active", "Orders", ClipboardList],
  ["history", "History", History],
  ["settings", "Settings", Settings],
];
const titles = {
  all: "Recent orders",
  active: "Active orders",
  history: "Order history",
};
const preferencesKey = "printpilot.rows";

function initialLimit() {
  try {
    const saved = Number(localStorage.getItem(preferencesKey));
    if ([5, 10, 20].includes(saved)) return saved;
  } catch {
    /* Browser storage may be disabled. */
  }
  return 10;
}

function Summary({ data }) {
  const cards = [
    ["Total orders", data?.total, ClipboardList, "blue"],
    ["Pending orders", data?.pending, Clock3, "amber"],
    ["Collected orders", data?.collected, CheckCircle2, "green"],
    [
      "Collected value",
      data ? money(data.collectedPaise) : null,
      IndianRupee,
      "violet",
    ],
  ];
  return (
    <div className="dash-metrics">
      {cards.map(([label, value, Icon, tone]) => (
        <div className="metric" key={label}>
          <div>
            {label}
            <span className={tone}>
              <Icon size={18} />
            </span>
          </div>
          <output aria-label={label}>{value ?? "—"}</output>
        </div>
      ))}
    </div>
  );
}

function Preferences({ owner, limit, setLimit, expired }) {
  const [message, setMessage] = useState("");
  function save(number) {
    setLimit(number);
    try {
      localStorage.setItem(preferencesKey, String(number));
      setMessage("Saved on this browser.");
    } catch {
      setMessage("Browser storage unavailable. Updated for this session only.");
    }
  }
  return (
    <section className="dash-preferences">
      <h2>Shop information</h2>
      <dl>
        <dt>Owner</dt>
        <dd>{owner.name}</dd>
        <dt>Email</dt>
        <dd>{owner.email}</dd>
      </dl>
      <ShopSettings expired={expired} />
      <h2>Order list</h2>
      <label>
        Orders per page
        <select value={limit} onChange={(e) => save(Number(e.target.value))}>
          {[5, 10, 20].map((size) => (
            <option key={size}>{size}</option>
          ))}
        </select>
      </label>
      <p role="status">{message}</p>
    </section>
  );
}

function OrderTable({ orders, open }) {
  return (
    <table className="order-table" aria-label="Print orders">
      <thead>
        <tr>
          <th>Document</th>
          <th>Print settings</th>
          <th>Received</th>
          <th>Total</th>
          <th>Status</th>
          <th aria-label="View details" />
        </tr>
      </thead>
      <tbody>
        {orders.map(
          ({ orderNumber, document, createdAt, pricing, settings, status }) => (
            <tr key={orderNumber} onClick={() => open(orderNumber)}>
              <td className="doc-cell">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    open(orderNumber);
                  }}
                  aria-label={"View order " + orderNumber}
                >
                  <span className="pdf-badge">
                    <FileText />
                  </span>
                  <span>
                    <strong title={document.name}>{document.name}</strong>
                    <small>{orderNumber}</small>
                  </span>
                </button>
              </td>
              <td className="print-cell">
                {settings.mode === "mono" ? "B&W" : "Colour"} ·{" "}
                {settings.duplex ? "Double" : "Single"}-sided
                <small>
                  {pricing.pages.length}{" "}
                  {pricing.pages.length === 1 ? "page" : "pages"} ·{" "}
                  {settings.copies} {settings.copies === 1 ? "copy" : "copies"}
                </small>
              </td>
              <td className="time-cell">
                {shortDate(createdAt)}
                <small>{time(createdAt)}</small>
              </td>
              <td className="amount-cell">{money(pricing.totalPaise)}</td>
              <td className="state-cell">
                <Status value={status} />
              </td>
              <td className="arrow-cell">
                <ChevronRight size={17} />
              </td>
            </tr>
          ),
        )}
      </tbody>
    </table>
  );
}

export default function Dashboard({ owner, onSignedOut, logout }) {
  const { shop } = useShop();
  const [tab, setTab] = useState("all");
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(initialLimit);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [updatedAt, setUpdatedAt] = useState(null);
  const pages = Math.max(1, Math.ceil((result?.count ?? 0) / limit));

  useEffect(() => {
    const previous = document.title;
    document.title = "PrintPilot · " + tabs.find(([key]) => key === tab)[1];
    return () => {
      document.title = previous;
    };
  }, [tab]);

  // A socket revocation can arrive before this tab receives its logout response.
  const logoutRequested = React.useRef(false);
  const expired = useCallback(() => {
    onSignedOut(
      logoutRequested.current
        ? "Signed out."
        : "Your session expired. Please sign in again.",
    );
  }, [onSignedOut]);
  const live = useLiveOrders(setRefresh, undefined, expired);

  useEffect(() => {
    if (tab === "settings") return;
    const controller = new AbortController();
    const query = new URLSearchParams({ scope: tab, page, limit });
    if (status) query.set("status", status);
    if (search.trim()) query.set("q", search.trim());
    setLoading(true);
    setError("");
    const timer = setTimeout(
      async () => {
        try {
          const data = await ordersApi("?" + query, {
            signal: controller.signal,
          });
          if (controller.signal.aborted) return;
          const last = Math.max(1, Math.ceil(data.count / limit));
          if (page > last) {
            setPage(last);
            return;
          }
          setResult(data);
          setUpdatedAt(Date.now());
        } catch (err) {
          if (controller.signal.aborted) return;
          if (err.status === 401) expired();
          else setError(err.message);
        } finally {
          if (!controller.signal.aborted) setLoading(false);
        }
      },
      search ? 250 : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [tab, status, page, limit, search, refresh, expired]);

  function navigate(key) {
    setTab(key);
    setStatus("");
    setSearch("");
    setNotice("");
    setError("");
    setPage(1);
  }

  async function signOut() {
    logoutRequested.current = true;
    setSigningOut(true);
    try {
      await logout();
      onSignedOut("Signed out.");
    } catch (err) {
      if (err.status === 401) expired();
      else {
        logoutRequested.current = false;
        setNotice("Sign out failed. Check the connection and try again.");
      }
    } finally {
      setSigningOut(false);
    }
  }

  function refreshList() {
    setRefresh((n) => n + 1);
  }

  const heading = tabs.find(([key]) => key === tab)[1];
  return (
    <div className="dashboard">
      <aside className="dash-side">
        <div className="brand">
          <span>
            <Printer size={21} />
          </span>
          PrintPilot
        </div>
        <div className="dash-shop">
          <Store size={18} />
          {shop.name}
        </div>
        <nav aria-label="Shop navigation">
          {tabs.map(([key, label, Icon]) => (
            <button
              key={key}
              aria-current={key === tab ? "page" : undefined}
              onClick={() => navigate(key)}
            >
              <Icon />
              {label}
              {key === "active" && !!result?.summary.active && (
                <b aria-hidden="true">{result.summary.active}</b>
              )}
            </button>
          ))}
        </nav>
        <div className="dash-owner">
          <a href="#">
            Customer page <ArrowUpRight size={16} />
          </a>
          <div className="owner-card">
            <span>{owner.name.slice(0, 1).toUpperCase()}</span>
            <div>
              <strong>{owner.name}</strong>
              <small>{owner.email}</small>
            </div>
          </div>
          <button onClick={signOut} disabled={signingOut}>
            <LogOut /> Sign out
          </button>
        </div>
      </aside>
      <main className="dash-main">
        <div className="dash-heading">
          <div>
            <h1>{heading}</h1>
            <p>
              {tab === "all"
                ? "All-time overview"
                : tab === "active"
                  ? "Pending, approved and ready for pickup"
                  : tab === "history"
                    ? "Collected and rejected orders"
                    : "Shop details and display preferences"}
              {updatedAt &&
                tab !== "settings" &&
                " · Updated " + time(updatedAt)}
              {tab !== "settings" && (
                <>
                  {" · "}
                  <span>{live.label}</span>
                </>
              )}
            </p>
            {live.retry && (
              <button onClick={live.retry}>Reconnect live updates</button>
            )}
          </div>
          {tab !== "settings" && (
            <button
              className="dash-refresh"
              disabled={loading}
              onClick={refreshList}
            >
              <RefreshCw /> Refresh
            </button>
          )}
        </div>
        {notice && (
          <div role="status" className="dash-notice">
            {notice}
            <button aria-label="Dismiss" onClick={() => setNotice("")}>
              ×
            </button>
          </div>
        )}
        {tab === "all" && <Summary data={result?.summary} />}
        {tab === "settings" ? (
          <Preferences
            owner={owner}
            limit={limit}
            setLimit={setLimit}
            expired={expired}
          />
        ) : (
          <section className="order-list">
            <div className="list-head">
              <h2>{titles[tab]}</h2>
              <div className="list-tools">
                <label className="dash-search">
                  <Search size={16} />
                  <input
                    type="search"
                    aria-label="Search orders"
                    placeholder="Filename or order ID"
                    maxLength={100}
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setPage(1);
                    }}
                  />
                </label>
                <select
                  aria-label="Filter status"
                  value={status}
                  onChange={(e) => {
                    setStatus(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">All statuses</option>
                  {queues[tab].map((key) => (
                    <option value={key} key={key}>
                      {orderLabels[key]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {loading ? (
              <p className="dash-empty" role="status">
                Loading orders…
              </p>
            ) : error ? (
              <div className="dash-empty" role="alert">
                {error}
                <button onClick={refreshList}>Retry</button>
              </div>
            ) : result?.items.length ? (
              <>
                <OrderTable orders={result.items} open={setSelected} />
                <div className="dash-pages">
                  <span>
                    {(page - 1) * limit + 1}–
                    {(page - 1) * limit + result.items.length} of {result.count}
                  </span>
                  <button
                    aria-label="Previous orders"
                    disabled={page <= 1}
                    onClick={() => setPage(page - 1)}
                  >
                    <ChevronLeft />
                  </button>
                  Page {page} of {pages}
                  <button
                    aria-label="Next orders"
                    disabled={page >= pages}
                    onClick={() => setPage(page + 1)}
                  >
                    <ChevronRight />
                  </button>
                </div>
              </>
            ) : (
              <div className="dash-empty">
                <Inbox size={32} />
                <strong>
                  {status || search
                    ? "No matching orders"
                    : "No orders here yet"}
                </strong>
                {status || search ? (
                  <button onClick={() => navigate(tab)}>Clear filters</button>
                ) : (
                  <p>
                    {tab === "history"
                      ? "Closed orders will appear here."
                      : "New customer orders will appear here."}
                  </p>
                )}
              </div>
            )}
          </section>
        )}
      </main>
      {selected && (
        <OrderDetails
          key={selected}
          reference={selected}
          revision={refresh}
          onExpired={expired}
          onClose={() => setSelected("")}
          onRefresh={refreshList}
          onUpdated={(order) => {
            setSelected("");
            setNotice(order.orderNumber + " · " + orderLabels[order.status]);
            refreshList();
          }}
        />
      )}
    </div>
  );
}
