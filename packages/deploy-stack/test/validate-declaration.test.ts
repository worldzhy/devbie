import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { isOneShot, validateDeclaration, type DeclarationIssue } from "../src/index";

// The golden sample is the declaration `newbie create` ships (newbie-starter
// deploy/stack.yml) against the column schema every host carries byte for byte.
const fixtures = path.join(__dirname, "fixtures");
const goldenDeclaration = fs.readFileSync(path.join(fixtures, "stack.yml"), "utf8");
const goldenSchema = fs.readFileSync(path.join(fixtures, "stack.schema.json"), "utf8");

function reject(declaration: string, schema = goldenSchema): DeclarationIssue[] {
  const result = validateDeclaration(declaration, schema);
  assert.equal(result.ok, false, "expected the declaration to be rejected");
  return result.ok ? [] : result.issues;
}

function issuePaths(issues: DeclarationIssue[]): string[] {
  return issues.map((issue) => issue.path);
}

function row(columns: string): string {
  return ["services:", "  migrate:", "    owner: framework", "    image: { build: backend }", columns].join("\n");
}

describe("validateDeclaration", () => {
  it("accepts the golden sample and fills the defaults", () => {
    const result = validateDeclaration(goldenDeclaration, goldenSchema);
    assert.equal(result.ok, true);
    if (!result.ok) return;

    assert.deepEqual(Object.keys(result.declaration.services), [
      "backend",
      "frontend",
      "caddy",
      "postgres",
      "postgres-migrate",
      "db-seed",
    ]);
    assert.equal(result.declaration.services.backend.migration, "prisma");
    assert.equal(result.declaration.services.caddy.migration, "none");
    assert.equal(result.declaration.relations.length, 7);
    assert.deepEqual(result.declaration.runtimeImages, {});
    assert.equal(isOneShot(result.declaration.services["db-seed"]), true);
  });

  it("keeps the runtime image section to its three columns", () => {
    const issues = reject(
      [
        "services:",
        "  migrate:",
        "    owner: framework",
        "    image: { build: backend }",
        '    restart: "no"',
        "runtimeImages:",
        "  engine:",
        "    owner: host",
        "    image: { build: engine }",
        "    restart: always",
      ].join("\n"),
    );
    assert.deepEqual(issuePaths(issues), ["runtimeImages.engine"]);
    assert.match(issues[0].message, /additional properties/);
  });

  it("rejects a row declared twice", () => {
    const issues = reject(
      [
        "services:",
        "  migrate:",
        "    owner: framework",
        "    image: { build: backend }",
        '    restart: "no"',
        "  migrate:",
        "    owner: host",
        "    image: { build: backend }",
        '    restart: "no"',
      ].join("\n"),
    );
    assert.match(issues[0].message, /unique/);
  });

  it("rejects an unknown column", () => {
    const issues = reject(row('    restart: "no"\n    depends_on: [postgres]'));
    assert.deepEqual(issuePaths(issues), ["services.migrate"]);
    assert.match(issues[0].message, /additional properties/);
  });

  it("rejects a row without an owner", () => {
    const issues = reject(["services:", "  migrate:", "    image: { build: backend }", '    restart: "no"'].join("\n"));
    assert.deepEqual(issuePaths(issues), ["services.migrate.owner"]);
    assert.match(issues[0].message, /required/);
  });

  it("rejects a one-shot row that declares a healthcheck", () => {
    const issues = reject(row('    restart: "no"\n    healthcheck:\n      test: ["CMD", "true"]'));
    assert.deepEqual(issuePaths(issues), ["services.migrate.healthcheck"]);
    assert.match(issues[0].message, /must be absent/);
  });

  it("rejects a long-running row without a healthcheck", () => {
    const issues = reject(row("    restart: unless-stopped"));
    assert.deepEqual(issuePaths(issues), ["services.migrate.healthcheck"]);
    assert.match(issues[0].message, /is required/);
  });

  it("rejects a relation that points at a row the declaration does not have", () => {
    const issues = reject(
      row('    restart: "no"') +
        "\nrelations:\n  - { from: migrate, to: postgres, when: healthy }\n  - { from: backend, to: migrate, when: completed }",
    );
    assert.deepEqual(issuePaths(issues), ["relations.0.to", "relations.1.from"]);
  });

  it("rejects a completion condition on a long-running target", () => {
    const issues = reject(
      [
        "services:",
        "  backend:",
        "    owner: framework",
        "    image: { build: backend }",
        "    restart: unless-stopped",
        "    healthcheck:",
        '      test: ["CMD", "true"]',
        "relations:",
        "  - { from: backend, to: backend, when: completed }",
      ].join("\n"),
    );
    assert.deepEqual(issuePaths(issues), ["relations.0.when"]);
    assert.match(issues[0].message, /one-shot/);
  });

  it("rejects a per-environment image cell that skips an environment", () => {
    const issues = reject(
      [
        "services:",
        "  migrate:",
        "    owner: framework",
        '    restart: "no"',
        "    image:",
        "      dev: { build: backend }",
        "      staging: { build: backend }",
      ].join("\n"),
    );
    assert.deepEqual(issuePaths(issues), ["services.migrate.image"]);
  });

  it("reports that the schema itself is unusable instead of accepting the declaration", () => {
    const issues = reject(goldenDeclaration, "{ not json");
    assert.match(issues[0].message, /not valid JSON/);
  });
});
