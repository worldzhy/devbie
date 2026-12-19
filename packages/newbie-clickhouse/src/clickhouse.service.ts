import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { DatastoreHealth, DatastoreMigrationResult } from "@devbie/newbie";
import { ClickHouseClient, createClient } from "@clickhouse/client";
import { ClickHouseModel } from "./clickhouse.model";
import { ClickHouseTableConfig, ClickHouseColumnMeta, ClickHouseSchemaDiff } from "./clickhouse.types";
import { ClickHouseMigrationConfig, runMigrations } from "./migration/migration-runner";

// Identifier names in ClickHouse follow MySQL rules: alphanumeric, underscore,
// dollar sign. Quoted identifiers (backticks) can be arbitrary, but we restrict
// unquoted to the safe set and always quote so keywords and edge cases are
// handled consistently.
const IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

function quoteIdentifier(name: string): string {
  if (!IDENTIFIER_RE.test(name)) {
    throw new Error(`Invalid ClickHouse identifier: ${name}`);
  }
  return `\`${name}\``;
}

function quoteTable(table: string): string {
  // Split on '.' to handle `database.table` form; quote each part separately.
  const parts = table.split(".");
  return parts.map(quoteIdentifier).join(".");
}

/**
 * Shared ClickHouse service.
 *
 * Two layers of responsibility:
 * 1. Connection management (query/insert/ping/close) — thin pass-through to @clickhouse/client.
 * 2. Schema-driven helpers (createDatabase/createModel + ClickHouseModel):
 *    - schema-based CREATE TABLE IF NOT EXISTS (autoCreate)
 *    - schema-diff ALTER TABLE ADD/DROP/MODIFY COLUMN (autoSync)
 *    - model.find() query builder (with subquery chaining)
 *    - model.delete() (ALTER TABLE ... DELETE WHERE ...)
 */
@Injectable()
export class ClickHouseService implements OnModuleInit, OnModuleDestroy {
  private readonly client: ClickHouseClient;
  // Cached default database from modules.clickhouse.database — used as a
  // fallback when createModel callers don't explicitly pass a database name.
  private readonly defaultDbName?: string;
  // Same coordinates the client uses, in the shape the migration engine takes.
  private readonly migrationConfig: ClickHouseMigrationConfig;

  constructor(private readonly configService: ConfigService) {
    // Read the shared ClickHouse configuration through NestJS configuration services.
    const url = this.configService.getOrThrow<string>("modules.clickhouse.url") || "http://localhost:8123";
    const username = this.configService.get<string>("modules.clickhouse.username") || "default";
    const password = this.configService.get<string>("modules.clickhouse.password") || "";
    const database = this.configService.get<string | undefined>("modules.clickhouse.database");

    this.defaultDbName = database;
    this.migrationConfig = { url, username, password, database: database ?? "" };
    this.client = createClient({
      url,
      username,
      password,
      database,
    });
  }

  async query(options: Parameters<ClickHouseClient["query"]>[0]) {
    return this.client.query(options);
  }

  async insert(options: Parameters<ClickHouseClient["insert"]>[0]) {
    return this.client.insert(options);
  }

  async onModuleInit(): Promise<void> {
    // Verify connectivity on startup by running a lightweight ping query.
    await this.client.ping();
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.close();
  }

  /** Server reachability via the client's /ping endpoint. */
  async health(): Promise<DatastoreHealth> {
    try {
      await this.client.ping();
      return { ok: true };
    } catch (error) {
      return { ok: false, detail: (error as Error).message };
    }
  }

  /**
   * Apply every pending forward migration found under the given module roots
   * (`<root>/<module>/clickhouse/migrations/V*.sql`). The roots are the
   * caller's statement about where schema files live, so an empty list is
   * refused instead of reported as "nothing to do".
   */
  async migrate(moduleRoots: string[]): Promise<DatastoreMigrationResult> {
    if (moduleRoots.length === 0) {
      throw new Error("ClickHouse migrate() needs at least one module root to scan for migration files.");
    }
    const result = await runMigrations(this.migrationConfig, moduleRoots);
    return { applied: result.executed.map((migration) => migration.version) };
  }

  // ---------------------------------------------------------------------------
  // Schema-driven helpers
  // ---------------------------------------------------------------------------

  // Create database if not exists.
  async createDatabase(dbName: string): Promise<void> {
    await this.query({ query: `CREATE DATABASE IF NOT EXISTS ${quoteIdentifier(dbName)}` });
  }

