import fs from "node:fs/promises";
import path from "node:path";
import { CliError } from "@devbie/cli-kit";
import {
  RELEASE_FACTS_SCHEMA_VERSION,
  type DeclarationIssue,
  type EnvironmentIdentity,
  type ReleaseFacts,
} from "@devbie/deploy-stack";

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

/** The release package pins one image per source and carries the identity behind it (ADR-096 D5, ADR-103 D4). */
export interface ReleaseFile {
  /** Refused unless it is the version this CLI reads: there is no v1 branch (ADR-103 D4b). */
  schemaVersion?: number;
  images?: {
    /** Keyed by the name in a row's `build:`; the identity arrives through `--built-source`. */
    built?: Record<string, string>;
    /** Keyed by the reference in a row's `pull:`. */
    pulled?: Record<string, PulledEntry>;
  };
  /** The same two maps for `runtimeImages:` entries, which compose cannot name (ADR-099 D2). */
  runtimeImages?: {
    built?: Record<string, string>;
    pulled?: Record<string, PulledEntry>;
  };
  /** Migrations the images carry, read from the build context by CI (ADR-098 D8). */
  migrations?: { postgres?: string[]; clickhouse?: string[] };
}

/** An upstream image as the facts script resolved it: digest plus the version it read off the image. */
interface PulledEntry {
  reference?: string;
  version?: string | null;
}

/** One `--built-source` argument: which source repository and commit produced a built image (ADR-103 D4). */
export interface BuiltSource {
  name: string;
  repository: string;
  commit: string;
}

/** Parse `--built-source <name>=<repository>@<commit>`; a malformed argument fails the run. */
export function parseBuiltSources(values: readonly string[]): BuiltSource[] {
  return values.map((value) => {
    const equals = value.indexOf("=");
    const at = value.lastIndexOf("@");
    if (equals <= 0 || at <= equals + 1 || at === value.length - 1) {
      throw new CliError(`--built-source expects <name>=<repository>@<commit>, got '${value}' (ADR-103 D4).`);
    }
    return { name: value.slice(0, equals), repository: value.slice(equals + 1, at), commit: value.slice(at + 1) };
  });
}

/**
 * Map the facts file onto what rendering and the change list consume. The
 * file's own version decides: a v1 file has no identity for anything, and
 * filling that in with nulls would let a release claim it knows where its images
 * came from (ADR-103 D4b).
 */
export function toReleaseFacts(release: ReleaseFile, source: string, sources: readonly BuiltSource[]): ReleaseFacts {
  if (release.schemaVersion !== RELEASE_FACTS_SCHEMA_VERSION) {
    throw new CliError(
      `${source} carries schemaVersion ${String(release.schemaVersion)}; this CLI reads ${RELEASE_FACTS_SCHEMA_VERSION} (ADR-103 D4b). Regenerate it with the current deploy/tools/release-facts.mjs.`,
    );
  }

  const pins =
    Object.keys(release.images?.built ?? {}).length +
    Object.keys(release.images?.pulled ?? {}).length +
    Object.keys(release.runtimeImages?.built ?? {}).length +
    Object.keys(release.runtimeImages?.pulled ?? {}).length;
  if (pins === 0) {
    throw new CliError(`${source} pins no images; rendering would have nothing to put in the rows.`);
  }

  const builtNames = [...Object.keys(release.images?.built ?? {}), ...Object.keys(release.runtimeImages?.built ?? {})];
  const byName = new Map(sources.map((entry) => [entry.name, entry]));
  const missing = builtNames.filter((name) => !byName.has(name));
  if (missing.length > 0) {
    throw new CliError(
      `${source} pins built images with no --built-source: ${missing.sort().join(", ")} (ADR-103 D4).`,
    );
  }
  const unknown = sources.map((entry) => entry.name).filter((name) => !builtNames.includes(name));
  if (unknown.length > 0) {
    throw new CliError(`--built-source names ${unknown.join(", ")}, which ${source} does not pin (ADR-103 D4).`);
  }

  const built = (refs: Record<string, string>) =>
    Object.fromEntries(
      Object.entries(refs).map(([name, reference]) => {
        const identity = byName.get(name) as BuiltSource;
        return [name, { reference, repository: identity.repository, commit: identity.commit }];
      }),
    );
  const pulled = (entries: Record<string, PulledEntry>, path: string) =>
    Object.fromEntries(
      Object.entries(entries).map(([reference, entry]) => {
        if (!entry.reference) {
          throw new CliError(
            `${path}.${reference} carries no reference; regenerate it with the current release-facts.mjs.`,
          );
        }
        return [reference, { reference: entry.reference, version: entry.version ?? null }];
      }),
    );

  const images = {
    built: built(release.images?.built ?? {}),
    pulled: pulled(release.images?.pulled ?? {}, `${source}: images.pulled`),
  };
  const runtimeImages = {
    built: built(release.runtimeImages?.built ?? {}),
    pulled: pulled(release.runtimeImages?.pulled ?? {}, `${source}: runtimeImages.pulled`),
  };

  return {
    schemaVersion: RELEASE_FACTS_SCHEMA_VERSION,
    images,
    runtimeImages,
    migrations: { postgres: release.migrations?.postgres ?? [], clickhouse: release.migrations?.clickhouse ?? [] },
  };
}
