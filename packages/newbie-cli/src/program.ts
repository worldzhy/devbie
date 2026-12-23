import { Command } from "commander";

// Published package version (package.json sits one level above both src/
// during development and dist/ in the published tarball).
import pkg from "../package.json";

import { runCreate } from "./commands/create";
import { readImageIndexFromStdin, runDeployStackImageReference } from "./commands/deploy-stack/image-reference";
import { runDeployStackRelease } from "./commands/deploy-stack/release";
import { runDeployStackRender } from "./commands/deploy-stack/render";
import { runDoctor } from "./commands/doctor";
import { runAdd } from "./commands/modules/add";
import { runApply } from "./commands/modules/apply";
import { runDrift } from "./commands/modules/drift";
import { runModules } from "./commands/modules/default";
import { runLint } from "./commands/modules/lint";
import { runRemove } from "./commands/modules/remove";
import { runUpdate } from "./commands/modules/update";
import { runWatch } from "./commands/modules/watch";
import { runStatus } from "./commands/status";
import { runTemplateUpdate } from "./commands/template/update";
import { GlobalOptions } from "./commands/shared";
import { run } from "@devbie/cli-kit";
import { parseModuleSelector } from "./lib/module-selector";

export const VERSION: string = pkg.version;

/** Accumulate a repeatable option: one value per flag, in the order given (commander's default drops repeats). */
function collect(value: string, previous: string[]): string[] {
  return [...previous, value];
}

/**
 * Reject unrecognized command names and surplus positional arguments instead
 * of silently degrading to the parent action (commander is lenient by
 * default). A retired name such as `modules install` must fail loudly: a
 * silent no-op would let stale automation report success (ADR-029).
 */
export function enforceStrictArguments(command: Command): void {
  command.allowExcessArguments(false);
  for (const child of command.commands) enforceStrictArguments(child);
}

/**
 * The static command surface (ADR-024). Module-provided namespaces are
 * attached at runtime by `registerModuleCommands` and stay outside this
 * strictness rule: their arity is owned by the module package.
 */
