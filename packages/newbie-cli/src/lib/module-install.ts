import fs from "node:fs/promises";
import path from "node:path";

import { MODULES_DIR, MODULE_MANIFEST_FILE } from "@devbie/modules-state";

import { ModuleManifest, normalizeModuleManifest } from "../core/module-manifest";
import { CliError } from "@devbie/cli-kit";

export function installedModuleDir(cwd: string, key: string): string {
  return path.resolve(cwd, MODULES_DIR, key);
}

/**
 * Read the manifest of a module already copied into the project; null when the
 * directory or manifest is absent (a dry run only plans the copies).
 */
export async function readInstalledManifest(cwd: string, key: string): Promise<ModuleManifest | null> {
  const file = path.join(installedModuleDir(cwd, key), MODULE_MANIFEST_FILE);
  let raw: string;
  try {
    raw = await fs.readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  try {
    return normalizeModuleManifest(JSON.parse(raw), key);
  } catch (error) {
    throw new CliError(
      `Invalid ${path.posix.join(MODULES_DIR, key, MODULE_MANIFEST_FILE)}: ${(error as Error).message}`,
    );
  }
}

export function installedSchemaPath(cwd: string, key: string, manifest: ModuleManifest): string | null {
  if (!manifest.wiring?.prismaSchema) return null;
  return path.join(installedModuleDir(cwd, key), manifest.wiring.prismaSchema);
}

export async function readInstalledSchema(cwd: string, key: string, manifest: ModuleManifest): Promise<string | null> {
  const file = installedSchemaPath(cwd, key, manifest);
  if (!file) return null;
  try {
    return await fs.readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}
