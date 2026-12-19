/**
 * Structural validation of the host-owned `deploy/compose.datastores.yml`
 * (ADR-093 D2/D5).
 *
 * The file is not rendered by the CLI — the host writes it and owns it — so the
 * only thing the CLI can do is check its shape: every declared datastore has a
 * service, and that service states all seven required facts. The check is a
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

  for (const key of resources) {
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

  return findings;
}
