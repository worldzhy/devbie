/**
 * `assembleRelease`: turn a validated declaration into the immutable bundle a
 * release consists of, and identify it (devbie ADR-098 D1).
 *
 * A bundle is content, not a prediction: five fixed members, no clock, no I/O.
 * `releaseId` is the SHA-256 of the canonical list of `{path, sha256}` pairs
 * sorted by path, so the instance can recompute it with `jq -S -c` and the
 * bytes that were approved are the bytes that are applied (extended to five
 * members by ADR-099 D2).
 *
 * `previewRelease` answers "approve or not" by diffing a bundle against the
 * previous one (ADR-098 D2). Nothing executes from the preview, which is why it
 * may be coarse.
 */

import { createHash } from "node:crypto";

import { parse as parseYaml } from "yaml";

import { canonicalJson } from "./canonical-json";
import { releaseChanges, releaseCoverage, type ReleaseChange, type ReleaseCoverage } from "./changes";
import type { ReleaseEnvironment, RenderedFile, ValidatedDeclaration } from "./declaration";
import type { EnvironmentIdentity, ReleaseFacts } from "./environment";
import { ARTIFACT_PATHS, renderEnvironment } from "./render-environment";
import type { DeclarationIssue } from "./validate-declaration";

export { canonicalJson } from "./canonical-json";

/** Version of `release.json`; the instance rejects a bundle that carries another (ADR-098 D1). */
export const RELEASE_SCHEMA_VERSION = 1;

/** The manifest member; `release.json` is a projection of the other three (ADR-098 D1). */
export const RELEASE_MANIFEST_PATH = "release.json";

/**
 * The identity member: the file list `releaseId` hashes (devbie ADR-101 D3).
 *
 * A bundle used to be identified by hashing a member table that the instance
 * carried in its own code, so adding a member required new host scripts before
 * the new bundle could be verified — a deadlock (2026-12-22 production apply).
 * The list lives in the bundle now: `releaseId = sha256(canonical manifest)` and
 * every listed file is verified against its own `sha256`, so the set of members
 * is data, not code.
 */
export const BUNDLE_MEMBERS_PATH = "members.json";

/** Version of `members.json`; the instance refuses a bundle that carries another (ADR-101 D3). */
export const BUNDLE_MEMBERS_SCHEMA_VERSION = 2;

/** One member the bundle's identity covers. */
export interface BundleMember {
  path: string;
  sha256: string;
}

/** `members.json`: what the bundle carries, and the only thing `releaseId` hashes. */
export interface BundleMembers {
  schemaVersion: typeof BUNDLE_MEMBERS_SCHEMA_VERSION;
  /** Members sorted by path; `members.json` itself is not listed. */
  files: BundleMember[];
}

/**
 * The content members every bundle carries (ADR-098 D1 as extended by ADR-099
 * D2). They are what `members.json` lists and what the instance verifies one by
 * one; the identity itself is the manifest's digest (ADR-101 D3). A release
 * without an edge row has no `Caddyfile` to carry, so `assembleRelease` rejects
 * it rather than ship a shorter bundle.
 */
export const RELEASE_MEMBER_PATHS = [
  ARTIFACT_PATHS.caddyfile,
  ARTIFACT_PATHS.compose,
  ARTIFACT_PATHS.envKeys,
  RELEASE_MANIFEST_PATH,
  ARTIFACT_PATHS.runtimeImages,
] as const;

/**
 * `release.json`, addressed at run time rather than typed (ADR-098 D1, D8).
 *
 * `images` is a readable projection of `compose.yml`: that file stays the source
 * of truth for image digests, and this list is derived from it, so the two
 * cannot disagree (round-114 R114-13). `runtimeImages` projects
 * `runtime-images.json` the same way for the containers compose cannot name
 * (ADR-099 D3). `migrations` lists what the images carry, read from the build
 * context by CI; the instance subtracts what the databases already applied.
 */
