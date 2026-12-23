/**
 * The approval list of a release (devbie ADR-104).
 *
 * One entry per input, read as "what this input was, and what it is now". A
 * side is a snapshot of the input at one release, so absence is structural —
 * `before === null` means the previous release did not have it, not that its
 * value is unknown — and a missing identity (`version: null`) stays visible as
 * a field instead of collapsing into the same `null` (ADR-104 D1).
 *
 * Entries appear exactly when the two snapshots differ (ADR-104 D2), so
 * `operation` is derived rather than stored: null before = add, null after =
 * remove, otherwise update. Ordering is by how hard a change is to undo
 * (ADR-104 D6) rather than by execution order, because the reader is deciding
 * whether to approve; a number is the entry's position, so nothing here numbers
 * them.
 *
 * Everything is derived from values the caller already holds — the manifest the
 * bundle carries, the facts CI published, the declaration they were rendered
 * from, and the same three for the release being observed. No I/O, no clock.
 */

import { parse as parseYaml } from "yaml";

import { canonicalJson } from "./canonical-json";
import type { StackRow, ValidatedDeclaration } from "./declaration";
import type { BuiltImage, ReleaseFacts } from "./environment";
import type { ReleaseManifest } from "./release";

export type ReleaseChangeKind = "migration" | "image" | "repository" | "env" | "config";

/** The engine a migration row applies (ADR-096 D7). */
export type DeploymentEngine = "postgres" | "clickhouse";

/**
 * One input at one release (ADR-104 D1). Each kind carries only its own facts:
 * no field here exists for the benefit of another kind, which is what keeps the
 * contract from growing a nullable column per change type.
 */
export interface ChangeSide {
  /** A migration the release carries, and the shipped rows that apply it. */
  migration: { engine: DeploymentEngine; services: string[] };
  /** An upstream image: the version upstream labels it with (null = none), its digest, and the rows that pull it. */
  image: { version: string | null; digest: string; services: string[] };
  /** One source repository's build: the commit behind it (null = unknown) and every image it produced. */
  repository: { commit: string | null; images: { name: string; digest: string; services: string[] }[] };
  /** An env key, read by these services. Values never enter the contract (ADR-103 D2). */
  env: { readers: string[] };
  /** One field of one service in the rendered `compose.yml`, as a canonical single-line value. */
  config: { field: string; value: string };
}

/**
 * One entry of the approval list: the input, and its snapshot on both sides
 * (ADR-104 D1). `before` null = this release adds it; `after` null = this
 * release drops it; both present and different = it moved.
 */
export type ReleaseChange = {
  [K in ReleaseChangeKind]: {
    kind: K;
    /** Display subject: migration name, upstream image name, repository, env key or service. */
    subject: string;
    before: ChangeSide[K] | null;
    after: ChangeSide[K] | null;
  };
}[ReleaseChangeKind];

/** How much of the declaration and the facts the list above surveyed (ADR-104 D5). */
export interface ReleaseCoverage {
  /**
   * What the list was compared against: a readable previous bundle, or nothing
   * at all — a first release, where every entry is an addition (ADR-104 D4).
   */
  baseline: "previous-release" | "none";
  /** Distinct source repositories behind the built images this release ships. */
  codeRepositories: number;
  /** Distinct upstream references this release ships. */
  upstreamImages: number;
  /** Shipped rows that name a `backupEngine`. */
  datastores: number;
  /** Env keys the shipped rows read. */
  envKeys: number;
  /** Compose keys the `config` entries compare (ADR-104 D5). */
  configFields: number;
}

/** What the list is computed from: the release being previewed, and the one it is read against. */
export interface ReleaseChangeInput {
  declaration: ValidatedDeclaration;
  facts: ReleaseFacts;
  manifest: ReleaseManifest;
  /** The bundle's own `compose.yml`. */
  compose: string;
  /** The release being observed. Absent means there is nothing to compare against (ADR-104 D4). */
  previous?: { manifest: ReleaseManifest; facts: ReleaseFacts | undefined; compose: string };
}

