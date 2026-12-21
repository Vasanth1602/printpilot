import React, { useEffect, useRef, useState } from "react";

// In PDF.js 6 the loading task owns the worker, even after the PDF opens.
export async function closePdf(doc) {
  if (doc) await doc.loadingTask.destroy();
}

export async function openPdf(data) {
  const [pdfjs, worker] = await Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({ data, isEvalSupported: false });
  try {
    return await task.promise;
  } catch (error) {
    await task.destroy();
    throw error;
  }
}

export function PdfPage({ doc, number, label }) {
  const canvas = useRef(null);
  const [state, setState] = useState("loading");

  useEffect(() => {
    let cancelled = false;
    let render;
    setState("loading");
    async function draw() {
      const page = await doc.getPage(number);
      if (cancelled) return;
      const size = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({
        scale: 1350 / Math.max(size.width, size.height),
      });
      const el = canvas.current;
      el.width = viewport.width;
      el.height = viewport.height;
      render = page.render({ canvasContext: el.getContext("2d"), viewport });
      await render.promise;
      if (!cancelled) setState("ready");
    }
    draw().catch(() => {
      if (!cancelled) setState("error");
    });
    return () => {
      cancelled = true;
      render?.cancel();
    };
  }, [doc, number]);

  return (
    <>
      {state === "loading" && <p>Loading page…</p>}
      {state === "error" && (
        <p role="alert">Preview unavailable for this page.</p>
      )}
      <canvas ref={canvas} hidden={state !== "ready"} aria-label={label} />
    </>
  );
}
