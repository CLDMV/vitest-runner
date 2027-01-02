/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: types/src/core/merge-batches.d.mts
 *	@Date: 2026-11-21T11:52:17-08:00 (1795290737)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2027-01-02T01:50:36-08:00 (1798883436)
 *	-----
 *	@Copyright: Copyright (c) 2013-2027 Catalyzed Motivation Inc. All rights reserved.
 *	@License: Apache-2.0 (see LICENSE)
 *
 */

/**
 * Resolve the batch size from the option, then the env var, then the default.
 *
 * `0` turns batching off (always one merge). Any other value below 2 would never
 * reduce the count, so it is raised to 2. Non-numeric values are ignored.
 *
 * @param {number|string|undefined} value - Explicit option value.
 * @param {NodeJS.ProcessEnv} [env=process.env]
 * @returns {number} `0` (disabled) or an integer ≥ 2.
 * @example
 * resolveMergeBatchSize(undefined); // 50, or VITEST_MERGE_BATCH_SIZE when set
 * resolveMergeBatchSize(0);         // 0 → batching off
 */
export function resolveMergeBatchSize(value: number | string | undefined, env?: NodeJS.ProcessEnv): number;
/**
 * Resolve the split cap from the option (`run()`'s `merge.split` /
 * `merge()`'s `split` / `runMergeReports`'s `split`), then the env var, then
 * the default.
 *
 * `0` turns splitting off: every merged blob is written as one, however big,
 * which is what the runner did before #228. Other values are raised to
 * {@link MIN_MERGE_SPLIT} and lowered to {@link MAX_MERGE_SPLIT}, so a
 * cap can't bring back V8's max string length (#228). Non-integer and
 * non-numeric values are ignored. An empty or whitespace-only value is
 * treated as unset (`Number("")`
 * would read as `0` — splitting off). Every ignored candidate is reported on
 * stderr as it is skipped, naming its source (the merge split option —
 * `run()`'s `merge.split` / `merge({ split })` / `runMergeReports`'s
 * `split` — or the environment variable), and
 * when nothing valid is left the default is reported too, so a typo can't
 * quietly un-cap the merge.
 *
 * @param {number|string|undefined} value - Explicit option value.
 * @param {NodeJS.ProcessEnv} [env=process.env]
 * @returns {number} `0` (splitting off) or an integer between {@link MIN_MERGE_SPLIT} and {@link MAX_MERGE_SPLIT}.
 * @example
 * resolveMergeSplit(undefined); // 268435456 characters, or VITEST_MERGE_SPLIT when set
 * resolveMergeSplit(0);         // 0 → every merged blob is one blob
 */
export function resolveMergeSplit(value: number | string | undefined, env?: NodeJS.ProcessEnv): number;
/**
 * Find the installed vitest package (directory + version) that owns `vitestBin`.
 *
 * @param {string} vitestBin - Absolute path to the vitest binary.
 * @returns {{ dir: string, version: string } | null} `null` when no vitest package.json is found above the binary.
 */
export function findVitestPackage(vitestBin: string): {
    dir: string;
    version: string;
} | null;
/**
 * Whether the batched merge supports this vitest version.
 *
 * @param {string} version - Installed vitest version.
 * @returns {boolean}
 */
export function isSupportedVitestVersion(version: string): boolean;
/**
 * Load `flatted`, the serializer vitest writes blobs with. vitest bundles its own copy and
 * doesn't list flatted as a dependency, so it can't be loaded from vitest's folder unless
 * something else in the project (eslint, through flat-cache) happens to hoist it. The runner
 * depends on flatted itself instead (#218).
 *
 * @returns {Promise<{ parse: Function, stringify: Function }>}
 */
export function loadFlatted(): Promise<{
    parse: Function;
    stringify: Function;
}>;
/**
 * Load `flatted` and `@vitest/istanbul-lib-coverage`, the two libraries blobs are read
 * and written with. `libCoverage` is `null` when it can't be found or loaded: the coverage
 * index and blob trimming only need `flatted`, the batch reducer then falls back to the
 * single merge, and `merge --extra` fails with a problem naming the package.
 *
 * @param {string} vitestDir - The vitest package directory (see {@link findVitestPackage}).
 * @param {{ cwd?: string }} [opts] - `cwd`: project directory (default `process.cwd()`).
 * @returns {Promise<{ flatted: { parse: Function, stringify: Function }, libCoverage: { createCoverageMap: Function } | null }>}
 */
export function loadBlobLibraries(vitestDir: string, { cwd }?: {
    cwd?: string;
}): Promise<{
    flatted: {
        parse: Function;
        stringify: Function;
    };
    libCoverage: {
        createCoverageMap: Function;
    } | null;
}>;
/**
 * Check that a parsed blob has vitest 5's layout.
 *
 * @param {unknown} blob - The `flatted.parse` result of one blob file.
 * @param {string} expectedVersion - Installed vitest version.
 * @param {string} file - Blob path, for the error message.
 * @returns {void}
 * @throws {UnsupportedBlobError}
 */
