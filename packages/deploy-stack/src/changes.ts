/**
 * The approval list of a release (devbie ADR-103).
 *
 * One entry per input whose identity moved, read as "this input changed, and
 * this is what it touches". The list is ordered by how hard a change is to undo
 * (ADR-103 D2) rather than by execution order, because the reader is deciding
 * whether to approve, not replaying the deploy. Numbers are positions: an entry
 * is `index + 1` once the list is in this order, so nothing here numbers them.
 *
 * Everything is derived from values the caller already holds — the manifest the
 * bundle carries, the facts CI published, the declaration they were rendered
 * from, and the same three for the release being observed. No I/O, no clock.
 */

import { parse as parseYaml } from "yaml";

import { canonicalJson } from "./canonical-json";
import type { StackRow, ValidatedDeclaration } from "./declaration";
import type { BuiltImage, PulledImage, ReleaseFacts } from "./environment";
import type { ReleaseManifest } from "./release";

export type ReleaseChangeKind = "migration" | "image" | "repository" | "env" | "config";

export type ReleaseChangeOperation = "add" | "update" | "remove";

/**
 * One entry of the approval list: the input that changed, its identity on both
 * sides, and the artifacts it touches (ADR-103 D1).
 */
export interface ReleaseChange {
  kind: ReleaseChangeKind;
  /** Engine name, upstream image name, repository, env key or service. */
  subject: string;
  operation: ReleaseChangeOperation;
  /** Identity, not a digest: version, commit, migration name, key name. `null` = absent or unknown. */
  from: string | null;
  to: string | null;
  /** Both digests of an upstream image: the unreadable side of the same fact (ADR-103 D4). */
  digestFrom: string | null;
  digestTo: string | null;
  /** The artifacts that change; the two arrays are mutually exclusive (ADR-103 D1). */
  targets: { images: string[]; services: string[] };
}

/** How much of the declaration and the facts the list above surveyed (ADR-103 D3). */
export interface ReleaseCoverage {
  /** Distinct source repositories behind the built images. */
  codeRepositories: number;
  /** Distinct upstream references the facts pin. */
  upstreamImages: number;
  /** Shipped rows that name a `backupEngine`. */
  datastores: number;
  /** Env keys the shipped rows read. */
  envKeys: number;
  /** Declared shape columns across the shipped rows. */
  configFields: number;
}

/** What the list is computed from: the release being previewed, and the one it is read against. */
export interface ReleaseChangeInput {
  declaration: ValidatedDeclaration;
  facts: ReleaseFacts;
  manifest: ReleaseManifest;
  /** The bundle's own `compose.yml`. */
  compose: string;
  /** The release being observed. Absent means there is nothing to compare against (ADR-103 D4c). */
  previous?: { manifest: ReleaseManifest; facts: ReleaseFacts | undefined; compose: string };
}

/** The read order: the harder a change is to undo, the earlier it appears (ADR-103 D2). */
const KIND_ORDER: readonly ReleaseChangeKind[] = ["migration", "image", "repository", "env", "config"];

/**
 * The declaration columns `configFields` counts (ADR-103 D3): the shape a human
 * wrote, minus `image` (the image kinds carry it), `migration` (the migration
 * kind does) and `activationGroup` (a selector, not configuration).
 */
const CONFIG_COLUMNS: readonly (keyof StackRow)[] = [
  "command",
  "env",
  "volumes",
  "healthcheck",
  "restart",
  "ports",
  "backupEngine",
  "ulimits",
  "read_only",
  "tmpfs",
  "limits",
  "stopGrace",
];

/** Compose keys no `config` entry reports: the image kinds own `image`, the env kind owns `environment`. */
const NOT_CONFIG = new Set(["image", "environment"]);

