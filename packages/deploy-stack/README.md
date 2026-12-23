# @devbie/deploy-stack

[![npm version](https://img.shields.io/npm/v/@devbie/deploy-stack?style=flat-square)](https://www.npmjs.com/package/@devbie/deploy-stack)
[![license](https://img.shields.io/npm/l/@devbie/deploy-stack?style=flat-square)](https://github.com/worldzhy/devbie/blob/dev/LICENSE)
[![node](https://img.shields.io/node/v/@devbie/deploy-stack?style=flat-square)](https://www.npmjs.com/package/@devbie/deploy-stack)

Validate a `deploy/stack.yml` declaration, render one environment's release
artifacts and assemble the release bundle that identifies a release (devbie
ADR-096, ADR-097, ADR-098). It also converts the image index a registry returns
into the digest-pinned reference a release records (ADR-100).

The declaration is the single hand-written description of what runs on a host:
one row per service under `services:`, one entry per dependency edge under
`relations:`, columns restricted to a whitelist carried by
`deploy/stack.schema.json`.

- **No hidden I/O** — every export takes values and returns values. File reads,
  network calls and `docker` invocations belong to the caller (ADR-097 D2), so
  rendering the same input twice produces identical bytes.
- **One order, enforced by types** — `renderEnvironment` and `assembleRelease`
  only accept a `ValidatedDeclaration`, which only `validateDeclaration`
  produces. Skipping validation is not a mistake to avoid in review; it does
  not compile.
- **Consumed through the CLI** — `newbie deploy-stack render|release|image-reference`
  is the only entry point (ADR-097 D4). Hosts never import this package.

## Requirements

- Node.js `>= 20`

## Installation

```bash
npm install @devbie/deploy-stack
```

## Usage

```ts
import { validateDeclaration } from "@devbie/deploy-stack";

const result = validateDeclaration(declarationText, schemaText);
if (!result.ok) {
  for (const issue of result.issues) console.error(`${issue.path || "<document>"}: ${issue.message}`);
}
```

## API

### `validateDeclaration(declarationText, schemaText)`

Column shape is decided by the schema text the caller passes in (unknown
columns, disallowed values, per-environment cells missing an environment); rules
that span rows live here:

| Rule                 | Rejected when                                                                        |
| -------------------- | ------------------------------------------------------------------------------------ |
| one-shot shape       | a row with `restart: "no"` declares a `healthcheck`, or a long-running row omits one |
| row references       | a relation's `from` or `to` is not a row under `services`                            |
| completion condition | `when: "completed"` points at a row that is not one-shot                             |

Duplicate row names and broken YAML are reported with the parser's line and
column. The result is total: a rejected declaration carries every issue found,
each addressed by a dotted path (`services.backend.healthcheck`).

Accepted declarations are defaults-filled: `migration` becomes `none` when
omitted, `relations` becomes `[]`.

### `renderEnvironment(declaration, environment, release)`

Produces the artifacts a release carries for one environment, as
`{ path, content }` values:

| Path                  | Content                                                                  |
| --------------------- | ------------------------------------------------------------------------ |
| `compose.yml`         | the whole stack: one service per active row, `depends_on` from relations |
| `Caddyfile`           | the edge config, only when the declaration has a `caddy` row             |
| `env.keys.json`       | `{ services: { <service>: [<KEY>] } }`, sorted                           |
| `runtime-images.json` | `{ <name>: <digest> }` for active `runtimeImages:` entries, sorted       |

Determinism is a contract, not an outcome: services, keys and runtime image
names are sorted, env values stay `${KEY}` placeholders, and nothing here reads
a file, calls `docker` or stamps a time, so two runs produce identical bytes.

- **Activation** — a row ships when it belongs to no `activationGroup`, or to one
  the environment's `activeGroups` lists; `runtimeImages:` entries follow the
  same rule (ADR-099 D7). Rows that do not ship are absent from
  the compose file and from the edge config; no `profiles:` are emitted, because
  the instance would then have to know the group names.
- **Images** — a `build:` or `pull:` cell is resolved through `release`, which
  carries one digest-pinned reference per cell. A cell the release does not pin
  fails the render with `services.<row>.image`; there is no tag fallback. A pin
  that is not `<repository>@sha256:<64 hex>` fails the same way, because the
  release records the image a platform runs, never a tag or an index (ADR-100
  D2).
- **Edge routes** — `/healthz` answers locally, `/api/*` strips its prefix and
  reaches `backend:3000`, everything else is `frontend:3001` when that row ships
  and `404` otherwise (ADR-012, ADR-034). A `caddy` row without a `backend` row
  fails the render.

`EnvironmentIdentity` carries what differs per environment (`name`, `appName`,
`domain`, `acmeEmail`, `activeGroups`, `approvalRequired`); `ReleaseFacts`
carries `images.built`, `images.pulled`, the same two maps for `runtimeImages`
(ADR-099) and the migrations the images carry. A built image is
`{reference, repository, commit}` and an upstream one `{reference, version}`: the
digest is not enough to say where an image came from or which version it is
(ADR-103 D4). Only `schemaVersion: 2` is read — a v1 package pins a digest and
nothing else, and filling the identity in with nulls would let a release claim it
knows more than it does (ADR-103 D4b).

### `assembleRelease(declaration, environment, release)`

Assembles the immutable bundle a release consists of and identifies it
(ADR-098 D1, extended by ADR-099 D2 and ADR-101 D3). Six members, sorted by
path, written as `{ path, content }`:

| Path                  | Content                                                           |
| --------------------- | ----------------------------------------------------------------- |
| `Caddyfile`           | the edge config rendered above                                    |
| `compose.yml`         | the rendered stack                                                |
| `env.keys.json`       | the rendered env key surface                                      |
| `members.json`        | the file list: `schemaVersion`, `files[{path, sha256}]` (ADR-101) |
| `release.json`        | the release manifest: `schemaVersion`, `environment`, …           |
| `runtime-images.json` | `name → digest` for the images no row names (ADR-099)             |

`releaseId = sha256(canonicalJson(manifest))`: the identity is the digest of the
bundle's own file list, so an instance recomputes it with `jq -S -c
members.json` and then verifies each listed member against its `sha256`. The
member set is data, not host code, so a release can add a member without new
host scripts. `assembleRelease` rejects a declaration that ships no edge row: a
shorter bundle is not a release.

`release.json` is a projection, not a second source:

| Field              | Content                                                                                                                                                                |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `schemaVersion`    | `1`; the instance rejects a bundle carrying another version                                                                                                            |
| `environment`      | `staging` or `production`                                                                                                                                              |
| `approvalRequired` | the environment's policy when the bundle was assembled; the instance also applies its own `env.config.json`, so a bundle can only tighten the requirement (ADR-098 D4) |
| `images[]`         | `{service, image}` per shipped row, **read back from `compose.yml`** — that file stays the source of truth for image digests, so the two cannot disagree               |
| `runtimeImages[]`  | `{name, image}` per shipped runtime image, read back from `runtime-images.json` the same way (ADR-099 D3)                                                              |
| `migrations`       | `{postgres: [], clickhouse: []}`, the migrations the images carry (ADR-098 D8)                                                                                         |
| `env[]`            | `{key, services}`, read back from `env.keys.json`                                                                                                                      |

### `previewRelease(next, input, previous?)`

Diffs a bundle against the previous release for the approval message
(ADR-098 D2) and lists what the release changes (ADR-103). Nothing executes from
a preview, which is why it may be coarse:

| Field             | Content                                                                                                                 |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `images[]`        | `{service, from, to}` for every digest that moves; `from` is null for a new row                                         |
| `runtimeImages[]` | `{name, from, to}` for every runtime image that moves; null on either end means installed / no longer run (ADR-099 D3)  |
| `migrations`      | `{added, removed}` per engine, relative to the previous release                                                         |
| `env`             | `added`, `removed` and `changed` (`{key, from, to}` service lists)                                                      |
| `compose`         | unified diff of `compose.yml`; empty when the file did not change, diffed against `/dev/null` without a previous bundle |

`input` is `{ declaration, facts, previousFacts? }`: the two bundles alone cannot
say which repository built an image, which version an upstream one is, or which
rows run a migration. `previousFacts` is the previous release's `source.json`
sidecar; without it an input cannot be named, so its `before` side is absent
rather than guessed (ADR-104 D4).

`changes[]` is the approval list (ADR-104): one entry per input, carrying a
snapshot of each side. Absence is structural (`before: null` = this release adds
it, `after: null` = it drops it), a missing identity stays a field
(`version: null` = upstream labels none), and an entry appears exactly when the
two snapshots differ — so `operation` is derived from the sides, not stored.

| Field              | Content                                                                                    |
| ------------------ | ------------------------------------------------------------------------------------------ |
| `kind`             | `migration`, `image`, `repository`, `env`, `config`, in that order — hardest to undo first |
| `subject`          | migration name, upstream image name, repository, env key or service                        |
| `before` / `after` | that side's snapshot, `null` when the release does not have it                             |

Each kind snapshots its own facts, and nothing else:

| kind         | side                                                                                         |
| ------------ | -------------------------------------------------------------------------------------------- |
| `migration`  | `{ engine, services }`                                                                       |
| `image`      | `{ version, digest, services }` — `version` is the upstream label, `null` when there is none |
| `repository` | `{ commit, images: [{ name, digest, services }] }` — every image the repository produced     |
| `env`        | `{ readers }` — values never enter the contract                                              |
| `config`     | `{ field, value }` — the field's canonical single-line value on that side                    |

A number is an entry's position, so nothing carries one. `coverage` reports what
the list was compared against (`baseline`: `previous-release` or `none`) and how
much it surveyed (`codeRepositories`, `upstreamImages`, `datastores`, `envKeys`,
`configFields`), so "nothing changed" cannot read as "nothing was checked".
Neither field enters `releaseId`: the bundle is content, the list is an aid
(ADR-103 D6).

Deciding whether a release may execute (`apply`) is not in this package
(ADR-097 D3); the instance only sees the bundle and its `releaseId`.

### `imageReferenceFromIndex(repository, index, platform)`

Turns the index a registry returned into the reference a release records:
`<repository>@sha256:<image digest>` for one platform (ADR-100 D2). The index is
a value the caller fetched and `platform` is a fact the caller knows
(`{os, architecture, variant?}`), so no registry, vendor or credential enters
this package (ADR-097).

| Input        | Content                                                                                   |
| ------------ | ----------------------------------------------------------------------------------------- |
| `repository` | the repository the index belongs to, registry host included, without a tag or digest      |
| `index`      | `{ manifests: [{ digest, platform, annotations? }] }`, the index JSON as returned         |
| `platform`   | `{ os, architecture, variant? }`; `parseImagePlatform("linux/arm/v7")` reads the CLI form |

It is fail-closed: the index must carry exactly one runnable entry (ADR-100 D5 —
a multi-platform build is outside this decision), that entry must name a
platform, that platform must be the requested one, and its digest must be a
sha256 digest. Anything else throws with the repository, the platform it saw and
the platform it was asked for. Attestation entries (`attestation-manifest`, or
`unknown/unknown`) are skipped rather than counted.

`isImageReference(text)` answers the same shape question for a reference that is
already pinned — a tag in the last path segment (`ghcr.io/app:1@sha256:…`) is not
one, a registry port (`localhost:5000/app`) is.

### Types

`StackRow`, `RuntimeImage`, `Relation`, `ImageSource`, `Migration`,
`RestartPolicy`, `Healthcheck`, `RenderedFile`, `ValidatedDeclaration`,
`EnvironmentIdentity`, `ReleaseFacts`, `ImageFacts`, `BuiltImage`, `PulledImage`
— the declaration columns, the render inputs and the `{ path, content }` artifact
shape. `ReleaseManifest`, `ReleaseBundle`, `ReleasePreview`, `PreviewInput`,
`MigrationChange` — the bundle contract; `BundleMembers`, `BundleMember` — the
file list `releaseId` hashes; `ReleaseChange`, `ChangeSide`, `ReleaseChangeKind`, `DeploymentEngine`,
`ReleaseCoverage` — the approval list (ADR-104).
`isOneShot(row)` answers the `restart: "no"` question in one place;
`isActiveRow(row, environment)` answers whether a row or a runtime image ships;
`ARTIFACT_PATHS` names the four rendered files, `RELEASE_MEMBER_PATHS` the five
content members and `BUNDLE_MEMBERS_PATH` the member that lists them (ADR-101).
`verifyBundle(manifest, files)` reports a member whose bytes drifted from the
list. `ImageIndex`, `ImageIndexEntry` and `ImagePlatform` describe the
index and the platform `imageReferenceFromIndex` reads.

## License

MIT
