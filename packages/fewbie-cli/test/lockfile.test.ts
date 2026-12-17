import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { after, test } from "node:test";
import { promisify, stripVTControlCharacters } from "node:util";

import { applyModuleSelection, runApply } from "../src/commands/modules/apply";
import { runUpdate } from "../src/commands/modules/update";
import { hashContent } from "../src/lib/hashes";
import { LOCKFILE, readLockfile } from "../src/lib/lockfile";
import { MODULES_FILE } from "../src/lib/modules-file";
import { REGISTRY_MANIFEST_FILE } from "../src/registry/types";

const TARGET = "src/fewbie/modules/fixture/features/fixture/index.ts";
/** Authored payload sits at the target minus the install root (ADR-071). */
const STORAGE_TARGET = TARGET.slice("src/fewbie/modules/fixture/".length);
const ORIGINAL = "export const fixture = 1;\n";

interface Fixture {
  root: string;
  registry: string;
  project: string;
  target: string;
}

async function setup(): Promise<Fixture> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "fewbie-lock-"));
  const registry = path.join(root, "registry");
  const project = path.join(root, "project");
  const module = path.join(registry, "fixture");

  await fs.mkdir(path.join(module, path.dirname(STORAGE_TARGET)), { recursive: true });
  await fs.writeFile(
    path.join(module, REGISTRY_MANIFEST_FILE),
    JSON.stringify({
      name: "fixture",
      type: "registry:block",
      title: "Fixture",
      files: [TARGET],
      contract: {
        version: "1.2.3",
        framework: "^1.9.0",
        entry: TARGET,
        labels: ["title"],
        ports: ["save"],
        ui: ["button"],
        states: ["ready"],
      },
    }),
  );
  await fs.writeFile(path.join(module, STORAGE_TARGET), ORIGINAL);

  await fs.mkdir(project, { recursive: true });
  await fs.writeFile(path.join(project, "package.json"), "{}\n");
  await fs.writeFile(path.join(project, "fewbie.json"), `${JSON.stringify({ modules: ["fixture"] }, null, 2)}\n`);

  process.env.FEWBIE_REGISTRY_PATH = registry;
  return { root, registry, project, target: path.join(project, TARGET) };
}

/**
 * Capture stdout/stdout noise while running a command.
 *
 * Colours are stripped because colorette enables them whenever `CI` is set, so
 * an assertion on a coloured line only holds on a developer machine while the
 * same run fails in CI.
 */
async function quiet<T>(run: () => Promise<T>): Promise<{ result: T; output: string }> {
  const lines: string[] = [];
  const info = console.info;
  const write = process.stdout.write.bind(process.stdout);
  console.info = (message?: unknown) => lines.push(stripVTControlCharacters(String(message)));
  process.stdout.write = ((chunk: string) => {
    lines.push(stripVTControlCharacters(String(chunk)));
    return true;
  }) as typeof process.stdout.write;
  try {
    const result = await run();
    return { result, output: lines.join("\n") };
  } finally {
    console.info = info;
    process.stdout.write = write;
  }
}

const originalRegistryPath = process.env.FEWBIE_REGISTRY_PATH;
after(() => {
  if (originalRegistryPath === undefined) delete process.env.FEWBIE_REGISTRY_PATH;
  else process.env.FEWBIE_REGISTRY_PATH = originalRegistryPath;
});

test("apply records the npm packages a module declares (ADR-079 D5)", async () => {
  const fixture = await setup();
  try {
    const manifestPath = path.join(fixture.registry, "fixture", REGISTRY_MANIFEST_FILE);
    const manifest = JSON.parse(await fs.readFile(manifestPath, "utf8"));
    await fs.writeFile(
      manifestPath,
      JSON.stringify({ ...manifest, dependencies: ["@tanstack/react-query@^5.90.0", "dayjs"] }),
    );
    await quiet(() =>
      applyModuleSelection({ projectRoot: fixture.project, current: [], next: ["fixture"], skipInstall: true }),
    );
    const lock = await readLockfile(fixture.project);
    // The host ESLint reads this list, so it must mirror the manifest verbatim
    // (version ranges included) rather than the installed tree.
    assert.deepEqual(lock?.modules.fixture.dependencies, ["@tanstack/react-query@^5.90.0", "dayjs"]);
  } finally {
    await fs.rm(fixture.root, { recursive: true, force: true });
  }
});

