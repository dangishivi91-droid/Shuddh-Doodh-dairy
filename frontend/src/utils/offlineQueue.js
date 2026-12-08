// Delivery changes made without network wait here and are sent when it returns.
const KEY = "sd_delivery_queue";

export function readQueue() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || [];
  } catch {
    return [];
  }
}

export function writeQueue(items) {
  localStorage.setItem(KEY, JSON.stringify(items));
}

// Later changes to the same delivery merge into one entry; the first "base" time is kept.
export function enqueue(owner, id, changes, base) {
  const items = readQueue();
  const found = items.find((i) => i.owner === owner && i.id === id);
  if (found) Object.assign(found.changes, changes);
  else items.push({ owner, id, changes: { ...changes }, base });
  writeQueue(items);
}

export const isNetworkError = (error) => error instanceof TypeError || !navigator.onLine;
