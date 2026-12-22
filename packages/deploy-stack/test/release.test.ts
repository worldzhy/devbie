import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { parse as parseYaml } from "yaml";

import {
  assembleRelease,
  bundleManifestOf,
  BUNDLE_MANIFEST_PATH,
  canonicalJson,
  computeReleaseId,
  previewRelease,
  RELEASE_MANIFEST_PATH,
  RELEASE_MEMBER_PATHS,
  validateDeclaration,
  verifyBundle,
  type BundleManifest,
  type EnvironmentIdentity,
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

const staging: EnvironmentIdentity = {
  name: "staging",
  appName: "example",
  domain: "staging.example.com",
  acmeEmail: "ops@example.com",
  activeGroups: ["ui", "seed"],
  approvalRequired: false,
};

const release: ReleaseFacts = {
  images: {
    built: {
      backend: "ghcr.io/example/backend@sha256:1111111111111111111111111111111111111111111111111111111111111111",
      frontend: "ghcr.io/example/frontend@sha256:2222222222222222222222222222222222222222222222222222222222222222",
    },
    pulled: {
      "caddy:2-alpine": "caddy@sha256:3333333333333333333333333333333333333333333333333333333333333333",
      "postgres:16-alpine": "postgres@sha256:4444444444444444444444444444444444444444444444444444444444444444",
    },
  },
  migrations: { postgres: ["20261220_add_index", "20261219_init", "20261220_add_index"], clickhouse: [] },
};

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

function member(bundle: ReleaseBundle, name: string): string {
  return bundle.files.find((file) => file.path === name)?.content as string;
}

describe("assembleRelease", () => {
  it("carries exactly the members of a bundle plus the file list, sorted by path", () => {
    const bundle = assemble();
    assert.deepEqual(
      bundle.files.map((file) => file.path),
      [...RELEASE_MEMBER_PATHS, BUNDLE_MANIFEST_PATH].sort(),
    );
    assert.equal(RELEASE_MEMBER_PATHS.length, 5);
    assert.equal(bundle.releaseId.length, 64);
  });

  it("identifies the bundle by the digest of its own file list", () => {
    const bundle = assemble();
    const written = JSON.parse(member(bundle, BUNDLE_MANIFEST_PATH)) as BundleManifest;

    // The instance recomputes `jq -S -c manifest.json | sha256sum`; the canonical
    // form here is the same bytes (ADR-101 D3).
    assert.deepEqual(written, bundle.bundleManifest);
    assert.equal(bundle.releaseId, createHash("sha256").update(canonicalJson(written), "utf8").digest("hex"));
    assert.match(bundle.releaseId, /^[0-9a-f]{64}$/);

    const content = bundle.files.filter((file) => file.path !== BUNDLE_MANIFEST_PATH);
    assert.deepEqual(written.files, bundleManifestOf([...content].reverse()).files, "the list is sorted by path");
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

    const issues = verifyBundle(bundle.bundleManifest, tampered);
    assert.equal(issues.length, 1);
    assert.match(issues[0], /^compose\.yml does not hash to the sha256/);
    assert.notEqual(computeReleaseId(bundleManifestOf(tampered)), bundle.releaseId);
  });

  it("rejects a file list it does not know the version of", () => {
    const bundle = assemble();
    const unknown = { ...bundle.bundleManifest, schemaVersion: 99 } as unknown as BundleManifest;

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
    const facts: ReleaseFacts = {
      images: release.images,
      runtimeImages: { built: { nuclei: pinned("registry/nuclei", "a") }, pulled: {} },
    };
    const result = assembleRelease(validate(declaration), staging, facts);
    assert.equal(result.ok, true);
    if (!result.ok) return;

    assert.deepEqual(result.bundle.manifest.runtimeImages, [{ name: "nuclei", image: pinned("registry/nuclei", "a") }]);
    assert.equal(
      member(result.bundle, "runtime-images.json"),
      `{\n  "nuclei": "${pinned("registry/nuclei", "a")}"\n}\n`,
    );
    // The digest is content: a package that does not pin it cannot assemble.
    const unpinned = assembleRelease(validate(declaration), staging, { images: release.images });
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
    const result = assembleRelease(validate(), staging, { images: { built: release.images.built, pulled: {} } });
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
  const previousRelease: ReleaseFacts = {
    images: {
      built: {
        backend: "ghcr.io/example/backend@sha256:9999999999999999999999999999999999999999999999999999999999999999",
        frontend: release.images.built.frontend,
      },
      pulled: release.images.pulled,
    },
    migrations: { postgres: ["20261219_init"], clickhouse: [] },
  };

  it("reports the images, migrations and env keys a release changes", () => {
    const previous = assemble(previousRelease, goldenDeclaration.replace("      - HOSTNAME\n", ""));
    const preview = previewRelease(assemble(), previous);

    assert.equal(preview.releaseId, assemble().releaseId);
    const moved = {
      from: previousRelease.images.built.backend,
      to: release.images.built.backend,
    };
    assert.deepEqual(preview.images, [
      { service: "backend", ...moved },
      { service: "db-seed", ...moved },
      { service: "postgres-migrate", ...moved },
    ]);
    assert.deepEqual(preview.migrations.postgres, { added: ["20261220_add_index"], removed: [] });
    assert.deepEqual(preview.env.added, ["HOSTNAME"]);
    assert.deepEqual(preview.env.removed, []);
    assert.deepEqual(preview.env.changed, []);
  });

  it("diffs the compose file into hunks", () => {
    const preview = previewRelease(assemble(), assemble(previousRelease));

    assert.match(preview.compose, /^--- a\/compose\.yml$/m);
    assert.match(preview.compose, /^\+\+\+ b\/compose\.yml$/m);
    assert.match(preview.compose, /^@@ -\d+,\d+ \+\d+,\d+ @@$/m);
    assert.match(preview.compose, /^- {4}image: ghcr\.io\/example\/backend@sha256:9+$/m);
    assert.match(preview.compose, /^\+ {4}image: ghcr\.io\/example\/backend@sha256:1+$/m);
    assert.doesNotMatch(preview.compose, /caddy@sha256/, "an unchanged image stays out of the diff");
  });

  it("treats every image as new when there is no previous release", () => {
    const preview = previewRelease(assemble());

    assert.match(preview.compose, /^--- \/dev\/null$/m);
    assert.equal(
      preview.images.every((entry) => entry.from === null),
      true,
    );
    assert.equal(preview.images.length, 6);
    assert.deepEqual(preview.migrations.postgres, { added: ["20261219_init", "20261220_add_index"], removed: [] });
  });

  it("reports nothing but the identity when a bundle is compared with itself", () => {
    const bundle = assemble();
    const preview = previewRelease(bundle, bundle);

    assert.equal(preview.compose, "");
    assert.deepEqual(preview.images, []);
    assert.deepEqual(preview.runtimeImages, []);
    assert.deepEqual(preview.migrations.postgres, { added: [], removed: [] });
    assert.deepEqual(preview.env, { added: [], removed: [], changed: [] });
  });

  it("reports runtime images this release installs, moves or stops running", () => {
    const withEngines = (cells: string[]) => `${goldenDeclaration}\nruntimeImages:\n${cells.join("\n")}\n`;
    const previous = assemble(
      {
        images: release.images,
        runtimeImages: {
          built: {},
          pulled: {
            "nuclei:3": pinned("nuclei", "3"),
            "sqlmap:1": pinned("sqlmap", "1"),
          },
        },
        migrations: release.migrations,
      },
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
      {
        images: release.images,
        runtimeImages: { built: {}, pulled: { "nuclei:4": pinned("nuclei", "4") } },
        migrations: release.migrations,
      },
      withEngines(["  nuclei:", "    owner: host", '    image: { pull: "nuclei:4" }']),
    );

    assert.deepEqual(previewRelease(next, previous).runtimeImages, [
      { name: "nuclei", from: pinned("nuclei", "3"), to: pinned("nuclei", "4") },
      { name: "sqlmap", from: pinned("sqlmap", "1"), to: null },
    ]);
  });

  it("reports migrations the release no longer carries", () => {
    const withExtra: ReleaseFacts = {
      images: release.images,
      migrations: { postgres: [...(release.migrations?.postgres ?? []), "20261221_drop_index"], clickhouse: [] },
    };
    const preview = previewRelease(assemble(), assemble(withExtra));

    assert.deepEqual(preview.migrations.postgres, { added: [], removed: ["20261221_drop_index"] });
  });
});

describe("canonicalJson", () => {
  it("sorts keys, drops undefined members and keeps array order", () => {
    assert.equal(canonicalJson({ b: 1, a: [2, { d: 3, c: [] }] }), '{"a":[2,{"c":[],"d":3}],"b":1}');
    assert.equal(canonicalJson({ a: 1, b: undefined }), '{"a":1}');
  });
});
