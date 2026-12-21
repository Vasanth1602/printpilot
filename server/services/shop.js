import { database } from "../database.js";
import { DEMO_SHOP } from "../models/order.js";
import { defaultShop } from "../../shared/shop.js";

export async function readShop() {
  const { Shopkeeper } = await database();
  const owner = await Shopkeeper.findOne({ shop: DEMO_SHOP })
    .select("profile")
    .lean();
  // Older registrations have no profile until the first settings change.
  const profile = owner?.profile;
  if (!profile?.name) return defaultShop;
  return { name: profile.name, rates: profile.rates };
}
