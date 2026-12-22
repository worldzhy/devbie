/**
 * `renderEnvironment`: turn a validated declaration into the files a release
 * carries for one environment (devbie ADR-097 D3/D6).
 *
 * Rendering is total — same declaration, identity and release facts produce the
 * same bytes — because nothing here reads a file, calls `docker` or stamps a
 * time. The instance never renders, so what was approved and what runs cannot
 * drift (ADR-096 D5).
 */

import { stringify } from "yaml";

import { type RenderedFile, type StackRow, type ValidatedDeclaration } from "./declaration";
import { isActiveRow, type EnvironmentIdentity, type ReleaseFacts } from "./environment";
import { resolveImage, resolveRuntimeImage } from "./image";
import { isImageReference } from "./image-reference";
import type { DeclarationIssue } from "./validate-declaration";

/**
 * The framework's own rows: the template ships them with `owner: framework`, and
 * the edge contract below (ADR-012 as revised by ADR-034) names them.
 */
const BACKEND_SERVICE = "backend";
const FRONTEND_SERVICE = "frontend";
const CADDY_SERVICE = "caddy";
const BACKEND_PORT = 3000;
const FRONTEND_PORT = 3001;

/** Fixed security headers: the edge answers for HTML documents and JSON alike. */
const SECURITY_HEADERS = [
  'X-Content-Type-Options "nosniff"',
  'Referrer-Policy "strict-origin-when-cross-origin"',
  'X-Frame-Options "DENY"',
  'Permissions-Policy "camera=(), microphone=(), geolocation=()"',
  'Strict-Transport-Security "max-age=31536000; includeSubDomains"',
  `Content-Security-Policy "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self' https: wss:; frame-src https:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"`,
  "-Server",
];

/** Paths of the artifacts, fixed here so the plan can name them by string. */
export const ARTIFACT_PATHS = {
  compose: "compose.yml",
  caddyfile: "Caddyfile",
  envKeys: "env.keys.json",
  runtimeImages: "runtime-images.json",
} as const;

export type RenderResult = { ok: true; files: RenderedFile[] } | { ok: false; issues: DeclarationIssue[] };

type ComposeService = Record<string, unknown>;

/** A pin the release records in a shape the renderer will not put in a file (ADR-100 D2). */
function invalidPin(path: string, reference: string): DeclarationIssue {
  return {
    path,
    message: `the release package pins '${reference}', which is not <repository>@sha256:<64 hex> (ADR-100 D2)`,
  };
}

/** Host ports, volumes and limits are shape facts: they pass through verbatim. */
function composeService(
  name: string,
  row: StackRow,
  environment: EnvironmentIdentity,
  release: ReleaseFacts,
  relationsOf: (service: string) => Record<string, { condition: string }>,
): ComposeService {
  const reference = resolveImage(row, environment, release);
  const service: ComposeService = {};

  if (reference) service.image = reference;
  if (row.restart) service.restart = row.restart;
  if (row.command) service.command = row.command;
  if (row.env?.length) {
    service.environment = Object.fromEntries([...row.env].sort().map((key) => [key, `\${${key}}`]));
  }
  if (row.volumes?.length) service.volumes = row.volumes;
  if (row.ports?.length) service.ports = row.ports;
  if (row.read_only !== undefined) service.read_only = row.read_only;
  if (row.tmpfs?.length) service.tmpfs = row.tmpfs;
  if (row.limits?.memory) service.mem_limit = row.limits.memory;
  if (row.ulimits) service.ulimits = row.ulimits;
  if (row.stopGrace) service.stop_grace_period = row.stopGrace;
  if (row.backupEngine) service.labels = { "newbie.backup-engine": row.backupEngine };
  if (row.healthcheck) {
    const { test, interval, timeout, retries, start_period } = row.healthcheck;
    service.healthcheck = {
      test,
      ...(interval ? { interval } : {}),
      ...(timeout ? { timeout } : {}),
      ...(retries ? { retries } : {}),
      ...(start_period ? { start_period } : {}),
    };
  }
  const dependsOn = relationsOf(name);
  if (Object.keys(dependsOn).length > 0) service.depends_on = dependsOn;

  return service;
}

/** Named volumes (those without a `.` or `/` source) have to be declared once. */
function namedVolumes(rows: StackRow[]): Record<string, Record<string, never>> {
  const names = new Set<string>();
  for (const row of rows) {
    for (const volume of row.volumes ?? []) {
      const source = volume.split(":")[0];
      if (source.startsWith(".") || source.startsWith("/")) continue;
      names.add(source);
    }
  }
  return Object.fromEntries([...names].sort().map((name) => [name, {}]));
}

