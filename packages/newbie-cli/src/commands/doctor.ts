import fs from "node:fs/promises";
import path from "node:path";
import figlet from "figlet";
import { bold, cyan, gray, green, red, yellow } from "colorette";
import { MODULES_DIR, MODULES_JSON, moduleKeys } from "@devbie/modules-state";

import {
  MODULES_CONFIG_TS,
  MODULES_MODULE_TS,
  PRISMA_SCHEMA_MAIN,
  PRISMA_SCHEMA_MODELS_DIR,
  DEPLOY_STACK,
  DEPLOY_STACK_SCHEMA,
} from "../constants/paths";
import { validateDeclaration } from "@devbie/deploy-stack";
import { datastoreRowFindings } from "../core/datastore-rows";
import { diffSnapshots } from "../core/drift";
import { filesToSnapshot, lockEntryFor } from "../core/module-lock";
import { findMissingEnabledModules } from "../core/module-closure";
import { moduleSchemaNamespace, readDatasourceSchemas } from "../core/prisma-schema";
import { DATASTORE_RESOURCES, knownResources, unknownResources } from "../core/resource-registry";
import { collectMissingEnv } from "../lib/check";
import { CliError, fileExists } from "@devbie/cli-kit";
import { snapshotInstalledModule } from "../lib/drift";
import { readModuleLock } from "../lib/module-lock";
import { formatRegistryLocation, listRegistryKeys, readRegistryModule, resolveRegistry } from "../lib/registry";
import { readInstalledManifest } from "../lib/module-install";
import { readModulesState, stateExists } from "../lib/modules-state";

import { GlobalOptions } from "./shared";

interface DoctorFinding {
  level: "error" | "notice";
  message: string;
}

export interface DoctorOptions extends GlobalOptions {
  /** Print findings as JSON instead of human-readable text. */
  json?: boolean;
}

