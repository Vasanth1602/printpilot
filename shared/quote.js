import { z } from "zod";

export const maxBytes = 20 * 1024 * 1024;
export const maxPages = 200;
export const rates = { mono: 200, color: 500 }; // Paise per printed side
export const defaults = { range: "", copies: 1, mode: "mono", duplex: false };
export class InputError extends Error {}

const settingsSchema = z
  .object({
    range: z.string().max(1000).trim(),
    copies: z.number().int().min(1).max(20),
    mode: z.enum(["mono", "color"]),
    duplex: z.boolean(),
  })
  .strict();

// An empty range means all pages. Print each selected page once in document order.
export function selectPages(range, total) {
  if (!Number.isInteger(total) || total < 1 || total > maxPages) {
    throw new InputError("Choose a PDF with 1–200 pages.");
  }
  if (!range) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = new Set();
  for (const part of range.split(",")) {
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part.trim());
    if (!match) throw new InputError("Enter pages like 1-3, 5.");
    const start = Number(match[1]);
    const end = Number(match[2] ?? start);
    if (start < 1 || end < start || end > total) {
      throw new InputError(`Use ascending ranges between 1 and ${total}.`);
    }
    for (let i = start; i <= end; i++) pages.add(i);
  }
  return [...pages].sort((a, b) => a - b);
}

export function quote(totalPages, input, prices = rates) {
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success)
    throw new InputError("Check print settings and choose 1–20 copies.");
  const { range, copies, mode, duplex } = parsed.data;
  const pages = selectPages(range, totalPages);
  const sides = pages.length * copies;
  // Each copy starts on a fresh sheet, including after an odd page count.
  const sheets = (duplex ? Math.ceil(pages.length / 2) : pages.length) * copies;
  return {
    totalPages,
    pages,
    sides,
    sheets,
    unitPaise: prices[mode],
    totalPaise: sides * prices[mode],
  };
}
