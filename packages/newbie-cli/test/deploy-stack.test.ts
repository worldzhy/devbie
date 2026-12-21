import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";

import { CliError } from "@devbie/cli-kit";

import { runDeployStackRelease } from "../src/commands/deploy-stack/release";
import { runDeployStackRender } from "../src/commands/deploy-stack/render";

const fixtures = path.join(__dirname, "../../deploy-stack/test/fixtures");

const release = {
  images: {
    built: { backend: "ghcr.io/example/backend@sha256:1111", frontend: "ghcr.io/example/frontend@sha256:2222" },
    pulled: { "caddy:2-alpine": "caddy@sha256:3333", "postgres:16-alpine": "postgres@sha256:4444" },
  },
  migrations: { postgres: ["20261219_init"], clickhouse: [] },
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
  });

  after(async () => {
    await fs.rm(project, { recursive: true, force: true });
  });

  beforeEach(() => {
    console.info = () => undefined;
  });

  it("writes the four artifacts a release carries", async () => {
    await runDeployStackRender({ cwd: project, dryRun: false, env: "staging", release: "release.json" });
    const out = path.join(project, "deploy/out/staging");
    const written = (await fs.readdir(out)).sort();
    assert.deepEqual(written, ["Caddyfile", "compose.yml", "env.keys.json", "runtime-images.json"]);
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
      () => runDeployStackRelease({ cwd: broken, dryRun: false, env: "staging", release: "release.json" }),
      (error: unknown) =>
        error instanceof CliError && /services\.migrate\.owner/.test(error.message) && /invalid/.test(error.message),
    );
    await fs.rm(broken, { recursive: true, force: true });
  });

  it("assembles the bundle under its release id and prints the preview", async () => {
    const printed: string[] = [];
    console.info = (line: string) => printed.push(line);

    await runDeployStackRelease({ cwd: project, dryRun: false, env: "staging", release: "release.json" });

    const out = path.join(project, printed[0].slice(0, printed[0].lastIndexOf("/")));
    const releaseId = out.split("/").pop() as string;
    assert.match(releaseId, /^[0-9a-f]{64}$/);
    assert.deepEqual((await fs.readdir(out)).sort(), [
      "Caddyfile",
      "compose.yml",
      "env.keys.json",
      "release.json",
      "runtime-images.json",
    ]);

    const manifest = JSON.parse(await fs.readFile(path.join(out, "release.json"), "utf8")) as {
      schemaVersion: number;
      environment: string;
      approvalRequired: boolean;
      migrations: { postgres: string[] };
      images: { service: string; image: string }[];
    };
    assert.equal(manifest.schemaVersion, 1);
    assert.equal(manifest.environment, "staging");
    assert.equal(manifest.approvalRequired, false);
    assert.deepEqual(manifest.migrations.postgres, ["20261219_init"]);
    assert.equal(manifest.images.length, 6);

    const preview = JSON.parse(printed.at(-1) as string) as {
      releaseId: string;
      compose: string;
      images: unknown[];
    };
    assert.equal(preview.releaseId, releaseId);
    assert.match(preview.compose, /^--- \/dev\/null$/m, "without a previous bundle every line is new");
    assert.equal(preview.images.length, 6);
  });

  it("diffs a release against the bundle the operator names", async () => {
    const printed: string[] = [];
    console.info = (line: string) => printed.push(line);
    await runDeployStackRelease({ cwd: project, dryRun: false, env: "staging", release: "release.json" });
    const previous = printed[0].slice(0, printed[0].lastIndexOf("/"));

    const next = path.join(project, "next.json");
    await fs.writeFile(
      next,
      JSON.stringify({
        ...release,
        images: {
          ...release.images,
          built: { ...release.images.built, frontend: "ghcr.io/example/frontend@sha256:6666" },
        },
      }),
      "utf8",
    );

    printed.length = 0;
    await runDeployStackRelease({
      cwd: project,
      dryRun: false,
      env: "staging",
      release: "next.json",
      previous,
    });

    const preview = JSON.parse(printed.at(-1) as string) as {
      releaseId: string;
      images: { service: string; from: string; to: string }[];
      compose: string;
    };
    assert.deepEqual(preview.images, [
      { service: "frontend", from: "ghcr.io/example/frontend@sha256:2222", to: "ghcr.io/example/frontend@sha256:6666" },
    ]);
    assert.match(preview.compose, /^@@ -\d+,\d+ \+\d+,\d+ @@$/m);
    assert.notEqual(preview.releaseId, previous.split("/").pop(), "different content, different identity");
  });

  it("refuses a release file that pins no images", async () => {
    const empty = await fs.mkdtemp(path.join(os.tmpdir(), "newbie-deploy-stack-empty-"));
    await fs.cp(path.join(project, "deploy"), path.join(empty, "deploy"), { recursive: true });
    await fs.writeFile(path.join(empty, "release.json"), JSON.stringify({ images: {} }), "utf8");

    await assert.rejects(
      () => runDeployStackRelease({ cwd: empty, dryRun: false, env: "staging", release: "release.json" }),
      (error: unknown) => error instanceof CliError && /pins no images/.test(error.message),
    );
    await fs.rm(empty, { recursive: true, force: true });
  });

  after(() => {
    console.info = originalInfo;
  });
});
