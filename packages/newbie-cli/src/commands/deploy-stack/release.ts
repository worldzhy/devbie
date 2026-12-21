import fs from "node:fs/promises";
import path from "node:path";
import { CliError } from "@devbie/cli-kit";
import {
  assembleRelease,
  computeReleaseId,
  previewRelease,
  RELEASE_MANIFEST_PATH,
  RELEASE_MEMBER_PATHS,
  RELEASE_SCHEMA_VERSION,
  validateDeclaration,
  type ReleaseBundle,
  type ReleaseManifest,
  type RenderedFile,
} from "@devbie/deploy-stack";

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

export interface DeployStackReleaseOptions extends GlobalOptions {
  /** `staging` or `production`; `dev` never releases (ADR-096 D2). */
  env: string;
  /** JSON file with the release's pinned images and migrations. */
  release: string;
  /** Environment identity file; defaults to `deploy/environments/<env>/env.config.json`. */
  config?: string;
  /** Where the bundle lands; defaults to `deploy/out/<env>/<releaseId>`. */
  out?: string;
  /** Directory of the previous bundle; the preview diffs against it (ADR-098 D2). */
  previous?: string;
}

/**
 * Assemble one environment's release bundle, identify it by `releaseId` and
 * print its preview (ADR-098 D1/D2).
 *
 * The bundle is what gets approved and applied; the preview only answers
 * "approve or not". Every failure is fatal — a bundle the instance cannot verify
 * is never a smaller bundle.
 */
export async function runDeployStackRelease(options: DeployStackReleaseOptions): Promise<void> {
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

  const assembled = assembleRelease(validated.declaration, environment, release);
  if (!assembled.ok) {
    throw new CliError(`Assembling the ${options.env} release failed:\n${formatIssues(assembled.issues)}`);
  }

  const previous = options.previous === undefined ? undefined : await readBundle(cwd, options.previous);
  const preview = previewRelease(assembled.bundle, previous);

  const outDir = options.out ?? `deploy/out/${options.env}/${assembled.bundle.releaseId}`;
  for (const file of assembled.bundle.files) {
    console.info(`${options.dryRun ? "(dry-run) " : ""}${outDir}/${file.path}`);
    if (options.dryRun) continue;
    const target = path.resolve(cwd, outDir, file.path);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, file.content, "utf8");
  }

  // One parseable line: the preview is an approval aid, and nothing executes
  // from it (ADR-098 D2).
  console.info(JSON.stringify(preview));
}

/** Read a previous release bundle back; the archive is what the preview diffs against (ADR-098 D2). */
async function readBundle(cwd: string, relative: string): Promise<ReleaseBundle> {
  const dir = path.resolve(cwd, relative);
  const files: RenderedFile[] = [];
  for (const member of RELEASE_MEMBER_PATHS) {
    const content = await fs.readFile(path.join(dir, member), "utf8").catch(() => null);
    if (content === null) {
      throw new CliError(`${relative} is not a release bundle: ${member} is missing (ADR-098 D1).`);
    }
    files.push({ path: member, content });
  }

  const manifestText = files.find((file) => file.path === RELEASE_MANIFEST_PATH)?.content as string;
  let manifest: ReleaseManifest;
  try {
    manifest = JSON.parse(manifestText) as ReleaseManifest;
  } catch (error) {
    throw new CliError(
      `${relative}/${RELEASE_MANIFEST_PATH} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (manifest.schemaVersion !== RELEASE_SCHEMA_VERSION) {
    throw new CliError(
      `${relative}/${RELEASE_MANIFEST_PATH} carries schemaVersion ${manifest.schemaVersion}; this CLI reads ${RELEASE_SCHEMA_VERSION} (ADR-098 D1).`,
    );
  }

  return { releaseId: computeReleaseId(files), environment: manifest.environment, manifest, files };
}