/** Locale-independent ordering: the list must be identical on every runner. */
function compare(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function change(
  kind: ReleaseChangeKind,
  subject: string,
  operation: ReleaseChangeOperation,
  from: string | null,
  to: string | null,
  services: readonly string[],
): ReleaseChange {
  return {
    kind,
    subject,
    operation,
    from,
    to,
    digestFrom: null,
    digestTo: null,
    targets: { images: [], services: [...services] },
  };
}

/** Which engine's migrations a row applies, from the `migration` column (ADR-096 D7). */
function engineOf(row: StackRow): "postgres" | "clickhouse" | null {
  if (row.migration === "prisma") return "postgres";
  if (row.migration === "forward-sql") return "clickhouse";
  return null;
}

function sameList(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

/**
 * Migrations the release adds. Additions only: a migration is applied forward and
 * never taken back, so an entry saying "removed" would suggest an undo that does
 * not exist (ADR-103 D2).
 */
function migrationChanges(input: ReleaseChangeInput): ReleaseChange[] {
  const shipped = new Set(input.manifest.images.map((entry) => entry.service));
  const changes: ReleaseChange[] = [];
  for (const engine of ["postgres", "clickhouse"] as const) {
    const before = input.previous?.manifest.migrations[engine] ?? [];
    const services = Object.keys(input.declaration.services)
      .filter((name) => shipped.has(name) && engineOf(input.declaration.services[name]) === engine)
      .sort(compare);
    const added = input.manifest.migrations[engine].filter((migration) => !before.includes(migration));
    for (const name of added.sort(compare)) changes.push(change("migration", engine, "add", null, name, services));
  }
  return changes;
}

/** The upstream image name a `pull:` reference names: `clickhouse/clickhouse-server:26.8-alpine` → `clickhouse-server`. */
function imageName(reference: string): string {
  const withoutDigest = reference.split("@")[0];
  const tag = withoutDigest.lastIndexOf(":");
  const slash = withoutDigest.lastIndexOf("/");
  const named = tag > slash ? withoutDigest.slice(0, tag) : withoutDigest;
  return named.slice(named.lastIndexOf("/") + 1);
}

/** Both image namespaces flattened: a digest is unique, so one map answers which input it belongs to. */
function digestIndex(facts: ReleaseFacts): {
  built: Map<string, BuiltImage>;
  pulled: Map<string, PulledImage>;
} {
  const built = new Map<string, BuiltImage>();
  const pulled = new Map<string, PulledImage>();
  for (const namespace of [facts.images, facts.runtimeImages]) {
    for (const image of Object.values(namespace.built)) built.set(image.reference, image);
    for (const image of Object.values(namespace.pulled)) pulled.set(image.reference, image);
  }
  return { built, pulled };
}

/** Previous facts, indexed by repository commit and by upstream version: where a `from` is read out of. */
function previousIdentities(facts: ReleaseFacts | undefined): {
  commits: Map<string, string>;
  versions: Map<string, string | null>;
} {
  const commits = new Map<string, string>();
  const versions = new Map<string, string | null>();
  if (facts === undefined) return { commits, versions };
  for (const namespace of [facts.images, facts.runtimeImages]) {
    for (const image of Object.values(namespace.built)) commits.set(image.repository, image.commit);
    for (const [reference, image] of Object.entries(namespace.pulled))
      versions.set(imageName(reference), image.version);
  }
  return { commits, versions };
}

/** Every built name of one repository, sorted: what a commit change rebuilds. */
function builtNamesByRepository(facts: ReleaseFacts): Map<string, string[]> {
  const names = new Map<string, string[]>();
  const all = { ...facts.images.built, ...facts.runtimeImages.built };
  for (const [name, image] of Object.entries(all))
    names.set(image.repository, [...(names.get(image.repository) ?? []), name]);
  return new Map([...names.entries()].map(([repository, list]) => [repository, list.sort(compare)]));
}

/** One artifact of the release — a compose service or a runtime image — and the digest it pins. */
interface Artifact {
  /** The service it belongs to, or null for a runtime image compose cannot name. */
  service: string | null;
  /** The digest it pinned before this release; null when the artifact is new. */
  from: string | null;
  to: string;
}

/** Artifacts whose digest moved, or that this release adds. */
function movedArtifacts(input: ReleaseChangeInput): Artifact[] {
  const of = (manifest: ReleaseManifest | undefined) => ({
    images: new Map((manifest?.images ?? []).map((entry) => [entry.service, entry.image])),
    runtimeImages: new Map((manifest?.runtimeImages ?? []).map((entry) => [entry.name, entry.image])),
  });
  const before = of(input.previous?.manifest);
  const after = of(input.manifest);

  const moved = (beforeMap: Map<string, string>, afterMap: Map<string, string>, service: boolean): Artifact[] =>
    [...afterMap.entries()]
      .filter(([key, digest]) => beforeMap.get(key) !== digest)
      .map(([key, digest]) => ({ service: service ? key : null, from: beforeMap.get(key) ?? null, to: digest }));

  return [...moved(before.images, after.images, true), ...moved(before.runtimeImages, after.runtimeImages, false)];
}

/**
 * Image and repository changes, attributed through the facts: a digest CI built
 * becomes a repository entry (one per repository, listing every image that build
 * produced), an upstream digest becomes an image entry (one per image, with both
 * versions and both digests).
 */
function imageAndRepositoryChanges(input: ReleaseChangeInput): {
  images: ReleaseChange[];
  repositories: ReleaseChange[];
} {
  const index = digestIndex(input.facts);
  const previous = previousIdentities(input.previous?.facts);
  const names = builtNamesByRepository(input.facts);
  const images: ReleaseChange[] = [];
  const repositories = new Map<string, { from: string | null; to: string }>();

  for (const artifact of movedArtifacts(input)) {
    const pulled = index.pulled.get(artifact.to);
    if (pulled !== undefined) {
      const subject = imageName(pulled.reference);
      images.push({
        ...change(
          "image",
          subject,
          "update",
          artifact.from === null ? null : (previous.versions.get(subject) ?? null),
          pulled.version,
          artifact.service === null ? [] : [artifact.service],
        ),
        digestFrom: artifact.from,
        digestTo: artifact.to,
      });
      continue;
    }

    const image = index.built.get(artifact.to);
    if (image === undefined || repositories.has(image.repository)) continue;
    // A commit is only evidence of a rebuild when a digest that was already
    // shipped moved; a row that merely appears has no previous identity.
    const rebuilt = artifact.from === null ? null : (previous.commits.get(image.repository) ?? null);
    repositories.set(image.repository, { from: rebuilt, to: image.commit });
  }

  return {
    images,
    repositories: [...repositories.entries()].map(([repository, group]) => ({
      ...change("repository", repository, "update", group.from, group.to, []),
      targets: { images: names.get(repository) ?? [], services: [] },
    })),
  };
}

/** Env keys the release adds, drops, or gives to other services; values never enter the contract (ADR-103 D2). */
function envChanges(input: ReleaseChangeInput): ReleaseChange[] {
  const before = new Map((input.previous?.manifest.env ?? []).map((entry) => [entry.key, entry.services]));
  const after = new Map(input.manifest.env.map((entry) => [entry.key, entry.services]));
  const changes: ReleaseChange[] = [];
  for (const key of [...after.keys()].sort(compare)) {
    const readers = after.get(key) as string[];
    const previous = before.get(key);
    if (previous === undefined) changes.push(change("env", key, "add", null, key, readers));
    else if (!sameList(previous, readers)) changes.push(change("env", key, "update", key, key, readers));
  }
  for (const key of [...before.keys()].filter((key) => !after.has(key)).sort(compare)) {
    changes.push(change("env", key, "remove", key, null, before.get(key) as string[]));
  }
  return changes;
}

/** The services of a rendered compose file, keyed by name. */
function composeServices(text: string): Record<string, Record<string, unknown>> {
  const parsed = parseYaml(text) as { services?: Record<string, Record<string, unknown>> } | null;
  return parsed?.services ?? {};
}

/**
 * Shape fields a service's declaration changed, one entry per field. The
 * previous side is the bundle's own `compose.yml`, because the declaration it was
 * rendered from is not archived — the rendered shape is what it produced
 * (ADR-103 D2).
 */
function configChanges(input: ReleaseChangeInput): ReleaseChange[] {
  if (input.previous === undefined) return [];
  const before = composeServices(input.previous.compose);
  const after = composeServices(input.compose);
  const changes: ReleaseChange[] = [];
  for (const service of Object.keys(after).sort(compare)) {
    const previous = before[service];
    // A row that appears or disappears is an artifact fact; there is no field to compare.
    if (previous === undefined) continue;
    const fields = new Set([...Object.keys(previous), ...Object.keys(after[service])]);
    for (const field of [...fields].sort(compare)) {
      if (NOT_CONFIG.has(field)) continue;
      if (canonicalJson(previous[field]) === canonicalJson(after[service][field])) continue;
      changes.push(change("config", service, "update", field, field, [service]));
    }
  }
  return changes;
}

/** The approval list, in the fixed read order; an entry's number is its position (ADR-103 D2). */
export function releaseChanges(input: ReleaseChangeInput): ReleaseChange[] {
  const { images, repositories } = imageAndRepositoryChanges(input);
  const groups: Record<ReleaseChangeKind, ReleaseChange[]> = {
    migration: migrationChanges(input),
    image: images,
    repository: repositories,
    env: envChanges(input),
    config: configChanges(input),
  };
  return KIND_ORDER.flatMap((kind) =>
    groups[kind].sort(
      (left, right) => compare(left.subject, right.subject) || compare(left.from ?? "", right.from ?? ""),
    ),
  );
}

/** What the list above covered, so a reader can tell "nothing changed" from "nothing was checked" (ADR-103 D3). */
export function releaseCoverage(input: ReleaseChangeInput): ReleaseCoverage {
  const shipped = new Set(input.manifest.images.map((entry) => entry.service));
  const rows = Object.entries(input.declaration.services).filter(([name]) => shipped.has(name));
  const built = [...Object.values(input.facts.images.built), ...Object.values(input.facts.runtimeImages.built)];
  const pulled = [...Object.values(input.facts.images.pulled), ...Object.values(input.facts.runtimeImages.pulled)];
  return {
    codeRepositories: new Set(built.map((image) => image.repository)).size,
    upstreamImages: new Set(pulled.map((image) => image.reference)).size,
    datastores: rows.filter(([, row]) => row.backupEngine !== undefined).length,
    envKeys: input.manifest.env.length,
    configFields: rows.reduce(
      (total, [, row]) => total + CONFIG_COLUMNS.filter((column) => row[column] !== undefined).length,
      0,
    ),
  };
}
