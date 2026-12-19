import { Injectable, Logger, OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { DatastoreHealth, DatastoreMigrationResult } from "@devbie/newbie";
import Redis from "ioredis";

/// Fixed connection coordinates: a tuning knob nobody tuned stays code, not
/// environment surface. Only host/password stay configurable.
const REDIS_PORT = 6379;
const REDIS_DB = 0;
// A Redis outage must not stall callers such as the alert evaluator: commands
// fail after this timeout instead of waiting for a reconnect that may never
// come. Offline queueing is disabled for the same reason — a command issued
// while disconnected rejects immediately. Consumers own the outcome: the
// security rate limiters demote to a per-process in-memory bucket, warn once
// per limiter instance, and probe Redis every 30s to switch back; the recovery
// line is only logged if that instance is called again afterwards. Best-effort
// features degrade to their in-memory path.
const REDIS_COMMAND_TIMEOUT_MS = 5_000;
const REDIS_MAX_RETRIES_PER_REQUEST = 1;

/**
 * Single shared ioredis connection for the whole application.
 *
 * Redis is an optional foundation dependency: when REDIS_HOST is not
 * configured, no connection is created and isConfigured() returns false so
 * that consumers can fall back to in-memory implementations.
 *
 * The client is created in the constructor (not onModuleInit) because some
 * consumers (e.g. rate limiters) choose their backend in their own
 * constructor: Nest builds every provider before running any onModuleInit
 * hook, so lazy initialization would wrongly force the memory fallback.
 * ioredis itself opens the socket asynchronously regardless.
 */
@Injectable()
export class RedisService implements OnModuleDestroy {
  private client?: Redis;
  private readonly logger = new Logger(RedisService.name);

  constructor(private readonly configService: ConfigService) {
    const host = this.configService.get<string>("modules.redis.host");
    if (!host) return;
    this.client = new Redis({
      host,
      port: REDIS_PORT,
      password: this.configService.get<string>("modules.redis.password") || undefined,
      db: REDIS_DB,
      commandTimeout: REDIS_COMMAND_TIMEOUT_MS,
      maxRetriesPerRequest: REDIS_MAX_RETRIES_PER_REQUEST,
      enableOfflineQueue: false,
    });
    this.client.on("error", (err: Error) => {
      this.logger.error("Redis error:", err.message);
    });
  }

  /**
   * Close the shared connection on shutdown. ioredis keeps the socket (and the
   * process's event loop) alive otherwise, so a forgotten client turns into a
   * leaked connection per restart and blocks graceful termination.
   */
  async onModuleDestroy(): Promise<void> {
    if (!this.client) return;
    try {
      await this.client.quit();
    } catch (error) {
      this.logger.warn(`Redis quit failed, forcing disconnect: ${(error as Error).message}`);
      this.client.disconnect();
    }
  }

  isConfigured(): boolean {
    return this.client !== undefined;
  }

  getClient(): Redis {
    if (!this.client) {
      throw new Error("Redis is not configured. Set REDIS_HOST to enable the shared Redis connection.");
    }
    return this.client;
  }

  /** Round-trip probe; an unconfigured resource reports itself as unhealthy. */
  async health(): Promise<DatastoreHealth> {
    if (!this.client) return { ok: false, detail: "REDIS_HOST is not configured" };
    try {
      await this.client.ping();
      return { ok: true };
    } catch (error) {
      return { ok: false, detail: (error as Error).message };
    }
  }

  /** Redis holds live state only: an explicit empty result, never an omission. */
  async migrate(): Promise<DatastoreMigrationResult> {
    return { applied: [] };
  }
}
