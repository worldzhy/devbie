/**
 * The release's image references (devbie ADR-100): a release pins the image a
 * platform runs, not the index that carries it, because BuildKit's provenance
 * attestation makes the index digest change on every build while the image
 * digest stays put.
 *
 * Everything here is a value in and a value out (ADR-097 D2): the caller fetches
 * the index JSON from whichever registry it uses and passes the target platform
 * it knows about, so no cloud vendor, credential or network lives in the
 * framework.
 */

/** The platform an image index entry names (ADR-100 D2). */
export interface ImagePlatform {
  os: string;
  architecture: string;
  /** Present when a platform has one, e.g. `v7` for `linux/arm/v7`. */
  variant?: string;
}

/** One entry of an OCI image index (`manifests[]`). */
export interface ImageIndexEntry {
  digest?: string;
  platform?: Partial<ImagePlatform>;
  annotations?: Record<string, string>;
}

/** The index a `batch-get-image`-style call returns, narrowed to what is read here. */
export interface ImageIndex {
  manifests?: ImageIndexEntry[];
}

/** How a Docker attestation entry marks itself inside the index (ADR-100 background). */
const ATTESTATION_REFERENCE_TYPE = "vnd.docker.reference.type";
const ATTESTATION_MANIFEST = "attestation-manifest";

const DIGEST = /^sha256:[0-9a-f]{64}$/;

/**
 * `<repository>@sha256:<64 hex>`, optionally carrying a registry host.
 *
 * A tag in the last path segment is rejected: `ghcr.io/app:1@sha256:…` is a
 * different shape from what the release records, and a release that quietly kept
 * the tag would reintroduce the drift this decision removes. A port in the host
 * segment (`localhost:5000/app`) is not a tag and stays valid.
 */
export function isImageReference(reference: string): boolean {
  if (typeof reference !== "string") return false;
  const at = reference.indexOf("@");
  if (at <= 0 || at !== reference.lastIndexOf("@")) return false;
  const repository = reference.slice(0, at);
  if (!DIGEST.test(reference.slice(at + 1))) return false;
  if (repository.includes("://") || /\s/.test(repository)) return false;
  const segments = repository.split("/");
  if (segments.some((segment) => segment === "")) return false;
  return !(segments[segments.length - 1] ?? "").includes(":");
}

/**
 * `--platform`'s spelling: `<os>/<architecture>[/<variant>]`, e.g.
 * `linux/arm64` or `linux/arm/v7`. A bare `os/arch` is the whole platform, never
 * a guess at a variant.
 */
export function parseImagePlatform(text: string): ImagePlatform {
  const parts = text.trim().split("/");
  if (parts.length < 2 || parts.length > 3 || parts.some((part) => part === "")) {
    throw new Error(`'${text}' is not a platform; write <os>/<architecture>[/<variant>], e.g. linux/arm64`);
  }
  const [os, architecture, variant] = parts;
  return variant === undefined ? { os, architecture } : { os, architecture, variant };
}

/** Whether an index entry is BuildKit's attestation rather than a runnable image. */
function isAttestation(entry: ImageIndexEntry): boolean {
  if (entry.annotations?.[ATTESTATION_REFERENCE_TYPE] === ATTESTATION_MANIFEST) return true;
  return entry.platform?.os === "unknown" && entry.platform?.architecture === "unknown";
}

function describe(platform: Partial<ImagePlatform>): string {
  return [platform.os, platform.architecture, platform.variant].filter((part) => part !== undefined).join("/");
}

/** The entry's platform, refusing an entry that does not say which platform it is. */
function platformOf(repository: string, entry: ImageIndexEntry): ImagePlatform {
  const platform = entry.platform;
  if (platform?.os === undefined || platform.architecture === undefined) {
    throw new Error(
      `${repository}: index entry ${entry.digest ?? "<no digest>"} names no platform, so no platform can be picked`,
    );
  }
  return { os: platform.os, architecture: platform.architecture, variant: platform.variant };
}

/** Whether an entry runs on the requested platform; a variant counts when both sides name one. */
function runsOn(entry: ImagePlatform, requested: ImagePlatform): boolean {
  if (entry.os !== requested.os || entry.architecture !== requested.architecture) return false;
  return requested.variant === undefined || entry.variant === undefined || entry.variant === requested.variant;
}

/**
 * Convert the index a registry returned into the reference the release records:
 * `<repository>@sha256:<image digest>` for one platform (ADR-100 D2).
 *
 * Fail-closed by design: the index must carry exactly one runnable platform
 * entry (ADR-100 D5 — a multi-platform build is outside this decision), that
 * entry must be the requested platform, and its digest must be a digest. An
 * index that does not satisfy all three throws instead of picking a candidate.
 */
export function imageReferenceFromIndex(repository: string, index: ImageIndex, platform: ImagePlatform): string {
  if (!isImageReference(`${repository}@sha256:${"0".repeat(64)}`)) {
    throw new Error(`'${repository}' is not an image repository; pass the name without a tag or a digest`);
  }

  const manifests = index?.manifests;
  if (!Array.isArray(manifests) || manifests.length === 0) {
    throw new Error(`${repository}: the index lists no manifest; there is no image to pin`);
  }

  const images = manifests.filter((entry) => !isAttestation(entry));
  if (images.length === 0) {
    throw new Error(`${repository}: the index lists only attestations, so it names no runnable image`);
  }
  if (images.length > 1) {
    const platforms = images.map((entry) => describe(platformOf(repository, entry))).join(", ");
    throw new Error(
      `${repository}: the index carries ${images.length} platforms (${platforms}); a release pins a single-platform image (ADR-100 D5)`,
    );
  }

  const [entry] = images;
  const entryPlatform = platformOf(repository, entry);
  if (!runsOn(entryPlatform, platform)) {
    throw new Error(`${repository}: the index runs on ${describe(entryPlatform)}, not ${describe(platform)}`);
  }
  if (entry.digest === undefined || !DIGEST.test(entry.digest)) {
    throw new Error(
      `${repository}: index entry for ${describe(entryPlatform)} carries ${entry.digest ?? "no digest"}, not a sha256 digest`,
    );
  }

  return `${repository}@${entry.digest}`;
}
