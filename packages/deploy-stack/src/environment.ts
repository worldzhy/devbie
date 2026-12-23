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

/**
 * The version of the release facts CI hands the CLI (ADR-103 D4).
 *
 * The facts are generated and consumed inside one run, so v1 — which pins a
 * digest and nothing else — is refused rather than read as v2 with empty
 * identities (ADR-103 D4b): a release whose list cannot name where an image came
 * from is not a smaller release, it is an unreadable one.
 */
export const RELEASE_FACTS_SCHEMA_VERSION = 2;

/** An image CI built: the reference plus the source repository and commit behind it (ADR-103 D4). */
export interface BuiltImage {
  /** `<repository>@sha256:<64 hex>`, the reference a row pins (ADR-100 D2). */
  reference: string;
  /** The source repository that built it, e.g. `nightwatch-backend`. */
  repository: string;
  /** The commit that repository was at. */
  commit: string;
}

/** An upstream image: the digest CI resolved and the version upstream publishes (ADR-103 D4). */
export interface PulledImage {
  reference: string;
  /** `org.opencontainers.image.version`; null when upstream publishes none. */
  version: string | null;
}

/** One image namespace: our own builds, and the upstream images a row pulls. */
export interface ImageFacts {
  /** Keyed by the name in a row's `build:`. */
  built: Record<string, BuiltImage>;
  /** Keyed by the reference in a row's `pull:`. */
  pulled: Record<string, PulledImage>;
}

/** What the release package pins: one resolved image per source, with the identity behind it. */
export interface ReleaseFacts {
  schemaVersion: typeof RELEASE_FACTS_SCHEMA_VERSION;
  images: ImageFacts;
  /** The same two maps for `runtimeImages:` entries, which compose cannot name (ADR-099 D2). */
  runtimeImages: ImageFacts;
  /**
   * Migrations the images carry, read from the build context by CI (ADR-098 D8).
   * The instance subtracts the ones the database already applied.
   */
  migrations: { postgres: string[]; clickhouse: string[] };
}

/**
 * A row ships when it belongs to no activation group, or to one the environment
 * activates. `runtimeImages:` entries follow the same rule (ADR-099 D7).
 */
export function isActiveRow(row: { activationGroup?: string }, environment: EnvironmentIdentity): boolean {
  return row.activationGroup === undefined || environment.activeGroups.includes(row.activationGroup);
}
