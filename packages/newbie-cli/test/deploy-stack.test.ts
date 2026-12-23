import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";

import { CliError } from "@devbie/cli-kit";

import { runDeployStackImageReference } from "../src/commands/deploy-stack/image-reference";
import { runDeployStackRelease } from "../src/commands/deploy-stack/release";
import { runDeployStackRender } from "../src/commands/deploy-stack/render";

const fixtures = path.join(__dirname, "../../deploy-stack/test/fixtures");

/** A reference of the shape the release records: `<repository>@sha256:<64 hex>` (ADR-100 D2). */
function pinned(repository: string, digit: string): string {
  return `${repository}@sha256:${digit.repeat(64)}`;
}

const release = {
  schemaVersion: 2,
  images: {
    built: {
      backend: pinned("ghcr.io/example/backend", "1"),
      frontend: pinned("ghcr.io/example/frontend", "2"),
    },
    pulled: {
      "caddy:2-alpine": { reference: pinned("caddy", "3"), version: "2.10.0" },
      "postgres:16-alpine": { reference: pinned("postgres", "4"), version: "16.13" },
    },
  },
  migrations: { postgres: ["20261219_init"], clickhouse: [] },
};

/** The `--built-source` arguments every render and release needs: one per built name (ADR-103 D4). */
const builtSource = ["backend=example-backend@1111111", "frontend=example-frontend@2222222"];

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
    await runDeployStackRender({ cwd: project, dryRun: false, env: "staging", release: "release.json", builtSource });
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
      () => runDeployStackRelease({ cwd: broken, dryRun: false, env: "staging", release: "release.json", builtSource }),
      (error: unknown) =>
        error instanceof CliError && /services\.migrate\.owner/.test(error.message) && /invalid/.test(error.message),
    );
    await fs.rm(broken, { recursive: true, force: true });
  });

  it("assembles the bundle under its release id and prints the preview", async () => {
    const printed: string[] = [];
    console.info = (line: string) => printed.push(line);

    await runDeployStackRelease({ cwd: project, dryRun: false, env: "staging", release: "release.json", builtSource });

    const out = path.join(project, printed[0].slice(0, printed[0].lastIndexOf("/")));
    const releaseId = out.split("/").pop() as string;
    assert.match(releaseId, /^[0-9a-f]{64}$/);
    assert.deepEqual((await fs.readdir(out)).sort(), [
      "Caddyfile",
      "compose.yml",
      "env.keys.json",
      "members.json",
      "release.json",
      "runtime-images.json",
    ]);

    const fileList = JSON.parse(await fs.readFile(path.join(out, "members.json"), "utf8")) as {
      schemaVersion: number;
      files: { path: string; sha256: string }[];
    };
    assert.equal(fileList.schemaVersion, 2);
    assert.deepEqual(
      fileList.files.map((entry) => entry.path),
      ["Caddyfile", "compose.yml", "env.keys.json", "release.json", "runtime-images.json"],
      "the file list covers the content members, not itself (ADR-101 D3)",
    );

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
    await runDeployStackRelease({ cwd: project, dryRun: false, env: "staging", release: "release.json", builtSource });
    const previous = printed[0].slice(0, printed[0].lastIndexOf("/"));

    const next = path.join(project, "next.json");
    await fs.writeFile(
      next,
      JSON.stringify({
        ...release,
        images: {
          ...release.images,
          built: { ...release.images.built, frontend: pinned("ghcr.io/example/frontend", "6") },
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
      builtSource,
      previous,
    });

    const preview = JSON.parse(printed.at(-1) as string) as {
      releaseId: string;
      images: { service: string; from: string; to: string }[];
      compose: string;
    };
    assert.deepEqual(preview.images, [
      {
        service: "frontend",
        from: pinned("ghcr.io/example/frontend", "2"),
        to: pinned("ghcr.io/example/frontend", "6"),
      },
    ]);
    assert.match(preview.compose, /^@@ -\d+,\d+ \+\d+,\d+ @@$/m);
    assert.notEqual(preview.releaseId, previous.split("/").pop(), "different content, different identity");
  });

  it("refuses to preview against a bundle whose bytes or file list disagree", async () => {
    const printed: string[] = [];
    console.info = (line: string) => printed.push(line);
    await runDeployStackRelease({ cwd: project, dryRun: false, env: "staging", release: "release.json", builtSource });
    const previous = printed[0].slice(0, printed[0].lastIndexOf("/"));

    // A member edited after the bundle was identified: the file list still names
    // the old digest (ADR-101 D3).
    const compose = path.join(project, previous, "compose.yml");
    const original = await fs.readFile(compose, "utf8");
    await fs.writeFile(compose, `${original}# edited after the fact\n`, "utf8");
    await assert.rejects(
      () =>
        runDeployStackRelease({
          cwd: project,
          dryRun: false,
          env: "staging",
          release: "release.json",
          builtSource,
          previous,
        }),
      (error: unknown) => error instanceof CliError && /compose\.yml does not hash/.test(error.message),
    );
    await fs.writeFile(compose, original, "utf8");

    // A bundle archived before ADR-101 carries no file list at all.
    await fs.rm(path.join(project, previous, "members.json"));
    await assert.rejects(
      () =>
        runDeployStackRelease({
          cwd: project,
          dryRun: false,
          env: "staging",
          release: "release.json",
          builtSource,
          previous,
        }),
      (error: unknown) => error instanceof CliError && /members\.json is missing/.test(error.message),
    );
  });

  it("refuses a release file that pins no images", async () => {
    const empty = await fs.mkdtemp(path.join(os.tmpdir(), "newbie-deploy-stack-empty-"));
    await fs.cp(path.join(project, "deploy"), path.join(empty, "deploy"), { recursive: true });
    await fs.writeFile(path.join(empty, "release.json"), JSON.stringify({ schemaVersion: 2, images: {} }), "utf8");

    await assert.rejects(
      () => runDeployStackRelease({ cwd: empty, dryRun: false, env: "staging", release: "release.json", builtSource }),
      (error: unknown) => error instanceof CliError && /pins no images/.test(error.message),
    );
    await fs.rm(empty, { recursive: true, force: true });
  });

  it("refuses release facts written before the change list existed", async () => {
    const legacy = await fs.mkdtemp(path.join(os.tmpdir(), "newbie-deploy-stack-legacy-"));
    await fs.cp(path.join(project, "deploy"), path.join(legacy, "deploy"), { recursive: true });
    // v1 pinned a digest and nothing else: no identity, no version (ADR-103 D4b).
    await fs.writeFile(
      path.join(legacy, "release.json"),
      JSON.stringify({ images: { built: { backend: pinned("ghcr.io/example/backend", "1") } } }),
      "utf8",
    );

    await assert.rejects(
      () => runDeployStackRelease({ cwd: legacy, dryRun: false, env: "staging", release: "release.json", builtSource }),
      (error: unknown) => error instanceof CliError && /carries schemaVersion undefined/.test(error.message),
    );
    await fs.rm(legacy, { recursive: true, force: true });
  });

  it("fills the `before` side of the change list from the previous release's sidecar", async () => {
    const printed: string[] = [];
    console.info = (line: string) => printed.push(line);
    await runDeployStackRelease({ cwd: project, dryRun: false, env: "staging", release: "release.json", builtSource });
    const previous = printed[0].slice(0, printed[0].lastIndexOf("/"));

    const next = path.join(project, "next.json");
    await fs.writeFile(
      next,
      JSON.stringify({
        ...release,
        images: {
          ...release.images,
          built: { ...release.images.built, frontend: pinned("ghcr.io/example/frontend", "6") },
        },
      }),
      "utf8",
    );
    const sidecar = path.join(project, "source.json");
    await fs.writeFile(
      sidecar,
      JSON.stringify({
        schemaVersion: 1,
        facts: {
          ...release,
          runtimeImages: { built: {}, pulled: {} },
          images: {
            ...release.images,
            built: {
              backend: {
                reference: pinned("ghcr.io/example/backend", "1"),
                repository: "example-backend",
                commit: "1111111",
              },
              frontend: {
                reference: pinned("ghcr.io/example/frontend", "2"),
                repository: "example-frontend",
                commit: "9999999",
              },
            },
          },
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
      builtSource,
      previous,
      previousSource: "source.json",
    });

    const preview = JSON.parse(printed.at(-1) as string) as {
      changes: {
        kind: string;
        subject: string;
        before: { commit: string | null } | null;
        after: { commit: string | null } | null;
      }[];
    };
    const repository = preview.changes.find((entry) => entry.kind === "repository");
    assert.equal(repository?.subject, "example-frontend");
    assert.equal(repository?.before?.commit, "9999999");
    assert.equal(repository?.after?.commit, "2222222");
  });

  after(() => {
    console.info = originalInfo;
  });
});

describe("deploy-stack image-reference", () => {
  const repository = "067174804713.dkr.ecr.us-east-1.amazonaws.com/nightwatch-web-scanner";
  const image = `sha256:${"2".repeat(64)}`;
  const index = JSON.stringify({
    manifests: [
      { digest: image, platform: { os: "linux", architecture: "arm64" } },
      {
        digest: `sha256:${"5".repeat(64)}`,
        platform: { os: "unknown", architecture: "unknown" },
        annotations: { "vnd.docker.reference.type": "attestation-manifest" },
      },
    ],
  });

  it("prints the digest-pinned reference of the target platform", () => {
    const printed: string[] = [];
    const original = console.info;
    console.info = (line: string) => printed.push(line);

    try {
      runDeployStackImageReference({ cwd: process.cwd(), dryRun: false, repository, platform: "linux/arm64", index });
    } finally {
      console.info = original;
    }

    assert.deepEqual(printed, [`${repository}@${image}`]);
  });

  it("refuses an index that is not JSON, a platform it cannot read and a multi-platform index", () => {
    const run = (options: { platform: string; index: string }) => () =>
      runDeployStackImageReference({ cwd: process.cwd(), dryRun: false, repository, ...options });

    assert.throws(run({ platform: "linux/arm64", index: "{ not json" }), (error: unknown) => {
      return error instanceof CliError && /not valid JSON/.test(error.message);
    });
    assert.throws(run({ platform: "arm64", index }), (error: unknown) => {
      return error instanceof CliError && /is not a platform/.test(error.message);
    });

    const multi = JSON.stringify({
      manifests: [
        { digest: image, platform: { os: "linux", architecture: "arm64" } },
        { digest: image, platform: { os: "linux", architecture: "amd64" } },
      ],
    });
    assert.throws(run({ platform: "linux/arm64", index: multi }), (error: unknown) => {
      return error instanceof CliError && /carries 2 platforms/.test(error.message);
    });
  });
});
