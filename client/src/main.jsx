import React, { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Printer,
  Store,
  UploadCloud,
  FileText,
  ChevronLeft,
  ChevronRight,
  X,
  ArrowRight,
  Minus,
  Plus,
  LockKeyhole,
  Check,
  Copy,
  File,
  CircleCheck,
  SlidersHorizontal,
} from "lucide-react";
import "@fontsource-variable/inter";
import "./style.css";
import {
  defaults,
  maxBytes,
  maxPages,
  quote,
  rates,
} from "../../shared/quote.js";

const money = (paise) => "₹" + (paise / 100).toLocaleString("en-IN");
const plural = (n, word) => n + " " + word + (n === 1 ? "" : "s");

function Choices({ label, options, value, onChange, disabled }) {
  return (
    <fieldset disabled={disabled}>
      <legend>{label}</legend>
      <div className="choices">
        {options.map(([key, text, icon]) => (
          <button
            key={String(key)}
            aria-pressed={value === key}
            onClick={() => onChange(key)}
          >
            {icon}
            {text}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

async function readPdf(file) {
  if (!file || !/\.pdf$/i.test(file.name)) throw Error("Choose a PDF file.");
  if (file.size > maxBytes) throw Error("Choose a PDF up to 20 MB.");
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = (
    await import("pdfjs-dist/build/pdf.worker.min.mjs?url")
  ).default;
  const task = pdfjs.getDocument({
    data: await file.arrayBuffer(),
    isEvalSupported: false,
  });
  try {
    const doc = await task.promise;
    if (doc.numPages > maxPages || !doc.numPages) throw Error("Page limit");
    return { file, count: doc.numPages, doc };
  } catch (e) {
    await task.destroy();
    throw Error(
      e.name === "PasswordException"
        ? "Please remove the PDF password first."
        : "Choose a readable PDF with 1–200 pages.",
    );
  }
}

function Preview({ pdf }) {
  const [page, setPage] = useState(1);
  const [error, setError] = useState(false);
  const canvas = useRef();
  React.useEffect(() => {
    let cancelled = false,
      render;
    setError(false);
    pdf.doc
      .getPage(page)
      .then((source) => {
        if (cancelled) return;
        const viewport = source.getViewport({
          scale:
            1000 /
            Math.max(
              ...[
                source.view[2] - source.view[0],
                source.view[3] - source.view[1],
              ],
            ),
        });
        const el = canvas.current;
        el.width = viewport.width;
        el.height = viewport.height;
        render = source.render({
          canvasContext: el.getContext("2d"),
          viewport,
        });
        return render.promise;
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
      render?.cancel();
    };
  }, [pdf, page]);
  return (
    <div className="preview">
      {error ? (
        <p>Preview unavailable</p>
      ) : (
        <canvas ref={canvas} aria-label={"Original page " + page} />
      )}
      <div className="nav">
        <button
          aria-label="Previous page"
          disabled={page === 1}
          onClick={() => setPage(page - 1)}
        >
          <ChevronLeft />
        </button>
        {page} / {pdf.count}
        <button
          aria-label="Next page"
          disabled={page === pdf.count}
          onClick={() => setPage(page + 1)}
        >
          <ChevronRight />
        </button>
      </div>
    </div>
  );
}

function App() {
  const [pdf, setPdf] = useState(null);
  const [busy, setBusy] = useState("");
  const [drag, setDrag] = useState(false);
  const [settings, setSettings] = useState(defaults);
  const [custom, setCustom] = useState(false);
  const [error, setError] = useState("");
  const [verified, setVerified] = useState(null);
  const fileInput = useRef();
  const dialog = useRef();
  function change(patch) {
    setError("");
    setSettings({ ...settings, ...patch });
  }
  async function load(file, sample = false) {
    if (busy || pdf) return;
    setBusy("Opening PDF…");
    setError("");
    try {
      if (sample) {
        const res = await fetch("/api/sample.pdf");
        if (!res.ok) throw Error("Sample unavailable. Try again.");
        file = new window.File([await res.blob()], "PrintPilot-sample.pdf", {
          type: "application/pdf",
        });
      }
      setPdf(await readPdf(file));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  }
  let estimate, invalid;
  if (pdf) {
    try {
      if (custom && !settings.range.trim())
        throw Error("Enter your page selection.");
      estimate = quote(pdf.count, settings);
    } catch (e) {
      invalid = e.message;
    }
  }
  async function review() {
    setBusy("Checking quote…");
    setError("");
    try {
      const data = new FormData();
      data.append("document", pdf.file);
      data.append("settings", JSON.stringify(settings));
      const res = await fetch("/api/quote", { method: "POST", body: data });
      const result = await res.json();
      if (!res.ok) throw Error(result.error);
      setVerified(result);
      dialog.current.showModal();
    } catch (e) {
      setError(e.message || "Could not verify quote. Please retry.");
    } finally {
      setBusy("");
    }
  }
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
            <Store size={17} /> ABC Xerox Centre <b>Demo</b>
          </div>
        </div>
      </header>
      <main>
        <h1>Get a print quote</h1>
        <p className="lead">
          Choose your PDF and print settings to see the cost before you print.
        </p>
        <div className="grid">
          <section>
            <h2>
              <FileText /> Document
            </h2>
            {!pdf ? (
              <>
                <div
                  className={"drop " + (drag ? "drag" : "")}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDrag(true);
                  }}
                  onDragLeave={() => setDrag(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDrag(false);
                    load(e.dataTransfer.files[0]);
                  }}
                >
                  <span className="upload">
                    <UploadCloud size={34} />
                  </span>
                  <strong>Drop your PDF here</strong>
                  <p>Up to 20 MB · 200 pages</p>
                  <button
                    className="primary choose"
                    disabled={!!busy}
                    onClick={() => fileInput.current.click()}
                  >
                    {busy || "Choose PDF"}
                  </button>
                  <input
                    ref={fileInput}
                    type="file"
                    hidden
                    accept=".pdf"
                    onChange={(e) => {
                      if (e.target.files[0]) load(e.target.files[0]);
                      e.target.value = "";
                    }}
                  />
                </div>
                <button
                  className="sample"
                  disabled={!!busy}
                  onClick={() => load(null, true)}
                >
                  <FileText /> Try a sample PDF <ArrowRight />
                </button>
              </>
            ) : (
              <>
                <div className="filename">
                  <strong>{pdf.file.name}</strong>
                  {plural(pdf.count, "page")}
                  <button
                    aria-label="Remove PDF"
                    disabled={!!busy}
                    onClick={() => {
                      pdf.doc.destroy();
                      setPdf(null);
                      setCustom(false);
                      change({ range: "" });
                    }}
                  >
                    <X />
                  </button>
                </div>
                <Preview pdf={pdf} />
              </>
            )}
            <p className="note">
              <LockKeyhole /> The local server checks your PDF in memory and
              saves no copy.
            </p>
          </section>
          <section>
            <h2>
              <SlidersHorizontal /> Print settings <small>A4</small>
            </h2>
            <Choices
              label="Pages"
              disabled={!!busy}
              value={custom}
              options={[
                [false, "All pages"],
                [true, "Custom range"],
              ]}
              onChange={(v) => {
                setCustom(v);
                change({ range: "" });
              }}
            />
            {custom && (
              <input
                autoFocus
                aria-label="Page range"
                placeholder="e.g. 1-3, 5"
                maxLength={1000}
                disabled={!!busy}
                value={settings.range}
                onChange={(e) => change({ range: e.target.value })}
              />
            )}
            {invalid && <div role="alert">{invalid}</div>}
            <Choices
              label="Colour"
              disabled={!!busy}
              value={settings.mode}
              onChange={(mode) => change({ mode })}
              options={Object.entries(rates).map(([key, price]) => [
                key,
                (key === "mono" ? "B&W" : "Colour") + " · " + money(price),
                <i className={key} />,
              ])}
            />
            <Choices
              label="Sides"
              disabled={!!busy}
              value={settings.duplex}
              onChange={(duplex) => change({ duplex })}
              options={[
                [false, "Single-sided", <File />],
                [true, "Double-sided", <Copy />],
              ]}
            />
            <div className="copies">
              Copies{" "}
              <div className="counter">
                <button
                  aria-label="Remove copy"
                  disabled={!!busy || settings.copies <= 1}
                  onClick={() => change({ copies: settings.copies - 1 })}
                >
                  <Minus />
                </button>
                {settings.copies}
                <button
                  aria-label="Add copy"
                  disabled={!!busy || settings.copies >= 20}
                  onClick={() => change({ copies: settings.copies + 1 })}
                >
                  <Plus />
                </button>
              </div>
            </div>
            <div className="total">
              <div>
                Estimated total
                <p>
                  {estimate
                    ? plural(estimate.sides, "printed side") +
                      " · " +
                      plural(estimate.sheets, "sheet")
                    : "Prices are per printed side"}
                </p>
              </div>
              <output>{estimate ? money(estimate.totalPaise) : "—"}</output>
            </div>
            <button
              className="primary"
              disabled={!estimate || !!busy}
              onClick={review}
            >
              {busy === "Checking quote…" ? busy : "Review quote"}
              <ArrowRight />
            </button>
          </section>
        </div>
        {error && (
          <div role="alert" className="error">
            {error}
          </div>
        )}
      </main>
      <dialog ref={dialog} aria-label="Print quote">
        {verified && (
          <>
            <h2>
              <CircleCheck /> Quote verified
            </h2>
            <h1>{money(verified.totalPaise)}</h1>
            <p>
              {plural(verified.sides, "printed side")} ×{" "}
              {money(verified.unitPaise)} · {plural(verified.sheets, "sheet")}
            </p>
            <p>
              {settings.duplex ? "Double-sided" : "Single-sided"} ·{" "}
              {settings.mode === "mono" ? "Black & white" : "Colour"} · A4
            </p>
            <p>This is a quote only. No print job has been sent.</p>
            <button className="primary" onClick={() => dialog.current.close()}>
              <Check /> Done
            </button>
          </>
        )}
      </dialog>
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
