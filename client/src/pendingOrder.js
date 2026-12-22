const key = "printpilot:pending-order";

function readToken() {
  try {
    const value = window.sessionStorage.getItem(key);
    if (value && /^[a-f0-9]{64}$/.test(value)) return value;
    if (value !== null) window.sessionStorage.removeItem(key);
  } catch {
    // Storage can be blocked by browser privacy settings.
  }
  return null;
}

// One instance per OrderFlow. Never persist the PDF or the customer's settings.
export function createPendingOrder() {
  let current = readToken();
  return {
    get token() {
      return current;
    },
    begin() {
      current ??= Array.from(
        crypto.getRandomValues(new Uint8Array(32)),
        (byte) => byte.toString(16).padStart(2, "0"),
      ).join("");
      try {
        window.sessionStorage.setItem(key, current);
        return { token: current, stored: true };
      } catch {
        return { token: current, stored: false };
      }
    },
    clear(token) {
      if (!token || token !== current) return;
      current = null;
      try {
        if (window.sessionStorage.getItem(key) === token)
          window.sessionStorage.removeItem(key);
      } catch {
        // The in-memory copy has already been cleared.
      }
    },
  };
}
