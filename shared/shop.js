import { z } from "zod";
import { rates } from "./quote.js";

export const defaultShop = { name: "ABC Xerox Centre", rates };

// All prices crossing the API boundary are integer paise.
const price = z.number().int().min(1).max(100000);
export const shopSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1)
      .max(48)
      .regex(/^[^\u0000-\u001f\u007f]+$/),
    rates: z.object({ mono: price, color: price }).strict(),
  })
  .strict();
