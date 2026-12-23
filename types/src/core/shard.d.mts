/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: types/src/core/shard.d.mts
 *	@Date: 2026-12-13T12:00:00-08:00 (1797192000)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-22T21:59:20-08:00 (1798005560)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *	@License: Apache-2.0 (see LICENSE)
 *
 */

/**
 * @typedef {Object} Shard
 * @property {number} index - 1-based shard number.
 * @property {number} total - Number of shards.
 */
/**
 * Parse a `k/n` shard string.
 * @param {string} value
 * @returns {Shard}
 * @throws {TypeError} When the string isn't `k/n` with `1 <= k <= n`.
 * @example
 * parseShard("2/4"); // { index: 2, total: 4 }
 */
export function parseShard(value: string): Shard;
/**
 * Check a `shard` option and return it as `{ index, total }`.
 * @param {unknown} shard - `{ index, total }`, or a `k/n` string.
 * @returns {Shard}
 * @throws {TypeError}
 */
export function assertShard(shard: unknown): Shard;
/**
 * Take `--shard k/n` / `--shard=k/n` out of a vitest argument list.
 *
 * A repo's own harness forwards flags it doesn't know to `run()` as
 * `vitestArgs`, so `--shard` often arrives there. Vitest has a `--shard` of its
 * own; left in, every per-file run would shard its single file.
 *
 * @param {string[]} args
 * @returns {{ args: string[], shard: Shard | undefined }}
 * @throws {TypeError} When the flag has no value or a malformed one.
 */
export function extractShardArg(args: string[]): {
    args: string[];
    shard: Shard | undefined;
};
/**
 * A path in the form shards compare: relative to `cwd`, `/`-separated, with no leading `./`.
 * @param {string} file
 * @param {string} [cwd] - Project root; an absolute `file` is made relative to it.
 * @returns {string}
 */
export function normalizeTestPath(file: string, cwd?: string): string;
/**
 * Sort test paths the way every shard does: normalized, each path once,
 * compared by code unit, so neither the filesystem's order nor the locale can
 * change it.
 * @param {string[]} files
 * @param {string} [cwd] - Project root (see {@link normalizeTestPath}).
 * @returns {string[]} A new array of normalized paths.
 */
export function sortForShards(files: string[], cwd?: string): string[];
/**
 * Digest of a sorted list, which every shard of one run must agree on.
 * @param {string[]} sorted - Output of {@link sortForShards}.
 * @returns {string} `sha256:<hex>`
 */
export function listDigest(sorted: string[]): string;
/**
 * The files shard `index` of `total` runs.
 * @param {string[]} sorted - Output of {@link sortForShards}.
 * @param {Shard} shard
 * @returns {string[]}
 */
export function selectShard(sorted: string[], { index, total }: Shard): string[];
/**
 * Split a discovered file list for one shard.
 *
 * Returns the shard's files in the order the run would have used (so solo
 * files keep their priority order), each once, plus the full sorted list and
 * its digest.
 *
 * @param {string[]} discovered - Discovery's output, in run order.
 * @param {Shard} shard
 * @param {string} [cwd] - Project root (see {@link normalizeTestPath}).
 * @returns {{ files: string[], list: string[], digest: string }}
 */
export function applyShard(discovered: string[], shard: Shard, cwd?: string): {
    files: string[];
    list: string[];
    digest: string;
};
/**
 * The manifest file name for a shard.
 * @param {Shard} shard
 * @returns {string}
 */
export function manifestName({ index, total }: Shard): string;
/**
 * The blob file name prefix for a shard, so several shards' blobs can share a directory.
 * @param {Shard} shard
 * @returns {string}
 */
export function blobPrefix({ index }: Shard): string;
/**
 * @typedef {Object} ShardManifest
 * @property {number} version - {@link SHARD_MANIFEST_VERSION}.
 * @property {number} index
 * @property {number} total
 * @property {string} root - The shard's project root, so `merge` can move paths onto its own.
 * @property {string|null} [config] - The vitest config the shard ran with, relative to `root` (`merge()` uses it unless given another).
 * @property {string|null} commit - The commit the shard ran (`git rev-parse HEAD`, else `GITHUB_SHA`), so shards of different runs can't be mixed.
 * @property {string} digest - {@link listDigest} of `list`.
 * @property {string[]} list - The full sorted list every shard split.
 * @property {string[]} files - The files this shard ran (normalized).
 * @property {Array<{ blob: string, file?: string }>} blobs - Blob file names in the directory, with the test file that wrote each (`file`, relative to `root`) (none for the untested-files blob).
 * @property {boolean} coverage - Whether this was a coverage run (with blobs) or a plain test run.
 * @property {string[]} failed - The files this shard ran that didn't pass (normalized).
 * @property {boolean} full - This shard holds the blob that carries every `coverage.include` file (coverage runs only).
 * @property {string|null} [provider] - The coverage provider the shard's vitest config used (coverage runs only).
 */
