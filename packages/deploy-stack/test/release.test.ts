import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { parse as parseYaml } from "yaml";

import {
  assembleRelease,
  bundleMembersOf,
  BUNDLE_MEMBERS_PATH,
  canonicalJson,
  computeReleaseId,
  previewRelease,
  RELEASE_FACTS_SCHEMA_VERSION,
  RELEASE_MANIFEST_PATH,
  RELEASE_MEMBER_PATHS,
  validateDeclaration,
  verifyBundle,
  type BuiltImage,
  type BundleMembers,
  type EnvironmentIdentity,
  type PulledImage,
  type ReleaseBundle,
  type ReleaseFacts,
} from "../src/index";

const fixtures = path.join(__dirname, "fixtures");
const goldenDeclaration = fs.readFileSync(path.join(fixtures, "stack.yml"), "utf8");
const goldenSchema = fs.readFileSync(path.join(fixtures, "stack.schema.json"), "utf8");

/** A reference of the shape the release records: `<repository>@sha256:<64 hex>` (ADR-100 D2). */
function pinned(repository: string, digit: string): string {
  return `${repository}@sha256:${digit.repeat(64)}`;
}

/** A built image: the reference plus the source repository and commit behind it (ADR-103 D4). */
function built(repository: string, digit: string, commit = digit.repeat(7)): BuiltImage {
  return { reference: pinned(repository, digit), repository, commit };
}

/** An upstream image: the digest CI resolved plus the version upstream publishes (ADR-103 D4). */
function pulled(repository: string, digit: string, version: string | null): PulledImage {
  return { reference: pinned(repository, digit), version };
}

/** Release facts with everything empty unless a test says otherwise. */
function factsOf(
  overrides: {
    images?: Partial<ReleaseFacts["images"]>;
    runtimeImages?: Partial<ReleaseFacts["images"]>;
    migrations?: Partial<ReleaseFacts["migrations"]>;
  } = {},
): ReleaseFacts {
  return {
    schemaVersion: RELEASE_FACTS_SCHEMA_VERSION,
    images: { built: {}, pulled: {}, ...overrides.images },
    runtimeImages: { built: {}, pulled: {}, ...overrides.runtimeImages },
    migrations: { postgres: [], clickhouse: [], ...overrides.migrations },
  };
}

const staging: EnvironmentIdentity = {
  name: "staging",
  appName: "example",
  domain: "staging.example.com",
  acmeEmail: "ops@example.com",
  activeGroups: ["ui", "seed"],
  approvalRequired: false,
};

const release: ReleaseFacts = factsOf({
  images: {
    built: { backend: built("ghcr.io/example/backend", "1"), frontend: built("ghcr.io/example/frontend", "2") },
    pulled: {
      "caddy:2-alpine": pulled("caddy", "3", "2.10.0"),
      "postgres:16-alpine": pulled("postgres", "4", "16.13"),
    },
  },
  migrations: { postgres: ["20261220_add_index", "20261219_init", "20261220_add_index"], clickhouse: [] },
});

/** The same stack one release earlier: an older postgres, an older backend, one migration less. */
const previousFacts: ReleaseFacts = factsOf({
  images: {
    built: { backend: built("ghcr.io/example/backend", "9"), frontend: built("ghcr.io/example/frontend", "2") },
    pulled: { "caddy:2-alpine": pulled("caddy", "3", "2.9.0"), "postgres:16-alpine": pulled("postgres", "5", "15.7") },
  },
  migrations: { postgres: ["20261219_init"], clickhouse: [] },
});

/** The declaration that produced `previousFacts`: no `HOSTNAME` on the frontend, a shorter health probe. */
const previousDeclaration = goldenDeclaration
  .replace("      - HOSTNAME\n", "")
  .replace(
    "      interval: 30s\n      timeout: 5s\n      retries: 3\n      start_period: 20s",
    "      interval: 15s\n      timeout: 5s\n      retries: 3\n      start_period: 20s",
  );

function validate(text = goldenDeclaration) {
  const result = validateDeclaration(text, goldenSchema);
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.declaration;
}

