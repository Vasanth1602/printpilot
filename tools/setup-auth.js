// One-time local setup for the single PrintPilot shop. No database access.
import { randomBytes } from "node:crypto";
import { appendFile, readFile } from "node:fs/promises";
import { parseEnv } from "node:util";

const envFile = new URL("../.env", import.meta.url);
let original = "";
try {
  original = await readFile(envFile, "utf8");
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}

const existing = parseEnv(original);
const additions = [];
for (const [key, length] of [
  ["JWT_SECRET", 32],
  ["SHOP_SETUP_CODE", 12],
]) {
  if (existing[key] !== undefined) {
    if (existing[key].trim().length < length) {
      throw new Error(
        key +
          " in .env is empty or too short. Remove that line and run setup again.",
      );
    }
    continue;
  }
  const value = randomBytes(length).toString("hex");
  additions.push(key + "=" + value);
}

if (additions.length) {
  const prefix = original && !original.endsWith("\n") ? "\n" : "";
  await appendFile(envFile, prefix + additions.join("\n") + "\n", {
    mode: 0o600,
  });
  console.log(
    "Added missing authentication settings to .env. Restart the server.",
  );
} else {
  console.log("Authentication settings already exist. No changes made.");
}
const code = additions.find((line) => line.startsWith("SHOP_SETUP_CODE="));
if (code) {
  console.log(
    "Private shop setup code (first registration only):",
    code.split("=")[1],
  );
} else {
  console.log(
    "Use the existing SHOP_SETUP_CODE from .env for first registration.",
  );
}
console.log("Keep .env, the setup code and terminal screenshots private.");