test("a module without dependencies keeps the pre-ADR-079 lockfile shape", async () => {
  const fixture = await setup();
  try {
    await quiet(() =>
      applyModuleSelection({ projectRoot: fixture.project, current: [], next: ["fixture"], skipInstall: true }),
    );
    const lock = await readLockfile(fixture.project);
    assert.equal("dependencies" in lock!.modules.fixture, false);
  } finally {
    await fs.rm(fixture.root, { recursive: true, force: true });
  }
});

test("update refreshes declared dependencies and rejects a malformed list", async () => {
  const fixture = await setup();
  try {
    await quiet(() =>
      applyModuleSelection({ projectRoot: fixture.project, current: [], next: ["fixture"], skipInstall: true }),
    );
    const manifestPath = path.join(fixture.registry, "fixture", REGISTRY_MANIFEST_FILE);
    const manifest = JSON.parse(await fs.readFile(manifestPath, "utf8"));
    await fs.writeFile(manifestPath, JSON.stringify({ ...manifest, dependencies: ["dayjs"] }));
    await quiet(() => runUpdate({ cwd: fixture.project, yes: true }));
    assert.deepEqual((await readLockfile(fixture.project))?.modules.fixture.dependencies, ["dayjs"]);

    const lockfilePath = path.join(fixture.project, "fewbie.lock.json");
    const lock = JSON.parse(await fs.readFile(lockfilePath, "utf8"));
    lock.modules.fixture.dependencies = "dayjs";
    await fs.writeFile(lockfilePath, JSON.stringify(lock));
    await assert.rejects(
      quiet(() => runUpdate({ cwd: fixture.project, check: true })),
      /dependencies must be an array/,
    );
  } finally {
    await fs.rm(fixture.root, { recursive: true, force: true });
  }
});

test("hashContent normalizes line endings", () => {
  assert.equal(hashContent("a\r\nb\r\n"), hashContent("a\nb\n"));
});

test("apply writes a lockfile with the registry commit and installed hashes", async () => {
  const fixture = await setup();
  try {
    await quiet(() =>
      applyModuleSelection({ projectRoot: fixture.project, current: [], next: ["fixture"], skipInstall: true }),
    );
    const lock = await readLockfile(fixture.project);
    assert.ok(lock);
    assert.equal(lock.registry.commit, "dev");
    assert.equal(lock.modules.fixture.version, "1.2.3");
    assert.equal(lock.modules.fixture.commit, "dev");
    assert.equal(lock.modules.fixture.files[TARGET], hashContent(ORIGINAL));
  } finally {
    await fs.rm(fixture.root, { recursive: true, force: true });
  }
});

test("update --check fails and classifies a host-only edit", async () => {
  const fixture = await setup();
  try {
    await quiet(() =>
      applyModuleSelection({ projectRoot: fixture.project, current: [], next: ["fixture"], skipInstall: true }),
    );
    await fs.writeFile(fixture.target, "export const fixture = 2;\n");
    await assert.rejects(
      quiet(() => runUpdate({ cwd: fixture.project, check: true })),
      /modified locally/,
    );
  } finally {
    await fs.rm(fixture.root, { recursive: true, force: true });
  }
});

test("update --check fails when the registry moved under an untouched file", async () => {
  const fixture = await setup();
  try {
    await quiet(() =>
      applyModuleSelection({ projectRoot: fixture.project, current: [], next: ["fixture"], skipInstall: true }),
    );
    await fs.writeFile(path.join(fixture.registry, "fixture", STORAGE_TARGET), "export const fixture = 3;\n");
    await assert.rejects(
      quiet(() => runUpdate({ cwd: fixture.project, check: true })),
      /behind the registry/,
    );
  } finally {
    await fs.rm(fixture.root, { recursive: true, force: true });
  }
});

