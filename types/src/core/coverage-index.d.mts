/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: types/src/core/coverage-index.d.mts
 *	@Date: 2026-11-25T02:46:52-08:00 (1795603612)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-22T21:59:19-08:00 (1798005559)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *	@License: Apache-2.0 (see LICENSE)
 *
 */

/**
 * Throws when `granularity` or `paths` isn't a valid value (see {@link COVERAGE_INDEX_GRANULARITIES}, {@link COVERAGE_INDEX_PATHS}).
 * @param {unknown} granularity
 * @param {unknown} paths
 * @returns {void}
 */
export function assertCoverageIndexOptions(granularity: unknown, paths: unknown): void;
/**
 * Path relative to `cwd`, with forward slashes.
 * @param {string} cwd
 * @param {string} file
 * @returns {string}
 */
export function toProjectPath(cwd: string, file: string): string;
/**
 * Per-file coverage records of a blob's coverage field.
 *
 * vitest serializes an istanbul `CoverageMap` (`{ data: { [path]: FileCoverage } }`),
 * and each `FileCoverage` as `{ data: { path, fnMap, f, … } }`. Plain JSON maps
 * (`{ [path]: { path, fnMap, f } }`) are accepted too.
 *
 * @param {unknown} coverage - The coverage field of a parsed blob.
 * @returns {Array<{ path: string, fnMap: Record<string, { name: string, decl?: { start?: { line?: number } }, loc?: { start?: { line?: number } } }>, f: Record<string, number> }>}
 */
export function fileCoverages(coverage: unknown): Array<{
    path: string;
    fnMap: Record<string, {
        name: string;
        decl?: {
            start?: {
                line?: number;
            };
        };
        loc?: {
            start?: {
                line?: number;
            };
        };
    }>;
    f: Record<string, number>;
}>;
/**
 * Index keys for a file's functions, in `fnMap` order.
 *
 * Each function is keyed by its name; when a name occurs more than once in the
 * file, every occurrence is keyed `name@<line>` instead (line of the declaration).
 *
 * @param {Record<string, { name: string, decl?: { start?: { line?: number } }, loc?: { start?: { line?: number } } }>} fnMap
 * @returns {Array<[string, string]>} `[fnMap id, key]` pairs.
 */
export function functionKeys(fnMap: Record<string, {
    name: string;
    decl?: {
        start?: {
            line?: number;
        };
    };
    loc?: {
        start?: {
            line?: number;
        };
    };
}>): Array<[string, string]>;
/**
 * The test files a blob was produced by, from its `files` field (vitest's file
 * tasks). The runner writes one test file per blob; a blob from a plain vitest
 * run can hold several, and its coverage then counts for each of them.
 * @param {unknown} files - The `files` field of a parsed blob.
 * @returns {string[]}
 */
export function blobTestFiles(files: unknown): string[];
/**
 * The commit being measured: `git rev-parse HEAD` in `cwd`, else `GITHUB_SHA`, else `null`.
 * @param {string} cwd
 * @param {NodeJS.ProcessEnv} [env=process.env]
 * @returns {Promise<string|null>}
 */
export function resolveCommit(cwd: string, env?: NodeJS.ProcessEnv): Promise<string | null>;
/**
 * Read the blobs and write the coverage index.
 *
 * @param {Object} opts
 * @param {Array<{ blob: string, testFile?: string }>} opts.entries - Each blob, with the test file that produced it when known; without one, the test files are read from the blob. Missing blobs are skipped.
 * @param {string} opts.cwd - Project root.
 * @param {string} opts.outputDir - Coverage reports directory; created when missing.
 * @param {{ parse: Function }} opts.flatted - `flatted` (see loadFlatted), to read the blobs.
 * @param {string|null} [opts.commit] - Commit sha; resolved with {@link resolveCommit} when omitted.
 * @param {"function"|"file"} [opts.granularity="function"] - Per function, or one list per source file.
 * @param {"full"|"table"} [opts.paths="table"] - Test paths inline, or a `tests` table plus indexes. `function` + `full` is written pretty-printed, the other combinations as compact JSON. An unknown value throws before any blob is read.
 * @returns {Promise<{ path: string, files: number, testFiles: number, granularity: string, paths: string }>} `testFiles` counts distinct test files.
 */