/** The edge config: fixed routes, per-environment domain and upstream presence. */
function caddyfile(rows: Record<string, StackRow>, environment: EnvironmentIdentity): string {
  const frontendShips = rows[FRONTEND_SERVICE] !== undefined && isActiveRow(rows[FRONTEND_SERVICE], environment);
  const fallback = frontendShips
    ? `\t\treverse_proxy ${FRONTEND_SERVICE}:${FRONTEND_PORT}`
    : '\t\trespond "not found" 404';

  return [
    "# Rendered from deploy/stack.yml — the instance never regenerates this file.",
    "#",
    "# /healthz answers here, /api/* strips its prefix and reaches the backend,",
    "# everything else is the frontend on hosts that ship a UI (ADR-012, ADR-034).",
    "",
    "{",
    `\temail ${environment.acmeEmail}`,
    "}",
    "",
    `${environment.domain} {`,
    "\tencode zstd gzip",
    "",
    "\theader {",
    ...SECURITY_HEADERS.map((header) => `\t\t${header}`),
    "\t}",
    "",
    "\thandle /healthz {",
    '\t\trespond "ok" 200',
    "\t}",
    "",
    "\thandle /api/* {",
    "\t\turi strip_prefix /api",
    `\t\treverse_proxy ${BACKEND_SERVICE}:${BACKEND_PORT}`,
    "\t}",
    "",
    "\thandle {",
    fallback,
    "\t}",
    "}",
    "",
  ].join("\n");
}

/** Per-service env key lists, so the instance can check the secret without parsing YAML. */
function envKeys(rows: Record<string, StackRow>): string {
  const services: Record<string, string[]> = {};
  for (const name of Object.keys(rows).sort()) {
    const keys = rows[name].env;
    if (keys?.length) services[name] = [...keys].sort();
  }
  return `${JSON.stringify({ services }, null, 2)}\n`;
}

/**
 * Runtime images as `name → digest` (ADR-099 D2): the containers a row's code
 * creates are not compose services, so their refs need a file of their own. The
 * file always ships — an environment that runs none carries `{}` — because the
 * bundle's member list is fixed.
 */
function runtimeImageRefs(refs: Record<string, string>): string {
  const sorted = Object.fromEntries(
    Object.keys(refs)
      .sort()
      .map((name) => [name, refs[name]]),
  );
  return `${JSON.stringify(sorted, null, 2)}\n`;
}

/**
 * Render one environment's artifacts: the compose file, the edge config, the
 * per-service env key lists and the runtime image refs. Inactive activation
 * groups do not ship (ADR-096 D3, ADR-099 D7).
 */
export function renderEnvironment(
  declaration: ValidatedDeclaration,
  environment: EnvironmentIdentity,
  release: ReleaseFacts,
): RenderResult {
  const issues: DeclarationIssue[] = [];
  const rows: Record<string, StackRow> = {};

  for (const [name, row] of Object.entries(declaration.services)) {
    if (!isActiveRow(row, environment)) continue;
    rows[name] = row;
    const reference = resolveImage(row, environment, release);
    if (reference === undefined) {
      issues.push({
        path: `services.${name}.image`,
        message: `the release package pins no image for this row in ${environment.name}`,
      });
    } else if (!isImageReference(reference)) {
      issues.push(invalidPin(`services.${name}.image`, reference));
    }
  }

  if (rows[CADDY_SERVICE] && !rows[BACKEND_SERVICE]) {
    issues.push({
      path: `services.${CADDY_SERVICE}`,
      message: `ships in ${environment.name} but no ${BACKEND_SERVICE} row does, and the edge proxies /api to it`,
    });
  }

  // Runtime images follow the row rule: an active entry the release package does
  // not pin is a package that does not cover the declaration (ADR-099 D3).
  const runtimeRefs: Record<string, string> = {};
  for (const [name, entry] of Object.entries(declaration.runtimeImages)) {
    if (!isActiveRow(entry, environment)) continue;
    const reference = resolveRuntimeImage(entry, environment, release);
    if (reference === undefined) {
      issues.push({
        path: `runtimeImages.${name}.image`,
        message: `the release package pins no runtime image for this entry in ${environment.name}`,
      });
      continue;
    }
    if (!isImageReference(reference)) {
      issues.push(invalidPin(`runtimeImages.${name}.image`, reference));
      continue;
    }
    runtimeRefs[name] = reference;
  }
  if (issues.length > 0) return { ok: false, issues };

  const conditions: Record<string, Record<string, { condition: string }>> = {};
  for (const relation of declaration.relations) {
    if (!rows[relation.from] || !rows[relation.to]) continue;
    const condition = {
      started: "service_started",
      healthy: "service_healthy",
      completed: "service_completed_successfully",
    }[relation.when];
    conditions[relation.from] = { ...(conditions[relation.from] ?? {}), [relation.to]: { condition } };
  }
  const relationsOf = (service: string) =>
    Object.fromEntries(Object.entries(conditions[service] ?? {}).sort(([a], [b]) => a.localeCompare(b)));

  const services: Record<string, ComposeService> = {};
  for (const name of Object.keys(rows).sort()) {
    services[name] = composeService(name, rows[name], environment, release, relationsOf);
  }

  const volumes = namedVolumes(Object.values(rows));
  const compose = stringify(
    {
      name: environment.appName,
      services,
      ...(Object.keys(volumes).length > 0 ? { volumes } : {}),
    },
    { lineWidth: 0 },
  );

  const files: RenderedFile[] = [{ path: ARTIFACT_PATHS.compose, content: compose }];
  if (rows[CADDY_SERVICE]) {
    files.push({ path: ARTIFACT_PATHS.caddyfile, content: caddyfile(rows, environment) });
  }
  files.push({ path: ARTIFACT_PATHS.envKeys, content: envKeys(rows) });
  files.push({ path: ARTIFACT_PATHS.runtimeImages, content: runtimeImageRefs(runtimeRefs) });

  return { ok: true, files: files.sort((a, b) => a.path.localeCompare(b.path)) };
}
