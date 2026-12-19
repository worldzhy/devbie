/**
 * Structural validation of the host-owned `deploy/compose.datastores.yml`
 * (ADR-093 D2/D5).
 *
 * The file is not rendered by the CLI — the host writes it and owns it — so the
 * only thing the CLI can do is check its shape: every declared datastore has a
 * service, that service states all seven required facts, and each engine
 * service reads only the env keys its contract allows (D4/D5). The check is a
 * line scanner over the `services:` mapping (no YAML dependency, same stance as
 * the retired renderer). It validates declarations, not docker semantics:
 * `docker compose config` in the starter's `deploy/test` stays the runtime
 * authority.
 */

export interface DatastoreComposeFinding {
  service: string;
  message: string;
}

/** A service key at the two-space `services:` indent. */
const SERVICE_KEY = /^ {2}([A-Za-z0-9._-]+):\s*(?:#.*)?$/;

/**
 * Env keys each engine's own container may read from `.env` (ADR-093 D4/D5).
 *
 * Deliberately separate from the adapter env in `resource-registry.ts`: that
 * table says what the backend reads (e.g. `MONGO_URL`), this one what the
 * server reads (mongo reads none). Only interpolated references count —
 * `CLICKHOUSE_HOST: clickhouse` is a literal, not an app key. `postgres` is
 * listed because the framework always ships it (Prisma default stack), so its
 * surface is the framework's contract, not a host choice.
 */
const ENGINE_ENV: Readonly<Record<string, readonly string[]>> = {
  postgres: ["POSTGRES_USER", "POSTGRES_PASSWORD", "POSTGRES_DB"],
  "postgres-migrate": ["PRISMA_DATABASE_URL"],
  redis: [],
  mongo: [],
  clickhouse: ["CLICKHOUSE_DB", "CLICKHOUSE_USER", "CLICKHOUSE_PASSWORD"],
  "clickhouse-migrate": ["CLICKHOUSE_URL", "CLICKHOUSE_USER", "CLICKHOUSE_PASSWORD", "CLICKHOUSE_DB"],
};

/** `${NAME}` references; the shell default form (`${NAME:-x}`) names the same key. */
const INTERPOLATION = /\$\{([A-Za-z_][A-Za-z0-9_]*)/g;

/** Names interpolated from the environment anywhere in the given lines. */
function interpolatedKeys(lines: readonly string[]): Set<string> {
  const names = new Set<string>();
  for (const line of lines) {
    for (const match of line.matchAll(INTERPOLATION)) names.add(match[1]);
  }
  return names;
}

/**
 * The service's `environment:` lines (map, list or inline form); null when the
 * service declares no environment at all. A line at the service indent ends the
 * section, so a following `healthcheck:` never leaks into it.
 */
function environmentLines(body: readonly string[]): string[] | null {
  const start = body.findIndex((line) => /^ {4}environment:/.test(line));
  if (start === -1) return null;
  const section = [body[start].replace(/^ {4}environment:/, "")];
  for (const line of body.slice(start + 1)) {
    if (/^ {4}[A-Za-z0-9._-]+:/.test(line)) break;
    section.push(line);
  }
  return section;
}

/**
 * The ADR-093 D4/D5 env-surface rule for one engine service: what is wrong with
 * its env surface, if anything. Host-private services have no engine contract
 * and are not checked.
 */
function envSurfaceProblem(service: string, body: readonly string[]): string | null {
  const expected = ENGINE_ENV[service];
  if (!expected) return null;
  if (body.some((line) => /^ {4}env_file:/.test(line))) {
    return "reads its env from env_file; declare the keys it needs under environment instead (ADR-093 D4)";
  }
  const section = environmentLines(body);
  // A service with no environment at all is already reported as a missing fact.
  if (section === null) return null;
  const declared = interpolatedKeys(section);
  const allowed = new Set(expected);
  const notAllowed = [...declared].filter((key) => !allowed.has(key)).sort();
  const notDeclared = expected.filter((key) => !declared.has(key));
  if (notAllowed.length === 0 && notDeclared.length === 0) return null;
  const parts: string[] = [];
  if (notAllowed.length > 0) parts.push(`not allowed: ${notAllowed.join(", ")}`);
  if (notDeclared.length > 0) parts.push(`not declared: ${notDeclared.join(", ")}`);
  return `env surface differs from the engine contract (ADR-093 D5): ${parts.join("; ")}`;
}

/**
 * Split the `services:` mapping into service name → body lines.
 * Everything outside that mapping (comments, `name:`, `volumes:`) is ignored.
 */
export function readComposeServices(yaml: string): Map<string, string[]> {
  const services = new Map<string, string[]>();
  let inServices = false;
  let current: string | null = null;

  for (const line of yaml.split(/\r?\n/)) {
    if (/^services:\s*(?:#.*)?$/.test(line)) {
      inServices = true;
      current = null;
      continue;
    }
    if (!inServices) continue;
    // A top-level key ends the mapping; comments inside it do not.
    if (/^\S/.test(line)) {
      inServices = false;
      current = null;
      continue;
    }
    const match = SERVICE_KEY.exec(line);
    if (match) {
      current = match[1];
      services.set(current, []);
      continue;
    }
    if (current) services.get(current)!.push(line);
  }
  return services;
}

/**
 * Check the seven facts ADR-093 D2 requires of every datastore service:
 * image, volumes, env surface, healthcheck, backup label, migration strategy
 * and resource limits. The last two are statements inside the block (a sibling
 * `<key>-migrate` service, or explicit `# migrate:` / `# limits:` comments), so
 * "none" is a decision the host wrote down rather than an omission.
 */
export function validateDatastoreCompose(yaml: string, resources: readonly string[]): DatastoreComposeFinding[] {
  const services = readComposeServices(yaml);
  const findings: DatastoreComposeFinding[] = [];
  // postgres ships with the framework's default stack, so it is checked on
  // every host whether or not it appears in resources[].
  const required = [...new Set(["postgres", ...resources])];

  for (const key of required) {
    const block = services.get(key);
    if (!block) {
      findings.push({
        service: key,
        message: `deploy/compose.datastores.yml defines no '${key}' service for the declared resource`,
      });
      continue;
    }
    const body = block.join("\n");
    const missing: string[] = [];
    if (!/^ {4}image:\s*\S/m.test(body)) missing.push("image");
    if (!/^ {4}volumes:/m.test(body)) missing.push("volumes");
    if (!/^ {4}(?:environment:|env_file:)/m.test(body)) missing.push("environment");
    if (!/^ {4}healthcheck:/m.test(body)) missing.push("healthcheck");
    if (!/newbie\.backup-engine/.test(body)) missing.push("labels.newbie.backup-engine");
    if (!/#\s*migrate:\s*\S/.test(body) && !services.has(`${key}-migrate`)) missing.push("migrate");
    if (!/#\s*limits:\s*\S/.test(body)) missing.push("limits");
    if (missing.length > 0) {
      findings.push({
        service: key,
        message: `deploy/compose.datastores.yml service '${key}' does not state: ${missing.join(", ")}`,
      });
    }
  }

  // The env-surface rule covers every engine service the file defines, declared
  // or not: an undeclared engine still runs on this host.
  for (const [service, body] of services) {
    const problem = envSurfaceProblem(service, body);
    if (problem === null) continue;
    findings.push({ service, message: `deploy/compose.datastores.yml service '${service}' ${problem}` });
  }

  return findings;
}