test("update --check reports a conflict when both sides moved", async () => {
  const fixture = await setup();
  try {
    await quiet(() =>
      applyModuleSelection({ projectRoot: fixture.project, current: [], next: ["fixture"], skipInstall: true }),
    );
    await fs.writeFile(fixture.target, "export const fixture = 4;\n");
    await fs.writeFile(path.join(fixture.registry, "fixture", STORAGE_TARGET), "export const fixture = 5;\n");
    await assert.rejects(
      quiet(() => runUpdate({ cwd: fixture.project, check: true })),
      /conflict/,
    );
  } finally {
    await fs.rm(fixture.root, { recursive: true, force: true });
  }
});

test("update --preview classifies without writing", async () => {
  const fixture = await setup();
  try {
    await quiet(() =>
      applyModuleSelection({ projectRoot: fixture.project, current: [], next: ["fixture"], skipInstall: true }),
    );
    await fs.writeFile(path.join(fixture.registry, "fixture", STORAGE_TARGET), "export const fixture = 6;\n");
    const { output } = await quiet(() => runUpdate({ cwd: fixture.project, preview: true, yes: true }));
    assert.match(output, /registry moved/);
    assert.equal(await fs.readFile(fixture.target, "utf8"), ORIGINAL);
  } finally {
    await fs.rm(fixture.root, { recursive: true, force: true });
  }
});

test("update writes a pristine file and refreshes the lockfile baseline", async () => {
  const fixture = await setup();
  try {
    await quiet(() =>
      applyModuleSelection({ projectRoot: fixture.project, current: [], next: ["fixture"], skipInstall: true }),
    );
    const latest = "export const fixture = 7;\n";
    await fs.writeFile(path.join(fixture.registry, "fixture", STORAGE_TARGET), latest);
    await quiet(() => runUpdate({ cwd: fixture.project, yes: true }));
    assert.equal(await fs.readFile(fixture.target, "utf8"), latest);
    const lock = await readLockfile(fixture.project);
    assert.equal(lock?.modules.fixture.files[TARGET], hashContent(latest));
  } finally {
    await fs.rm(fixture.root, { recursive: true, force: true });
  }
});

test("update advances a lockfile baseline that lags behind matching bytes", async () => {
  const fixture = await setup();
  try {
    await quiet(() =>
      applyModuleSelection({ projectRoot: fixture.project, current: [], next: ["fixture"], skipInstall: true }),
    );
    // The registry moved and the host already carries the same bytes, adopted
    // outside the CLI, so only the lockfile is behind.
    const adopted = "export const fixture = 8;\n";
    await fs.writeFile(path.join(fixture.registry, "fixture", STORAGE_TARGET), adopted);
    await fs.writeFile(fixture.target, adopted);
    await assert.rejects(
      quiet(() => runUpdate({ cwd: fixture.project, check: true })),
      /stale lockfile baseline/,
    );
    const { output } = await quiet(() => runUpdate({ cwd: fixture.project, yes: true }));
    assert.match(output, /refreshed/);
    assert.equal(await fs.readFile(fixture.target, "utf8"), adopted);
    const lock = await readLockfile(fixture.project);
    assert.equal(lock?.modules.fixture.files[TARGET], hashContent(adopted));
  } finally {
    await fs.rm(fixture.root, { recursive: true, force: true });
  }
});

test("update treats a CRLF checkout as the installed bytes (ADR-057 D4)", async () => {
  const fixture = await setup();
  try {
    await quiet(() =>
      applyModuleSelection({ projectRoot: fixture.project, current: [], next: ["fixture"], skipInstall: true }),
    );
    const crlf = ORIGINAL.replace(/\n/g, "\r\n");
    await fs.writeFile(fixture.target, crlf);
    const { output } = await quiet(() => runUpdate({ cwd: fixture.project, check: true }));
    assert.match(output, /up to date/);
    await quiet(() => runUpdate({ cwd: fixture.project, yes: true }));
    assert.equal(await fs.readFile(fixture.target, "utf8"), crlf);
  } finally {
    await fs.rm(fixture.root, { recursive: true, force: true });
  }
});