function assemble(facts = release, text = goldenDeclaration, environment = staging): ReleaseBundle {
  const result = assembleRelease(validate(text), environment, facts);
  assert.equal(result.ok, true, JSON.stringify(result.ok ? {} : result.issues));
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.bundle;
}

/** Preview a bundle against the declaration and facts it was assembled from (ADR-103 D1). */
function preview(
  next: ReleaseBundle,
  facts: ReleaseFacts = release,
  previous?: ReleaseBundle,
  previousFacts?: ReleaseFacts,
  declaration = goldenDeclaration,
) {
  return previewRelease(next, { declaration: validate(declaration), facts, previousFacts }, previous);
}

function member(bundle: ReleaseBundle, name: string): string {
  return bundle.files.find((file) => file.path === name)?.content as string;
}

describe("assembleRelease", () => {
  it("carries exactly the members of a bundle plus the file list, sorted by path", () => {
    const bundle = assemble();
    assert.deepEqual(
      bundle.files.map((file) => file.path),
      [...RELEASE_MEMBER_PATHS, BUNDLE_MEMBERS_PATH].sort(),
    );
    assert.equal(RELEASE_MEMBER_PATHS.length, 5);
    assert.equal(bundle.releaseId.length, 64);
  });

  it("identifies the bundle by the digest of its own file list", () => {
    const bundle = assemble();
    const written = JSON.parse(member(bundle, BUNDLE_MEMBERS_PATH)) as BundleMembers;

    // The instance recomputes `jq -S -c members.json | sha256sum`; the canonical
    // form here is the same bytes (ADR-101 D3).
    assert.deepEqual(written, bundle.bundleMembers);
    assert.equal(bundle.releaseId, createHash("sha256").update(canonicalJson(written), "utf8").digest("hex"));
    assert.match(bundle.releaseId, /^[0-9a-f]{64}$/);

    const content = bundle.files.filter((file) => file.path !== BUNDLE_MEMBERS_PATH);
    assert.deepEqual(written.files, bundleMembersOf([...content].reverse()).files, "the list is sorted by path");
    assert.equal(
      written.files.every((entry) => /^[0-9a-f]{64}$/.test(entry.sha256)),
      true,
    );
    assert.deepEqual(verifyBundle(written, bundle.files), []);
  });

  it("names the member whose bytes no longer match the file list", () => {
    const bundle = assemble();
    const tampered = bundle.files.map((file) =>
      file.path === "compose.yml" ? { path: file.path, content: `${file.content}# tampered\n` } : file,
    );

    const issues = verifyBundle(bundle.bundleMembers, tampered);
    assert.equal(issues.length, 1);
    assert.match(issues[0], /^compose\.yml does not hash to the sha256/);
    assert.notEqual(computeReleaseId(bundleMembersOf(tampered)), bundle.releaseId);
  });

  it("rejects a file list it does not know the version of", () => {
    const bundle = assemble();
    const unknown = { ...bundle.bundleMembers, schemaVersion: 99 } as unknown as BundleMembers;

    const issues = verifyBundle(unknown, bundle.files);
    assert.equal(issues.length, 1);
    assert.match(issues[0], /schemaVersion 99/);
  });

  it("projects the compose image digests into the manifest", () => {
    const bundle = assemble();
    const compose = parseYaml(member(bundle, "compose.yml")) as { services: Record<string, { image: string }> };
    const fromCompose = Object.keys(compose.services)
      .sort()
      .map((service) => ({ service, image: compose.services[service].image }));

    assert.deepEqual(bundle.manifest.images, fromCompose);
    assert.deepEqual(
      bundle.manifest.images.map((entry) => entry.service),
      ["backend", "caddy", "db-seed", "frontend", "postgres", "postgres-migrate"],
    );
    assert.deepEqual(bundle.manifest.runtimeImages, [], "a stack with no runtime image projects an empty list");
  });

  it("projects the runtime image refs into the manifest and the identity", () => {
    const declaration = `${goldenDeclaration}\nruntimeImages:\n  nuclei:\n    owner: host\n    image: { build: nuclei }\n`;
    const facts = factsOf({
      images: release.images,
      runtimeImages: { built: { nuclei: built("registry/nuclei", "a") } },
    });
    const result = assembleRelease(validate(declaration), staging, facts);
    assert.equal(result.ok, true);
    if (!result.ok) return;

    assert.deepEqual(result.bundle.manifest.runtimeImages, [{ name: "nuclei", image: pinned("registry/nuclei", "a") }]);
    assert.equal(
      member(result.bundle, "runtime-images.json"),
      `{\n  "nuclei": "${pinned("registry/nuclei", "a")}"\n}\n`,
    );
    // The digest is content: a package that does not pin it cannot assemble.
    const unpinned = assembleRelease(validate(declaration), staging, factsOf({ images: release.images }));
    assert.equal(unpinned.ok, false);
    if (unpinned.ok) return;
    assert.deepEqual(
      unpinned.issues.map((issue) => issue.path),
      ["runtimeImages.nuclei.image"],
    );
  });

  it("states the environment, the approval policy and the migrations the images carry", () => {
    const bundle = assemble();
    const written = JSON.parse(member(bundle, RELEASE_MANIFEST_PATH)) as Record<string, unknown>;

    assert.deepEqual(written, bundle.manifest);
    assert.equal(written.schemaVersion, 1);
    assert.equal(written.environment, "staging");
    assert.equal(written.approvalRequired, false);
    assert.deepEqual(bundle.manifest.migrations, {
      postgres: ["20261219_init", "20261220_add_index"],
      clickhouse: [],
    });
  });

  it("maps every declared env key onto the services that read it", () => {
    const bundle = assemble();
    const keys = bundle.manifest.env.map((entry) => entry.key);
    assert.deepEqual(keys, [...keys].sort(), "keys are sorted");
    assert.deepEqual(
      bundle.manifest.env.find((entry) => entry.key === "PORT"),
      {
        key: "PORT",
        services: ["backend", "frontend"],
      },
    );
    assert.equal(
      bundle.manifest.env.some((entry) => entry.key === "HOSTNAME"),
      true,
    );
  });

  it("assembles the same bytes twice", () => {
    assert.deepEqual(assemble().files, assemble().files);
    assert.equal(assemble().releaseId, assemble().releaseId);
  });

  it("fails instead of shipping a bundle that does not cover the declaration", () => {
    const result = assembleRelease(validate(), staging, factsOf({ images: { built: release.images.built } }));
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.deepEqual(
      result.issues.map((issue) => issue.path),
      ["services.caddy.image", "services.postgres.image"],
    );
  });

  it("fails when the declaration ships no edge row", () => {
    const declaration = [
      "services:",
      "  backend:",
      "    owner: framework",
      "    image: { build: backend }",
      "    restart: unless-stopped",
      "    healthcheck:",
      '      test: ["CMD", "true"]',
    ].join("\n");
    const result = assembleRelease(validate(declaration), staging, release);
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.deepEqual(
      result.issues.map((issue) => issue.path),
      ["services.caddy"],
    );
  });
});

