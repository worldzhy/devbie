/**
 * Image resolution shared by the renderer and the planner (devbie ADR-096 D1,
 * ADR-097 D6). A row names its image source; the release package pins it.
 */

import type { ImageCell, StackRow } from "./declaration";
import type { EnvironmentIdentity, ReleaseFacts } from "./environment";

/** Which cell of an image column this environment reads. */
export function imageCell(row: StackRow, environment: EnvironmentIdentity): ImageCell {
  const image = row.image as Record<string, unknown> & ImageCell;
  if ("build" in image || "pull" in image) return image as ImageCell;
  return (image as unknown as Record<string, ImageCell>)[environment.name];
}

/**
 * Pin a row's image through the release facts. A missing entry is a release
 * package that does not cover the declaration, never a fallback tag.
 */
export function resolveImage(
  row: StackRow,
  environment: EnvironmentIdentity,
  release: ReleaseFacts,
): string | undefined {
  const cell = imageCell(row, environment);
  return "build" in cell ? release.images.built[cell.build] : release.images.pulled[cell.pull];
}
