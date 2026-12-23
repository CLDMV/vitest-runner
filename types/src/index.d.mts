/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: types/src/index.d.mts
 *	@Date: 2026-02-24T22:33:55-08:00 (1772001235)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-22T21:59:21-08:00 (1798005561)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *	@License: Apache-2.0 (see LICENSE)
 *
 */

/**
 * Run all discovered Vitest test files sequentially (with a configurable worker
 * pool for the non-solo phase) and return an exit code.
 *
 * With isolation on (`isolate` / `CLDMV_TEST_ISOLATE=1`) and not already in a PID namespace,
 * or with isolation forced (`"force"`) wherever it runs, it re-runs the process's own command
 * line in a new one and returns that run's exit code.
 *
 * Owns the run's scratch directory lifecycle (`scratchDir`/`keepTmp`): sweeps stale
 * roots from dead prior runs, creates this run's root, and removes it on every exit
 * path — normal completion, a thrown error, or SIGINT/SIGTERM — unless `keepTmp` is
 * set. The actual run logic lives in {@link runImpl}; this wrapper only exists to
 * guarantee that cleanup regardless of how `runImpl` returns or throws.
 *
 * @param {RunOptions} opts
 * A `--help` / `-h` in `vitestArgs` prints the CLI help and returns `0` (with `json`, `{ exitCode: 0, help: true }`)
 * without discovering or running anything.
 *
 * @returns {Promise<number|object>} `0`/`1` by default; JSON report object when `opts.json` is true.
 */
