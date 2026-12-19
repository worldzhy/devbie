import fs from "node:fs/promises";
import path from "node:path";

import { envValues, parseEnv } from "../core/env-file";
import { ENV_PATH } from "../constants/paths";
import type { DatastoreResource } from "../core/resource-registry";
import { readInstalledManifest } from "./module-install";

/**
 * Collect missing .env variables per installed module and per declared
 * datastore resource.
 * Returns a map key -> missing keys. Empty map means everything is set.
 */
export async function collectMissingEnv(
  cwd: string,
  enabledKeys: string[],
  resources: readonly DatastoreResource[] = [],
): Promise<Record<string, string[]>> {
  let raw = "";
  try {
    raw = await fs.readFile(path.resolve(cwd, ENV_PATH), "utf8");
  } catch {
    // Missing .env: every required variable is missing.
  }
  const present = new Set(Object.keys(envValues(parseEnv(raw))));

  const missing: Record<string, string[]> = {};

  for (const key of enabledKeys) {
    const manifest = await readInstalledManifest(cwd, key);
    if (!manifest?.requires?.env) continue;

    const absent = Object.keys(manifest.requires.env).filter((envKey) => !present.has(envKey));
    if (absent.length > 0) missing[key] = absent;
  }

  for (const resource of resources) {
    const absent = Object.keys(resource.env).filter((envKey) => !present.has(envKey));
    if (absent.length > 0) missing[resource.key] = absent;
  }

  return missing;
}