export interface ReleaseManifest {
  schemaVersion: typeof RELEASE_SCHEMA_VERSION;
  environment: ReleaseEnvironment;
  /**
   * The environment's approval policy when the bundle was assembled. The
   * instance also applies its own `env.config.json`, so a bundle can only
   * tighten the requirement, never relax it (ADR-098 D4).
   */
  approvalRequired: boolean;
  /** One entry per shipped row, sorted by service, taken from `compose.yml`. */
  images: { service: string; image: string }[];
  /** One entry per shipped runtime image, sorted by name (ADR-099 D3). */
  runtimeImages: { name: string; image: string }[];
  migrations: { postgres: string[]; clickhouse: string[] };
  /** Declared env key → the services that read it, sorted. */
  env: { key: string; services: string[] }[];
}

/** An immutable release: its members, the file list that identifies them, and the identity. */
export interface ReleaseBundle {
  releaseId: string;
  environment: ReleaseEnvironment;
  manifest: ReleaseManifest;
  /** The file list `releaseId` hashes (ADR-101 D3). */
  bundleMembers: BundleMembers;
  /** Every member, sorted by path, `members.json` included. */
  files: RenderedFile[];
}

export type ReleaseResult = { ok: true; bundle: ReleaseBundle } | { ok: false; issues: DeclarationIssue[] };

/** One engine's migration list change between two releases. */
export interface MigrationChange {
  added: string[];
  removed: string[];
}

/**
 * What a release changes relative to the previous one (ADR-098 D2). Read as an
 * approval aid; the bundle alone decides what executes.
 */
export interface ReleasePreview {
  releaseId: string;
  environment: ReleaseEnvironment;
  approvalRequired: boolean;
  /** Image digests that move, `{service, from, to}`; `from` is null for a new row. */
  images: { service: string; from: string | null; to: string }[];
  /**
   * Runtime image digests that move (ADR-099 D3). Unlike a row, a runtime image
   * has no `compose.yml` line to disappear from, so both ends are reported:
   * `from` null = installed by this release, `to` null = no longer run by it.
   */
  runtimeImages: { name: string; from: string | null; to: string | null }[];
  migrations: { postgres: MigrationChange; clickhouse: MigrationChange };
  /** Env key surface: keys the release adds, drops, or gives to other services. */
  env: { added: string[]; removed: string[]; changed: { key: string; from: string[]; to: string[] }[] };
  /** Unified diff of `compose.yml`; empty when the file did not change. */
  compose: string;
  /**
   * The approval list: one entry per input, each carrying a snapshot of both
   * sides, in a fixed order (ADR-104 D1/D2). This is what a notification reads;
   * the blocks above stay as the projections and the troubleshooting entry point.
   */
  changes: ReleaseChange[];
  /** How much the list above surveyed, so "nothing changed" cannot read as "nothing was checked" (ADR-104 D5). */
  coverage: ReleaseCoverage;
}

/** What a preview needs beyond the two bundles: where the current release came from (ADR-103 D1, D4c). */
export interface PreviewInput {
  /** The declaration the bundle was assembled from; a migration change names the rows that run it. */
  declaration: ValidatedDeclaration;
  /** The facts the bundle was assembled from: image identity and versions. */
  facts: ReleaseFacts;
  /**
   * The facts the release being observed was assembled from, read out of its
   * `source.json` sidecar. Absent leaves `from` null — a first release, or one
   * produced before the sidecar carried facts (ADR-103 D4c).
   */
  previousFacts?: ReleaseFacts;
}

const DIFF_CONTEXT = 3;

