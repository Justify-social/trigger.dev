import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BUNDLE_OUTPUT_MANIFEST,
  readVerifiedBundleOutput,
  writeBundleOutputManifest,
} from "./bundleOutput.js";

describe("bundle output manifest", () => {
  let bundleDir: string;

  const manifest = {
    cliVersion: "4.9.3",
    contentHash: "content-hash",
    configHash: "config-hash",
    configFile: "trigger.config.ts",
    environment: "prod",
    forcedExternals: ["sharp"],
  };
  const expected = { cliVersion: "4.9.3", environment: "prod", contentHash: "content-hash" };

  beforeEach(async () => {
    bundleDir = await mkdtemp(join(tmpdir(), "bundle-output-"));
    await writeFile(join(bundleDir, "build.json"), JSON.stringify({ contentHash: "content-hash" }));
    await writeFile(join(bundleDir, "index.mjs"), "export {}");
    await mkdir(join(bundleDir, ".trigger", "skills"), { recursive: true });
    await writeFile(join(bundleDir, ".trigger", "skills", "SKILL.md"), "# skill");
  });

  afterEach(async () => {
    await rm(bundleDir, { recursive: true, force: true });
  });

  // Catches: --from deploying a bundle that was changed after --build-only wrote it, including dotfiles.
  it("verifies an untouched bundle and rejects any changed, added or removed file", async () => {
    const written = await writeBundleOutputManifest(bundleDir, manifest);
    await expect(readVerifiedBundleOutput(bundleDir, expected)).resolves.toEqual(written);

    await writeFile(join(bundleDir, ".trigger", "skills", "SKILL.md"), "# changed");
    await expect(readVerifiedBundleOutput(bundleDir, expected)).rejects.toThrow(
      "do not match the hash"
    );

    await writeFile(join(bundleDir, ".trigger", "skills", "SKILL.md"), "# skill");
    await writeFile(join(bundleDir, "extra.mjs"), "export {}");
    await expect(readVerifiedBundleOutput(bundleDir, expected)).rejects.toThrow(
      "do not match the hash"
    );

    await rm(join(bundleDir, "extra.mjs"));
    await rm(join(bundleDir, "index.mjs"));
    await expect(readVerifiedBundleOutput(bundleDir, expected)).rejects.toThrow(
      "do not match the hash"
    );
  });

  // Catches: deploying a bundle with a different CLI, to a different environment, or with a swapped build.json.
  it("rejects a bundle built by another CLI version, for another environment or content hash", async () => {
    await writeBundleOutputManifest(bundleDir, manifest);

    await expect(
      readVerifiedBundleOutput(bundleDir, { ...expected, cliVersion: "4.9.4" })
    ).rejects.toThrow("built with CLI 4.9.3");
    await expect(
      readVerifiedBundleOutput(bundleDir, { ...expected, environment: "staging" })
    ).rejects.toThrow("built for the prod environment");
    await expect(
      readVerifiedBundleOutput(bundleDir, { ...expected, contentHash: "other" })
    ).rejects.toThrow("content hash does not match");
  });

  // Catches: --from accepting a directory that --build-only never wrote.
  it("requires the manifest", async () => {
    await expect(readVerifiedBundleOutput(bundleDir, expected)).rejects.toThrow(
      `${BUNDLE_OUTPUT_MANIFEST} not found`
    );
  });
});