export function assertBlobShape(blob: unknown, expectedVersion: string, file: string): void;
/**
 * Merge several blob files into one blob file, reading them one at a time so
 * only one input blob is parsed in memory at once.
 *
 * `files` and `errors` are concatenated, coverage maps are merged with
 * istanbul's `CoverageMap.merge`, execution times are summed (vitest sums them
 * for its duration line too) and module graphs are unioned by module id.
 *
 * The merged content is written as one blob while it fits: a blob is one
 * `flatted` string and V8 refuses strings longer than ~512M characters whatever
 * the heap (#228), so a union too big for one string is spread over several
 * blobs instead — coverage partitioned by source file (istanbul merging is per
 * source file, so the union over the outputs is the same map), and the test
 * files, errors and the module graphs (several, each the union of whole input
 * graphs, when one would be too big) placed on the blobs with room for them;
 * execution time stays on the first blob.
 *
 * @param {Object} opts
 * @param {string[]} opts.inputs - Blob files to merge.
 * @param {string} opts.output - Path of the merged blob to write; when the content is spread, the first blob keeps this name and the rest are numbered from it.
 * @param {string} opts.expectedVersion - Installed vitest version; every input must match.
 * @param {{ parse: Function, stringify: Function }} opts.flatted - `flatted` (see loadFlatted).
 * @param {{ createCoverageMap: Function } | null} opts.libCoverage - `@vitest/istanbul-lib-coverage` (see loadBlobLibraries); `null` refuses blobs that carry coverage.
 * @param {number} [opts.split=DEFAULT_MERGE_SPLIT] - Serialized characters (UTF-16 code units) a merged blob may weigh (`0` never splits).
 * @returns {Promise<{ outputs: string[] }>} The blob files written.
 * @throws {UnsupportedBlobError} When an input doesn't have the expected layout.
 * @throws {MissingLibCoverageError} When an input carries coverage and `libCoverage` is `null`.
 */
export function reduceBlobFiles({ inputs, output, expectedVersion, flatted, libCoverage, split }: {
    inputs: string[];
    output: string;
    expectedVersion: string;
    flatted: {
        parse: Function;
        stringify: Function;
    };
    libCoverage: {
        createCoverageMap: Function;
    } | null;
    split?: number;
}): Promise<{
    outputs: string[];
}>;
/**
 * Split `items` into consecutive groups of at most `size`.
 * @template T
 * @param {T[]} items
 * @param {number} size
 * @returns {T[][]}
 */
export function chunk<T>(items: T[], size: number): T[][];
/**
 * Reduce the blobs in rounds until every remaining blob fits one batch, when
 * there are more than `batchSize`.
 *
 * At or below `batchSize` nothing is merged and the blobs' own folder is
 * returned. Above it, rounds merge batches of up to `batchSize` blobs each, a
 * batch's helper writing one or several blobs for it: stopping there would
 * leave the final `vitest --mergeReports` parsing up to `batchSize`
 * whole-include-set coverage maps at once, which is what runs a large suite
 * out of memory. The last round takes every blob that's left and its helper
 * packs the union into blobs aimed at about three quarters of the `split` cap
 * (PACK_TARGET_RATIO), so a union near the cap can end in more than one blob
 * (#228), and every blob it writes stays under the cap — except that a blob
 * carrying only one part (a source file's coverage, a test-file record or one
 * input's module graph) can weigh over the cap, since that part can't be split below
 * itself and the blob's wrapper counts toward the cap too. A normal round that
 * ends with at least as many blobs as it started with also stops the loop (see
 * below), returning its own set for the final merge to union again.
 *
 * Every round writes its blobs to a fresh `round-<n>` directory under
 * `scratchDir` and removes the previous round's directory. `blobsDir` itself is
 * never modified. The caller owns `scratchDir` and removes it afterwards.
 *
 * @param {Object} opts
 * @param {string[]} opts.blobFiles - Absolute paths of the input blobs.
 * @param {string} opts.scratchDir - Empty directory this function may write into.
 * @param {number} opts.batchSize - Blobs per reduction (≥ 2).
 * @param {number} [opts.split=DEFAULT_MERGE_SPLIT] - Serialized characters (UTF-16 code units) a merged blob may weigh (`0` never splits).
 * @param {string} opts.vitestDir - Installed vitest package directory.
 * @param {string} opts.vitestVersion - Installed vitest version.
 * @param {string} opts.cwd
 * @param {number|undefined} opts.maxOldSpaceMb - Heap ceiling for each helper.
 * @param {string} [opts.nodeEnv='development']
 * @param {(msg: string) => void} [opts.log] - Round messages.
 * @param {(msg: string) => void} [opts.progress] - One line per merged batch, so a long merge keeps printing.
 * @param {string} [opts.helperPath] - Override the helper script (tests).
 * @returns {Promise<{ ok: boolean, dir?: string, rounds?: number, count?: number, unsupported?: boolean, missingLib?: boolean, message?: string }>}
 *   `ok: true` with the final directory, round count and blob count; or `ok: false`
 *   with `unsupported` (a blob had an unknown layout), `missingLib` (no `@vitest/istanbul-lib-coverage`)
 *   and the helper's `message`.
 */
