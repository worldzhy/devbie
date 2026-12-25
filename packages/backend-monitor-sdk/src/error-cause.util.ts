/** Maximum number of `cause` links serialized into the `cause` text field. */
const MAX_CAUSE_DEPTH = 4;

/** Human-readable type name for an arbitrary thrown value. */
function causeType(value: unknown): string {
  return value instanceof Error ? (value.constructor?.name ?? "Error") : "UnknownError";
}

/** Human-readable message for an arbitrary thrown value. */
function causeMessage(value: unknown): string {
  return value instanceof Error ? value.message : String(value);
}

/**
 * Formats an `Error.cause` chain as `Type: message <- Type: message ...`.
 *
 * The chain is bounded (depth, cycle-safe) so a self-referencing cause can
 * never hang the reporter; non-Error causes are stringified. Returns undefined
 * when there is no cause to report.
 */
export function describeErrorCause(error: unknown): string | undefined {
  if (!(error instanceof Error)) return undefined;
  const parts: string[] = [];
  const seen = new Set<unknown>();
  let current: unknown = (error as { cause?: unknown }).cause;
  while (current !== undefined && current !== null && parts.length < MAX_CAUSE_DEPTH && !seen.has(current)) {
    seen.add(current);
    parts.push(`${causeType(current)}: ${causeMessage(current)}`);
    current = current instanceof Error ? (current as { cause?: unknown }).cause : undefined;
  }
  return parts.length > 0 ? parts.join(" <- ") : undefined;
}
