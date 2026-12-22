import { CliError } from "@devbie/cli-kit";
import { imageReferenceFromIndex, parseImagePlatform, type ImageIndex } from "@devbie/deploy-stack";

import { GlobalOptions } from "../shared";

export interface DeployStackImageReferenceOptions extends GlobalOptions {
  /** The repository the index belongs to: the release records `<repository>@sha256:<digest>`. */
  repository: string;
  /** Target platform, `<os>/<architecture>[/<variant>]`, e.g. `linux/arm64`. */
  platform: string;
  /** The index JSON; the command reads it from standard input (ADR-100 D2). */
  index: string;
}

/**
 * Turn the index a registry answered with into the digest-pinned reference a
 * release records (ADR-100 D2).
 *
 * Asking the registry and holding its credentials stay in the host pipeline: this
 * command only converts the value it is handed, so the reference shape has one
 * definition (ADR-097 D4).
 */
export function runDeployStackImageReference(options: DeployStackImageReferenceOptions): void {
  let index: ImageIndex;
  try {
    index = JSON.parse(options.index) as ImageIndex;
  } catch (error) {
    throw new CliError(
      `The image index on standard input is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  let reference: string;
  try {
    reference = imageReferenceFromIndex(options.repository, index, parseImagePlatform(options.platform));
  } catch (error) {
    throw new CliError(error instanceof Error ? error.message : String(error));
  }

  console.info(reference);
}

/**
 * Read the index JSON a registry tool printed. Standard input is the only
 * channel, because the index is a value the caller fetched, never a file the
 * framework knows how to find.
 */
export async function readImageIndexFromStdin(): Promise<string> {
  if (process.stdin.isTTY) {
    throw new CliError(
      "This command reads the image index JSON on standard input; pipe it, e.g. `aws ecr batch-get-image … | newbie deploy-stack image-reference`.",
    );
  }
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk as Uint8Array));
  return Buffer.concat(chunks).toString("utf8");
}
