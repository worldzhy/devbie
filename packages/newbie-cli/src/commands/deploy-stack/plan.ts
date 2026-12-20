import fs from "node:fs/promises";
import path from "node:path";
import { CliError } from "@devbie/cli-kit";
import { planRelease, validateDeclaration, type ObservedState } from "@devbie/deploy-stack";

import { GlobalOptions } from "../shared";
import {
  environmentPath,
  formatIssues,
  readJson,
  readSources,
  toEnvironmentIdentity,
  toReleaseFacts,
  type EnvironmentConfigFile,
  type ReleaseFile,
} from "./shared";

export interface DeployStackPlanOptions extends GlobalOptions {
  env: string;
  /** JSON file with the release's pinned images. */
  release: string;
  /** What the instance observes: running images, config hashes, pending migrations, secret keys. */
  observed: string;
  config?: string;
  /** Where plans are written; defaults to `deploy/plans`. */
  out?: string;
  /** ISO-8601 instant; defaults to now. The library never reads a clock. */
  issuedAt?: string;
  ttl?: string;
}

/**
 * Compute a release plan and write it under its own content id (ADR-094,
 * ADR-096 D6). Plan is read as the approval basis, so every failure is fatal:
 * an incomplete plan is worse than none.
 */
export async function runDeployStackPlan(options: DeployStackPlanOptions): Promise<void> {
  const cwd = path.resolve(options.cwd);
  const sources = await readSources(cwd);

  const validated = validateDeclaration(sources.declaration, sources.schema);
  if (!validated.ok) {
    throw new CliError(`The stack declaration is invalid:\n${formatIssues(validated.issues)}`);
  }

  const configPath = options.config ?? environmentPath(options.env);
  const environment = toEnvironmentIdentity(
    options.env,
    await readJson<EnvironmentConfigFile>(cwd, configPath),
    configPath,
  );
  const release = toReleaseFacts(await readJson<ReleaseFile>(cwd, options.release), options.release);
  const observed = await readJson<ObservedState>(cwd, options.observed);

  const ttlSeconds = options.ttl === undefined ? undefined : Number(options.ttl);
  if (ttlSeconds !== undefined && (!Number.isFinite(ttlSeconds) || ttlSeconds <= 0)) {
    throw new CliError(`--ttl must be a positive number of seconds, got '${options.ttl}'.`);
  }

  const planned = planRelease(validated.declaration, environment, release, observed, {
    issuedAt: options.issuedAt ?? new Date().toISOString(),
    ttlSeconds,
  });
  if (!planned.ok) {
    throw new CliError(`Planning ${options.env} failed:\n${formatIssues(planned.issues)}`);
  }

  const outDir = options.out ?? "deploy/plans";
  const target = path.resolve(cwd, outDir, `${planned.plan.planId}.json`);
  console.info(`${options.dryRun ? "(dry-run) " : ""}${outDir}/${planned.plan.planId}.json`);
  if (!options.dryRun) {
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, `${JSON.stringify(planned.plan, null, 2)}\n`, "utf8");
  }

  // One line of impact rather than a page of detail (ADR-094 补记 B).
  const summary = {
    planId: planned.plan.planId,
    images: planned.plan.images.length,
    recreated: planned.plan.services
      .filter((entry) => entry.action !== "run" && entry.action !== "remove")
      .map((entry) => entry.service),
    migrations: planned.plan.migrations,
    envKeys: planned.plan.env.length,
    approvalRequired: planned.plan.approvalRequired,
  };
  console.info(JSON.stringify(summary));
}
