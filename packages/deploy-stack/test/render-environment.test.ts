import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import {
  ARTIFACT_PATHS,
  RELEASE_FACTS_SCHEMA_VERSION,
  renderEnvironment,
  validateDeclaration,
  type BuiltImage,
  type EnvironmentIdentity,
  type PulledImage,
  type ReleaseFacts,
} from "../src/index";

const fixtures = path.join(__dirname, "fixtures");
const goldenDeclaration = fs.readFileSync(path.join(fixtures, "stack.yml"), "utf8");
const goldenSchema = fs.readFileSync(path.join(fixtures, "stack.schema.json"), "utf8");

/** A reference of the shape the release records: `<repository>@sha256:<64 hex>` (ADR-100 D2). */
function pinned(repository: string, digit: string): string {
  return `${repository}@sha256:${digit.repeat(64)}`;
}

/** A built image with the identity the facts carry (ADR-103 D4). */
function built(repository: string, digit: string): BuiltImage {
  return { reference: pinned(repository, digit), repository, commit: digit.repeat(7) };
}

/** An upstream image with the digest and version the facts carry (ADR-103 D4). */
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

const production: EnvironmentIdentity = {
  ...staging,
  name: "production",
  domain: "www.example.com",
  activeGroups: [],
  approvalRequired: true,
};

const release: ReleaseFacts = factsOf({
  images: {
    built: { backend: built("ghcr.io/example/backend", "1"), frontend: built("ghcr.io/example/frontend", "2") },
    pulled: {
      "caddy:2-alpine": pulled("caddy", "3", "2.10.0"),
      "postgres:16-alpine": pulled("postgres", "4", "16.13"),
    },
  },
});

function validate(text = goldenDeclaration) {
  const result = validateDeclaration(text, goldenSchema);
  assert.equal(result.ok, true, "the declaration must validate before it renders");
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.declaration;
}

function render(text: string, environment = staging, facts = release) {
  return renderEnvironment(validate(text), environment, facts);
}

function renderedFiles(text: string, environment = staging, facts = release): Map<string, string> {
  const result = render(text, environment, facts);
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return new Map(result.files.map((file) => [file.path, file.content]));
}