export async function runDoctor(options: DoctorOptions): Promise<void> {
  if (!options.json) {
    console.info(
      figlet.textSync("Newbie", {
        font: "Epic",
        width: 80,
        whitespaceBreak: true,
      }),
    );
  }

  const cwd = path.resolve(options.cwd);
  const findings: DoctorFinding[] = [];
  const error = (message: string): void => {
    findings.push({ level: "error", message });
  };
  const notice = (message: string): void => {
    findings.push({ level: "notice", message });
  };

  // [check 1] newbie-modules.json
  if (!(await stateExists(cwd))) {
    throw new CliError(`${MODULES_JSON} not found. Run 'newbie modules' to declare modules first.`);
  }
  const state = await readModulesState(cwd);
  const lock = await readModuleLock(cwd);
  const keys = moduleKeys(state);

  // [check 2] registry
  const registry = await resolveRegistry({ fetch: false, cwd });
  if (registry && !options.json) {
    console.info(`Registry: ${formatRegistryLocation(registry)}\n`);
  } else if (!registry) {
    notice("Registry unavailable offline; registry checks skipped (set NEWBIE_MODULES_PATH or run an online command).");
  }

  if (registry) {
    const known = new Set(await listRegistryKeys(registry.root));
    // Name the tree the answer came from and how to refresh it: an unfetched cache
    // otherwise reads as proof that the registry never carried the module.
    const source = `${registry.local ? "local checkout" : "cached snapshot"} @ ${
      registry.sourceCommit?.slice(0, 7) ?? "unknown"
    }`;
    for (const key of keys) {
      if (known.has(key)) continue;
      const remedy = registry.local
        ? "check out the declared registry ref, or add the module to the registry"
        : `refresh the cache with 'newbie modules update ${key}'`;
      error(`Module '${key}' is not present in the ${source}; ${remedy}.`);
    }
  }

  // The declaration is read once: [check 2b] needs its rows and [check 7]
  // reports whatever keeps it from being trusted.
  const stackText = await fs.readFile(path.resolve(cwd, DEPLOY_STACK), "utf8").catch(() => null);
  const stackSchema =
    stackText === null ? null : await fs.readFile(path.resolve(cwd, DEPLOY_STACK_SCHEMA), "utf8").catch(() => null);
  const stackValidation =
    stackText === null || stackSchema === null ? null : validateDeclaration(stackText, stackSchema);

  // [check 2b] datastore resources (ADR-093): declared here, wired by the CLI,
  // and given a row in the declaration — the compose layer that used to carry
  // them retired with ADR-096 D1.
  for (const key of unknownResources(state.resources)) {
    error(
      `${MODULES_JSON} declares unknown datastore resource '${key}'; known resources: ${Object.keys(
        DATASTORE_RESOURCES,
      ).join(", ")}.`,
    );
  }
  const resources = knownResources(state.resources);
  let declaredDependencies = new Set<string>();
  try {
    const pkg = JSON.parse(await fs.readFile(path.resolve(cwd, "package.json"), "utf8")) as {
      dependencies?: Record<string, string>;
    };
    declaredDependencies = new Set(Object.keys(pkg.dependencies ?? {}));
  } catch {
    notice("package.json unreadable; datastore package checks skipped.");
  }
  for (const resource of resources) {
    if (!declaredDependencies.has(resource.packageName)) {
      error(
        `${resource.key}: ${resource.packageName} is missing from package.json; run 'newbie modules apply' to install the adapter.`,
      );
    }
    if (await fileExists(cwd, `${MODULES_DIR}/${resource.key}`)) {
      error(
        `${resource.key}: ${MODULES_DIR}/${resource.key} still exists; datastores are resources now (ADR-093), not copied modules — delete the directory and import ${resource.packageName} instead.`,
      );
    }
  }
  for (const resource of Object.values(DATASTORE_RESOURCES)) {
    if (!declaredDependencies.has(resource.packageName)) continue;
    if (resources.some((declared) => declared.key === resource.key)) continue;
    error(
      `${resource.packageName} is installed but '${resource.key}' is not listed in ${MODULES_JSON} resources; declare it or remove the dependency.`,
    );
  }
  if (resources.length > 0) {
    if (stackText === null) {
      error(
        `${DEPLOY_STACK} is missing; a host running ${resources
          .map((resource) => resource.key)
          .join(", ")} declares those datastores as rows there (ADR-096 D1).`,
      );
    } else if (stackValidation?.ok) {
      for (const message of datastoreRowFindings(
        stackValidation.declaration,
        resources.map((resource) => resource.key),
      )) {
        error(message);
      }
    }
  }

  // [check 3] generated wiring
  if (!(await fileExists(cwd, MODULES_MODULE_TS))) {
    error(`Generated ${MODULES_MODULE_TS} is missing; run 'newbie modules apply'.`);
  }
  if (!(await fileExists(cwd, MODULES_CONFIG_TS))) {
    error(`Generated ${MODULES_CONFIG_TS} is missing; run 'newbie modules apply'.`);
  }

  // [check 4] per-module state
  const moduleGraph = new Map<string, readonly string[]>();
  const missingEnv = await collectMissingEnv(cwd, keys, resources);
  const datasourceContent = await fs.readFile(path.resolve(cwd, PRISMA_SCHEMA_MAIN), "utf8").catch(() => null);
  const datasourceSchemas = datasourceContent ? readDatasourceSchemas(datasourceContent) : null;
  if (datasourceContent && datasourceSchemas === null) {
    notice(`Cannot parse schemas array in ${PRISMA_SCHEMA_MAIN}.`);
  }

  for (const key of keys) {
    const label = bold(key);

    if (!(await fileExists(cwd, `${MODULES_DIR}/${key}`))) {
      error(`${label}: module directory missing; run 'newbie modules apply'.`);
      continue;
    }

    const manifest = await readInstalledManifest(cwd, key);
    if (!manifest) {
      error(`${label}: newbie.module.json missing or unreadable.`);
      continue;
    }
    moduleGraph.set(key, manifest.requires?.modules ?? []);

    if (manifest.wiring?.prismaSchema) {
      if (!(await fileExists(cwd, path.posix.join(PRISMA_SCHEMA_MODELS_DIR, `${key}.prisma`)))) {
        error(`${label}: ${PRISMA_SCHEMA_MODELS_DIR}/${key}.prisma missing; run 'newbie modules apply'.`);
      }
      if (datasourceSchemas && !datasourceSchemas.includes(moduleSchemaNamespace(key))) {
        error(`${label}: datasource schemas lacks '${moduleSchemaNamespace(key)}'.`);
      }
    }

    if (missingEnv[key]) {
      error(`${label}: missing env ${missingEnv[key].join(", ")}`);
    }

    const locked = lockEntryFor(lock, key);
    const pinnedCommit = locked?.sourceCommit ?? null;
    if (registry?.sourceCommit && pinnedCommit && pinnedCommit !== registry.sourceCommit) {
      notice(
        `${label}: update available (${pinnedCommit.slice(0, 7)} -> ${registry.sourceCommit.slice(0, 7)}); run 'newbie modules update'.`,
      );
    }

    // Deprecation: the module still works but must not spread to new hosts.
    if (manifest.deprecated) {
      notice(`${label}: deprecated — ${manifest.deprecated}`);
    }

    // Local customisation: the lock manifest answers offline (ADR-041).
    if (locked) {
      const installed = await snapshotInstalledModule(cwd, key);
      if (installed) {
        const drift = diffSnapshots(installed, filesToSnapshot(locked.files));
        if (!drift.clean) {
          const details = [
            ...drift.changed.map((file) => `changed: ${file}`),
            ...drift.added.map((file) => `added: ${file}`),
            ...drift.removed.map((file) => `removed: ${file}`),
          ].join("; ");
          // Local drift is a normal state: consumers edit assembled modules
          // and back-port them to the registry. Report as a notice so doctor
          // does not fail the build during active development.
          notice(`${label}: local drift detected (${details}); back-port to the registry when ready.`);
        }
      }
    }
  }

  // [check 4b] declared moduleDependencies must all be enabled.
  for (const { module, dependency } of findMissingEnabledModules(keys, moduleGraph)) {
    error(
      `'${dependency}' must be enabled because module '${module}' declares it as a module dependency; run 'newbie modules apply'.`,
    );
  }

  // [check 5] copied module directories that newbie-modules.json does not know about.
  const copied = new Set(
    (
      await fs
        .readdir(path.resolve(cwd, MODULES_DIR), { withFileTypes: true })
        .catch((): import("node:fs").Dirent[] => [])
    )
      .filter((dirent) => dirent.isDirectory())
      .map((dirent) => dirent.name),
  );
  for (const dir of copied) {
    if (!keys.includes(dir)) {
      const isRegistryModule = registry ? (await readRegistryModule(registry.root, dir)) !== null : false;
      if (isRegistryModule) {
        notice(
          `Extra module directory '${dir}' not declared in ${MODULES_JSON}; run 'newbie modules apply' to remove it.`,
        );
      }
    }
  }

  // [check 6] orphan prisma fragments whose module is no longer enabled.
  const enabledKeySet = new Set(keys);
  const modelFiles = await fs.readdir(path.resolve(cwd, PRISMA_SCHEMA_MODELS_DIR)).catch((): string[] => []);
  for (const file of modelFiles) {
    if (!file.endsWith(".prisma")) continue;
    const orphanKey = file.slice(0, -".prisma".length);
    if (!enabledKeySet.has(orphanKey)) {
      error(
        `Orphan prisma fragment '${PRISMA_SCHEMA_MODELS_DIR}/${file}' (module '${orphanKey}' not enabled); run 'newbie modules apply' to remove it.`,
      );
    }
  }

  // [check 7] deployment declaration (ADR-096 D1, ADR-097 D4): the same
  // validator `deploy-stack render` runs, reported as findings instead of files.
  if (stackText === null) {
    notice(`${DEPLOY_STACK} is absent; this project declares no stack yet, so nothing renders (ADR-096).`);
  } else if (stackSchema === null) {
    error(`${DEPLOY_STACK_SCHEMA} is missing; run 'newbie template update' so the declaration can be checked.`);
  } else if (stackValidation && !stackValidation.ok) {
    for (const issue of stackValidation.issues) {
      error(`${DEPLOY_STACK}: ${issue.path || "<document>"}: ${issue.message}`);
    }
  }

  const errors = findings.filter((finding) => finding.level === "error");
  const notices = findings.filter((finding) => finding.level === "notice");

  if (options.json) {
    console.info(
      JSON.stringify(
        {
          cwd,
          registry: registry
            ? {
                available: true,
                local: registry.local,
                refreshed: registry.refreshed,
                path: registry.root,
                sourceCommit: registry.sourceCommit,
              }
            : { available: false },
          errors: errors.map((finding) => finding.message),
          notices: notices.map((finding) => finding.message),
        },
        null,
        2,
      ),
    );
    if (errors.length > 0) process.exitCode = 1;
    return;
  }

  for (const finding of errors) console.info(red(`  ✗ ${finding.message}`));
  for (const finding of notices) console.info(yellow(`  ! ${finding.message}`));
  if (findings.length === 0) {
    console.info(green("\n✓ Everything looks good.\n"));
  } else {
    console.info(gray(`\n${errors.length} error(s), ${notices.length} notice(es).\n`));
    console.info(cyan("(notices are informational; errors make the command fail)"));
  }

  if (errors.length > 0) {
    throw new CliError(`Doctor found ${errors.length} problem(s).`);
  }
}
