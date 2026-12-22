export const blockedPrintStates = ["reserved", "uncertain"];
export const printStates = [
  ...blockedPrintStates,
  "submitted",
  "verified_sent",
  "cleared_for_retry",
  "failed_before_dispatch",
];

export function nextPrint(history = []) {
  const last = history.at(-1);
  if (!last) return "initial";
  if (blockedPrintStates.includes(last.state)) return null;
  return ["submitted", "verified_sent"].includes(last.state)
    ? "reprint"
    : "retry";
}