export function writeCoverageIndex({ entries, cwd, outputDir, flatted, commit, granularity, paths }: {
    entries: Array<{
        blob: string;
        testFile?: string;
    }>;
    cwd: string;
    outputDir: string;
    flatted: {
        parse: Function;
    };
    commit?: string | null;
    granularity?: "function" | "file";
    paths?: "full" | "table";
}): Promise<{
    path: string;
    files: number;
    testFiles: number;
    granularity: string;
    paths: string;
}>;
/**
 * Write the coverage index from directories of vitest blobs, for a caller that
 * runs the runner with `mergeReports: false` and merges the blobs itself.
 * Call it after the merge (the merge clears the reports directory) and before
 * the blobs are deleted. Each blob's test files are read from the blob; only
 * the files directly inside each directory are read.
 *
 * @param {Object} opts
 * @param {string|string[]} opts.blobsDir - The blobs directory, or several (relative paths resolve against `cwd`).
 * @param {string} [opts.cwd=process.cwd()] - Project root.
 * @param {string} [opts.outputDir] - Coverage reports directory; defaults to `<cwd>/coverage`.
 * @param {string} [opts.vitestBin] - The vitest binary that wrote the blobs; defaults to the one installed for `cwd`.
 * @param {string|null} [opts.commit] - Commit sha; resolved with {@link resolveCommit} when omitted.
 * @param {"function"|"file"} [opts.granularity="function"] - See {@link writeCoverageIndex}.
 * @param {"full"|"table"} [opts.paths="table"] - See {@link writeCoverageIndex}.
 * @returns {Promise<{ path: string, files: number, testFiles: number, granularity: string, paths: string }>}
 * @example
 * await runMergeReports(".coverage-blobs", { cwd, vitestBin, extraCoverageArgs });
 * await writeCoverageIndexFromBlobs({ blobsDir: ".coverage-blobs", cwd });
 */
export function writeCoverageIndexFromBlobs({ blobsDir, cwd, outputDir, vitestBin, commit, granularity, paths }: {
    blobsDir: string | string[];
    cwd?: string;
    outputDir?: string;
    vitestBin?: string;
    commit?: string | null;
    granularity?: "function" | "file";
    paths?: "full" | "table";
}): Promise<{
    path: string;
    files: number;
    testFiles: number;
    granularity: string;
    paths: string;
}>;
/**
 * Read and validate a `coverage-index.json`, in any granularity/paths combination.
 * An index without `granularity` / `paths` fields is read as `function` + `full`.
 *
 * @param {string} file - Path to the index.
 * @returns {Promise<any>} The parsed index.
 */
export function readCoverageIndex(file: string): Promise<any>;
/**
 * The test files that reached a source file, or one of its functions.
 *
 * @param {any} index - An index from {@link readCoverageIndex}, in any combination (an index without the fields is `function` + `full`).
 * @param {string} source - Source file, relative to the project root (`\\` and a leading `./` are normalized).
 * @param {string} [fn] - A function key (`name` or `name@<line>`). Without it, the union over the whole file.
 * @returns {string[]|null} Sorted test paths; `null` when the file (or the function) isn't in the index. Throws for `fn` on a `file` granularity index, which has no per-function data.
 */
export function coverageIndexTests(index: any, source: string, fn?: string): string[] | null;
/** File name of the index inside the coverage reports directory. */
export const COVERAGE_INDEX_FILENAME: "coverage-index.json";
/** Version of the `function` + `full` combination (today's original layout). */
export const COVERAGE_INDEX_VERSION: 1;
/** Version of every other granularity/paths combination, whose lists or shape an old `version === 1` reader would misread. */
export const COVERAGE_INDEX_VERSION_2: 2;
/** The granularities the index can be written in. */
export const COVERAGE_INDEX_GRANULARITIES: readonly string[];
/** The ways the index can store test paths. */
export const COVERAGE_INDEX_PATHS: readonly string[];
/** Default granularity. */
export const DEFAULT_COVERAGE_INDEX_GRANULARITY: "function";
/** Default paths mode. */
export const DEFAULT_COVERAGE_INDEX_PATHS: "table";
/**
 * Builds the index from blobs added one at a time, so only one parsed blob is
 * held in memory at once.
 */
export class CoverageIndexBuilder {
    /** @param {string} cwd - Project root that paths are made relative to. */
    constructor(cwd: string);
    /**
     * Add one blob's coverage.
     * @param {string|string[]} testFile - The test file(s) the blob was produced by.
     * @param {unknown} coverage - The coverage field of its blob.
     * @returns {void}
     */
    add(testFile: string | string[], coverage: unknown): void;
    /**
     * The index, with source files sorted and each function's test files sorted.
     * @param {string|null} commit
     * @param {{ granularity?: string, paths?: string }} [options] - Default `function` + `table`.
     * @returns {{ version: number, commit: string|null, granularity: string, paths: string, tests?: string[], files: Record<string, any> }}
     */
    toJSON(commit: string | null, { granularity, paths }?: {
        granularity?: string;
        paths?: string;
    }): {
        version: number;
        commit: string | null;
        granularity: string;
        paths: string;
        tests?: string[];
        files: Record<string, any>;
    };
    #private;
}