test("update --check fails when a declared file is missing (R82-05)", async () => {
  const fixture = await setup();
  try {
    await quiet(() =>
      applyModuleSelection({ projectRoot: fixture.project, current: [], next: ["fixture"], skipInstall: true }),
    );
    await fs.rm(fixture.target);
    await assert.rejects(
      quiet(() => runUpdate({ cwd: fixture.project, check: true })),
      /file\(s\) are missing/,
    );
  } finally {
    await fs.rm(fixture.root, { recursive: true, force: true });
  }
});

test("apply removes a pristine target the registry renamed away (R82-08)", async () => {
  const fixture = await setup();
  try {
    await quiet(() =>
      applyModuleSelection({ projectRoot: fixture.project, current: [], next: ["fixture"], skipInstall: true }),
    );
    const renamed = "src/fewbie/modules/fixture/features/fixture/next.ts";
    const renamedStorage = renamed.slice("src/fewbie/modules/fixture/".length);
    await fs.mkdir(path.join(fixture.registry, "fixture", path.dirname(renamedStorage)), {
      recursive: true,
    });
    await fs.writeFile(path.join(fixture.registry, "fixture", renamedStorage), "export const next = 1;\n");
    await fs.writeFile(
      path.join(fixture.registry, "fixture", REGISTRY_MANIFEST_FILE),
      JSON.stringify({
        name: "fixture",
        type: "registry:block",
        title: "Fixture",
        files: [renamed],
        contract: {
          version: "1.2.3",
          framework: "^1.9.0",
          entry: renamed,
          labels: ["title"],
          ports: ["save"],
          ui: ["button"],
          states: ["ready"],
        },
      }),
    );

    await quiet(() =>
      applyModuleSelection({
        projectRoot: fixture.project,
        current: ["fixture"],
        next: ["fixture"],
        skipInstall: true,
      }),
    );
    await assert.rejects(fs.access(fixture.target));
    assert.equal(await fs.readFile(path.join(fixture.project, renamed), "utf8"), "export const next = 1;\n");
    const lock = await readLockfile(fixture.project);
    assert.deepEqual(Object.keys(lock!.modules.fixture.files), [renamed]);
  } finally {
    await fs.rm(fixture.root, { recursive: true, force: true });
  }
});

test("remove still cleans up a module the registry has deleted (R83-12)", async () => {
  const fixture = await setup();
  try {
    await quiet(() =>
      applyModuleSelection({ projectRoot: fixture.project, current: [], next: ["fixture"], skipInstall: true }),
    );
    // The registry dropped the module before the host ran `modules remove`, so
    // resolving the old declaration set would throw (R83-12). Another module
    // keeps the registry root recognizable after the deletion.
    await fs.mkdir(path.join(fixture.registry, "keep"), { recursive: true });
    await fs.writeFile(
      path.join(fixture.registry, "keep", REGISTRY_MANIFEST_FILE),
      JSON.stringify({ name: "keep", type: "registry:feature", title: "Keep", files: ["src/keep.ts"] }),
    );
    await fs.mkdir(path.join(fixture.registry, "keep", "src"), { recursive: true });
    await fs.writeFile(path.join(fixture.registry, "keep", "src/keep.ts"), "export {};\n");
    await fs.rm(path.join(fixture.registry, "fixture"), { recursive: true, force: true });
    await fs.writeFile(path.join(fixture.project, "fewbie.json"), `${JSON.stringify({ modules: [] }, null, 2)}\n`);

    await quiet(() =>
      applyModuleSelection({ projectRoot: fixture.project, current: ["fixture"], next: [], skipInstall: true }),
    );

    await assert.rejects(fs.access(fixture.target));
    const lock = await readLockfile(fixture.project);
    assert.deepEqual(Object.keys(lock!.modules), []);
  } finally {
    await fs.rm(fixture.root, { recursive: true, force: true });
  }
});