export function run(opts: RunOptions): Promise<number | object>;
export { formatDuration } from "./utils/duration.mjs";
export { buildNodeOptions } from "./utils/env.mjs";
export { makeRunTmpDir } from "./core/scratch.mjs";
export { merge } from "./core/merge-shards.mjs";
export type PerFileHeapOverride = {
    /**
     * - Substring matched against the normalised file path.
     */
    pattern: string;
    /**
     * - Minimum heap ceiling in MB for matching files.
     */
    heapMb: number;
};
export type RunOptions = {
    /**
     * - Absolute project root directory (defaults to `process.cwd()`).
     */
    cwd?: string;
    /**
     * - Directory to scan for test files (relative or absolute; defaults to `cwd`).
     */
    testDir?: string;
    /**
     * - Explicit vitest config path; auto-detected from `cwd` when omitted. A `--config` / `-c` in `vitestArgs` takes its place and is used for every child, the coverage merge included.
     */
    vitestConfig?: string;
    /**
     * - File / folder patterns to filter (empty = all files in `testDir`).
     */
    testPatterns?: string[];
    /**
     * - Path to a JSON array of test file paths; when set, scanning is skipped.
     */
    testListFile?: string;
    /**
     * - Regex matched against file names when scanning (default: `*.test.vitest.{js,mjs,cjs}`).
     */
    testFilePattern?: RegExp;
    /**
     * - Extra CLI args forwarded verbatim to every vitest invocation, except `--config` / `-c`, which is taken out and used as `vitestConfig` (see there).
     */
    vitestArgs?: string[];
    /**
     * - Print inline error blocks under each failed file.
     */
    showErrorDetails?: boolean;
    /**
     * - Suppress per-file output; show only progress bar + summaries.
     */
    coverageQuiet?: boolean;
    /**
     * - Suppress per-file runner output blocks in all modes.
     */
    suppressFileOutput?: boolean;
    /**
     * - Hide passed-file rows in the final summary.
     */
    suppressPassingFiles?: boolean;
    /**
     * - Show top memory and duration summary sections.
     */
    topSummary?: boolean;
    /**
     * - Return a JSON run report instead of printing text output.
     */
    json?: boolean;
    /**
     * - Maximum number of parallel worker slots.
     */
    workers?: number;
    /**
     * - Rows in the worst-coverage table (0 = disable).
     */
    worstCoverageCount?: number;
    /**
     * - Directory for per-file coverage blobs (default `<cwd>/.vitest-coverage-blobs`). Relative paths resolve against `cwd`. Always cleared at the start of a coverage run.
     */
    blobsDir?: string;
    /**
     * - When `true`, blobs are merged via `vitest --mergeReports`, the coverage summary is printed, and `blobsDir` is deleted at the end. When `false`, the run stops after producing blobs: no merge, no summary, and `blobsDir` is left populated for an external merge step.
     */
    mergeReports?: boolean;
    /**
     * - Coverage-merge tuning, as nested options. `merge.batch` is the blob count above which coverage blobs are merged in batches before the final `vitest --mergeReports`, so the merge stays within bounded memory however many test files there are; each batch of up to this many blobs is merged into one or several blobs in its own process, in rounds, until the count fits. Defaults to `VITEST_MERGE_BATCH_SIZE` or 50; `0` always merges in one process; values below 2 are raised to 2. `merge.split` is the serialized characters (UTF-16 code units of the serialized JSON, roughly bytes for ASCII paths) a merged coverage blob may weigh; a blob is one `flatted` string and V8 refuses strings longer than ~512M characters, so a batch whose union of coverage doesn't fit under the cap is spread over several blobs (#228), the coverage partitioned by source file and the test files, errors and the module graph (whole, on one blob) placed on the blobs with room for them, and the final `vitest --mergeReports` runs over that set. Every blob the reduction merges stays under the cap unless the one blob carrying a single part — a source file's coverage, a test-file record, or the whole module graph — weighs more than the cap with it: that part can't be split below itself, and the blob's wrapper counts toward the cap too, so a part measuring just under the cap can still push its blob over it. (A non-final round copies a leftover single input through unchanged, so a blob vitest wrote over the cap can pass through it; the final merge unions the set again.) Defaults to `VITEST_MERGE_SPLIT` or 268435456 characters; `0` never splits; values below 4096 are raised to 4096 and values above 419430400 characters are lowered to it, so a cap can't bring back V8's max string length.
     */
    merge?: {
        batch?: number;
        split?: number;
    };
    /**
     * - Blob count above which coverage blobs are merged in batches before the final `vitest --mergeReports`. `merge.batch` wins when both are given, and passing this alias warns once per process with a `DeprecationWarning` (code `CLDMV_VITEST_RUNNER_MERGE_BATCH_SIZE`). Deprecated: use `merge: { batch }` instead.
     */
    mergeBatchSize?: number;
    /**
     * - Granularity of `coverage-index.json`: `function` lists test files per source function; `file` keeps one list per source file (the union over its functions, much smaller). An unknown value throws a `TypeError` before anything runs.
     */
    coverageIndexGranularity?: "function" | "file";
    /**
     * - How `coverage-index.json` stores test paths: `table` writes each path once in a `tests` array and lists indexes into it; `full` writes every path inline (the original layout, very large on a big suite). An unknown value throws a `TypeError` before anything runs. See the README's "Coverage index" section.
     */
    coverageIndexPaths?: "full" | "table";
    /**
     * - With `mergeReports`, write `<reportsDirectory>/coverage-index.json` after the merge: for each source file, its functions and the test files that executed each one (module top-level code left out). Lets a repo re-run only the tests that reach one source file. `false` skips it.
     */
    coverageIndex?: boolean;
    /**
     * - Global `--max-old-space-size` ceiling; per-file overrides may raise it.
     */
    maxOldSpaceMb?: number;
    /**
     * - `--max-old-space-size` for the coverage merge only (the final `vitest --mergeReports` and each batch helper). Defaults to `VITEST_MERGE_HEAP_MB`, else `maxOldSpaceMb`. Lets a large suite give the merge more heap than each test file gets.
     */
    mergeMaxOldSpaceMb?: number;
    /**
     * - Path substrings — matching files run solo before the worker pool.
     */
    earlyRunPatterns?: string[];
    /**
     * - Directory / file globs, relative to `cwd`, that discovery never enters (e.g. `['tmp/**']`). Applies to both the default scan and partial-path pattern resolution.
     */
    exclude?: string[];
    /**
     * - Per-file minimum heap overrides.
     */
    perFileHeapOverrides?: PerFileHeapOverride[];
    /**
     * - Longest one test file may run before its process group is killed and the file reported as failed. Defaults to `VITEST_FILE_TIMEOUT` (seconds) or 30 minutes; `0` = no limit.
     */
    fileTimeoutMs?: number;
    /**
     * - Longest one test file may go without printing anything, while its processes use almost no CPU, before it is killed the same way. Defaults to `VITEST_FILE_IDLE_TIMEOUT` (seconds) or 10 minutes; `0` = no limit.
     */
    fileIdleTimeoutMs?: number;
    /**
     * - Per-file limits for known slow files; the first matching `pattern` wins and replaces the limits it sets.
     */
    perFileTimeoutOverrides?: import("./core/watchdog.mjs").PerFileTimeoutOverride[];
    /**
     * - Additional `--conditions` Node flags forwarded to children.
     */
    conditions?: string[];
    /**
     * - Value for `NODE_ENV` in child processes.
     */
    nodeEnv?: string;
    /**
     * - Per-run scratch root, relative to `cwd` (or absolute). A subdirectory is created per file invocation and exposed to it via `VITEST_RUNNER_TMP`.
     */
    scratchDir?: string;
    /**
     * - Keep the run's scratch root instead of removing it on completion (normal exit, failure, or SIGINT/SIGTERM).
     */
    keepTmp?: boolean;
    /**
     * - Linux: run the whole suite in its own PID namespace, so a test's bad `kill` can only reach the run's own processes. The runner re-runs its own command line under `unshare -U --map-current-user -p -f --mount-proc` and returns that run's exit code; with `true` it's skipped when the process is already in a PID namespace (a container, a k3s pod), with `"force"` it re-runs anyway. Fails loudly when unprivileged namespaces aren't available. Defaults to `CLDMV_TEST_ISOLATE` (`1` or `force`). Can't be combined with `json`.
     */
    isolate?: boolean | "force";
    /**
     * - Vitest 5+ `fsModuleCache` directory for every child, relative to `cwd` (or absolute). Takes precedence over `fsModuleCachePath` in the vitest config; a `--fsModuleCachePath` passthrough arg takes precedence over this. When unset, children use `<cwd>/node_modules/.vitest-cache` unless the resolved config (root or any project) sets a path. `false` adds nothing and leaves vitest's own setting in place.
     */
    fsModuleCachePath?: string | false;
    /**
     * - Run one slice of the suite: shard `index` (1-based) of `total`, or a `"k/n"` string. Every shard sorts the full discovered list the same way and takes every `total`-th file, so the shards together run each file once. Every shard writes a `shard-<k>-of-<n>.json` manifest (the full list's digest, the files it ran and which failed) into `blobsDir`, which it clears first; a coverage shard leaves its blobs there too, for `merge()` (it implies `mergeReports: false`, and passing `mergeReports: true` throws; a shard never checks coverage thresholds). `check()` verifies a plain sharded run's manifests. A `--shard k/n` in `vitestArgs` is taken out and used the same way.
     */
    shard?: {
        index: number;
        total: number;
    } | string;
    /**
     * -
     */
    _testResultsOverride?: object[] | null;
};
export { resolveBin, resolveVitestConfig } from "./utils/resolve.mjs";
export { discoverVitestFiles, sortWithPriority, discoverFilesInDir } from "./core/discover.mjs";
export { parseVitestOutput, deduplicateErrors } from "./core/parse.mjs";
export { runSingleFile, runVitestDirect, runMergeReports } from "./core/spawn.mjs";
export { createCoverageProgressTracker, noopProgressTracker } from "./core/progress.mjs";
export { printCoverageSummary, printMergeOutput, printQuietCoverageFailureDetails } from "./core/report.mjs";
export { stripAnsi, colourPct } from "./utils/ansi.mjs";
export { prepareFsModuleCache, DEFAULT_FS_MODULE_CACHE_DIR } from "./core/fs-cache.mjs";
export { DEFAULT_MERGE_BATCH_SIZE, DEFAULT_MERGE_SPLIT, MIN_MERGE_SPLIT, MAX_MERGE_SPLIT, resolveMergeBatchSize } from "./core/merge-batches.mjs";
export { COVERAGE_INDEX_FILENAME, COVERAGE_INDEX_VERSION, COVERAGE_INDEX_VERSION_2, COVERAGE_INDEX_GRANULARITIES, COVERAGE_INDEX_PATHS, readCoverageIndex, coverageIndexTests, writeCoverageIndexFromBlobs } from "./core/coverage-index.mjs";
export { DEFAULT_FILE_IDLE_TIMEOUT_MS, DEFAULT_FILE_TIMEOUT_MS, killChildProcessGroups, liveChildCount, resolveFileTimeouts } from "./core/watchdog.mjs";
export { check, parseShard, sortForShards, selectShard, listDigest, checkManifests, readManifests, SHARD_MANIFEST_VERSION, SHARD_MANIFEST_PATTERN } from "./core/shard.mjs";