export function reduceBlobsInBatches(opts: {
    blobFiles: string[];
    scratchDir: string;
    batchSize: number;
    split?: number;
    vitestDir: string;
    vitestVersion: string;
    cwd: string;
    maxOldSpaceMb: number | undefined;
    nodeEnv?: string;
    log?: (msg: string) => void;
    progress?: (msg: string) => void;
    helperPath?: string;
}): Promise<{
    ok: boolean;
    dir?: string;
    rounds?: number;
    count?: number;
    unsupported?: boolean;
    missingLib?: boolean;
    message?: string;
}>;
/** Blob count above which blobs are reduced in batches before the final merge. */
export const DEFAULT_MERGE_BATCH_SIZE: 50;
/** Env var that overrides the default batch size (an explicit option wins). */
export const MERGE_BATCH_SIZE_ENV: "VITEST_MERGE_BATCH_SIZE";
/**
 * Serialized size a merged blob may weigh, counted in characters (UTF-16 code
 * units) of the serialized JSON — what V8's string limit counts, and roughly
 * bytes for ASCII paths. A blob is one `flatted` string and V8 refuses strings
 * longer than ~512M characters (#228), so a union that doesn't fit under this
 * cap is spread over several blobs instead of written as one.
 */
export const DEFAULT_MERGE_SPLIT: number;
/**
 * Lowest split cap {@link resolveMergeSplit} accepts; smaller values are
 * raised to it.
 */
export const MIN_MERGE_SPLIT: 4096;
/**
 * Ceiling for {@link resolveMergeSplit}. A blob is one `flatted` string and
 * V8 refuses strings longer than ~512M characters whatever the heap (#228), so a
 * cap near or past that limit would bring the failure back: every value above
 * this is lowered to it. Like the cap itself, this counts characters (UTF-16
 * code units) of the serialized JSON, not bytes.
 */
export const MAX_MERGE_SPLIT: number;
/** Env var that overrides the default split cap (an explicit option wins). */
export const MERGE_SPLIT_ENV: "VITEST_MERGE_SPLIT";
/** Vitest majors whose blob layout the reducer was verified against. */
export const SUPPORTED_VITEST_MAJORS: readonly number[];
/** Exit code the helper uses when a blob doesn't have the expected layout. */
export const UNSUPPORTED_EXIT_CODE: 3;
/** Exit code of the merge helper when `@vitest/istanbul-lib-coverage` can't be found. */
export const MISSING_LIB_COVERAGE_EXIT_CODE: 4;
/** Thrown when a blob doesn't have the layout the reducer was written for. */
export class UnsupportedBlobError extends Error {
}
/** Thrown when a blob carries coverage and `@vitest/istanbul-lib-coverage` couldn't be loaded. */
export class MissingLibCoverageError extends Error {
}
/**
 * Accumulates the serialized module graphs of several blobs into one, keeping
 * each module once (by module id) and the union of its imports.
 */
export class EnvironmentModulesAccumulator {
    /** Upper bound on what the graphs added with {@link tryAdd} serialize to, in characters. */
    get chars(): number;
    /**
     * Add one blob's `environmentModules` unless the accumulated graphs could then
     * serialize to more than `limit` characters. The first one is always added: a
     * blob's own graph can't be split.
     * @param {Parameters<EnvironmentModulesAccumulator["add"]>[0]} environmentModules
     * @param {number} limit
     * @returns {boolean} `false` when it didn't fit and nothing was added.
     */
    tryAdd(environmentModules: Parameters<EnvironmentModulesAccumulator["add"]>[0], limit: number): boolean;
    /**
     * Add one blob's `environmentModules`.
     * @param {Record<string, { environments: Record<string, { idTable: string[], modules: [number, number, number, number[]][] }>, external: [string, unknown][] }>} environmentModules
     * @returns {void}
     */
    add(environmentModules: Record<string, {
        environments: Record<string, {
            idTable: string[];
            modules: [number, number, number, number[]][];
        }>;
        external: [string, unknown][];
    }>): void;
    /**
     * Serialize back to the layout vitest's blob reporter writes.
     * @returns {Record<string, { environments: Record<string, { idTable: string[], modules: [number, number, number, number[]][] }>, external: [string, unknown][] }>}
     */
    toJSON(): Record<string, {
        environments: Record<string, {
            idTable: string[];
            modules: [number, number, number, number[]][];
        }>;
        external: [string, unknown][];
    }>;
    #private;
}
