# @devbie/newbie-mongo

[![npm version](https://img.shields.io/npm/v/@devbie/newbie-mongo?style=flat-square)](https://www.npmjs.com/package/@devbie/newbie-mongo)
[![node](https://img.shields.io/node/v/@devbie/newbie-mongo?style=flat-square)](https://www.npmjs.com/package/@devbie/newbie-mongo)
[![license](https://img.shields.io/npm/l/@devbie/newbie-mongo?style=flat-square)](https://github.com/worldzhy/devbie/blob/dev/LICENSE)

Shared MongoDB adapter for [Newbie](https://www.npmjs.com/package/@devbie/newbie)
(NestJS) applications. One module owns the single Mongoose connection for the
whole app and exposes a lazy registry for runtime-created models.

## Highlights

- **One shared connection.** No per-module connection setup; closed automatically
  on shutdown.
- **Fail-fast configuration.** A missing URI stops startup instead of silently
  writing every model into the wrong database.
- **Safe dynamic models.** `MongoModelRegistry` registers a model once and reuses
  it, avoiding `OverwriteModelError` for per-tenant collections.
- **Health probe included.** `health()` is picked up automatically by
  `@devbie/health-sdk`.

## Install

```bash
npm install @devbie/newbie-mongo
```

Node.js `>= 20` is required. Peer dependencies provided by your app:
`@devbie/newbie`, `@nestjs/common`, `@nestjs/config`.

## Configuration

| Config key          | Standard env variable | Required |
| ------------------- | --------------------- | -------- |
| `modules.mongo.uri` | `MONGO_URL`           | Yes      |

The URI must include the database name, for example
`mongodb://127.0.0.1:27017/my-app`.

## Quick start

### 1. Import the module once

`MongoModule` is global; register it in your root module or generated
`ModulesModule`:

```ts
import { Module } from "@nestjs/common";
import { MongoModule } from "@devbie/newbie-mongo";

@Module({
  imports: [MongoModule],
})
export class ModulesModule {}
```

### 2. Use a static model

Define the schema in your business module and register it with
`MongooseModule.forFeature()` as usual:

```ts
import { Module } from "@nestjs/common";
import { MongooseModule, Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { HydratedDocument } from "mongoose";

@Schema({ collection: "orders", timestamps: true })
export class Order {
  @Prop({ required: true })
  orderId!: string;
}

export type OrderDocument = HydratedDocument<Order>;
export const OrderSchema = SchemaFactory.createForClass(Order);

@Module({
  imports: [MongooseModule.forFeature([{ name: Order.name, schema: OrderSchema }])],
})
export class OrderModule {}
```

Then inject `@InjectModel(Order.name) private readonly orderModel: Model<Order>`.

### 3. Use a dynamic model

Never call `connection.model()` at runtime: registering the same name twice
throws `OverwriteModelError`. Use `MongoModelRegistry` (or `MongoService`, which
extends it) instead — it registers once and reuses:

```ts
import { Injectable } from "@nestjs/common";
import { Schema } from "mongoose";
import { MongoModelRegistry } from "@devbie/newbie-mongo";

@Injectable()
export class TenantStore {
  constructor(private readonly models: MongoModelRegistry) {}

  modelFor(tenantId: string) {
    const schema = new Schema({ event: String }, { timestamps: true });
    return this.models.getOrCreateModel(`tenant_${tenantId}`, schema, `tenant_${tenantId}`);
  }
}
```

`getConnection()` returns the underlying Mongoose `Connection` when you need it
directly.

## Health check

```ts
const health = await mongoService.health();
// { ok: true } | { ok: false, detail: "..." }
```

`@devbie/health-sdk` detects `MongoModelRegistry` automatically. MongoDB is
schema-less here, so there are no migrations: `migrate()` returns
`{ applied: [] }`.

## API

| Export               | Description                                                       |
| -------------------- | ----------------------------------------------------------------- |
| `MongoModule`        | Global Nest module owning the connection.                         |
| `MongoService`       | `health()`, `migrate()`, plus `MongoModelRegistry` methods.       |
| `MongoModelRegistry` | `getOrCreateModel(name, schema, collection?)`, `getConnection()`. |
| `DATASTORE_MONGO`    | Injection token for the service.                                  |

## Related packages

- [`@devbie/newbie`](https://www.npmjs.com/package/@devbie/newbie) — Newbie
  backend framework runtime.
- [`@devbie/health-sdk`](https://www.npmjs.com/package/@devbie/health-sdk) —
  dependency health reporting.

## License

[MIT](https://github.com/worldzhy/devbie/blob/dev/LICENSE)