export function buildProgram(): Command {
  const program = new Command();

  program
    .name("newbie")
    .description("Newbie framework CLI: manage modules from the newbie-modules registry and sync project files")
    .version(VERSION)
    .option("-C, --cwd <dir>", "project root directory", process.cwd())
    .option("--dry-run", "print planned changes without writing files or running mutating commands", false)
    .option("--skip-prisma-generate", "skip `npx prisma generate` after schema changes", false);

  /**
   * Merge values of options registered on the root program regardless of
   * whether the user placed them before or after the subcommand name.
   */
  function collectOptions(command: Command): GlobalOptions {
    const globals = command.optsWithGlobals();
    return {
      cwd: (globals.cwd as string) ?? process.cwd(),
      dryRun: Boolean(globals.dryRun),
      skipPrismaGenerate: Boolean(globals.skipPrismaGenerate),
    };
  }

  // Current project lifecycle verbs: the project is the CLI's implicit
  // default resource, so they sit at the program root (ADR-024 clause 5).
  program
    .command("create <project-name>")
    .description("Scaffold a new project from the basic template")
    .option("--template-path <dir>", "use a local template directory instead of cloning newbie-starter")
    .option("--template-ref <ref>", "git ref of newbie-starter to clone the template from")
    .option("--no-git-init", "skip 'git init' in the new project", undefined)
    .action(function (this: Command, name: string) {
      const flags = this.opts();
      return run(() =>
        runCreate({
          ...collectOptions(this),
          name,
          templatePath: flags.templatePath as string | undefined,
          templateRef: flags.templateRef as string | undefined,
          gitInit: flags.gitInit as boolean | undefined,
        }),
      );
    });

  program
    .command("doctor")
    .description("Audit the installation: registry pins, copied modules, drift, env and prisma wiring")
    .option("--json", "print findings as JSON", false)
    .action(function (this: Command) {
      const flags = this.opts();
      return run(() => runDoctor({ ...collectOptions(this), json: Boolean(flags.json) }));
    });

  program
    .command("status")
    .description("Print machine-readable project state as JSON")
    .option("--drift", "include content drift against pinned pristine copies", false)
    .action(function (this: Command) {
      const flags = this.opts();
      return run(() => runStatus({ ...collectOptions(this), drift: Boolean(flags.drift) }));
    });

  // Deployment (ADR-098 D1/D2, ADR-097 D4): one noun for the package, the file
  // and the command group, three verbs — render says which files a release
  // carries, release assembles them into a bundle and identifies it, and
  // image-reference converts a registry index into the reference a release
  // records (ADR-100 D2). Apply stays on the instance, so it is not a command
  // here.
  const deployStack = program
    .command("deploy-stack")
    .description("Render a release's artifacts from deploy/stack.yml and assemble the release bundle");

  deployStack.action(() => {
    deployStack.outputHelp();
  });

  deployStack
    .command("render")
    .description("Render the compose file, edge config and env key lists one environment's release carries")
    .requiredOption("--env <environment>", "staging or production (dev never renders)")
    .requiredOption("--release <file>", "JSON file with the release's pinned image digests")
    .option(
      "--built-source <name=repository@commit>",
      "source repository and commit behind a built image; repeat once per built name",
      collect,
      [],
    )
    .option("--config <file>", "environment identity file (default deploy/environments/<env>/env.config.json)")
    .option("--out <dir>", "artifact directory (default deploy/out/<env>)")
    .action(function (this: Command) {
      const flags = this.opts();
      return run(() =>
        runDeployStackRender({
          ...collectOptions(this),
          env: flags.env as string,
          release: flags.release as string,
          builtSource: flags.builtSource as string[],
          config: flags.config as string | undefined,
          out: flags.out as string | undefined,
        }),
      );
    });

  deployStack
    .command("release")
    .description("Assemble the release bundle, identify it by releaseId and print its preview")
    .requiredOption("--env <environment>", "staging or production (dev never releases)")
    .requiredOption("--release <file>", "JSON file with the release's pinned image digests and migrations")
    .option(
      "--built-source <name=repository@commit>",
      "source repository and commit behind a built image; repeat once per built name",
      collect,
      [],
    )
    .option("--config <file>", "environment identity file (default deploy/environments/<env>/env.config.json)")
    .option("--out <dir>", "bundle directory (default deploy/out/<env>/<releaseId>)")
    .option("--previous <dir>", "previous release bundle to diff the preview against")
    .option("--previous-source <file>", "previous release's source.json: fills the from side of the change list")
    .action(function (this: Command) {
      const flags = this.opts();
      return run(() =>
        runDeployStackRelease({
          ...collectOptions(this),
          env: flags.env as string,
          release: flags.release as string,
          builtSource: flags.builtSource as string[],
          config: flags.config as string | undefined,
          out: flags.out as string | undefined,
          previous: flags.previous as string | undefined,
          previousSource: flags.previousSource as string | undefined,
        }),
      );
    });

  deployStack
    .command("image-reference")
    .description("Convert the image index JSON on standard input into one platform's digest-pinned reference")
    .requiredOption("--repository <repository>", "image repository the index belongs to, registry host included")
    .requiredOption("--platform <platform>", "target platform as <os>/<architecture>[/<variant>], e.g. linux/arm64")
    .action(function (this: Command) {
      const flags = this.opts();
      return run(async () =>
        runDeployStackImageReference({
          ...collectOptions(this),
          repository: flags.repository as string,
          platform: flags.platform as string,
          index: await readImageIndexFromStdin(),
        }),
      );
    });

  const modules = program
    .command("modules")
    .description("Inspect and manage the enabled module set (bare invocation opens the picker on a TTY)")
    .option("--json", "print the module inventory as JSON", false);

  modules.action(function (this: Command) {
    const flags = this.opts();
    return run(() => runModules({ ...collectOptions(this), json: Boolean(flags.json) }));
  });

  modules
    .command("add <keys...>")
    .description("Declare modules in newbie-modules.json and install them (npm-style add)")
    .option("-y, --yes", "skip confirmation prompts", false)
    .action(function (this: Command, keys: string[]) {
      const flags = this.opts();
      return run(() =>
        runAdd({
          ...collectOptions(this),
          yes: Boolean(flags.yes),
          keys: parseModuleSelector(keys) ?? [],
        }),
      );
    });

  modules
    .command("apply")
    .description("Reconcile the project with newbie-modules.json; --check is the CI gate")
    .option("--check", "CI gate: verify module copies and generated wiring without writing anything", false)
    .option("-y, --yes", "skip confirmation prompts", false)
    .action(function (this: Command) {
      const flags = this.opts();
      return run(() =>
        runApply({
          ...collectOptions(this),
          check: Boolean(flags.check),
          yes: Boolean(flags.yes),
        }),
      );
    });

  modules
    .command("drift")
    .description(
      "Check installed module copies against the provenance lock (local-only, offline; exits 2 on drift) — the pre-commit gate; CI runs the full check with `modules apply --check`",
    )
    .action(function (this: Command) {
      return run(() => runDrift(collectOptions(this)));
    });

  modules
    .command("remove <keys...>")
    .description("Remove modules from the enabled set (blocked while another enabled module still requires them)")
    .option("-y, --yes", "skip confirmation prompts", false)
    .action(function (this: Command, keys: string[]) {
      const flags = this.opts();
      return run(() =>
        runRemove({
          ...collectOptions(this),
          yes: Boolean(flags.yes),
          keys: parseModuleSelector(keys) ?? [],
        }),
      );
    });

  modules
    .command("update [keys...]")
    .description(
      "Update enabled module copies to the registry HEAD commit; --check is the offline drift gate against the registry checkout",
    )
    .option("--check", "CI gate: verify installed copies against the registry checkout without writing anything", false)
    .option("-y, --yes", "skip confirmation prompts", false)
    .option("--force", "overwrite locally drifted module copies", false)
    .action(function (this: Command, keys: string[]) {
      const flags = this.opts();
      return run(() =>
        runUpdate({
          ...collectOptions(this),
          check: Boolean(flags.check),
          yes: Boolean(flags.yes),
          force: Boolean(flags.force),
          keys: parseModuleSelector(keys),
        }),
      );
    });

  modules
    .command("watch [keys...]")
    .description("Watch the local newbie-modules registry and sync installed module sources into the project on change")
    .option("--all", "watch every registry module instead of only installed ones", false)
    .action(function (this: Command, keys: string[]) {
      const flags = this.opts();
      return run(() =>
        runWatch({
          ...collectOptions(this),
          all: Boolean(flags.all),
          keys: parseModuleSelector(keys),
        }),
      );
    });

  modules
    .command("lint")
    .description(
      "Enforce the module layering rules (feature -> capability -> infrastructure -> datastore) across registry sources; registry checkouts only",
    )
    .action(function (this: Command) {
      return run(() => runLint(collectOptions(this)));
    });

  const template = program.command("template").description("Manage the framework-owned part of the project template");

  template.action(() => {
    template.outputHelp();
  });

  template
    .command("update [paths...]")
    .description(
      "Update framework-owned template files (ADR-009 ownership registry: main.ts, tsconfig*, nest-cli.json, prisma.config.ts, prisma framework block, .env.example/.gitignore framework blocks, deploy/*) from the template; pass path prefixes to restrict the scope",
    )
    .option("--template-path <dir>", "use a local template directory instead of cloning newbie-starter")
    .option("--template-ref <ref>", "git ref (e.g. a template tag) of newbie-starter to sync from")
    .option("--check", "CI gate: print the diff and exit non-zero when skeleton files drift", false)
    .action(function (this: Command, paths: string[]) {
      const flags = this.opts();
      return run(() =>
        runTemplateUpdate({
          ...collectOptions(this),
          templatePath: flags.templatePath as string | undefined,
          templateRef: flags.templateRef as string | undefined,
          check: Boolean(flags.check),
          // Template-repository CI opts in via env; a created project's copied
          // gate must not inherit it (see `create`).
          registryComplete: process.env.NEWBIE_TEMPLATE_REGISTRY_COMPLETE === "1",
          paths,
        }),
      );
    });

  // Bare invocation: help + version line, exit 0 (ADR-024 clause 6).
  program.action(() => {
    program.outputHelp();
    console.info(`\nnewbie v${VERSION}`);
  });

  enforceStrictArguments(program);

  return program;
}
