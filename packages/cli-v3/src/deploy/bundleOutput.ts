import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { glob } from "tinyglobby";
import { z } from "zod";

// Written next to build.json by `deploy --build-only`, read back by `deploy --from`
export const BUNDLE_OUTPUT_MANIFEST = "trigger-bundle.json";

export const BundleOutputManifest = z.object({
  version: z.literal(1),
  cliVersion: z.string(),
  // build.json's contentHash, which the deployment is initialized with
  contentHash: z.string(),
  // Covers every file in the bundle directory except this manifest
  bundleHash: z.string(),
  configHash: z.string().optional(),
  configFile: z.string().optional(),
  environment: z.string(),
  branch: z.string().optional(),
  forcedExternals: z.array(z.string()),
});

export type BundleOutputManifest = z.infer<typeof BundleOutputManifest>;

async function hashBundleDirectory(bundleDir: string): Promise<string> {
  const files = await glob(["**/*"], {
    cwd: bundleDir,
    ignore: [BUNDLE_OUTPUT_MANIFEST],
    dot: true,
    absolute: false,
    onlyFiles: true,
    followSymbolicLinks: false,
  });

  if (files.length === 0) {
    throw new Error(`No files found in the bundle directory ${bundleDir}`);
  }

  const hash = createHash("sha256");

  // Sorted so the hash doesn't depend on directory listing order
  for (const file of files.sort()) {
    const fileHash = createHash("sha256")
      .update(await readFile(join(bundleDir, file)))
      .digest("hex");
    hash.update(`${file}\0${fileHash}\n`);
  }

  return hash.digest("hex");
}

export function hashConfigSource(source: string | Buffer): string {
  return createHash("sha256").update(source).digest("hex");
}

export async function writeBundleOutputManifest(
  bundleDir: string,
  manifest: Omit<BundleOutputManifest, "version" | "bundleHash">
): Promise<BundleOutputManifest> {
  const full: BundleOutputManifest = {
    version: 1,
    ...manifest,
    bundleHash: await hashBundleDirectory(bundleDir),
  };

  await writeFile(join(bundleDir, BUNDLE_OUTPUT_MANIFEST), JSON.stringify(full, null, 2));

  return full;
}

export async function readVerifiedBundleOutput(
  bundleDir: string,
  expected: { cliVersion: string; environment: string; contentHash: string }
): Promise<BundleOutputManifest> {
  let raw: string;
  try {
    raw = await readFile(join(bundleDir, BUNDLE_OUTPUT_MANIFEST), "utf-8");
  } catch {
    throw new Error(
      `${BUNDLE_OUTPUT_MANIFEST} not found in ${bundleDir}. Create the bundle with \`trigger deploy --build-only --output <dir>\`.`
    );
  }

  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error(`Invalid ${BUNDLE_OUTPUT_MANIFEST}: not valid JSON`);
  }

  const parsed = BundleOutputManifest.safeParse(json);
  if (!parsed.success) {
    throw new Error(`Invalid ${BUNDLE_OUTPUT_MANIFEST}: ${parsed.error.message}`);
  }

  const manifest = parsed.data;

  if (manifest.cliVersion !== expected.cliVersion) {
    throw new Error(
      `The bundle was built with CLI ${manifest.cliVersion}, but this is CLI ${expected.cliVersion}. Deploy it with the same CLI version that built it.`
    );
  }

  if (manifest.environment !== expected.environment) {
    throw new Error(
      `The bundle was built for the ${manifest.environment} environment, not ${expected.environment}. Build it again with --env ${expected.environment}.`
    );
  }

  if (manifest.contentHash !== expected.contentHash) {
    throw new Error(
      `The bundle's build.json content hash does not match ${BUNDLE_OUTPUT_MANIFEST}. The bundle was changed after it was built.`
    );
  }

  const bundleHash = await hashBundleDirectory(bundleDir);
  if (bundleHash !== manifest.bundleHash) {
    throw new Error(
      `The bundle's files do not match the hash in ${BUNDLE_OUTPUT_MANIFEST}. The bundle was changed after it was built.`
    );
  }

  return manifest;
}

// Externals the server requires that the bundle inlined instead
export function missingForcedExternals(bundleExternals: string[], required: string[]): string[] {
  const present = new Set(bundleExternals);
  return required.filter((name) => !present.has(name));
}
