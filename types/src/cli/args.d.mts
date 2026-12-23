/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: types/src/cli/args.d.mts
 *	@Date: 2026-02-24T22:33:55-08:00 (1772001235)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-22T21:59:18-08:00 (1798005558)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *	@License: Apache-2.0 (see LICENSE)
 *
 */

/**
 * Parse raw CLI arguments into structured runner options.
 *
 * Runner-specific flags are extracted; everything else (flags and their
 * optional values) is forwarded to vitest as passthrough args.
 * A flag that takes a value (where the next token does not start with `-`)
 * consumes that token too.
 *
 * @param {string[]} args - Raw argument array (typically `process.argv.slice(2)`).
 * @returns {ParsedArgs}
 * @example
 * parseArguments(['--test-list', 'tests.json', '--workers', '2', '--reporter=verbose']);
 */
export function parseArguments(args: string[]): ParsedArgs;
export type ParsedArgs = {
    /**
     * - Path to a JSON file of test paths to run (`--test-list`).
     */
    testListFile: string | undefined;
    /**
     * - `false` when `--no-error-details` was passed.
     */
    showErrorDetails: boolean;
    /**
     * - Whether `--coverage-quiet` was passed.
     */
    coverageQuiet: boolean;
    /**
     * - Path for the coverage run log (`--log-file`); defaults to `coverage/coverage-run.log`.
     */
    logFile: string | undefined;
    /**
     * - Suppress per-file runner output blocks (`--suppress-file-output`).
     */
    suppressFileOutput: boolean;
    /**
     * - Suppress the passed-files section in the final summary (`--suppress-passing-files`).
     */
    suppressPassingFiles: boolean;
    /**
     * - Show top-summary sections for memory and duration (`true` by default, disabled by `--no-top-summary`).
     */
    topSummary: boolean;
    /**
     * - Emit a JSON run report instead of text output (`--json`).
     */
    json: boolean;
    /**
     * - Directory for per-file coverage blobs (`--blobs-dir`); defaults to `<cwd>/.vitest-coverage-blobs`.
     */
    blobsDir: string | undefined;
    /**
     * - `false` when `--no-merge-reports` was passed; leaves blobs in `blobsDir` without merging.
     */
    mergeReports: boolean;
    /**
     * - `false` when `--no-coverage-index` was passed; skips writing `coverage-index.json`.
     */
    coverageIndex: boolean;
    /**
     * - Granularity of `coverage-index.json` (`--coverage-index-granularity <function|file>`), or undefined.
     */
    coverageIndexGranularity: string | undefined;
    /**
     * - How `coverage-index.json` stores test paths (`--coverage-index-paths <full|table>`), or undefined.
     */
    coverageIndexPaths: string | undefined;
    /**
     * - Heap ceiling in MB for the coverage merge only (`--merge-heap-mb <mb>`), or undefined.
     */
    mergeHeapMb: number | undefined;
    /**
     * - Blob count above which coverage blobs are merged in batches (`--merge-batch-size <n>`; `0` = never batch), or undefined. The bin forwards it as `run()`'s `merge.batch`.
     */
    mergeBatchSize: number | undefined;
    /**
     * - Serialized characters (UTF-16 code units) a merged coverage blob may weigh (`--merge-split <n>`; `0` = never split), or undefined. The bin forwards it as `run()`'s `merge.split`.
     */
    mergeSplit: number | undefined;
    /**
     * - Per-file time limit in seconds (`--file-timeout <s>`; `0` = no limit), or undefined.
     */
    fileTimeout: number | undefined;
    /**
     * - Per-file idle limit in seconds (`--file-idle-timeout <s>`; `0` = no limit), or undefined.
     */
    fileIdleTimeout: number | undefined;
    /**
     * - Whether `--help` / `-h` was passed.
     */
    help: boolean;
    /**
     * - Worker count from `--workers <n>`, or undefined.
     */
    workers: number | undefined;
    /**
     * - Path substrings from `--solo-pattern <pattern>` (repeatable).
     */
    soloPatterns: string[];
    /**
     * - Directory / file globs from `--exclude <glob>` (repeatable), relative to `cwd`, that discovery never enters.
     */
    exclude: string[];
    /**
     * - Compiled regex from `--file-pattern <regex>`, or undefined.
     */
    testFilePattern: RegExp | undefined;
    /**
     * - Flags forwarded verbatim to vitest.
     */
    vitestPassthroughArgs: string[];
    /**
     * - Non-flag positional arguments (file / folder patterns).
     */
    testPatterns: string[];
    /**
     * - Keep the run's scratch directory instead of removing it on completion (`--keep-tmp`).
     */
    keepTmp: boolean;
    /**
     * - Run the suite in its own PID namespace (`--isolate`, or `--isolate=force` to do it even when already in one); undefined leaves it to `CLDMV_TEST_ISOLATE`.
     */
    isolate: boolean | "force" | undefined;
    /**
     * - Per-run scratch root, relative to `cwd` (`--scratch-dir`); defaults to `tmp/vitest-runner`.
     */
    scratchDir: string | undefined;
    /**
     * - The slice to run (`--shard k/n`), or undefined.
     */
    shard: {
        index: number;
        total: number;
    } | undefined;
};
