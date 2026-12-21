import { Schema } from "mongoose";
import { DEMO_SHOP } from "./order.js";

const shopkeeperSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    passwordHash: { type: String, required: true, select: false },
    // Only one owner can claim the demo shop, even for concurrent signups.
    shop: { type: String, required: true, default: DEMO_SHOP, unique: true },
    profile: {
      name: String,
      rates: { mono: Number, color: Number },
    },
    sessionId: { type: String, default: null, select: false },
  },
  { timestamps: true, versionKey: false, bufferCommands: false },
);

export default shopkeeperSchema;
