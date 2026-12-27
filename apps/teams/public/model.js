/** Whether a workspace role may change shared content. */
export const canEdit = (role) => role === "owner" || role === "editor";

/** Whether a workspace role may change membership. */
export const canManageMembers = (role) => role === "owner";

/** The other person whose presentation a viewer can follow. */
export function activePresenter(presence, currentUser) {
  return presence.find((entry) => entry.presenting && entry.user !== currentUser) ?? null;
}

/** Read JSON and require an object, since registries and OTLP reject scalar input. */
export function jsonObject(text, name) {
  let value;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new Error(`${name} is not valid JSON. ${error instanceof Error ? error.message : ""}`.trim());
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${name} must be a JSON object.`);
  return value;
}

/** Normalize either a complete OTLP JSON object or its resourceSpans value. */
export function otlpBody(text) {
  const value = jsonObject(text, "The trace");
  return "resourceSpans" in value ? value : { resourceSpans: value };
}

/** Spans in start order, with a stable depth and children even when parents are absent. */
export function traceTree(spans) {
  const byId = new Map(spans.map((span) => [span.spanId, { ...span, children: [] }]));
  const roots = [];
  for (const span of byId.values()) {
    const parent = span.parentSpanId ? byId.get(span.parentSpanId) : null;
    // A malformed loop must never hide its spans or exhaust the render stack.
    let ancestor = parent;
    let depth = 0;
    while (ancestor && ancestor !== span && depth < 32) {
      ancestor = byId.get(ancestor.parentSpanId);
      depth++;
    }
    if (ancestor) span.partial = true;
    if (parent && !ancestor) parent.children.push(span);
    else roots.push(span);
  }
  const order = (left, right) => left.start - right.start || String(left.name).localeCompare(String(right.name));
  const sort = (items) => {
    items.sort(order);
    items.forEach((item) => sort(item.children));
  };
  sort(roots);
  return roots;
}

/** A short relative label for an ISO date. */
export function relativeTime(iso, now = Date.now()) {
  const elapsed = Math.max(0, now - Date.parse(iso));
  if (elapsed < 60_000) return "just now";
  if (elapsed < 3_600_000) return `${Math.floor(elapsed / 60_000)}m ago`;
  if (elapsed < 86_400_000) return `${Math.floor(elapsed / 3_600_000)}h ago`;
  return `${Math.floor(elapsed / 86_400_000)}d ago`;
}

/** A replay reveals an outcome only when the observed span has ended. */
export function spanPhase(span, time) {
  if (time < span.start) return "pending";
  if (time < span.start + span.duration) return "running";
  return span.failed ? "failed" : "finished";
}
