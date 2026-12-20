import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import {
  ARTIFACT_PATHS,
  renderEnvironment,
  validateDeclaration,
  type EnvironmentIdentity,
  type ReleaseFacts,
} from "../src/index";

const fixtures = path.join(__dirname, "fixtures");
const goldenDeclaration = fs.readFileSync(path.join(fixtures, "stack.yml"), "utf8");
const goldenSchema = fs.readFileSync(path.join(fixtures, "stack.schema.json"), "utf8");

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
};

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
    assert.deepEqual([...files.keys()], [ARTIFACT_PATHS.caddyfile, ARTIFACT_PATHS.compose, ARTIFACT_PATHS.envKeys]);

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
    const facts: ReleaseFacts = {
      images: { built: { "worker-staging": "staging@sha256:aa", "worker-production": "prod@sha256:bb" }, pulled: {} },
    };

    assert.match(renderedFiles(declaration, staging, facts).get("compose.yml") as string, /image: staging@sha256:aa/);
    assert.match(renderedFiles(declaration, production, facts).get("compose.yml") as string, /image: prod@sha256:bb/);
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
    const facts: ReleaseFacts = { images: { built: { scanner: "scanner@sha256:cc" }, pulled: {} } };

    const compose = renderedFiles(declaration, staging, facts).get(ARTIFACT_PATHS.compose) as string;
    assert.match(compose, /read_only: true/);
    assert.match(compose, /tmpfs:\n {6}- \/tmp/);
    assert.match(compose, /stop_grace_period: 30s/);
    assert.match(compose, /nofile:\n {8}soft: 262144\n {8}hard: 262144/);
  });

  it("fails when the release package pins no image for a row", () => {
    const facts: ReleaseFacts = { images: { built: release.images.built, pulled: {} } };
    const result = render(goldenDeclaration, staging, facts);
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.deepEqual(
      result.issues.map((issue) => issue.path),
      ["services.caddy.image", "services.postgres.image"],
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