/** The read order: the harder a change is to undo, the earlier it appears (ADR-104 D6). */
const KIND_ORDER: readonly ReleaseChangeKind[] = ["migration", "image", "repository", "env", "config"];

const ENGINES: readonly DeploymentEngine[] = ["postgres", "clickhouse"];

/**
 * Compose keys no `config` entry reports: the image kinds own `image`, the env
 * kind owns `environment`, and `backupEngine` renders into `labels`, which the
 * datastore count already covers (ADR-104 D5).
 */
const NOT_CONFIG = new Set(["image", "environment", "labels"]);

/** Locale-independent ordering: the list must be identical on every runner. */
function compare(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function sameList(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

/** The services the release ships a row for: `release.json` projects `compose.yml`, so this is the shipped set. */
function shippedServices(manifest: ReleaseManifest): Set<string> {
  return new Set(manifest.images.map((entry) => entry.service));
}

/** Which engine's migrations a row applies, from the `migration` column (ADR-096 D7). */
function engineOf(row: StackRow): DeploymentEngine | null {
  if (row.migration === "prisma") return "postgres";
  if (row.migration === "forward-sql") return "clickhouse";
  return null;
}

/** The services of a rendered compose file, keyed by name. */
function composeServices(text: string): Record<string, Record<string, unknown>> {
  const parsed = parseYaml(text) as { services?: Record<string, Record<string, unknown>> } | null;
  return parsed?.services ?? {};
}

/** Which shipped services pin a digest, for both namespaces (ADR-099 D3). */
function servicesByDigest(manifest: ReleaseManifest | undefined): Map<string, string[]> {
  const readers = new Map<string, string[]>();
  for (const entry of manifest?.images ?? []) {
    readers.set(entry.image, [...(readers.get(entry.image) ?? []), entry.service]);
  }
  for (const [digest, services] of readers) readers.set(digest, [...services].sort(compare));
  return readers;
}

/** The upstream image name a reference names: `clickhouse/clickhouse-server:26.8-alpine` → `clickhouse-server`. */
function imageName(reference: string): string {
  const withoutDigest = reference.split("@")[0];
  const tag = withoutDigest.lastIndexOf(":");
  const slash = withoutDigest.lastIndexOf("/");
  const named = tag > slash ? withoutDigest.slice(0, tag) : withoutDigest;
  return named.slice(named.lastIndexOf("/") + 1);
}

/**
 * The upstream images a release ships, keyed by the reference the declaration
 * pulls (ADR-104 D2: pair on the declared reference, display the short name).
 * Facts cover the whole declaration (ADR-099 D7); the manifest says what this
 * environment actually ships, so filtering happens here.
 */
function upstreamIndex(
  facts: ReleaseFacts,
  manifest: ReleaseManifest,
): Map<string, { digest: string; version: string | null }> {
  const shipped = new Set([
    ...manifest.images.map((entry) => entry.image),
    ...manifest.runtimeImages.map((entry) => entry.image),
  ]);
  const index = new Map<string, { digest: string; version: string | null }>();
  for (const namespace of [facts.images, facts.runtimeImages]) {
    for (const [reference, image] of Object.entries(namespace.pulled)) {
      if (shipped.has(image.reference)) index.set(reference, { digest: image.reference, version: image.version });
    }
  }
  return index;
}

/**
 * The built images a release ships, grouped by the repository that built them.
 * A group is only nameable when the facts are readable: without them the digest
 * carries no repository, so the side is absent rather than guessed (ADR-104 D4).
 */
function repositoryIndex(
  facts: ReleaseFacts | undefined,
  manifest: ReleaseManifest | undefined,
): Map<string, { commit: string | null; images: { name: string; digest: string; services: string[] }[] }> {
  const groups = new Map<
    string,
    { commit: string | null; images: { name: string; digest: string; services: string[] }[] }
  >();
  if (facts === undefined || manifest === undefined) return groups;
  const shipped = new Set([
    ...manifest.images.map((entry) => entry.image),
    ...manifest.runtimeImages.map((entry) => entry.image),
  ]);
  const readers = servicesByDigest(manifest);
  const built: [string, BuiltImage][] = [
    ...Object.entries(facts.images.built),
    ...Object.entries(facts.runtimeImages.built),
  ];
  for (const [name, image] of built) {
    if (!shipped.has(image.reference)) continue;
    const group = groups.get(image.repository) ?? { commit: image.commit, images: [] };
    group.images.push({ name, digest: image.reference, services: readers.get(image.reference) ?? [] });
    groups.set(image.repository, group);
  }
  for (const group of groups.values()) group.images.sort((left, right) => compare(left.name, right.name));
  return groups;
}

/**
 * Migrations the release adds. Additions only: a migration is applied forward and
 * never taken back, so an entry saying "dropped" would suggest an undo that does
 * not exist (ADR-103 D2). The affected rows come from the current declaration for
 * both sides — the declaration a release was rendered from is not archived.
 */
function migrationChanges(input: ReleaseChangeInput): ReleaseChange[] {
  const shipped = shippedServices(input.manifest);
  const previous = input.previous?.manifest.migrations;
  const changes: ReleaseChange[] = [];
  for (const engine of ENGINES) {
    const services = Object.keys(input.declaration.services)
      .filter((name) => shipped.has(name) && engineOf(input.declaration.services[name]) === engine)
      .sort(compare);
    const seen = new Set(previous?.[engine] ?? []);
    for (const name of [...input.manifest.migrations[engine]].sort(compare)) {
      if (seen.has(name)) continue;
      changes.push({ kind: "migration", subject: name, before: null, after: { engine, services } });
    }
  }
  return changes;
}

/** Upstream images: one entry per declared reference whose snapshot differs between the two releases. */
function imageChanges(input: ReleaseChangeInput): ReleaseChange[] {
  const after = upstreamIndex(input.facts, input.manifest);
  const before: Map<string, { digest: string; version: string | null }> =
    input.previous?.facts === undefined ? new Map() : upstreamIndex(input.previous.facts, input.previous.manifest);
  const readersAfter = servicesByDigest(input.manifest);
  const readersBefore = servicesByDigest(input.previous?.manifest);

  const changes: ReleaseChange[] = [];
  for (const reference of new Set([...after.keys(), ...before.keys()])) {
    const next = after.get(reference);
    const prev = before.get(reference);
    // Identity and content are what a reader compares; who reads the image is
    // reported on the side that exists, not as a change of its own.
    if (next !== undefined && prev !== undefined && next.digest === prev.digest && next.version === prev.version)
      continue;
    changes.push({
      kind: "image",
      subject: imageName(reference),
      before:
        prev === undefined
          ? null
          : { version: prev.version, digest: prev.digest, services: readersBefore.get(prev.digest) ?? [] },
      after:
        next === undefined
          ? null
          : { version: next.version, digest: next.digest, services: readersAfter.get(next.digest) ?? [] },
    });
  }
  return changes;
}

/**
 * Our own builds: one entry per repository whose snapshot differs. A commit is
 * only evidence of a rebuild when a digest that was already shipped moved; a
 * group that merely appears has no previous side (ADR-104 D1).
 */
function repositoryChanges(input: ReleaseChangeInput): ReleaseChange[] {
  const after = repositoryIndex(input.facts, input.manifest);
  const before = repositoryIndex(input.previous?.facts, input.previous?.manifest);
  const changes: ReleaseChange[] = [];
  for (const repository of [...new Set([...after.keys(), ...before.keys()])].sort(compare)) {
    const next = after.get(repository);
    const prev = before.get(repository);
    // Who reads an image is display; identity (commit) and content (digests) are
    // what decide whether the repository moved.
    if (next !== undefined && prev !== undefined && identityOf(next) === identityOf(prev)) continue;
    changes.push({ kind: "repository", subject: repository, before: prev ?? null, after: next ?? null });
  }
  return changes;
}

/** A repository's comparable core: the commit and the digests it shipped, without the reading services. */
function identityOf(group: ChangeSide["repository"]): string {
  return canonicalJson({ commit: group.commit, images: group.images.map((image) => [image.name, image.digest]) });
}

/** Env keys the release adds, drops, or gives to other services; values never enter the contract (ADR-103 D2). */
function envChanges(input: ReleaseChangeInput): ReleaseChange[] {
  const before = new Map((input.previous?.manifest.env ?? []).map((entry) => [entry.key, entry.services]));
  const after = new Map(input.manifest.env.map((entry) => [entry.key, entry.services]));
  const changes: ReleaseChange[] = [];
  for (const key of [...new Set([...before.keys(), ...after.keys()])].sort(compare)) {
    const prev = before.get(key);
    const next = after.get(key);
    if (prev !== undefined && next !== undefined && sameList(prev, next)) continue;
    changes.push({
      kind: "env",
      subject: key,
      before: prev === undefined ? null : { readers: prev },
      after: next === undefined ? null : { readers: next },
    });
  }
  return changes;
}

/**
 * Shape fields a service's declaration changed, one entry per field. The
 * previous side is the bundle's own `compose.yml`, because the declaration it was
 * rendered from is not archived — the rendered shape is what it produced
 * (ADR-103 D2, confirmed by ADR-104). A service that appears or disappears is an
 * artifact fact; there is no field to compare.
 */
function configChanges(input: ReleaseChangeInput): ReleaseChange[] {
  if (input.previous === undefined) return [];
  const before = composeServices(input.previous.compose);
  const after = composeServices(input.compose);
  const changes: ReleaseChange[] = [];
  for (const service of Object.keys(after).sort(compare)) {
    const previous = before[service];
    if (previous === undefined) continue;
    for (const field of [...new Set([...Object.keys(previous), ...Object.keys(after[service])])].sort(compare)) {
      if (NOT_CONFIG.has(field)) continue;
      const prev = previous[field];
      const next = after[service][field];
      const beforeSide = prev === undefined ? null : { field, value: canonicalJson(prev) };
      const afterSide = next === undefined ? null : { field, value: canonicalJson(next) };
      if (beforeSide !== null && afterSide !== null && beforeSide.value === afterSide.value) continue;
      changes.push({ kind: "config", subject: service, before: beforeSide, after: afterSide });
    }
  }
  return changes;
}

/** The approval list, in the fixed read order; an entry's number is its position (ADR-104 D6). */
export function releaseChanges(input: ReleaseChangeInput): ReleaseChange[] {
  const groups: Record<ReleaseChangeKind, ReleaseChange[]> = {
    migration: migrationChanges(input),
    image: imageChanges(input),
    repository: repositoryChanges(input),
    env: envChanges(input),
    config: configChanges(input),
  };
  return KIND_ORDER.flatMap((kind) => groups[kind].sort((left, right) => compare(left.subject, right.subject)));
}

/** How many compose keys the `config` entries compare, across the services this release ships (ADR-104 D5). */
function configFieldCount(compose: string): number {
  return Object.values(composeServices(compose)).reduce(
    (total, service) => total + Object.keys(service).filter((field) => !NOT_CONFIG.has(field)).length,
    0,
  );
}

/** What the list above covered, so "nothing changed" cannot read as "nothing was checked" (ADR-104 D5). */
export function releaseCoverage(input: ReleaseChangeInput): ReleaseCoverage {
  const shipped = shippedServices(input.manifest);
  const rows = Object.entries(input.declaration.services).filter(([name]) => shipped.has(name));
  const pinned = new Set([...input.manifest.images, ...input.manifest.runtimeImages].map((entry) => entry.image));
  const built = [...Object.values(input.facts.images.built), ...Object.values(input.facts.runtimeImages.built)].filter(
    (image) => pinned.has(image.reference),
  );
  return {
    baseline: input.previous === undefined ? "none" : "previous-release",
    codeRepositories: new Set(built.map((image) => image.repository)).size,
    upstreamImages: upstreamIndex(input.facts, input.manifest).size,
    datastores: rows.filter(([, row]) => row.backupEngine !== undefined).length,
    envKeys: input.manifest.env.length,
    configFields: configFieldCount(input.compose),
  };
}