test("update cleans up files whose module left the declaration by hand (R83-12)", async () => {
  const fixture = await setup();
  try {
    await quiet(() =>
      applyModuleSelection({ projectRoot: fixture.project, current: [], next: ["fixture"], skipInstall: true }),
    );
    // Hand-edited declaration: no `modules remove` ran, so apply never saw the
    // removal; the lockfile is the only record that the file was installed.
    await fs.writeFile(path.join(fixture.project, "fewbie.json"), `${JSON.stringify({ modules: [] }, null, 2)}\n`);

    await quiet(() => runUpdate({ cwd: fixture.project, yes: true }));

    await assert.rejects(fs.access(fixture.target));
  } finally {
    await fs.rm(fixture.root, { recursive: true, force: true });
  }
});

test("update fails closed when a declared file has no lockfile baseline (R83-13)", async () => {
  const fixture = await setup();
  try {
    await quiet(() =>
      applyModuleSelection({ projectRoot: fixture.project, current: [], next: ["fixture"], skipInstall: true }),
    );
    const latest = "export const fixture = 9;\n";
    await fs.writeFile(path.join(fixture.registry, "fixture", STORAGE_TARGET), latest);
    // Deleting one lockfile line used to downgrade the file to legacy, which is
    // auto-writable; a corrupt baseline must not silently overwrite the host.
    const lock = JSON.parse(await fs.readFile(path.join(fixture.project, "fewbie.lock.json"), "utf8"));
    delete lock.modules.fixture.files[TARGET];
    await fs.writeFile(path.join(fixture.project, "fewbie.lock.json"), JSON.stringify(lock));

    await assert.rejects(
      quiet(() => runUpdate({ cwd: fixture.project, check: true })),
      /no lockfile baseline/,
    );
    await quiet(() => runUpdate({ cwd: fixture.project, yes: true }));
    assert.equal(await fs.readFile(fixture.target, "utf8"), ORIGINAL);
  } finally {
    await fs.rm(fixture.root, { recursive: true, force: true });
  }
});

test("update rejects a lockfile entry whose files field is not a hash map (R82-06)", async () => {
  const fixture = await setup();
  try {
    await quiet(() =>
      applyModuleSelection({ projectRoot: fixture.project, current: [], next: ["fixture"], skipInstall: true }),
    );
    await fs.writeFile(
      path.join(fixture.project, "fewbie.lock.json"),
      JSON.stringify({
        lockfileVersion: 1,
        registry: { url: "", ref: "", commit: "dev" },
        modules: { fixture: { version: "1.2.3", commit: "dev", files: "nope" } },
      }),
    );
    await assert.rejects(
      quiet(() => runUpdate({ cwd: fixture.project, check: true })),
      /files must be/,
    );
  } finally {
    await fs.rm(fixture.root, { recursive: true, force: true });
  }
});

test("update without a lockfile keeps the 1.8 drift behavior", async () => {
  const fixture = await setup();
  try {
    await quiet(() =>
      applyModuleSelection({ projectRoot: fixture.project, current: [], next: ["fixture"], skipInstall: true }),
    );
    await fs.rm(path.join(fixture.project, "fewbie.lock.json"));
    await fs.writeFile(fixture.target, "export const fixture = 8;\n");
    await assert.rejects(
      quiet(() => runUpdate({ cwd: fixture.project, check: true })),
      /behind the registry/,
    );
  } finally {
    await fs.rm(fixture.root, { recursive: true, force: true });
  }
});

test("removing a module deletes pristine files and keeps host-modified ones", async () => {
  const fixture = await setup();
  try {
    await quiet(() =>
      applyModuleSelection({ projectRoot: fixture.project, current: [], next: ["fixture"], skipInstall: true }),
    );
    await fs.writeFile(fixture.target, "export const fixture = 9;\n");
    const { result } = await quiet(() =>
      applyModuleSelection({ projectRoot: fixture.project, current: ["fixture"], next: [], skipInstall: true }),
    );
    assert.deepEqual(result.kept, [TARGET]);
    assert.equal(await fs.readFile(fixture.target, "utf8"), "export const fixture = 9;\n");
  } finally {
    await fs.rm(fixture.root, { recursive: true, force: true });
  }
});

