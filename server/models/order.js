import { Schema } from "mongoose";
import { printStates } from "../../shared/printing.js";
import { maxBytes, maxPages } from "../../shared/quote.js";
import { orderStatuses } from "../../shared/order-status.js";

// The demo owner and all customer submissions share this shop identifier.
export const DEMO_SHOP = "abc-xerox";

const orderSchema = new Schema(
  {
    shop: { type: String, required: true, default: DEMO_SHOP },
    orderNumber: { type: String, required: true, unique: true },
    // A random browser-generated token identifies both the submission and its
    // private receipt. Only a digest is kept in the database.
    tokenHash: { type: String, required: true, unique: true },
    requestHash: { type: String, required: true },
    status: {
      type: String,
      enum: orderStatuses,
      default: "PENDING",
      required: true,
    },
    rejectionReason: { type: String, maxlength: 240 },
    printAttempts: {
      default: undefined,
      type: [
        {
          _id: false,
          id: { type: String, required: true },
          intent: {
            type: String,
            enum: ["initial", "retry", "reprint"],
            required: true,
          },
          state: { type: String, enum: printStates, required: true },
          reservedAt: { type: Date, required: true },
          dispatchBy: { type: Date, required: true },
          reservedBy: { type: Schema.Types.ObjectId, required: true },
          updatedAt: Date,
          submittedAt: Date,
          resolvedAt: Date,
          resolvedBy: Schema.Types.ObjectId,
        },
      ],
    },
    statusHistory: [
      {
        _id: false,
        from: { type: String, enum: orderStatuses, required: true },
        to: { type: String, enum: orderStatuses, required: true },
        at: { type: Date, required: true },
        owner: {
          type: Schema.Types.ObjectId,
          ref: "Shopkeeper",
          required: true,
        },
      },
    ],
    document: {
      name: { type: String, required: true, maxlength: 200 },
      storageKey: { type: String, required: true },
      size: { type: Number, min: 1, max: maxBytes, required: true },
      expiresAt: { type: Date, required: true },
      removedAt: { type: Date, default: null },
    },
    settings: {
      copies: { type: Number, required: true, min: 1, max: 20 },
      duplex: { type: Boolean, required: true },
      mode: { type: String, required: true, enum: ["mono", "color"] },
      range: { type: String, default: "" },
      paperSize: { type: String, default: "A4", enum: ["A4"] },
    },
    // Preserve the computed price even if the shop changes its rates later.
    pricing: {
      totalPages: { type: Number, required: true, min: 1, max: maxPages },
      pages: { type: [Number], required: true },
      sheets: { type: Number, required: true, min: 1 },
      sides: { type: Number, required: true, min: 1 },
      unitPaise: { type: Number, required: true, min: 0 },
      totalPaise: { type: Number, required: true, min: 0 },
    },
  },
  { timestamps: true, versionKey: false, bufferCommands: false },
);

orderSchema.index({ shop: 1, status: 1, createdAt: -1 });
orderSchema.index({ shop: 1, createdAt: -1, _id: -1 });
orderSchema.index({ "document.removedAt": 1, "document.expiresAt": 1 });

export default orderSchema;
