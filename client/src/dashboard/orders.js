export async function ordersApi(
  path,
  { signal, update, document = false } = {},
) {
  const response = await fetch("/api/shopkeeper/orders" + path, {
    credentials: "same-origin",
    cache: "no-store",
    signal,
    method: update ? "PATCH" : "GET",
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
  return document ? response.arrayBuffer() : response.json();
}
