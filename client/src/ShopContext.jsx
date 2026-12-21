import React, { createContext, useContext, useEffect, useState } from "react";
import { defaultShop } from "../../shared/shop.js";

const ShopContext = createContext(null);
export const useShop = () => useContext(ShopContext);
export const customerOnly = !["localhost", "127.0.0.1", "[::1]"].includes(
  window.location.hostname,
);

export function ShopProvider({ children }) {
  const [shop, setShop] = useState(null);
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision((value) => value + 1);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/shop", { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!controller.signal.aborted) {
          setShop(data);
          setError(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    window.addEventListener("focus", refresh);
    return () => {
      controller.abort();
      window.removeEventListener("focus", refresh);
    };
  }, [revision]);

  return (
    <ShopContext.Provider
      value={{ shop: shop || defaultShop, setShop, refresh }}
    >
      {error && !shop ? (
        <main>
          <p role="alert">Could not load shop prices. Check the connection.</p>
          <button onClick={refresh}>Retry</button>
        </main>
      ) : shop ? (
        children
      ) : (
        <main>Loading shop…</main>
      )}
    </ShopContext.Provider>
  );
}
