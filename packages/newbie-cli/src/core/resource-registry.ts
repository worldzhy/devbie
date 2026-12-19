/**
 * Datastore resources a host may declare (ADR-093 D1/D3).
 *
 * A datastore is a resource, not a registry module: the host owns its service
 * definition in `deploy/compose.datastores.yml` and declares the engines it
 * runs in `newbie-modules.json` (`resources: ["redis", ...]`). This table is
 * the CLI's only knowledge about them — it says which npm package provides the
 * adapter, which NestJS module to import, which config block the adapter reads
 * and which env keys that block references. Nothing here defines a container.
 *
 * Adding an engine means adding a package plus one entry here; the compose
 * side stays a host decision (ADR-093 D5).
 */

import type { EnvDeclaration } from "./module-manifest";

export interface DatastoreResource {
  /** Key used in `resources[]`, the config block and the compose service name. */
  key: string;
  /** Package that ships the adapter (ADR-093 D3). */
  packageName: string;
  /** Range the CLI installs when the resource is declared. */
  packageRange: string;
  /** NestJS module class exported by that package. */
  moduleName: string;
  /**
   * Config block merged under `modules.<key>`. Values are runtime expressions
   * (`process.env.X`), unwrapped into real code by the generated file.
   */
  config: Record<string, string>;
  /** Env keys the config references; scaffolded into `.env` / `.env.example`. */
  env: Record<string, EnvDeclaration>;
}

export const DATASTORE_RESOURCES: Readonly<Record<string, DatastoreResource>> = {
  clickhouse: {
    key: "clickhouse",
    packageName: "@devbie/newbie-clickhouse",
    packageRange: "^1.0.0",
    moduleName: "ClickHouseModule",
    config: {
      url: "process.env.CLICKHOUSE_URL",
      username: "process.env.CLICKHOUSE_USER",
      password: "process.env.CLICKHOUSE_PASSWORD",
      database: "process.env.CLICKHOUSE_DB",
    },
    env: {
      CLICKHOUSE_URL: "",
      CLICKHOUSE_USER: "",
      CLICKHOUSE_PASSWORD: "",
      CLICKHOUSE_DB: "",
    },
  },

  mongo: {
    key: "mongo",
    packageName: "@devbie/newbie-mongo",
    packageRange: "^1.0.0",
    moduleName: "MongoModule",
    config: { uri: "process.env.MONGO_URL" },
    env: { MONGO_URL: "" },
  },

  redis: {
    key: "redis",
    packageName: "@devbie/newbie-redis",
    packageRange: "^1.0.0",
    moduleName: "RedisModule",
    config: {
      host: "process.env.REDIS_HOST",
      password: "process.env.REDIS_PASSWORD",
    },
    env: { REDIS_HOST: "", REDIS_PASSWORD: "" },
  },
};

export function isDatastoreResource(key: string): boolean {
  return key in DATASTORE_RESOURCES;
}

/** Resource keys of a declaration, keeping only the ones this CLI knows. */
export function knownResources(keys: readonly string[] | undefined): DatastoreResource[] {
  return (keys ?? [])
    .filter((key) => isDatastoreResource(key))
    .map((key) => DATASTORE_RESOURCES[key])
    .sort((a, b) => a.key.localeCompare(b.key));
}

/** Declared resource keys that this CLI does not know (reported, never guessed). */
export function unknownResources(keys: readonly string[] | undefined): string[] {
  return (keys ?? []).filter((key) => !isDatastoreResource(key)).sort();
}
