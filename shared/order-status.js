// Both sides use the same vocabulary. The API enforces every transition.
export const orderLabels = Object.freeze({
  PENDING: "Pending",
  APPROVED: "Approved",
  READY: "Ready",
  COLLECTED: "Collected",
  REJECTED: "Rejected",
});

export const orderStatuses = Object.keys(orderLabels);

export const transitions = {
  PENDING: ["APPROVED", "REJECTED"],
  APPROVED: ["READY", "REJECTED"],
  READY: ["COLLECTED"],
  COLLECTED: [],
  REJECTED: [],
};

export const queues = {
  all: orderStatuses,
  active: ["PENDING", "APPROVED", "READY"],
  history: ["COLLECTED", "REJECTED"],
};

export const receiptLabels = {
  PENDING: "Pending shop review",
  APPROVED: "Approved by the shop",
  READY: "Ready for collection",
  COLLECTED: "Collected",
  REJECTED: "Rejected by the shop",
};
