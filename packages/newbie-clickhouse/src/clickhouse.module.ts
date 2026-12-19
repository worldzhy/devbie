import { Global, Module } from "@nestjs/common";

import { ClickHouseService } from "./clickhouse.service";
import { DATASTORE_CLICKHOUSE } from "./clickhouse.tokens";

@Global()
@Module({
  providers: [ClickHouseService, { provide: DATASTORE_CLICKHOUSE, useExisting: ClickHouseService }],
  exports: [ClickHouseService, DATASTORE_CLICKHOUSE],
})
export class ClickHouseModule {}
