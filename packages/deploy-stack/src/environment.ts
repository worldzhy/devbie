/**
 * The inputs rendering needs besides the declaration (devbie ADR-097 D3).
 *
 * Both are values, not paths: the caller reads `environments/<env>/env.config.json`
 * and the release package, the library only computes (ADR-097 D2).
 */

import type { ReleaseEnvironment } from "./declaration";

/** The environment identity of `deploy/environments/<env>/env.config.json` (ADR-091). */
export interface EnvironmentIdentity {
  /** Which cell of a per-environment column to read, and which environment is being released. */
  name: ReleaseEnvironment;
  /** Compose project name: every container, network and volume is prefixed with it. */
  appName: string;
  /** The site domain the edge answers for. */
  domain: string;
  /** The ACME account address the edge registers with. */
  acmeEmail: string;
  /** The activation groups this environment runs; rows of other groups do not ship (ADR-096 D3). */
  activeGroups: string[];
  /** Whether a plan that changes a row needs a human approval (ADR-094). */
  approvalRequired: boolean;
}

/** What the release package pins: one resolved digest reference per image source. */
export interface ReleaseFacts {
  images: {
    /** Keyed by the name in a row's `build:` — CI built it for this release. */
    built: Record<string, string>;
    /** Keyed by the reference in a row's `pull:` — upstream, resolved to a digest. */
    pulled: Record<string, string>;
  };
  /**
   * The same two maps for `runtimeImages:` entries, which compose cannot name
   * (ADR-099 D2). Absent means the release package pins no runtime image.
   */
  runtimeImages?: {
    built: Record<string, string>;
    pulled: Record<string, string>;
  };
  /**
   * Migrations the images carry, read from the build context by CI (ADR-098 D8).
   * The instance subtracts the ones the database already applied.
   */
  migrations?: { postgres?: string[]; clickhouse?: string[] };
}

/**
 * A row ships when it belongs to no activation group, or to one the environment
 * activates. `runtimeImages:` entries follow the same rule (ADR-099 D7).
 */
export function isActiveRow(row: { activationGroup?: string }, environment: EnvironmentIdentity): boolean {
  return row.activationGroup === undefined || environment.activeGroups.includes(row.activationGroup);
}