function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function comparePaths(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/**
 * `releaseId = sha256(canonicalJson(manifest))` (ADR-101 D3): the identity of a
 * bundle is the digest of its own file list, so a host that can read the
 * manifest can verify a bundle whose member set it has never seen. The instance
 * reproduces this with `jq -S -c`, which is why the canonical form sorts keys and
 * drops whitespace.
 */
export function computeReleaseId(manifest: BundleMembers): string {
  return sha256(canonicalJson(manifest));
}

/** The file list for a set of members: `path` plus the digest of its bytes, sorted by path. */
export function bundleMembersOf(files: readonly RenderedFile[]): BundleMembers {
  return {
    schemaVersion: BUNDLE_MEMBERS_SCHEMA_VERSION,
    files: files
      .map((file) => ({ path: file.path, sha256: sha256(file.content) }))
      .filter((entry) => entry.path !== BUNDLE_MEMBERS_PATH)
      .sort((left, right) => comparePaths(left.path, right.path)),
  };
}

/**
 * Everything wrong with a bundle read back from disk: an unknown manifest
 * version, a member the manifest lists but the directory lacks, and a member
 * whose bytes no longer hash to what the manifest claims. Empty = the bundle is
 * exactly what `releaseId` names (ADR-101 D3).
 */
export function verifyBundle(manifest: BundleMembers, files: readonly RenderedFile[]): string[] {
  const issues: string[] = [];
  if (manifest.schemaVersion !== BUNDLE_MEMBERS_SCHEMA_VERSION) {
    issues.push(
      `${BUNDLE_MEMBERS_PATH} carries schemaVersion ${String(manifest.schemaVersion)}; this tool reads ${BUNDLE_MEMBERS_SCHEMA_VERSION} (ADR-101 D3)`,
    );
  }
  const byPath = new Map(files.map((file) => [file.path, file.content]));
  for (const entry of manifest.files) {
    const content = byPath.get(entry.path);
    if (content === undefined) {
      issues.push(`${entry.path} is listed by ${BUNDLE_MEMBERS_PATH} but missing (ADR-101 D3)`);
    } else if (sha256(content) !== entry.sha256) {
      issues.push(`${entry.path} does not hash to the sha256 its ${BUNDLE_MEMBERS_PATH} claims (ADR-101 D3)`);
    }
  }
  return issues;
}

function uniqueSorted(values: readonly string[] | undefined): string[] {
  return [...new Set(values ?? [])].sort();
}

/** The image digests the compose file carries: the single source for `release.json` (R114-13). */
function imageDigests(compose: string): { service: string; image: string }[] {
  const parsed = parseYaml(compose) as { services?: Record<string, { image?: string }> };
  const services = parsed.services ?? {};
  return Object.keys(services)
    .sort()
    .map((service) => ({ service, image: services[service].image as string }));
}

/**
 * The runtime image digests the bundle carries, read back from
 * `runtime-images.json` (ADR-099 D3): the projection, not a second source.
 */
function runtimeImageDigests(text: string): { name: string; image: string }[] {
  const parsed = JSON.parse(text) as Record<string, string>;
  return Object.keys(parsed)
    .sort()
    .map((name) => ({ name, image: parsed[name] }));
}

/** The env key surface the bundle carries, read back from `env.keys.json`. */
function envSurface(envKeys: string): { key: string; services: string[] }[] {
  const parsed = JSON.parse(envKeys) as { services?: Record<string, string[]> };
  const readers = new Map<string, string[]>();
  for (const service of Object.keys(parsed.services ?? {}).sort()) {
    for (const key of parsed.services?.[service] ?? []) {
      readers.set(key, [...(readers.get(key) ?? []), service]);
    }
  }
  return [...readers.keys()].sort().map((key) => ({ key, services: readers.get(key) as string[] }));
}

function memberOf(bundle: ReleaseBundle, path: string): string {
  const file = bundle.files.find((candidate) => candidate.path === path);
  if (file === undefined) throw new Error(`release ${bundle.releaseId} carries no ${path}`);
  return file.content;
}

function imageChanges(before: ReleaseManifest["images"], after: ReleaseManifest["images"]): ReleasePreview["images"] {
  const from = new Map(before.map((entry) => [entry.service, entry.image]));
  const to = new Map(after.map((entry) => [entry.service, entry.image]));
  const services = [...new Set([...from.keys(), ...to.keys()])].sort();
  const changes: ReleasePreview["images"] = [];
  for (const service of services) {
    const next = to.get(service);
    // A dropped row is reported by the compose diff, not as an image change.
    if (next === undefined || from.get(service) === next) continue;
    changes.push({ service, from: from.get(service) ?? null, to: next });
  }
  return changes;
}

function runtimeImageChanges(
  before: ReleaseManifest["runtimeImages"],
  after: ReleaseManifest["runtimeImages"],
): ReleasePreview["runtimeImages"] {
  const from = new Map(before.map((entry) => [entry.name, entry.image]));
  const to = new Map(after.map((entry) => [entry.name, entry.image]));
  const names = [...new Set([...from.keys(), ...to.keys()])].sort();
  const changes: ReleasePreview["runtimeImages"] = [];
  for (const name of names) {
    if (from.get(name) === to.get(name)) continue;
    changes.push({ name, from: from.get(name) ?? null, to: to.get(name) ?? null });
  }
  return changes;
}

function sameList(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function envChanges(before: ReleaseManifest["env"], after: ReleaseManifest["env"]): ReleasePreview["env"] {
  const from = new Map(before.map((entry) => [entry.key, entry.services]));
  const to = new Map(after.map((entry) => [entry.key, entry.services]));
  const added = [...to.keys()].filter((key) => !from.has(key)).sort();
  const removed = [...from.keys()].filter((key) => !to.has(key)).sort();
  const changed = [...to.keys()]
    .filter((key) => from.has(key) && !sameList(from.get(key) as string[], to.get(key) as string[]))
    .sort()
    .map((key) => ({ key, from: from.get(key) as string[], to: to.get(key) as string[] }));
  return { added, removed, changed };
}

function migrationChange(before: readonly string[], after: readonly string[]): MigrationChange {
  return {
    added: after.filter((name) => !before.includes(name)).sort(),
    removed: before.filter((name) => !after.includes(name)).sort(),
  };
}

type DiffKind = " " | "-" | "+";

/** One line of a line diff, with the 0-based offsets each side had reached. */
interface DiffLine {
  kind: DiffKind;
  text: string;
  before: number;
  after: number;
}

function splitLines(text: string): string[] {
  const lines = text.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/** Longest-common-subsequence line diff; the files are small enough for a table. */
function diffLines(before: readonly string[], after: readonly string[]): DiffLine[] {
  const table: number[][] = Array.from({ length: before.length + 1 }, () =>
    new Array<number>(after.length + 1).fill(0),
  );
  for (let i = before.length - 1; i >= 0; i -= 1) {
    for (let j = after.length - 1; j >= 0; j -= 1) {
      table[i][j] = before[i] === after[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }

  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < before.length || j < after.length) {
    if (i < before.length && j < after.length && before[i] === after[j]) {
      lines.push({ kind: " ", text: before[i], before: i, after: j });
      i += 1;
      j += 1;
    } else if (j < after.length && (i === before.length || table[i][j + 1] > table[i + 1][j])) {
      // `>` rather than `>=`: on a tie, emit the deletion first, the way git does.
      lines.push({ kind: "+", text: after[j], before: i, after: j });
      j += 1;
    } else {
      lines.push({ kind: "-", text: before[i], before: i, after: j });
      i += 1;
    }
  }
  return lines;
}

function hunkHeader(hunk: DiffLine[]): string {
  const firstBefore = hunk.find((line) => line.kind !== "+");
  const firstAfter = hunk.find((line) => line.kind !== "-");
  const beforeStart = firstBefore === undefined ? hunk[0].before : firstBefore.before + 1;
  const afterStart = firstAfter === undefined ? hunk[0].after : firstAfter.after + 1;
  const beforeCount = hunk.filter((line) => line.kind !== "+").length;
  const afterCount = hunk.filter((line) => line.kind !== "-").length;
  return `@@ -${beforeStart},${beforeCount} +${afterStart},${afterCount} @@`;
}

/** A unified diff, or an empty string when the two sides are the same text. */
function unifiedDiff(before: string | undefined, after: string, path: string): string {
  const lines = diffLines(before === undefined ? [] : splitLines(before), splitLines(after));
  const changed = lines.map((line, index) => (line.kind === " " ? -1 : index)).filter((index) => index >= 0);
  if (changed.length === 0) return "";

  const output = [`--- ${before === undefined ? "/dev/null" : `a/${path}`}`, `+++ b/${path}`];
  let cursor = 0;
  while (cursor < changed.length) {
    let last = cursor;
    // Adjacent changes share a hunk while their context lines would overlap.
    while (last + 1 < changed.length && changed[last + 1] - changed[last] <= DIFF_CONTEXT * 2 + 1) last += 1;
    const from = Math.max(0, changed[cursor] - DIFF_CONTEXT);
    const to = Math.min(lines.length - 1, changed[last] + DIFF_CONTEXT);
    const hunk = lines.slice(from, to + 1);
    output.push(hunkHeader(hunk), ...hunk.map((line) => `${line.kind}${line.text}`));
    cursor = last + 1;
  }
  return `${output.join("\n")}\n`;
}

/**
 * Assemble the release bundle for one environment: the rendered members plus
 * `release.json`, identified by `releaseId`. Fails rather than ship a bundle
 * the instance cannot verify (ADR-098 D1).
 */
export function assembleRelease(
  declaration: ValidatedDeclaration,
  environment: EnvironmentIdentity,
  release: ReleaseFacts,
): ReleaseResult {
  const rendered = renderEnvironment(declaration, environment, release);
  if (!rendered.ok) return rendered;

  const members = new Map(rendered.files.map((file) => [file.path, file]));
  if (!members.has(ARTIFACT_PATHS.caddyfile)) {
    return {
      ok: false,
      issues: [
        {
          path: "services.caddy",
          message: `a release bundle always carries ${RELEASE_MEMBER_PATHS.join(", ")} (ADR-098 D1), and this declaration ships no edge row`,
        },
      ],
    };
  }

  const manifest: ReleaseManifest = {
    schemaVersion: RELEASE_SCHEMA_VERSION,
    environment: environment.name,
    approvalRequired: environment.approvalRequired,
    images: imageDigests((members.get(ARTIFACT_PATHS.compose) as RenderedFile).content),
    runtimeImages: runtimeImageDigests((members.get(ARTIFACT_PATHS.runtimeImages) as RenderedFile).content),
    migrations: {
      postgres: uniqueSorted(release.migrations.postgres),
      clickhouse: uniqueSorted(release.migrations.clickhouse),
    },
    env: envSurface((members.get(ARTIFACT_PATHS.envKeys) as RenderedFile).content),
  };

  const content = [
    ...rendered.files,
    { path: RELEASE_MANIFEST_PATH, content: `${JSON.stringify(manifest, null, 2)}\n` },
  ].sort((left, right) => comparePaths(left.path, right.path));

  // Two steps, in this order: the file list covers the content members, and only
  // then is the identity the digest of that list (ADR-101 D3).
  const bundleMembers = bundleMembersOf(content);
  const files = [
    ...content,
    { path: BUNDLE_MEMBERS_PATH, content: `${JSON.stringify(bundleMembers, null, 2)}\n` },
  ].sort((left, right) => comparePaths(left.path, right.path));

  return {
    ok: true,
    bundle: {
      releaseId: computeReleaseId(bundleMembers),
      environment: environment.name,
      manifest,
      bundleMembers,
      files,
    },
  };
}

/**
 * Diff a bundle against the previous release (ADR-098 D2) and list what the
 * release changes (ADR-103). Without a previous bundle every artifact is new and
 * `compose.yml` diffs against an empty file.
 */
export function previewRelease(next: ReleaseBundle, input: PreviewInput, previous?: ReleaseBundle): ReleasePreview {
  const before = previous?.manifest;
  const compose = memberOf(next, ARTIFACT_PATHS.compose);
  const changeInput = {
    declaration: input.declaration,
    facts: input.facts,
    manifest: next.manifest,
    compose,
    previous:
      previous === undefined
        ? undefined
        : {
            manifest: previous.manifest,
            facts: input.previousFacts,
            compose: memberOf(previous, ARTIFACT_PATHS.compose),
          },
  };
  return {
    releaseId: next.releaseId,
    environment: next.environment,
    approvalRequired: next.manifest.approvalRequired,
    images: imageChanges(before?.images ?? [], next.manifest.images),
    runtimeImages: runtimeImageChanges(before?.runtimeImages ?? [], next.manifest.runtimeImages),
    migrations: {
      postgres: migrationChange(before?.migrations.postgres ?? [], next.manifest.migrations.postgres),
      clickhouse: migrationChange(before?.migrations.clickhouse ?? [], next.manifest.migrations.clickhouse),
    },
    env: envChanges(before?.env ?? [], next.manifest.env),
    compose: unifiedDiff(
      previous === undefined ? undefined : memberOf(previous, ARTIFACT_PATHS.compose),
      compose,
      ARTIFACT_PATHS.compose,
    ),
    changes: releaseChanges(changeInput),
    coverage: releaseCoverage(changeInput),
  };
}
