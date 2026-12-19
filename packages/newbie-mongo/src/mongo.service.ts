import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { InjectConnection } from "@nestjs/mongoose";
import type { DatastoreHealth, DatastoreMigrationResult } from "@devbie/newbie";
import { Connection } from "mongoose";

import { MongoModelRegistry } from "./mongo-model.registry";

/**
 * Shared MongoDB adapter (ADR-093 D3): the contract surface around the shared
 * Mongoose connection — lifecycle, health probe, migration statement — plus the
 * business-agnostic lazy model registry every consumer already relies on.
 *
 * The connection itself is created by MongoModule from `modules.mongo.uri`
 * and fails fast when the URI is missing: a guessed default database would
 * make every consumer's model land in the wrong place.
 */
@Injectable()
export class MongoService extends MongoModelRegistry implements OnModuleInit, OnModuleDestroy {
  constructor(@InjectConnection() connection: Connection) {
    super(connection);
  }

  /** Mongoose buffers commands until connected; awaiting here surfaces a bad URI at boot. */
  async onModuleInit(): Promise<void> {
    await this.getConnection().asPromise();
  }

  async onModuleDestroy(): Promise<void> {
    // MongooseModule closes the connection it created; only close one that is
    // still open, so shutdown never depends on which module runs first.
    if (this.getConnection().readyState !== 0) {
      await this.getConnection().close();
    }
  }

  /** Admin ping: reachability of the shared connection, not of any collection. */
  async health(): Promise<DatastoreHealth> {
    const db = this.getConnection().db;
    if (!db) return { ok: false, detail: "MongoDB connection has no database handle" };
    try {
      await db.admin().command({ ping: 1 });
      return { ok: true };
    } catch (error) {
      return { ok: false, detail: (error as Error).message };
    }
  }

  /** Schemas belong to the consumers: an explicit empty result, never an omission. */
  async migrate(): Promise<DatastoreMigrationResult> {
    return { applied: [] };
  }
}
