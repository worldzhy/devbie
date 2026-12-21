/**
 * Types of the `deploy/stack.yml` declaration (devbie ADR-096) and of the
 * artifacts the renderer produces from it (ADR-097).
 *
 * The declaration is the only hand-written description of what runs on a host:
 * one row per service under `services:`, one entry per dependency edge under
 * `relations:`. Columns are a whitelist enforced by `deploy/stack.schema.json`
 * (ADR-096 D1), so an unknown column fails validation instead of being ignored.
 */

/** Every environment the declaration may carry values for (ADR-096 D2). */
export type EnvironmentName = "dev" | "staging" | "production";

/**
 * Environments that go through render → plan → apply. `dev` runs a local
 * compose and never renders a release artifact.
 */
export type ReleaseEnvironment = Exclude<EnvironmentName, "dev">;

/** Who may change a row: the framework (change patch) or the host (ADR-096 D2). */
export type RowOwner = "framework" | "host";

/** Where a row's image comes from before the release pins it to a digest. */
export type ImageCell = { build: string } | { pull: string };

/**
 * A release fact: one image cell, or one cell per environment when they differ.
 * The per-environment form must give all three environments (ADR-096 D2).
 */
export type ImageSource = ImageCell | { dev: ImageCell; staging: ImageCell; production: ImageCell };

/** What a row does to stored data when its image changes (ADR-096 D7). */
export type Migration = "prisma" | "forward-sql" | "none";

/** Anything the release pins an image for: a row, or a runtime image (ADR-099 D1). */
export interface ImageSourceBearer {
  image: ImageSource;
}

/** Compose restart policy; `"no"` marks a one-shot row (ADR-096 D8). */
export type RestartPolicy = "no" | "always" | "unless-stopped" | "on-failure";

/** Compose health probe; required on long-running rows, forbidden on one-shot rows. */
export interface Healthcheck {
  test: string[];
  interval?: string;
  timeout?: string;
  retries?: number;
  start_period?: string;
}

/** A row's resource limits, e.g. the open-file ceiling a datastore needs. */
export interface Ulimit {
  soft: number;
  hard: number;
}

/** One row of `services:`. */
export interface StackRow extends ImageSourceBearer {
  owner: RowOwner;
  migration?: Migration;
  restart?: RestartPolicy;
  command?: string[];
  env?: string[];
  volumes?: string[];
  limits?: { memory?: string };
  ulimits?: Record<string, Ulimit>;
  /** Container filesystem is read-only; writable paths are listed in `tmpfs`. */
  read_only?: boolean;
  tmpfs?: string[];
  /** Seconds the container gets between SIGTERM and SIGKILL, e.g. `30s`. */
  stopGrace?: string;
  healthcheck?: Healthcheck;
  activationGroup?: string;
  backupEngine?: string;
  ports?: string[];
}

/**
 * One entry of `runtimeImages:` (ADR-099 D1): an image that some row's code
 * creates at run time, so `compose.yml` cannot name it. It carries the same
 * `image` and `owner` columns as a row and no shape columns — the container's
 * shape is the creating code's decision, not a human's per environment.
 */
export interface RuntimeImage extends ImageSourceBearer {
  owner: RowOwner;
  activationGroup?: string;
}

/** The condition the dependent row waits for (ADR-096 D1, 2026-12-21 update record). */
export type RelationCondition = "started" | "healthy" | "completed";

/** One edge of `relations:`: `from` waits for `when` on `to`. */
export interface Relation {
  from: string;
  to: string;
  when: RelationCondition;
}

/**
 * A row that exits by design: `restart: "no"` is the only marker (ADR-096 D8).
 */
export function isOneShot(row: StackRow): boolean {
  return row.restart === "no";
}

// Type-level only: nothing can produce this property, so a declaration that did
// not go through `validateDeclaration` cannot be passed to the renderer or the
// planner (ADR-097 D3).
declare const validatedDeclaration: unique symbol;

/**
 * A declaration that passed schema and cross-row validation. Its columns are
 * defaults-filled (`migration` is `none` when omitted, `relations` and
 * `runtimeImages` are empty when omitted).
 */
export interface ValidatedDeclaration {
  readonly [validatedDeclaration]: true;
  readonly services: Readonly<Record<string, StackRow>>;
  readonly relations: readonly Relation[];
  readonly runtimeImages: Readonly<Record<string, RuntimeImage>>;
}

/** A file the release package carries; `content` is the exact bytes (ADR-097 D6). */
export interface RenderedFile {
  path: string;
  content: string;
}