describe("previewRelease", () => {
  it("reports the images, migrations and env keys a release changes", () => {
    const previous = assemble(previousFacts, previousDeclaration);
    const result = preview(assemble(), release, previous, previousFacts);

    assert.equal(result.releaseId, assemble().releaseId);
    const moved = { from: previousFacts.images.built.backend.reference, to: release.images.built.backend.reference };
    assert.deepEqual(result.images, [
      { service: "backend", ...moved },
      { service: "db-seed", ...moved },
      { service: "postgres", from: pinned("postgres", "5"), to: pinned("postgres", "4") },
      { service: "postgres-migrate", ...moved },
    ]);
    assert.deepEqual(result.migrations.postgres, { added: ["20261220_add_index"], removed: [] });
    assert.deepEqual(result.env.added, ["HOSTNAME"]);
    assert.deepEqual(result.env.removed, []);
    assert.deepEqual(result.env.changed, []);
  });

  it("diffs the compose file into hunks", () => {
    const result = preview(assemble(), release, assemble(previousFacts));

    assert.match(result.compose, /^--- a\/compose\.yml$/m);
    assert.match(result.compose, /^\+\+\+ b\/compose\.yml$/m);
    assert.match(result.compose, /^@@ -\d+,\d+ \+\d+,\d+ @@$/m);
    assert.match(result.compose, /^- {4}image: ghcr\.io\/example\/backend@sha256:9+$/m);
    assert.match(result.compose, /^\+ {4}image: ghcr\.io\/example\/backend@sha256:1+$/m);
    assert.doesNotMatch(result.compose, /caddy@sha256/, "an unchanged image stays out of the diff");
  });

  it("treats every image as new when there is no previous release", () => {
    const result = preview(assemble());

    assert.match(result.compose, /^--- \/dev\/null$/m);
    assert.equal(
      result.images.every((entry) => entry.from === null),
      true,
    );
    assert.equal(result.images.length, 6);
    assert.deepEqual(result.migrations.postgres, { added: ["20261219_init", "20261220_add_index"], removed: [] });
  });

  it("reports nothing but the identity when a bundle is compared with itself", () => {
    const bundle = assemble();
    const result = preview(bundle, release, bundle, release);

    assert.equal(result.compose, "");
    assert.deepEqual(result.images, []);
    assert.deepEqual(result.runtimeImages, []);
    assert.deepEqual(result.migrations.postgres, { added: [], removed: [] });
    assert.deepEqual(result.env, { added: [], removed: [], changed: [] });
    assert.deepEqual(result.changes, []);
    assert.deepEqual(result.coverage, {
      baseline: "previous-release",
      codeRepositories: 2,
      upstreamImages: 2,
      datastores: 1,
      envKeys: 10,
      configFields: 19,
    });
  });

  it("reports runtime images this release installs, moves or stops running", () => {
    const withEngines = (cells: string[]) => `${goldenDeclaration}\nruntimeImages:\n${cells.join("\n")}\n`;
    const previous = assemble(
      factsOf({
        images: release.images,
        runtimeImages: { pulled: { "nuclei:3": pulled("nuclei", "3", "3"), "sqlmap:1": pulled("sqlmap", "1", "1") } },
        migrations: release.migrations,
      }),
      withEngines([
        "  sqlmap:",
        "    owner: host",
        '    image: { pull: "sqlmap:1" }',
        "  nuclei:",
        "    owner: host",
        '    image: { pull: "nuclei:3" }',
      ]),
    );
    const next = assemble(
      factsOf({
        images: release.images,
        runtimeImages: { pulled: { "nuclei:4": pulled("nuclei", "4", "4") } },
        migrations: release.migrations,
      }),
      withEngines(["  nuclei:", "    owner: host", '    image: { pull: "nuclei:4" }']),
    );

    assert.deepEqual(preview(next, release, previous).runtimeImages, [
      { name: "nuclei", from: pinned("nuclei", "3"), to: pinned("nuclei", "4") },
      { name: "sqlmap", from: pinned("sqlmap", "1"), to: null },
    ]);
  });

  it("reports migrations the release no longer carries", () => {
    const withExtra = factsOf({
      images: release.images,
      migrations: { postgres: [...release.migrations.postgres, "20261221_drop_index"], clickhouse: [] },
    });
    const result = preview(assemble(), release, assemble(withExtra), withExtra);

    assert.deepEqual(result.migrations.postgres, { added: [], removed: ["20261221_drop_index"] });
  });
});

