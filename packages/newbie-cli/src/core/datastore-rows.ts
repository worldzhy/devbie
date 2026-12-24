/**
 * The datastore checks `doctor` runs on a declaration's `services` rows: a
 * declared resource has a row at all, and the row tells `backup.sh` which
 * engine it backs up (ADR-093 D5, ADR-096 D1).
 */

import type { ValidatedDeclaration } from "@devbie/deploy-stack";

/**
 * One message per problem, phrased as a `doctor` finding.
 *
 * `postgres` ships with the framework's table, so it is expected on every host
 * whether or not `resources[]` names it; the rest are the host's declarations.
 */
export function datastoreRowFindings(declaration: ValidatedDeclaration, resources: readonly string[]): string[] {
  const findings: string[] = [];
  for (const key of new Set(["postgres", ...resources])) {
    const row = declaration.services[key];
    if (!row) {
      findings.push(
        `deploy/stack.yml defines no '${key}' row for the declared datastore resource; add it under services (ADR-096 D1).`,
      );
      continue;
    }
    if (!row.backupEngine) {
      findings.push(
        `deploy/stack.yml row '${key}' states no backupEngine; backup.sh discovers backup targets from it (ADR-093 D5).`,
      );
    }
  }
  return findings;
}