const execFileAsync = promisify(execFile);

/** Commit with an explicit identity so CI machines without git config pass. */
async function git(cwd: string, args: string[]): Promise<void> {
  await execFileAsync(
    "git",
    ["-c", "user.email=test@example.com", "-c", "user.name=Fewbie Test", "-c", "commit.gpgsign=false", ...args],
    { cwd },
  );
}

/**
 * The same one-module fixture as `setup`, but reached through a declared git
 * registry instead of `FEWBIE_REGISTRY_PATH`, so resolution yields a real
 * commit rather than the override's `dev` placeholder.
 */
async function setupGitRegistry(): Promise<Fixture> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "fewbie-git-lock-"));
  const registry = path.join(root, "registry");
  const project = path.join(root, "project");
  const module = path.join(registry, "fixture");

  await fs.mkdir(path.join(module, path.dirname(STORAGE_TARGET)), { recursive: true });
  await fs.writeFile(
    path.join(module, REGISTRY_MANIFEST_FILE),
    JSON.stringify({
      name: "fixture",
      type: "registry:block",
      title: "Fixture",
      files: [TARGET],
      contract: {
        version: "1.2.3",
        framework: "^1.9.0",
        entry: TARGET,
        labels: ["title"],
        ports: ["save"],
        ui: ["button"],
        states: ["ready"],
      },
    }),
  );
  await fs.writeFile(path.join(module, STORAGE_TARGET), ORIGINAL);
  await git(registry, ["init", "-q", "-b", "main"]);
  await git(registry, ["add", "--", "."]);
  await git(registry, ["commit", "-q", "-m", "add fixture"]);

  await fs.mkdir(project, { recursive: true });
  await fs.writeFile(path.join(project, "package.json"), "{}\n");
  await fs.writeFile(
    path.join(project, MODULES_FILE),
    `${JSON.stringify({ modules: ["fixture"], registry: { url: `file://${registry}`, ref: "main" } }, null, 2)}\n`,
  );

  delete process.env.FEWBIE_REGISTRY_PATH;
  process.env.FEWBIE_REGISTRY_CACHE_DIR = path.join(root, "cache");
  return { root, registry, project, target: path.join(project, TARGET) };
}

test("update restores a resolved registry commit that a local override left as dev", async () => {
  const fixture = await setupGitRegistry();
  try {
    await quiet(() => runApply({ cwd: fixture.project, skipInstall: true, yes: true }));
    const applied = (await readLockfile(fixture.project))!;
    const resolved = applied.registry.commit;
    assert.match(resolved, /^[0-9a-f]{40}$/u);
    assert.equal(applied.modules.fixture.commit, resolved);

    // A run through the local override records `dev` for the revision and every
    // module it loads, leaving a lockfile that cannot say which revision the
    // installed bytes came from.
    await fs.writeFile(
      path.join(fixture.project, LOCKFILE),
      JSON.stringify({
        ...applied,
        registry: { ...applied.registry, commit: "dev" },
        modules: { fixture: { ...applied.modules.fixture, commit: "dev" } },
      }),
    );
    await assert.rejects(
      quiet(() => runUpdate({ cwd: fixture.project, check: true })),
      /different registry commit/,
    );

    const { output } = await quiet(() => runUpdate({ cwd: fixture.project, yes: true }));
    assert.match(output, /refreshed registry commit/);
    const lock = (await readLockfile(fixture.project))!;
    assert.equal(lock.registry.commit, resolved);
    assert.equal(lock.modules.fixture.commit, resolved);
    // Metadata only: the installed bytes are untouched.
    assert.equal(await fs.readFile(fixture.target, "utf8"), ORIGINAL);
  } finally {
    await fs.rm(fixture.root, { recursive: true, force: true });
  }
});
