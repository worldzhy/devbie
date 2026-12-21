import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";

import { assembleEnv, assembleEnvExample } from "../src/assemble/env";
import { assembleNestJsModules } from "../src/assemble/modules";
import { datastoreRowFindings } from "../src/core/datastore-rows";
import { DATASTORE_RESOURCES, knownResources } from "../src/core/resource-registry";
import { IssueBag } from "../src/lib/issues";
import { createSink } from "../src/lib/sink";
import { validateDeclaration } from "@devbie/deploy-stack";

const directories: string[] = [];

async function makeProject(): Promise<string> {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), "newbie-resource-wiring-"));
  directories.push(cwd);
  const moduleDir = path.join(cwd, "src", "modules", "account");
  await fs.mkdir(moduleDir, { recursive: true });
  await fs.writeFile(
    path.join(moduleDir, "newbie.module.json"),
    JSON.stringify({
      key: "account",
      wiring: { file: "account.module", className: "AccountModule" },
      requires: { resources: ["redis"], env: { ACCOUNT_SECRET: "" } },
    }),
    "utf8",
  );
  return cwd;
}

afterEach(async () => {
  for (const dir of directories.splice(0)) {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe("datastore resource wiring", () => {
  it("imports the adapter package and merges its config block", async () => {
    const cwd = await makeProject();
    const sink = createSink(cwd, false);
    const issues = new IssueBag();
    const resources = knownResources(["redis"]);

    await assembleNestJsModules({ cwd, sink, issues, enabledKeys: ["account"], resources });

    const module = await fs.readFile(path.join(cwd, "src/modules/modules.module.ts"), "utf8");
    assert.match(module, /import \{ RedisModule \} from "@devbie\/newbie-redis";/);
    assert.match(module, /RedisModule,\n\s+AccountModule,/);

    const config = await fs.readFile(path.join(cwd, "src/modules/modules.config.ts"), "utf8");
    assert.match(config, /redis: \{\n\s+host: process\.env\.REDIS_HOST,/);
    assert.match(config, /password: process\.env\.REDIS_PASSWORD,/);
  });

  it("scaffolds the adapter's env keys into .env and .env.example", async () => {
    const cwd = await makeProject();
    const sink = createSink(cwd, false);
    const issues = new IssueBag();
    const resources = knownResources(["redis"]);

    await assembleEnv({ cwd, sink, issues, added: [], removed: [], enabled: ["account"], resources });
    await assembleEnvExample({ cwd, sink, issues, enabled: ["account"], resources });

    const env = await fs.readFile(path.join(cwd, ".env"), "utf8");
    assert.match(env, /REDIS_HOST=\nREDIS_PASSWORD=/);

    const example = await fs.readFile(path.join(cwd, ".env.example"), "utf8");
    assert.match(example, /# ! Redis variables/);
    assert.match(example, /REDIS_HOST=/);
  });

  it("keeps every declared resource a known package-backed adapter", () => {
    for (const resource of Object.values(DATASTORE_RESOURCES)) {
      assert.match(resource.packageName, /^@devbie\/newbie-/);
      assert.ok(Object.keys(resource.env).length > 0, `${resource.key} declares no env keys`);
      assert.ok(Object.keys(resource.config).length > 0, `${resource.key} declares no config block`);
    }
  });
});

describe("datastore rows in the declaration", () => {
  /**
   * Deliberately permissive: the row shape is the column schema's business
   * (`deploy/stack.schema.json`), and this check only reads row presence and the
   * engine each row backs up.
   */
  const SCHEMA = JSON.stringify({
    type: "object",
    required: ["services"],
    properties: {
      services: { type: "object", additionalProperties: { type: "object" } },
      relations: { type: "array" },
    },
  });

  /**
   * One `services:` row per entry; a null engine states no backupEngine. Every
   * fixture row is long-running, so each carries the probe the declaration's
   * cross-row rule demands.
   */
  const rows = (entries: Record<string, string | null>): string =>
    "services:\n" +
    Object.entries(entries)
      .map(
        ([key, engine]) =>
          `  ${key}:\n    restart: unless-stopped\n    healthcheck:\n      test: ["CMD", "true"]\n` +
          (engine === null ? "" : `    backupEngine: ${engine}\n`),
      )
      .join("");

  const declared = (text: string) => {
    const validation = validateDeclaration(text, SCHEMA);
    assert.ok(validation.ok, `fixture rejected: ${JSON.stringify(validation)}`);
    return validation.declaration;
  };

  it("accepts a row for every declared resource", () => {
    const findings = datastoreRowFindings(declared(rows({ postgres: "postgres", redis: "redis" })), ["redis"]);
    assert.deepEqual(findings, []);
  });

  it("names the missing row and the row that states no backupEngine", () => {
    const findings = datastoreRowFindings(declared(rows({ postgres: "postgres", redis: null })), ["redis", "mongo"]);
    assert.equal(findings.length, 2);
    assert.match(findings[0], /row 'redis' states no backupEngine/);
    assert.match(findings[1], /defines no 'mongo' row/);
  });

  it("requires postgres even when resources[] does not mention it", () => {
    const findings = datastoreRowFindings(declared(rows({ redis: "redis" })), ["redis"]);
    assert.equal(findings.length, 1);
    assert.match(findings[0], /defines no 'postgres' row/);
  });
});
