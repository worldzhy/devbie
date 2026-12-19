/**
 * Datastore adapter contract (ADR-093 D3).
 *
 * A datastore is a host resource, not a registry module, so every engine ships
 * as its own package (`@devbie/newbie-redis`, `@devbie/newbie-mongo`,
 * `@devbie/newbie-clickhouse`) while the Prisma adapter stays in this package.
 * All four adapters answer the same four questions:
 *
 *   - how to connect (`onModuleInit`) and release (`onModuleDestroy`),
 *   - whether the resource is reachable (`health`),
 *   - what schema state the adapter owns (`migrate`; an explicit empty result
 *     means "this engine has no migrations", never "we forgot to check").
 *
 * The injection token is a string named `DATASTORE_<ENGINE>` so a host can
 * take the adapter through the token without importing the concrete class.
 */

/** One line of health context; `detail` carries the failure reason. */
export interface DatastoreHealth {
  ok: boolean;
  detail?: string;
}

/** Migrations applied by one call. Empty is a valid, explicit answer. */
export interface DatastoreMigrationResult {
  applied: string[];
}

/** The surface every datastore adapter exposes to its host. */
export interface DatastoreAdapter {
  health(): Promise<DatastoreHealth>;
  migrate(...args: never[]): Promise<DatastoreMigrationResult>;
}
