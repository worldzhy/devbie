/**
 * The canonical form both sides hash (devbie ADR-101 D3).
 *
 * `releaseId` is the digest of a bundle's own file list, and the instance
 * recomputes it with `jq -S -c`; sorted keys and no whitespace are what makes
 * the two spellings the same bytes. It is also how this package compares two
 * parsed compose values without caring about key order.
 */

/** JSON with sorted keys and no whitespace: the form both sides hash. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}
