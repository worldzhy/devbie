import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";

import { CliError } from "@devbie/cli-kit";

import { runDeployStackPlan } from "../src/commands/deploy-stack/plan";
import { runDeployStackRender } from "../src/commands/deploy-stack/render";

const fixtures = path.join(__dirname, "../../deploy-stack/test/fixtures");

const release = {
  images: {
    built: { backend: "ghcr.io/example/backend@sha256:1111", frontend: "ghcr.io/example/frontend@sha256:2222" },
    pulled: { "caddy:2-alpine": "caddy@sha256:3333", "postgres:16-alpine": "postgres@sha256:4444" },
  },
};

const observed = {
  images: {},
  configHashes: {},
  expectedConfigHashes: {},
  migrations: { postgres: [], clickhouse: [] },
  secretKeys: [
    "ALLOWED_ORIGINS",
    "ENVIRONMENT",
    "HEARTBEAT_ENDPOINT",
    "HEARTBEAT_TOKEN",
    "HOSTNAME",
    "PORT",
    "POSTGRES_DB",
    "POSTGRES_PASSWORD",
    "POSTGRES_USER",
    "PRISMA_DATABASE_URL",
  ],
};

describe("deploy-stack commands", () => {
  let project: string;
  const originalInfo = console.info;

  before(async () => {
    project = await fs.mkdtemp(path.join(os.tmpdir(), "newbie-deploy-stack-"));
    await fs.mkdir(path.join(project, "deploy/environments/staging"), { recursive: true });
    await fs.copyFile(path.join(fixtures, "stack.yml"), path.join(project, "deploy/stack.yml"));
    await fs.copyFile(path.join(fixtures, "stack.schema.json"), path.join(project, "deploy/stack.schema.json"));
    await fs.writeFile(
      path.join(project, "deploy/environments/staging/env.config.json"),
      JSON.stringify({
        appName: "example",
        siteDomain: "staging.example.com",
        acmeEmail: "ops@example.com",
        approvalRequired: false,
        activeGroups: ["ui", "seed"],
      }),
      "utf8",
    );
    await fs.writeFile(path.join(project, "release.json"), JSON.stringify(release), "utf8");
    await fs.writeFile(path.join(project, "observed.json"), JSON.stringify(observed), "utf8");
  });

  after(async () => {
    await fs.rm(project, { recursive: true, force: true });
  });

  beforeEach(() => {
    console.info = () => undefined;
  });

  it("writes the three artifacts a release carries", async () => {
    await runDeployStackRender({ cwd: project, dryRun: false, env: "staging", release: "release.json" });
    const out = path.join(project, "deploy/out/staging");
    const written = (await fs.readdir(out)).sort();
    assert.deepEqual(written, ["Caddyfile", "compose.yml", "env.keys.json"]);
    assert.match(await fs.readFile(path.join(out, "Caddyfile"), "utf8"), /staging\.example\.com \{/);
  });

  it("refuses a declaration that does not validate", async () => {
    const broken = await fs.mkdtemp(path.join(os.tmpdir(), "newbie-deploy-stack-broken-"));
    await fs.cp(path.join(project, "deploy"), path.join(broken, "deploy"), { recursive: true });
    await fs.writeFile(
      path.join(broken, "deploy/stack.yml"),
      'services:\n  migrate:\n    image: { build: backend }\n    restart: "no"\n',
      "utf8",
    );
    await fs.copyFile(path.join(project, "release.json"), path.join(broken, "release.json"));

    await assert.rejects(
      () => runDeployStackRender({ cwd: broken, dryRun: false, env: "staging", release: "release.json" }),
      (error: unknown) =>
        error instanceof CliError && /services\.migrate\.owner/.test(error.message) && /invalid/.test(error.message),
    );
    await fs.rm(broken, { recursive: true, force: true });
  });

  it("reports what the release changes and seals the plan under its id", async () => {
    const printed: string[] = [];
    console.info = (line: string) => printed.push(line);

    await runDeployStackPlan({
      cwd: project,
      dryRun: false,
      env: "staging",
      release: "release.json",
      observed: "observed.json",
      issuedAt: "2026-12-21T00:00:00.000Z",
    });

    const planFile = printed[0].split("/").pop() as string;
    assert.match(planFile, /^[0-9a-f]{64}\.json$/);
    const written = JSON.parse(await fs.readFile(path.join(project, "deploy/plans", planFile), "utf8")) as {
      planId: string;
      environment: string;
      expiresAt: string;
      approvalRequired: boolean;
    };
    assert.equal(`${written.planId}.json`, planFile);
    assert.equal(written.environment, "staging");
    assert.equal(written.expiresAt, "2026-12-21T01:00:00.000Z");
    // Nothing runs yet, so the migration-bearing backend is created and the plan
    // needs an approval even though the environment does not (ADR-096 D7).
    assert.equal(written.approvalRequired, true);

    const summary = JSON.parse(printed[1]) as { planId: string; images: number; envKeys: number };
    assert.equal(summary.planId, written.planId);
    assert.equal(summary.envKeys, 10);
  });

  it("fails a plan whose secret and declaration disagree", async () => {
    const wrong = await fs.mkdtemp(path.join(os.tmpdir(), "newbie-deploy-stack-secret-"));
    await fs.cp(path.join(project, "deploy"), path.join(wrong, "deploy"), { recursive: true });
    await fs.copyFile(path.join(project, "release.json"), path.join(wrong, "release.json"));
    await fs.writeFile(
      path.join(wrong, "observed.json"),
      JSON.stringify({ ...observed, secretKeys: ["PORT"] }),
      "utf8",
    );

    await assert.rejects(
      () =>
        runDeployStackPlan({
          cwd: wrong,
          dryRun: false,
          env: "staging",
          release: "release.json",
          observed: "observed.json",
        }),
      (error: unknown) => error instanceof CliError && /env\.PRISMA_DATABASE_URL/.test(error.message),
    );
    await fs.rm(wrong, { recursive: true, force: true });
  });

  after(() => {
    console.info = originalInfo;
  });
});
