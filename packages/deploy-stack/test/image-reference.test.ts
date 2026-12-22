import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  imageReferenceFromIndex,
  isImageReference,
  parseImagePlatform,
  type ImageIndex,
  type ImagePlatform,
} from "../src/index";

const arm64: ImagePlatform = { os: "linux", architecture: "arm64" };
const repository = "067174804713.dkr.ecr.us-east-1.amazonaws.com/nightwatch-web-scanner";

/** A sha256 digest whose 64 hex characters repeat one digit, so cases stay readable. */
function digest(digit: string): string {
  return `sha256:${digit.repeat(64)}`;
}

/** The index BuildKit pushes for one arm64 build: the image plus its provenance attestation. */
function singlePlatformIndex(image = digest("2"), attestation = digest("5")): ImageIndex {
  return {
    manifests: [
      { digest: image, platform: { os: "linux", architecture: "arm64" } },
      {
        digest: attestation,
        platform: { os: "unknown", architecture: "unknown" },
        annotations: { "vnd.docker.reference.type": "attestation-manifest" },
      },
    ],
  };
}

describe("imageReferenceFromIndex", () => {
  it("pins the image digest of the single platform, not the index digest", () => {
    assert.equal(imageReferenceFromIndex(repository, singlePlatformIndex(), arm64), `${repository}@${digest("2")}`);
  });

  it("ignores the attestation entry when it names itself by amendment", () => {
    const index: ImageIndex = {
      manifests: [
        { digest: digest("2"), platform: { os: "linux", architecture: "arm64" } },
        { digest: digest("5"), annotations: { "vnd.docker.reference.type": "attestation-manifest" } },
      ],
    };
    assert.equal(imageReferenceFromIndex(repository, index, arm64), `${repository}@${digest("2")}`);
  });

  it("rejects a multi-platform index instead of picking an entry (ADR-100 D5)", () => {
    const index: ImageIndex = {
      manifests: [
        { digest: digest("2"), platform: { os: "linux", architecture: "arm64" } },
        { digest: digest("3"), platform: { os: "linux", architecture: "amd64" } },
      ],
    };
    assert.throws(
      () => imageReferenceFromIndex(repository, index, arm64),
      /carries 2 platforms \(linux\/arm64, linux\/amd64\); a release pins a single-platform image/,
    );
  });

  it("rejects an index entry that names no platform", () => {
    const index: ImageIndex = { manifests: [{ digest: digest("2") }, { digest: digest("5") }] };
    assert.throws(() => imageReferenceFromIndex(repository, index, arm64), /names no platform/);
  });

  it("rejects an index whose only platform is another one", () => {
    const index: ImageIndex = {
      manifests: [{ digest: digest("2"), platform: { os: "linux", architecture: "amd64" } }],
    };
    assert.throws(() => imageReferenceFromIndex(repository, index, arm64), /runs on linux\/amd64, not linux\/arm64/);
  });

  it("rejects an index that lists nothing and one that lists only attestations", () => {
    assert.throws(() => imageReferenceFromIndex(repository, {}, arm64), /lists no manifest/);
    assert.throws(() => imageReferenceFromIndex(repository, { manifests: [] }, arm64), /lists no manifest/);
    const attestationsOnly: ImageIndex = {
      manifests: [{ digest: digest("5"), platform: { os: "unknown", architecture: "unknown" } }],
    };
    assert.throws(() => imageReferenceFromIndex(repository, attestationsOnly, arm64), /lists only attestations/);
  });

  it("rejects a digest that is not a sha256 digest", () => {
    const index: ImageIndex = {
      manifests: [{ digest: "sha256:2d94", platform: { os: "linux", architecture: "arm64" } }],
    };
    assert.throws(() => imageReferenceFromIndex(repository, index, arm64), /not a sha256 digest/);
  });

  it("rejects a repository that already carries a tag or a digest", () => {
    for (const name of ["ghcr.io/example/backend:1", "ghcr.io/example/backend@sha256:abc", ""]) {
      assert.throws(() => imageReferenceFromIndex(name, singlePlatformIndex(), arm64), /is not an image repository/);
    }
  });
});

describe("parseImagePlatform", () => {
  it("reads os/architecture and os/architecture/variant", () => {
    assert.deepEqual(parseImagePlatform("linux/arm64"), { os: "linux", architecture: "arm64" });
    assert.deepEqual(parseImagePlatform("linux/arm/v7"), { os: "linux", architecture: "arm", variant: "v7" });
  });

  it("rejects anything that is not a platform", () => {
    for (const text of ["", "linux", "linux/arm64/too/many", "linux//arm64"]) {
      assert.throws(() => parseImagePlatform(text), /is not a platform/);
    }
  });
});

describe("isImageReference", () => {
  it("accepts a digest-pinned repository, with or without a registry host", () => {
    for (const reference of [
      `${repository}@${digest("2")}`,
      `ghcr.io/example/backend@${digest("2")}`,
      `postgres@${digest("2")}`,
      `localhost:5000/app@${digest("2")}`,
    ]) {
      assert.equal(isImageReference(reference), true, reference);
    }
  });

  it("rejects tags, schemes, short digests and malformed repositories", () => {
    for (const reference of [
      "ghcr.io/example/backend:1",
      `ghcr.io/example/backend:1@${digest("2")}`,
      `ghcr.io/example/backend@sha256:2d94`,
      `ghcr.io/example/backend@${digest("G")}`,
      `https://ghcr.io/example/backend@${digest("2")}`,
      `ghcr.io//backend@${digest("2")}`,
      `/backend@${digest("2")}`,
      `ghcr.io/example/backend@${digest("2")}@sha256:${"2".repeat(64)}`,
      `ghcr.io/exa mple/backend@${digest("2")}`,
      "",
    ]) {
      assert.equal(isImageReference(reference), false, reference);
    }
  });
});
