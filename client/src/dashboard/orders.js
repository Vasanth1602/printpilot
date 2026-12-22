export async function ordersApi(
  path,
  { signal, update, document = false, method = update ? "PATCH" : "GET" } = {},
) {
  const response = await fetch("/api/shopkeeper/orders" + path, {
    credentials: "same-origin",
    cache: "no-store",
    signal,
    method,
    headers: update ? { "Content-Type": "application/json" } : {},
    body: update ? JSON.stringify(update) : undefined,
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const error = new Error(
      data.error || "Could not load orders. Please retry.",
    );
    error.status = response.status;
    throw error;
  }
  if (document) return response.arrayBuffer();
  const data = await response.json();
  if (method === "POST" && response.status !== 201) data.granted = false;
  return data;
}