describe("renderEnvironment", () => {
  it("matches the golden artifacts of the staging release byte for byte", () => {
    const files = renderedFiles(goldenDeclaration);
    assert.deepEqual(
      [...files.keys()],
      [ARTIFACT_PATHS.caddyfile, ARTIFACT_PATHS.compose, ARTIFACT_PATHS.envKeys, ARTIFACT_PATHS.runtimeImages],
    );

    const golden = path.join(fixtures, "rendered", "staging");
    for (const name of fs.readdirSync(golden)) {
      assert.equal(files.get(name), fs.readFileSync(path.join(golden, name), "utf8"), `${name} drifted`);
    }
  });

  it("renders the same bytes twice", () => {
    assert.deepEqual(renderedFiles(goldenDeclaration), renderedFiles(goldenDeclaration));
  });

  it("leaves out the rows of activation groups the environment does not activate", () => {
    const files = renderedFiles(goldenDeclaration, production);
    const compose = files.get(ARTIFACT_PATHS.compose) as string;
    const caddyfile = files.get(ARTIFACT_PATHS.caddyfile) as string;
    const envKeys = JSON.parse(files.get(ARTIFACT_PATHS.envKeys) as string) as { services: Record<string, string[]> };

    assert.doesNotMatch(compose, /^ {2}frontend:$/m);
    assert.doesNotMatch(compose, /^ {2}db-seed:$/m);
    assert.match(compose, /^ {2}backend:$/m);
    assert.match(caddyfile, /^www\.example\.com \{$/m);
    assert.match(caddyfile, /respond "not found" 404/);
    assert.equal(envKeys.services.frontend, undefined);
    assert.deepEqual(Object.keys(envKeys.services), ["backend", "postgres", "postgres-migrate"]);
  });

  it("reads the cell of a per-environment image column", () => {
    const declaration = [
      "services:",
      "  worker:",
      "    owner: host",
      '    restart: "no"',
      "    image:",
      "      dev: { build: worker-dev }",
      "      staging: { build: worker-staging }",
      "      production: { build: worker-production }",
    ].join("\n");
    const facts: ReleaseFacts = factsOf({
      images: {
        built: { "worker-staging": built("staging", "a"), "worker-production": built("prod", "b") },
        pulled: {},
      },
    });

    assert.match(
      renderedFiles(declaration, staging, facts).get("compose.yml") as string,
      new RegExp(`image: ${pinned("staging", "a")}`),
    );
    assert.match(
      renderedFiles(declaration, production, facts).get("compose.yml") as string,
      new RegExp(`image: ${pinned("prod", "b")}`),
    );
  });

  it("carries the shape facts a hardened row declares", () => {
    const declaration = [
      "services:",
      "  scanner:",
      "    owner: host",
      "    image: { build: scanner }",
      "    restart: unless-stopped",
      "    read_only: true",
      '    tmpfs: ["/tmp"]',
      "    stopGrace: 30s",
      "    ulimits:",
      "      nofile: { soft: 262144, hard: 262144 }",
      "    healthcheck:",
      '      test: ["CMD", "true"]',
    ].join("\n");
    const facts: ReleaseFacts = factsOf({ images: { built: { scanner: built("scanner", "c") }, pulled: {} } });

    const compose = renderedFiles(declaration, staging, facts).get(ARTIFACT_PATHS.compose) as string;
    assert.match(compose, /read_only: true/);
    assert.match(compose, /tmpfs:\n {6}- \/tmp/);
    assert.match(compose, /stop_grace_period: 30s/);
    assert.match(compose, /nofile:\n {8}soft: 262144\n {8}hard: 262144/);
  });

  it("fails when the release package pins no image for a row", () => {
    const facts: ReleaseFacts = factsOf({ images: { built: release.images.built, pulled: {} } });
    const result = render(goldenDeclaration, staging, facts);
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.deepEqual(
      result.issues.map((issue) => issue.path),
      ["services.caddy.image", "services.postgres.image"],
    );
  });

  it("fails when a pinned reference is not a digest-pinned image reference", () => {
    const facts: ReleaseFacts = factsOf({
      images: {
        built: {
          ...release.images.built,
          backend: { ...release.images.built.backend, reference: "ghcr.io/example/backend:1" },
        },
        pulled: release.images.pulled,
      },
    });
    const result = render(goldenDeclaration, staging, facts);
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.deepEqual(
      result.issues.map((issue) => issue.path),
      ["services.backend.image", "services.postgres-migrate.image", "services.db-seed.image"],
    );
    assert.match(result.issues[0].message, /not <repository>@sha256:<64 hex>/);
  });

  it("pins runtime images into their own file, sorted, and drops inactive groups", () => {
    const declaration = [
      "services:",
      "  backend:",
      "    owner: framework",
      "    image: { build: backend }",
      "    restart: unless-stopped",
      "    healthcheck:",
      '      test: ["CMD", "true"]',
      "runtimeImages:",
      "  zap:",
      "    owner: host",
      '    image: { pull: "ghcr.io/zaproxy/zap-stable:latest" }',
      "    activationGroup: scanning",
      "  nuclei:",
      "    owner: host",
      "    image: { build: nuclei }",
      "    activationGroup: scanning",
      "  common:",
      "    owner: framework",
      "    image: { build: common }",
    ].join("\n");
    const facts: ReleaseFacts = factsOf({
      images: release.images,
      runtimeImages: {
        built: { nuclei: built("registry/nuclei", "a"), common: built("registry/common", "c") },
        pulled: { "ghcr.io/zaproxy/zap-stable:latest": pulled("ghcr.io/zaproxy/zap-stable", "b", "latest") },
      },
    });

    assert.deepEqual(
      JSON.parse(
        renderedFiles(declaration, { ...staging, activeGroups: ["ui", "seed", "scanning"] }, facts).get(
          ARTIFACT_PATHS.runtimeImages,
        ) as string,
      ),
      {
        common: pinned("registry/common", "c"),
        nuclei: pinned("registry/nuclei", "a"),
        zap: pinned("ghcr.io/zaproxy/zap-stable", "b"),
      },
    );
    // `production` activates no group, so only the ungrouped entry ships.
    assert.deepEqual(
      JSON.parse(renderedFiles(declaration, production, facts).get(ARTIFACT_PATHS.runtimeImages) as string),
      { common: pinned("registry/common", "c") },
    );
  });

  it("fails when the release package pins no digest for an active runtime image", () => {
    const declaration = [
      "services:",
      "  backend:",
      "    owner: framework",
      "    image: { build: backend }",
      "    restart: unless-stopped",
      "    healthcheck:",
      '      test: ["CMD", "true"]',
      "runtimeImages:",
      "  nuclei:",
      "    owner: host",
      "    image: { build: nuclei }",
    ].join("\n");
    const result = render(declaration, staging, factsOf({ images: release.images }));
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.deepEqual(
      result.issues.map((issue) => issue.path),
      ["runtimeImages.nuclei.image"],
    );
  });

  it("fails when the edge row ships without the backend it proxies to", () => {
    const declaration = [
      "services:",
      "  caddy:",
      "    owner: framework",
      '    image: { pull: "caddy:2-alpine" }',
      "    restart: unless-stopped",
      "    healthcheck:",
      '      test: ["CMD", "true"]',
    ].join("\n");
    const result = render(declaration);
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.deepEqual(
      result.issues.map((issue) => issue.path),
      ["services.caddy"],
    );
  });
});
