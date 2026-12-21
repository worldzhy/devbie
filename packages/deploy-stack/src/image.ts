/**
 * Image resolution shared by the renderer and the planner (devbie ADR-096 D1,
 * ADR-097 D6, ADR-099 D3). A row or a runtime image names its source; the
 * release package pins it.
 */

import type { ImageCell, ImageSourceBearer, RuntimeImage } from "./declaration";
import type { EnvironmentIdentity, ReleaseFacts } from "./environment";

/** Which cell of an image column this environment reads. */
export function imageCell(bearer: ImageSourceBearer, environment: EnvironmentIdentity): ImageCell {
  const image = bearer.image as Record<string, unknown> & ImageCell;
  if ("build" in image || "pull" in image) return image as ImageCell;
  return (image as unknown as Record<string, ImageCell>)[environment.name];
}

/**
 * Pin a row's image through the release facts. A missing entry is a release
 * package that does not cover the declaration, never a fallback tag.
 */
export function resolveImage(
  row: ImageSourceBearer,
  environment: EnvironmentIdentity,
  release: ReleaseFacts,
): string | undefined {
  const cell = imageCell(row, environment);
  return "build" in cell ? release.images.built[cell.build] : release.images.pulled[cell.pull];
}

/**
 * Pin a runtime image the same way, out of the bundle's own namespace
 * (ADR-099 D3): these entries have no row and therefore no `compose.yml` line,
 * so their digests travel in `runtime-images.json` instead.
 */
export function resolveRuntimeImage(
  entry: RuntimeImage,
  environment: EnvironmentIdentity,
  release: ReleaseFacts,
): string | undefined {
  const facts = release.runtimeImages;
  if (facts === undefined) return undefined;
  const cell = imageCell(entry, environment);
  return "build" in cell ? facts.built[cell.build] : facts.pulled[cell.pull];
}
