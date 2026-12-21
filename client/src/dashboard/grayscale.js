import {
  PDFDocument,
  PageSizes,
  pushGraphicsState,
  popGraphicsState,
  concatTransformationMatrix,
  drawObject,
} from "pdf-lib";
import { openPdf, closePdf } from "../PdfPage.jsx";

// Microsoft Print to PDF can ignore the QZ grayscale flag. Build a separate
// print copy whose image streams contain exactly one channel per pixel.
export async function grayscalePdf(bytes, pages) {
  const source = await openPdf(bytes);
  const canvas = document.createElement("canvas");
  try {
    const output = await PDFDocument.create();
    const [width, height] = PageSizes.A4;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    for (const number of pages) {
      const page = await source.getPage(number);
      const size = page.getViewport({ scale: 1 });
      const fit = Math.min(width / size.width, height / size.height);
      const viewport = page.getViewport({ scale: (fit * 200) / 72 });
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({
        canvasContext: context,
        viewport,
        intent: "print",
        background: "#fff",
      }).promise;
      const pixels = context.getImageData(
        0,
        0,
        canvas.width,
        canvas.height,
      ).data;
      const gray = new Uint8Array(canvas.width * canvas.height);
      for (let i = 0, j = 0; i < gray.length; i++, j += 4) {
        gray[i] = Math.round(
          0.299 * pixels[j] + 0.587 * pixels[j + 1] + 0.114 * pixels[j + 2],
        );
      }
      const image = output.context.flateStream(gray, {
        Type: "XObject",
        Subtype: "Image",
        ColorSpace: "DeviceGray",
        BitsPerComponent: 8,
        Width: canvas.width,
        Height: canvas.height,
      });
      const sheet = output.addPage(PageSizes.A4);
      const key = sheet.node.newXObject("Gray", output.context.register(image));
      const w = size.width * fit,
        h = size.height * fit;
      sheet.pushOperators(
        pushGraphicsState(),
        concatTransformationMatrix(
          w,
          0,
          0,
          h,
          (width - w) / 2,
          (height - h) / 2,
        ),
        drawObject(key),
        popGraphicsState(),
      );
      page.cleanup();
    }
    return await output.save();
  } finally {
    canvas.width = canvas.height = 0;
    await closePdf(source);
  }
}
