/**
 * `planRelease`: state what a release would change, as a value that can be
 * approved and later compared with what runs (devbie ADR-094, ADR-096 D6, ADR-097 D3).
 *
 * The plan is content-addressed: `planId` is the SHA-256 of its canonical JSON,
 * so the plan that was approved and the plan that is applied cannot be two
 * different documents. Deciding *whether* a plan may execute is `apply`'s job
 * and does not live in this package (ADR-097 D3).
 */

import { createHash } from "node:crypto";

import { isOneShot, type ReleaseEnvironment, type ValidatedDeclaration } from "./declaration";
import { isActiveRow, type EnvironmentIdentity, type ReleaseFacts } from "./environment";
import { resolveImage } from "./image";
import { renderEnvironment } from "./render-environment";
import type { DeclarationIssue } from "./validate-declaration";

/** What the instance observes before releasing (ADR-094 D5). */
export interface ObservedState {
  /** Service name → digest reference of the container that runs now. */
  images: Record<string, string>;
  /** Service name → `com.docker.compose.config-hash` label of the running container. */
  configHashes: Record<string, string>;
  /** Service name → `docker compose config --hash` of the shipped artifacts. */
  expectedConfigHashes: Record<string, string>;
  /** Migrations the new images carry and the databases have not applied yet. */
  migrations: { postgres: string[]; clickhouse: string[] };
  /** Keys the environment secret holds; the plan fails when they do not match the rows. */
  secretKeys: string[];
}

/** What the plan claims about one service. */
export type ReleaseAction = "create" | "recreate" | "run" | "remove";

/** The plan document (`schemaVersion: 1`), as ADR-094 fixes it. */
export interface ReleasePlan {
  schemaVersion: 1;
  planId: string;
  environment: ReleaseEnvironment;
  createdAt: string;
  expiresAt: string;
  approvalRequired: boolean;
  artifacts: { digest: string; files: { path: string; sha256: string }[] };
  images: { service: string; from: string | null; to: string }[];
  services: { service: string; action: ReleaseAction }[];
  migrations: { postgres: string[]; clickhouse: string[] };
  env: { key: string; services: string[] }[];
}

/** A plan is sealed with the moment it was issued; nothing here reads a clock. */
export interface PlanOptions {
  /** ISO-8601 instant the plan was issued. */
  issuedAt: string;
  /** Validity window; ADR-094 defaults it to one hour. */
  ttlSeconds?: number;
}

export type PlanResult = { ok: true; plan: ReleasePlan } | { ok: false; issues: DeclarationIssue[] };

const DEFAULT_TTL_SECONDS = 3600;

function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/** JSON with sorted keys and no whitespace: the form both sides hash. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

function action(
  row: ValidatedDeclaration["services"][string],
  service: string,
  observed: ObservedState,
): ReleaseAction | undefined {
  const running = observed.configHashes[service];
  if (isOneShot(row)) return "run";
  if (running === undefined) return "create";
  return running === observed.expectedConfigHashes[service] ? undefined : "recreate";
}

/**
 * Compare the declaration's environment against what the instance reports, and
 * seal the difference into a plan. Fails rather than degrade: a plan is read as
 * the approval basis, so an incomplete one is worse than none (ADR-094 D2).
 */
export function planRelease(
  declaration: ValidatedDeclaration,
  environment: EnvironmentIdentity,
  release: ReleaseFacts,
  observed: ObservedState,
  options: PlanOptions,
): PlanResult {
  const artifacts = renderEnvironment(declaration, environment, release);
  if (!artifacts.ok) return artifacts;

  const issues: DeclarationIssue[] = [];
  const rows: Record<string, ValidatedDeclaration["services"][string]> = {};
  for (const [name, row] of Object.entries(declaration.services)) {
    if (isActiveRow(row, environment)) rows[name] = row;
  }

  const files = artifacts.files.map((file) => ({ path: file.path, sha256: sha256(file.content) }));

  const images: ReleasePlan["images"] = [];
  const services: ReleasePlan["services"] = [];
  for (const service of Object.keys(rows).sort()) {
    const to = resolveImage(rows[service], environment, release) as string;
    const from = observed.images[service] ?? null;
    if (from !== to) images.push({ service, from, to });

    const next = action(rows[service], service, observed);
    if (next) services.push({ service, action: next });
  }
  for (const service of Object.keys(observed.configHashes).sort()) {
    if (rows[service] === undefined) services.push({ service, action: "remove" });
  }

  const readers = new Map<string, string[]>();
  for (const service of Object.keys(rows).sort()) {
    for (const key of rows[service].env ?? []) {
      readers.set(key, [...(readers.get(key) ?? []), service]);
    }
  }
  const declared = new Set(readers.keys());
  const provided = new Set(observed.secretKeys);
  for (const key of [...declared].sort()) {
    if (provided.has(key)) continue;
    issues.push({
      path: `env.${key}`,
      message: `is declared by ${readers.get(key)?.join(", ")} but the environment secret does not provide it`,
    });
  }
  for (const key of [...provided].sort()) {
    if (declared.has(key)) continue;
    issues.push({ path: `env.${key}`, message: "is in the environment secret but no row declares it" });
  }

  if (Number.isNaN(Date.parse(options.issuedAt))) {
    issues.push({ path: "", message: `issuedAt is not an ISO-8601 instant: ${options.issuedAt}` });
  }
  if (issues.length > 0) return { ok: false, issues };

  const ttl = options.ttlSeconds ?? DEFAULT_TTL_SECONDS;
  const plan: Omit<ReleasePlan, "planId"> = {
    schemaVersion: 1,
    environment: environment.name,
    createdAt: options.issuedAt,
    expiresAt: new Date(Date.parse(options.issuedAt) + ttl * 1000).toISOString(),
    approvalRequired:
      environment.approvalRequired ||
      services.some(
        ({ service, action: next }) => (next === "create" || next === "recreate") && rows[service].migration !== "none",
      ),
    artifacts: { digest: sha256(canonicalJson({ files })), files },
    images,
    services,
    migrations: {
      postgres: [...observed.migrations.postgres].sort(),
      clickhouse: [...observed.migrations.clickhouse].sort(),
    },
    env: [...readers.keys()].sort().map((key) => ({ key, services: readers.get(key) as string[] })),
  };

  return { ok: true, plan: { ...plan, planId: sha256(canonicalJson(plan)) } };
}
