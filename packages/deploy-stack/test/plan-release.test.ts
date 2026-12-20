import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import {
  canonicalJson,
  planRelease,
  validateDeclaration,
  type EnvironmentIdentity,
  type ObservedState,
  type ReleaseFacts,
  type ReleasePlan,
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

const deployed: ObservedState = {
  images: {
    backend: "ghcr.io/example/backend@sha256:9999999999999999999999999999999999999999999999999999999999999999",
    frontend: release.images.built.frontend,
    caddy: release.images.pulled["caddy:2-alpine"],
    postgres: release.images.pulled["postgres:16-alpine"],
    "postgres-migrate":
      "ghcr.io/example/backend@sha256:9999999999999999999999999999999999999999999999999999999999999999",
    "db-seed": "ghcr.io/example/backend@sha256:9999999999999999999999999999999999999999999999999999999999999999",
  },
  configHashes: {
    backend: "old-hash",
    frontend: "frontend-hash",
    caddy: "caddy-hash",
    postgres: "postgres-hash",
    "postgres-migrate": "migrate-hash",
    "db-seed": "seed-hash",
  },
  expectedConfigHashes: {
    backend: "new-hash",
    frontend: "frontend-hash",
    caddy: "caddy-hash",
    postgres: "postgres-hash",
    "postgres-migrate": "migrate-hash",
    "db-seed": "seed-hash",
  },
  migrations: { postgres: ["20261220_add_index", "20261219_init"], clickhouse: [] },
  secretKeys: [
    "PORT",
    "HOSTNAME",
    "ENVIRONMENT",
    "ALLOWED_ORIGINS",
    "PRISMA_DATABASE_URL",
    "POSTGRES_USER",
    "POSTGRES_PASSWORD",
    "POSTGRES_DB",
    "HEARTBEAT_ENDPOINT",
    "HEARTBEAT_TOKEN",
  ],
};

function validate(text = goldenDeclaration) {
  const result = validateDeclaration(text, goldenSchema);
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.declaration;
}

function plan(observed: ObservedState = deployed, options = { issuedAt: "2026-12-21T00:00:00.000Z" }) {
  return planRelease(validate(), staging, release, observed, options);
}

describe("planRelease", () => {
  it("reports the difference between the declaration and the instance", () => {
    const result = plan();
    assert.equal(result.ok, true);
    if (!result.ok) return;

    assert.deepEqual(result.plan.images, [
      {
        service: "backend",
        from: "ghcr.io/example/backend@sha256:9999999999999999999999999999999999999999999999999999999999999999",
        to: release.images.built.backend,
      },
      {
        service: "db-seed",
        from: "ghcr.io/example/backend@sha256:9999999999999999999999999999999999999999999999999999999999999999",
        to: release.images.built.backend,
      },
      {
        service: "postgres-migrate",
        from: "ghcr.io/example/backend@sha256:9999999999999999999999999999999999999999999999999999999999999999",
        to: release.images.built.backend,
      },
    ]);
    assert.deepEqual(result.plan.services, [
      { service: "backend", action: "recreate" },
      { service: "db-seed", action: "run" },
      { service: "postgres-migrate", action: "run" },
    ]);
    assert.deepEqual(result.plan.migrations.postgres, ["20261219_init", "20261220_add_index"]);
    assert.equal(result.plan.approvalRequired, true, "a migration-bearing row is recreated");
    assert.equal(result.plan.expiresAt, "2026-12-21T01:00:00.000Z");
  });

  it("seals the plan under its own content", () => {
    const result = plan();
    assert.equal(result.ok, true);
    if (!result.ok) return;

    const { planId, ...body } = result.plan;
    const digest = createHash("sha256").update(canonicalJson(body), "utf8").digest("hex");
    assert.equal(planId, digest);
    assert.match(planId, /^[0-9a-f]{64}$/);
  });

  it("summarizes the artifacts it was computed from", () => {
    const result = plan();
    assert.equal(result.ok, true);
    if (!result.ok) return;

    assert.deepEqual(
      result.plan.artifacts.files.map((file) => file.path),
      ["Caddyfile", "compose.yml", "env.keys.json"],
    );
    const digest = createHash("sha256")
      .update(canonicalJson({ files: result.plan.artifacts.files }), "utf8")
      .digest("hex");
    assert.equal(result.plan.artifacts.digest, digest);
  });

  it("needs no approval when nothing migration-bearing changes", () => {
    const steady: ObservedState = { ...deployed, configHashes: { ...deployed.expectedConfigHashes } };
    const result = plan(steady);
    assert.equal(result.ok, true);
    if (!result.ok) return;

    assert.deepEqual(result.plan.services, [
      { service: "db-seed", action: "run" },
      { service: "postgres-migrate", action: "run" },
    ]);
    assert.equal(result.plan.approvalRequired, false);
  });

  it("removes the services the declaration no longer declares", () => {
    const result = plan({ ...deployed, configHashes: { ...deployed.configHashes, "web-scanner": "scanner-hash" } });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.deepEqual(result.plan.services.at(-1), { service: "web-scanner", action: "remove" });
  });

  it("fails when the environment secret and the declared env surface disagree", () => {
    const secretKeys = deployed.secretKeys.filter((key) => key !== "ALLOWED_ORIGINS").concat("AWS_REGION");
    const result = plan({ ...deployed, secretKeys });
    assert.equal(result.ok, false);
    if (result.ok) return;

    assert.deepEqual(
      result.issues.map((issue) => [issue.path, issue.message.split(" ")[0]]),
      [
        ["env.ALLOWED_ORIGINS", "is"],
        ["env.AWS_REGION", "is"],
      ],
    );
  });

  it("fails instead of degrading when the artifacts cannot be rendered", () => {
    const facts: ReleaseFacts = { images: { built: release.images.built, pulled: {} } };
    const result = planRelease(validate(), staging, facts, deployed, { issuedAt: "2026-12-21T00:00:00.000Z" });
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.deepEqual(
      result.issues.map((issue) => issue.path),
      ["services.caddy.image", "services.postgres.image"],
    );
  });

  it("rejects an issuedAt that is not an instant", () => {
    const result = plan(deployed, { issuedAt: "yesterday" });
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.match(result.issues[0].message, /ISO-8601/);
  });

  it("serializes a plan canonically", () => {
    assert.equal(canonicalJson({ b: 1, a: [2, { d: 3, c: [] }] }), '{"a":[2,{"c":[],"d":3}],"b":1}');
    const planBody: Omit<ReleasePlan, "planId"> = {
      schemaVersion: 1,
      environment: "staging",
      createdAt: "2026-12-21T00:00:00.000Z",
      expiresAt: "2026-12-21T01:00:00.000Z",
      approvalRequired: false,
      artifacts: { digest: "d", files: [] },
      images: [],
      services: [],
      migrations: { postgres: [], clickhouse: [] },
      env: [],
    };
    assert.equal(canonicalJson(planBody), canonicalJson({ ...planBody }));
  });
});