  // Create a model instance:
  //   - If the table does not exist and autoCreate !== false → CREATE TABLE IF NOT EXISTS.
  //   - If the table exists and autoSync is true → diff the code schema against the actual
  //     table columns and issue ALTER TABLE ADD/DROP/MODIFY COLUMN to reconcile.
  // autoCreate must be truthy for autoSync to run.
  // dbName is optional; when omitted, falls back to the connection's default database
  // (microservices.clickhouse.database). If both are unset, the bare table name is
  // used and ClickHouse resolves it against the user's default database.
  async createModel<T = Record<string, unknown>>(
    config: ClickHouseTableConfig,
    dbName?: string,
  ): Promise<ClickHouseModel<T>> {
    const resolvedDbName = dbName ?? this.defaultDbName;
    const table = resolvedDbName ? `${resolvedDbName}.${config.tableName}` : config.tableName;
    if (config.autoCreate !== false) {
      const tableMeta = await this.getTableMeta(table);
      if (tableMeta) {
        if (config.autoSync) {
          const diff = this.diffTableMeta(config.schema, tableMeta);
          if (diff.addColumns.length || diff.deleteColumns.length || diff.modifyColumns.length) {
            await this.syncTable(table, diff);
          }
        }
      } else {
        await this.createTable(table, config);
      }
    }
    return new ClickHouseModel<T>(this.client, table, config);
  }

  // Fetch the column metadata of an existing table via DESCRIBE TABLE.
  // Returns null when the table does not exist.
  private async getTableMeta(table: string): Promise<ClickHouseColumnMeta[] | null> {
    try {
      const result = await this.query({ query: `DESCRIBE TABLE ${quoteTable(table)}`, format: "JSONEachRow" });
      return (await result.json()) as ClickHouseColumnMeta[];
    } catch (err: unknown) {
      const e = err as { message?: string; code?: number };
      const msg = String(e?.message || err);
      // ClickHouse error code 60 / "doesn't exist" / "does not exist" → table missing.
      if (msg.includes("does not exist") || msg.includes("doesn't exist") || e?.code === 60) {
        return null;
      }
      throw err; // Re-throw unexpected errors (network, auth, etc.).
    }
  }

  // Compare the code schema against the actual table columns.
  // Returns columns to add (in code only), delete (in table only), and modify (type changed).
  private diffTableMeta(
    codeSchema: ClickHouseTableConfig["schema"],
    tableMeta: ClickHouseColumnMeta[],
  ): ClickHouseSchemaDiff {
    const tableMetaMap = new Map(tableMeta.map((c) => [c.name, c.type]));
    const addColumns: ClickHouseSchemaDiff["addColumns"] = [];
    const modifyColumns: ClickHouseSchemaDiff["modifyColumns"] = [];
    for (const [name, def] of Object.entries(codeSchema)) {
      const actualType = tableMetaMap.get(name);
      if (actualType !== undefined) {
        if (normalizeType(def.type) !== normalizeType(actualType)) {
          modifyColumns.push({ name, type: def.type });
        }
        tableMetaMap.delete(name);
      } else {
        addColumns.push({ name, type: def.type });
      }
    }
    const deleteColumns = Array.from(tableMetaMap.keys());
    return { addColumns, deleteColumns, modifyColumns };
  }

  // Apply the schema diff to the table via ALTER TABLE ADD/DROP/MODIFY COLUMN.
  private async syncTable(table: string, diff: ClickHouseSchemaDiff): Promise<void> {
    const qTable = quoteTable(table);
    const statements: string[] = [];
    for (const name of diff.deleteColumns) {
      statements.push(`ALTER TABLE ${qTable} DROP COLUMN ${quoteIdentifier(name)}`);
    }
    for (const item of diff.addColumns) {
      statements.push(`ALTER TABLE ${qTable} ADD COLUMN ${quoteIdentifier(item.name)} ${item.type}`);
    }
    for (const item of diff.modifyColumns) {
      statements.push(`ALTER TABLE ${qTable} MODIFY COLUMN ${quoteIdentifier(item.name)} ${item.type}`);
    }
    for (const sql of statements) {
      await this.query({ query: sql });
    }
  }

  // Generate and execute CREATE TABLE IF NOT EXISTS from schema config.
  // Function defaults (e.g. Date.now) are for data insertion, not DDL — skipped here.
  private async createTable(table: string, config: ClickHouseTableConfig): Promise<void> {
    const columns = Object.entries(config.schema)
      .map(([name, def]) => {
        const parts = [quoteIdentifier(name), def.type];
        if (def.default !== undefined && typeof def.default !== "function") {
          parts.push(`DEFAULT ${def.default}`);
        }
        return parts.join(" ");
      })
      .join(", ");
    const ddl = `CREATE TABLE IF NOT EXISTS ${quoteTable(table)} (${columns}) ${config.options}`;
    await this.query({ query: ddl });
  }
}

// Trim whitespace and lowercase for type comparison so "LowCardinality( String )"
// and "LowCardinality(String)" are treated as the same type.
function normalizeType(type: string): string {
  return type.replace(/\s+/g, "").toLowerCase();
}
