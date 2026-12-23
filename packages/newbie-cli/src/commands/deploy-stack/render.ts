import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { CliError } from "@devbie/cli-kit";
import { renderEnvironment, validateDeclaration } from "@devbie/deploy-stack";

import { GlobalOptions } from "../shared";
import {
  environmentPath,
  formatIssues,
  parseBuiltSources,
  readJson,
  readSources,
  toEnvironmentIdentity,
  toReleaseFacts,
  type EnvironmentConfigFile,
  type ReleaseFile,
} from "./shared";

export interface DeployStackRenderOptions extends GlobalOptions {
  /** `staging` or `production`; `dev` never renders (ADR-096 D2). */
  env: string;
  /** JSON file with the release's pinned images. */
  release: string;
  /** `--built-source` entries: the source repository and commit behind each built image (ADR-103 D4). */
  builtSource?: string[];
  /** Environment identity file; defaults to `deploy/environments/<env>/env.config.json`. */
  config?: string;
  /** Where the artifacts land; defaults to `deploy/out/<env>`. */
  out?: string;
}

/**
 * Render one environment's release artifacts (ADR-096 D5, ADR-097 D4).
 *
 * The instance never runs this: the artifacts ship with the release, so what
 * was approved and what runs are the same bytes. Every failure is fatal — a
 * half-rendered release is never a smaller release.
 */
export async function runDeployStackRender(options: DeployStackRenderOptions): Promise<void> {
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
  const release = toReleaseFacts(
    await readJson<ReleaseFile>(cwd, options.release),
    options.release,
    parseBuiltSources(options.builtSource ?? []),
  );

  const rendered = renderEnvironment(validated.declaration, environment, release);
  if (!rendered.ok) {
    throw new CliError(`Rendering ${options.env} failed:\n${formatIssues(rendered.issues)}`);
  }

  const outDir = options.out ?? `deploy/out/${options.env}`;
  for (const file of rendered.files) {
    const target = path.resolve(cwd, outDir, file.path);
    const digest = createHash("sha256").update(file.content, "utf8").digest("hex");
    console.info(`${options.dryRun ? "(dry-run) " : ""}${outDir}/${file.path}  ${digest}`);
    if (options.dryRun) continue;
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, file.content, "utf8");
  }
}