/**
 * Write a shard's manifest into its blobs directory.
 * @param {string} blobsDir
 * @param {Omit<ShardManifest, "version">} manifest
 * @returns {Promise<string>} The manifest's path.
 */
export function writeManifest(blobsDir: string, manifest: Omit<ShardManifest, "version">): Promise<string>;
/**
 * @typedef {ShardManifest & { dir: string, file: string }} LoadedManifest
 */
/**
 * Read every shard manifest in the given directories.
 * @param {string[]} dirs - Absolute directories.
 * @returns {Promise<LoadedManifest[]>}
 * @throws {Error} When a directory can't be read or a manifest isn't valid JSON.
 */
export function readManifests(dirs: string[]): Promise<LoadedManifest[]>;
/**
 * Check that a set of manifests is exactly one run's shards: each shard once,
 * one list, and the files run adding up to that list with no gaps or overlaps.
 *
 * `ok` is about the set being complete and consistent. Files that ran but
 * failed are returned in `failed` (a complete set can still have failures).
 *
 * @param {LoadedManifest[]} manifests
 * @returns {{ ok: boolean, problems: string[], total?: number, list?: string[], coverage?: boolean, failed?: Array<{ file: string, shard: number }> }}
 */
export function checkManifests(manifests: LoadedManifest[]): {
    ok: boolean;
    problems: string[];
    total?: number;
    list?: string[];
    coverage?: boolean;
    failed?: Array<{
        file: string;
        shard: number;
    }>;
};
/**
 * Check a set of shard directories without merging anything: every shard is
 * there once, they all split the same list, every file ran exactly once and
 * passed. For plain (no coverage) sharded test runs; a coverage merge does the
 * same check itself.
 *
 * Resolves to the exit code (`0` only when the set is complete and nothing
 * failed), or with `json` to a report object carrying `exitCode`.
 *
 * @param {{ dirs: string[], cwd?: string, json?: boolean }} opts
 * @returns {Promise<number | object>}
 * @throws {TypeError} When no directory is given.
 * @example
 * const code = await check({ dirs: ["shards/1", "shards/2"] });
 */
export function check({ dirs, cwd, json }: {
    dirs: string[];
    cwd?: string;
    json?: boolean;
}): Promise<number | object>;
/** Manifest format version. */
export const SHARD_MANIFEST_VERSION: 1;
/** Matches a manifest file name: `shard-<index>-of-<total>.json`. */
export const SHARD_MANIFEST_PATTERN: RegExp;
export type Shard = {
    /**
     * - 1-based shard number.
     */
    index: number;
    /**
     * - Number of shards.
     */
    total: number;
};
export type ShardManifest = {
    /**
     * - {@link SHARD_MANIFEST_VERSION}.
     */
    version: number;
    index: number;
    total: number;
    /**
     * - The shard's project root, so `merge` can move paths onto its own.
     */
    root: string;
    /**
     * - The vitest config the shard ran with, relative to `root` (`merge()` uses it unless given another).
     */
    config?: string | null;
    /**
     * - The commit the shard ran (`git rev-parse HEAD`, else `GITHUB_SHA`), so shards of different runs can't be mixed.
     */
    commit: string | null;
    /**
     * - {@link listDigest} of `list`.
     */
    digest: string;
    /**
     * - The full sorted list every shard split.
     */
    list: string[];
    /**
     * - The files this shard ran (normalized).
     */
    files: string[];
    /**
     * - Blob file names in the directory, with the test file that wrote each (`file`, relative to `root`) (none for the untested-files blob).
     */
    blobs: Array<{
        blob: string;
        file?: string;
    }>;
    /**
     * - Whether this was a coverage run (with blobs) or a plain test run.
     */
    coverage: boolean;
    /**
     * - The files this shard ran that didn't pass (normalized).
     */
    failed: string[];
    /**
     * - This shard holds the blob that carries every `coverage.include` file (coverage runs only).
     */
    full: boolean;
    /**
     * - The coverage provider the shard's vitest config used (coverage runs only).
     */
    provider?: string | null;
};
export type LoadedManifest = ShardManifest & {
    dir: string;
    file: string;
};
