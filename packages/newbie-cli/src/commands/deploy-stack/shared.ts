import fs from "node:fs/promises";
import path from "node:path";
import { CliError } from "@devbie/cli-kit";
import type { DeclarationIssue, EnvironmentIdentity, ReleaseFacts } from "@devbie/deploy-stack";

import { DEPLOY_ENVIRONMENTS, DEPLOY_STACK, DEPLOY_STACK_SCHEMA } from "../../constants/paths";

/** Declarations and release facts are read here: the library itself has no I/O (ADR-097 D2). */
export interface DeployStackSources {
  declaration: string;
  schema: string;
}

export async function readText(cwd: string, relative: string): Promise<string> {
  try {
    return await fs.readFile(path.resolve(cwd, relative), "utf8");
  } catch {
    throw new CliError(`Cannot read ${relative}; run this in a project that declares its stack (ADR-096).`);
  }
}

export async function readJson<T>(cwd: string, relative: string): Promise<T> {
  const text = await readText(cwd, relative);
  try {
    return JSON.parse(text) as T;
  } catch (error) {
    throw new CliError(`${relative} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Read the declaration and the column schema it is checked against. */
export async function readSources(cwd: string): Promise<DeployStackSources> {
  return {
    declaration: await readText(cwd, DEPLOY_STACK),
    schema: await readText(cwd, DEPLOY_STACK_SCHEMA),
  };
}

export function formatIssues(issues: DeclarationIssue[]): string {
  return issues.map((issue) => `  ${issue.path || "<document>"}: ${issue.message}`).join("\n");
}

/** The environment identity of `deploy/environments/<env>/env.config.json` (ADR-091). */
export interface EnvironmentConfigFile {
  /** Compose project name. */
  appName?: string;
  /** The site domain the edge answers for. */
  siteDomain?: string;
  acmeEmail?: string;
  /** Fail closed: an environment that does not say so requires an approval (ADR-094). */
  approvalRequired?: boolean;
  /** Activation groups this environment runs (ADR-096 D3). */
  activeGroups?: string[];
  region?: string;
  secretId?: string;
}

export function environmentPath(environment: string): string {
  return `${DEPLOY_ENVIRONMENTS}/${environment}/env.config.json`;
}

/**
 * Map the host's identity file onto what rendering and planning consume. `dev`
 * never renders: it runs a local compose and publishes nothing (ADR-096 D2).
 */
export function toEnvironmentIdentity(
  environment: string,
  config: EnvironmentConfigFile,
  source: string,
): EnvironmentIdentity {
  if (environment !== "staging" && environment !== "production") {
    throw new CliError(`--env must be staging or production; '${environment}' does not render a release (ADR-096 D2).`);
  }
  const missing = (["appName", "siteDomain", "acmeEmail"] as const).filter((key) => !config[key]);
  if (missing.length > 0) {
    throw new CliError(`${source} is missing ${missing.join(", ")}; the rendered artifacts need them.`);
  }
  return {
    name: environment,
    appName: config.appName as string,
    domain: config.siteDomain as string,
    acmeEmail: config.acmeEmail as string,
    activeGroups: config.activeGroups ?? [],
    approvalRequired: config.approvalRequired ?? true,
  };
}

/** The release package pins one digest reference per image source (ADR-096 D5, ADR-099 D2). */
export interface ReleaseFile {
  images?: Partial<ReleaseFacts["images"]>;
  /** The same two maps for `runtimeImages:` entries, which compose cannot name. */
  runtimeImages?: { built?: Record<string, string>; pulled?: Record<string, string> };
  /** Migrations the images carry, read from the build context by CI (ADR-098 D8). */
  migrations?: { postgres?: string[]; clickhouse?: string[] };
}

export function toReleaseFacts(release: ReleaseFile, source: string): ReleaseFacts {
  const built = release.images?.built ?? {};
  const pulled = release.images?.pulled ?? {};
  const runtimeBuilt = release.runtimeImages?.built ?? {};
  const runtimePulled = release.runtimeImages?.pulled ?? {};
  const pins =
    Object.keys(built).length +
    Object.keys(pulled).length +
    Object.keys(runtimeBuilt).length +
    Object.keys(runtimePulled).length;
  if (pins === 0) {
    throw new CliError(`${source} pins no images; rendering would have nothing to put in the rows.`);
  }
  return {
    images: { built, pulled },
    runtimeImages: { built: runtimeBuilt, pulled: runtimePulled },
    migrations: release.migrations,
  };
}
