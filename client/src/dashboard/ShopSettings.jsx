import React, { useEffect, useRef, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { Download, QrCode } from "lucide-react";
import { useShop } from "../ShopContext.jsx";
import { shopSchema } from "../../../shared/shop.js";

function CustomerCode({ expired }) {
  const [link, setLink] = useState(undefined);
  const [failed, setFailed] = useState(false);
  const canvas = useRef(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/shopkeeper/customer-link", { signal: controller.signal })
      .then(async (response) => {
        if (response.status === 401) return expired();
        if (!response.ok) throw new Error();
        setLink((await response.json()).url);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [expired]);

  function download() {
    const anchor = document.createElement("a");
    anchor.download = "PrintPilot-customer.png";
    anchor.href = canvas.current.toDataURL("image/png");
    anchor.click();
  }

  const url = link || window.location.origin + "/";
  return (
    <div className="customer-code">
      <h2>
        <QrCode /> Customer QR code
      </h2>
      {failed ? (
        <p role="alert">Reopen Settings to retry loading the customer link.</p>
      ) : link === undefined ? (
        <p>Loading link…</p>
      ) : (
        <div className="code-layout">
          <QRCodeCanvas
            ref={canvas}
            value={url}
            size={768}
            marginSize={4}
            level="M"
            title="Customer order page"
          />
          <div>
            <strong>
              {link ? "Scan to place an order" : "Local preview only"}
            </strong>
            <p>
              {link
                ? "Connect the phone to the same trusted Wi-Fi. Use sample PDFs only."
                : "This address opens on this computer only. Start the phone demo to generate a scannable Wi-Fi link."}
            </p>
            <a href={url} target="_blank" rel="noreferrer">
              {url}
            </a>
            <button onClick={download}>
              <Download size={16} /> Download PNG
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function ShopSettings({ expired }) {
  const { shop, setShop } = useShop();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  async function save(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const paise = (name) => Math.round(Number(form.get(name)) * 100);
    const parsed = shopSchema.safeParse({
      name: form.get("name"),
      rates: { mono: paise("mono"), color: paise("color") },
    });
    setMessage("");
    setError("");
    if (!parsed.success) return setError("Check the shop name and both rates.");
    setBusy(true);
    try {
      const res = await fetch("/api/shopkeeper/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      if (res.status === 401) return expired();
      const result = await res.json();
      if (!res.ok) return setError(result.error || "Could not save settings.");
      setShop(result);
      setMessage("Shop settings saved. Existing orders keep their prices.");
    } catch {
      setError(
        "Could not confirm the changes. Check your connection and retry.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <form
        className="shop-editor"
        onSubmit={save}
        onChange={() => setMessage("")}
      >
        <label>
          Shop name
          <input
            name="name"
            required
            maxLength={48}
            defaultValue={shop.name}
            disabled={busy}
          />
        </label>
        {["mono", "color"].map((mode) => (
          <label key={mode}>
            {mode === "mono" ? "B&W" : "Colour"} per side (₹)
            <input
              name={mode}
              type="number"
              required
              min="0.01"
              max="1000"
              step="0.01"
              defaultValue={shop.rates[mode] / 100}
              disabled={busy}
            />
          </label>
        ))}
        <button className="primary" disabled={busy}>
          {busy ? "Saving…" : "Save shop settings"}
        </button>
        {error && <p role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
      </form>
      <CustomerCode expired={expired} />
    </>
  );
}
