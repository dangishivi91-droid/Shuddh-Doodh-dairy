export const iso = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export const PERIODS = [
  ["today", "Today"], ["yesterday", "Yesterday"], ["week", "This week"],
  ["month", "This month"], ["prev", "Previous month"], ["custom", "Custom dates"],
];

// Weeks start on Monday.
export function periodRange(key) {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const day = (offset) => new Date(y, m, now.getDate() + offset);
  if (key === "today") return { from: iso(), to: iso() };
  if (key === "yesterday") return { from: iso(day(-1)), to: iso(day(-1)) };
  if (key === "week") return { from: iso(day(-((now.getDay() + 6) % 7))), to: iso() };
  if (key === "prev") return { from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)) };
  return { from: iso(new Date(y, m, 1)), to: iso() };
}
