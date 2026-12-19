import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";

import { assembleEnv, assembleEnvExample } from "../src/assemble/env";
import { assembleNestJsModules } from "../src/assemble/modules";
import { validateDatastoreCompose } from "../src/core/datastore-compose";
import { DATASTORE_RESOURCES, knownResources } from "../src/core/resource-registry";
import { IssueBag } from "../src/lib/issues";
import { createSink } from "../src/lib/sink";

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

describe("datastore compose validation", () => {
  /** `${KEY}` — spelled out so the fixture stays readable inside templates. */
  const ref = (key: string): string => "$" + "{" + key + "}";

  const envBlock = (keys: readonly string[]): string =>
    keys.length === 0
      ? "    environment: []\n"
      : "    environment:\n" + keys.map((key) => `      ${key}: "${ref(key)}"\n`).join("");

  const block = (key: string, env: readonly string[] = [], extra = ""): string => `  ${key}:
    image: "engine:1"
    volumes:
      - "./data/${key}:/data"
${envBlock(env)}    healthcheck:
      test: ["CMD", "true"]
    labels:
      "newbie.backup-engine": "${key}"
    # migrate: none
    # limits: none
${extra}`;

  /** postgres is framework-required, so every fixture carries it and its migrator. */
  const postgres = (extra = ""): string =>
    `services:\n${block("postgres", ["POSTGRES_USER", "POSTGRES_PASSWORD", "POSTGRES_DB"])}` +
    `  postgres-migrate:\n    image: "backend:1"\n${envBlock(["PRISMA_DATABASE_URL"])}${extra}`;

  it("accepts a service stating all seven facts", () => {
    const yaml = `${postgres()}${block("redis")}`;
    assert.deepEqual(validateDatastoreCompose(yaml, ["redis"]), []);
  });

  it("accepts a sibling migrator instead of the migrate comment", () => {
    const service = block("clickhouse", ["CLICKHOUSE_DB", "CLICKHOUSE_USER", "CLICKHOUSE_PASSWORD"]).replace(
      "    # migrate: none\n",
      "",
    );
    const yaml = `${postgres()}${service}  clickhouse-migrate:\n    image: "backend:1"\n`;
    assert.deepEqual(validateDatastoreCompose(yaml, ["clickhouse"]), []);
  });

  it("names the missing facts and unknown services", () => {
    const yaml = `services:\n${postgres()}  redis:\n    image: "redis:8"\n`;
    const findings = validateDatastoreCompose(yaml, ["redis", "mongo"]);
    assert.equal(findings.length, 2);
    assert.match(findings[0].message, /service 'redis' does not state: volumes, environment, healthcheck/);
    assert.match(findings[1].message, /defines no 'mongo' service/);
  });

  it("requires postgres even when resources[] does not mention it", () => {
    const findings = validateDatastoreCompose('services:\n  redis:\n    image: "redis:8"\n', ["redis"]);
    assert.ok(findings.some((finding) => finding.service === "postgres"));
  });

  it("accepts the engine contract on the postgres pair", () => {
    assert.deepEqual(validateDatastoreCompose(postgres(), []), []);
  });

  it("rejects keys outside the engine contract and keys it omits", () => {
    const yaml = `services:\n${block("postgres", [
      "POSTGRES_USER",
      "POSTGRES_DB",
      "LLM_API_KEY",
    ])}  postgres-migrate:\n    image: "backend:1"\n${envBlock(["PRISMA_DATABASE_URL"])}`;
    const findings = validateDatastoreCompose(yaml, []);
    assert.equal(findings.length, 1);
    assert.match(findings[0].message, /not allowed: LLM_API_KEY/);
    assert.match(findings[0].message, /not declared: POSTGRES_PASSWORD/);
  });

  it("rejects env_file on an engine service", () => {
    const yaml = `services:\n  postgres:\n    image: "postgres:16"\n    env_file:\n      - ./.env\n`;
    const findings = validateDatastoreCompose(yaml, []);
    assert.ok(findings.some((finding) => /reads its env from env_file/.test(finding.message)));
  });

  it("leaves host-private services outside the engine contract", () => {
    const yaml = `services:\n${postgres()}  clickhouse-backup:\n    image: "helper:1"\n    env_file:\n      - ./.env\n    environment:\n      S3_BUCKET: "x"\n`;
    assert.deepEqual(validateDatastoreCompose(yaml, []), []);
  });
});
