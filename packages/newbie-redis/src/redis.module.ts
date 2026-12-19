import { Global, Module } from "@nestjs/common";

import { RedisService } from "./redis.service";
import { DATASTORE_REDIS } from "./redis.tokens";

/**
 * Shared Redis resource module.
 *
 * Owns the single ioredis connection for the whole application so that any
 * microservice can consume Redis without creating its own connection.
 * Business modules namespace their own keys (e.g. rate-limiter prefixes) and
 * consume the connection through RedisService, either by class or through the
 * DATASTORE_REDIS token.
 */
@Global()
@Module({
  providers: [RedisService, { provide: DATASTORE_REDIS, useExisting: RedisService }],
  exports: [RedisService, DATASTORE_REDIS],
})
export class RedisModule {}