/** The change list of one release against the one before it, in the fixture's terms. */
function moved() {
  return preview(assemble(), release, assemble(previousFacts, previousDeclaration), previousFacts);
}

describe("releaseChanges", () => {
  it("lists the five kinds in the order they are read (ADR-104 D6)", () => {
    assert.deepEqual(
      moved().changes.map((entry) => entry.kind),
      ["migration", "image", "image", "repository", "env", "config"],
    );
  });

  it("snapshots a migration as an addition, with the rows that apply it (ADR-104 D1)", () => {
    const entry = moved().changes.find((change) => change.kind === "migration");
    assert.deepEqual(entry, {
      kind: "migration",
      subject: "20261220_add_index",
      before: null,
      after: { engine: "postgres", services: ["backend", "postgres-migrate"] },
    });
  });

  it("reports an upstream image whose version moved even when its digest did not (ADR-104 D2)", () => {
    const entry = moved().changes.find((change) => change.kind === "image" && change.subject === "caddy");
    assert.deepEqual(entry, {
      kind: "image",
      subject: "caddy",
      before: { version: "2.9.0", digest: pinned("caddy", "3"), services: ["caddy"] },
      after: { version: "2.10.0", digest: pinned("caddy", "3"), services: ["caddy"] },
    });
  });

  it("carries both digests of an upstream image and the rows that pull it (ADR-104 D1)", () => {
    const entry = moved().changes.find((change) => change.kind === "image" && change.subject === "postgres");
    assert.deepEqual(entry?.before, { version: "15.7", digest: pinned("postgres", "5"), services: ["postgres"] });
    assert.deepEqual(entry?.after, { version: "16.13", digest: pinned("postgres", "4"), services: ["postgres"] });
  });

  it("names the repository with the commit and every image it produced (ADR-104 D1)", () => {
    const entry = moved().changes.find((change) => change.kind === "repository");
    const readers = ["backend", "db-seed", "postgres-migrate"];
    assert.deepEqual(entry, {
      kind: "repository",
      subject: "ghcr.io/example/backend",
      before: {
        commit: "9999999",
        images: [{ name: "backend", digest: pinned("ghcr.io/example/backend", "9"), services: readers }],
      },
      after: {
        commit: "1111111",
        images: [{ name: "backend", digest: pinned("ghcr.io/example/backend", "1"), services: readers }],
      },
    });
  });

  it("shows an env key's readers on the side that has them (ADR-104 D1)", () => {
    assert.deepEqual(
      moved().changes.find((change) => change.kind === "env"),
      {
        kind: "env",
        subject: "HOSTNAME",
        before: null,
        after: { readers: ["frontend"] },
      },
    );
  });

  it("carries a configuration field's old and new value (ADR-104 D1)", () => {
    const entry = moved().changes.find((change) => change.kind === "config");
    assert.equal(entry?.subject, "frontend");
    if (entry?.kind !== "config") throw new Error("expected a config entry");
    assert.equal(entry.before?.field, "healthcheck");
    assert.equal(entry.after?.field, "healthcheck");
    assert.equal(JSON.parse(entry.before?.value as string).interval, "15s");
    assert.equal(JSON.parse(entry.after?.value as string).interval, "30s");
  });

  it("leaves the `before` side absent when the previous sidecar carried no facts (ADR-104 D4)", () => {
    const result = preview(assemble(), release, assemble(previousFacts, previousDeclaration));
    for (const entry of result.changes.filter((change) => change.kind === "image" || change.kind === "repository")) {
      assert.equal(entry.before, null, "without facts the input cannot even be named");
    }
    assert.equal(result.coverage.baseline, "previous-release");
  });

  it("reports an addition as an addition when there is no previous release (ADR-104 D4)", () => {
    const result = preview(assemble());
    assert.equal(result.coverage.baseline, "none");
    assert.equal(
      result.changes.every((entry) => entry.before === null),
      true,
    );
  });

  it("keeps an unchanged identity whose content moved (ADR-104 D2)", () => {
    const images = (backendDigest: string) => ({
      ...release.images,
      built: {
        backend: built("ghcr.io/example/backend", backendDigest, "9999999"),
        frontend: built("ghcr.io/example/frontend", "2", "2222222"),
      },
    });
    const before = factsOf({ images: images("9"), migrations: release.migrations });
    const after = factsOf({ images: images("1"), migrations: release.migrations });
    const result = preview(assemble(after), after, assemble(before), before);

    const entry = result.changes.find((change) => change.kind === "repository");
    if (entry?.kind !== "repository" || entry.before === null || entry.after === null) {
      throw new Error("expected a repository entry with both sides");
    }
    assert.equal(entry.before.commit, entry.after.commit, "the identity did not move");
    assert.notEqual(entry.before.images[0].digest, entry.after.images[0].digest, "the content did");
  });
});

describe("canonicalJson", () => {
  it("sorts keys, drops undefined members and keeps array order", () => {
    assert.equal(canonicalJson({ b: 1, a: [2, { d: 3, c: [] }] }), '{"a":[2,{"c":[],"d":3}],"b":1}');
    assert.equal(canonicalJson({ a: 1, b: undefined }), '{"a":1}');
  });
});
