/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: types/src/core/spawn.d.mts
 *	@Date: 2026-02-24T22:33:55-08:00 (1772001235)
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
 * Run a single Vitest test file in a child process and return parsed results.
 *
 * @param {string} filePath - Test file path (relative to `cwd` or absolute).
 * The child runs in its own process group (POSIX). With `timeoutMs` or `idleTimeoutMs` set,
 * a file that runs longer than `timeoutMs`, or prints nothing for `idleTimeoutMs` while its
 * processes use (almost) no CPU, has its whole group killed (SIGTERM, then SIGKILL after `killGraceMs`) and is reported as failed
 * with the reason and its last output lines. `0` or unset means no limit. When the idle limit
 * passes, the CPU the group used since the timer was armed decides: enough (see
 * `isBusyDelta`) and the limit starts over, so a long file that prints only at the end isn't
 * killed; a file that spins the CPU forever is caught by `timeoutMs`. The baseline can predate the
 * last output by up to a tenth of the idle limit, so a file that hangs right after a burst of work
 * can take up to about twice the idle limit to be killed.
 *
 * With `heartbeat`, the child also loads core/heartbeat-reporter.mjs, which writes to an
 * extra pipe while tests make progress. That counts as output for the idle limit, so a
 * file whose reporters print nothing until the end (coverage runs) isn't taken for idle.
 *
 * @param {SpawnBaseOptions & { vitestArgs?: string[], streamOutput?: boolean, excludePaths?: string[], extraEnv?: NodeJS.ProcessEnv, timeoutMs?: number, idleTimeoutMs?: number, killGraceMs?: number, heartbeat?: boolean, cpuSampler?: (pgid: number) => number|undefined }} opts
 * @returns {Promise<SingleFileResult>}
 * @example
 * const result = await runSingleFile('src/tests/foo.test.vitest.mjs', {
 *   cwd: '/project',
 *   vitestBin: '/project/node_modules/.bin/vitest',
 *   vitestConfig: '/project/vitest.config.ts',
 * });
 */
export function runSingleFile(filePath: string, opts: SpawnBaseOptions & {
    vitestArgs?: string[];
    streamOutput?: boolean;
    excludePaths?: string[];
    extraEnv?: NodeJS.ProcessEnv;
    timeoutMs?: number;
    idleTimeoutMs?: number;
    killGraceMs?: number;
    heartbeat?: boolean;
    cpuSampler?: (pgid: number) => number | undefined;
}): Promise<SingleFileResult>;
/**
 * Run Vitest directly (all files in one process) with inherited stdio.
 *
 * @param {SpawnBaseOptions & { vitestArgs?: string[] }} opts
 * @returns {Promise<number>} Process exit code.
 * @example
 * const code = await runVitestDirect({
 *   cwd: '/project',
 *   vitestBin: '/project/node_modules/.bin/vitest',
 *   vitestArgs: ['--reporter=verbose'],
 * });
 */
export function runVitestDirect(opts: SpawnBaseOptions & {
    vitestArgs?: string[];
}): Promise<number>;
/**
 * Merge blob reports from individual coverage runs into a single coverage report
 * using `vitest --mergeReports`.
 *
 * When `blobsDir` holds more blobs than `batchSize`, the blobs are first reduced
 * in rounds until every blob fits one batch (each batch merged in its own helper
 * process, see core/merge-batches.mjs), so the final `vitest --mergeReports`
 * parses each source file's coverage once (a non-final round that makes no
 * progress returns its own set, where a source file's coverage can appear in
 * several blobs; the final merge unions them again, so the report is the same).
 * Every blob the reduction merges is capped at
 * `split` (characters, UTF-16 code units of the serialized JSON): a batch
 * whose union doesn't fit one string is spread over several blobs, so the merge
 * can't die on V8's max string length (#228) — unless the one blob carrying
 * only that part (a source file's coverage, a test-file record or the whole
 * module graph) weighs more than the cap with it: that part can't be split
 * below itself, and the blob's wrapper counts toward the cap too, so a part
 * measuring just under the cap can still push its lone-part blob over it.
 * (A non-final round copies a leftover single input through unchanged, so a
 * blob vitest wrote over the cap can pass through it; the final merge unions
 * the set again.) At or below `batchSize` nothing changes. The reduction's
 * files live under `scratchDir` and are removed on every exit path. If the
 * installed vitest or the blobs don't have the supported layout, the run
 * falls back to merging all blobs in one process and says so. Any other batch
 * failure (a helper out of
 * memory, say) fails the merge with the helper's error: merging everything in
 * one process would only run out of memory too.
 *
 * Each merged batch prints a progress line as it finishes, so a long merge keeps
 * writing output for stall watchdogs: to stdout, or to stderr with `quietOutput`
 * (whose stdout is kept for the merge report).
 *
 * @param {string} blobsDir - Directory containing the `.blob` files to merge.
 * @param {SpawnBaseOptions & { extraCoverageArgs?: string[], extraArgs?: string[], quietOutput?: boolean, batchSize?: number, split?: number, scratchDir?: string, extraEnv?: Record<string, string> }} opts
 *   `batchSize` defaults to `VITEST_MERGE_BATCH_SIZE` or 50 (`0` = never batch).
 *   `split` defaults to `VITEST_MERGE_SPLIT` or 268435456 characters (`0` = never split); see core/merge-batches.mjs.
 *   `scratchDir` defaults to a directory next to `blobsDir`.
 * @returns {Promise<{ exitCode: number, output: string }>}
 * @example
 * const { exitCode } = await runMergeReports('/project/.vitest-blobs', {
 *   cwd: '/project',
 *   vitestBin: '/project/node_modules/.bin/vitest',
 * });
 */
export function runMergeReports(blobsDir: string, opts: SpawnBaseOptions & {
    extraCoverageArgs?: string[];
    extraArgs?: string[];
    quietOutput?: boolean;
    batchSize?: number;
    split?: number;
    scratchDir?: string;
    extraEnv?: Record<string, string>;
}): Promise<{
    exitCode: number;
    output: string;
}>;
/**
 * @typedef {Object} SingleFileResult
 * @property {string} file - Test file path.
 * @property {number} code - Process exit code.
 * @property {number} duration - Run duration in milliseconds.
 * @property {number} testFilesPass
 * @property {number} testFilesFail
 * @property {number} testsPass
 * @property {number} testsFail
 * @property {number} testsSkip
 * @property {number|null} heapMb
 * @property {string[]} errors
 * @property {string} rawOutput
 * @property {string} [timedOut] - Why the watchdog killed the file, when it did.
 */
/** The heartbeat reporter, next to this module in src/core/ and dist/core/. */
export const HEARTBEAT_REPORTER_PATH: string;
export type SpawnBaseOptions = {
    /**
     * - Working directory for the child process.
     */
    cwd: string;
    /**
     * - Absolute path to the vitest binary.
     */
    vitestBin: string;
    /**
     * - Vitest config path (omit to let vitest auto-detect).
     */
    vitestConfig: string | undefined;
    /**
     * - Optional `--max-old-space-size` ceiling.
     */
    maxOldSpaceMb: number | undefined;
    /**
     * - Additional `--conditions` flags.
     */
    conditions?: string[];
    /**
     * - Value for `NODE_ENV`.
     */
    nodeEnv?: string;
};
export type SingleFileResult = {
    /**
     * - Test file path.
     */
    file: string;
    /**
     * - Process exit code.
     */
    code: number;
    /**
     * - Run duration in milliseconds.
     */
    duration: number;
    testFilesPass: number;
    testFilesFail: number;
    testsPass: number;
    testsFail: number;
    testsSkip: number;
    heapMb: number | null;
    errors: string[];
    rawOutput: string;
    /**
     * - Why the watchdog killed the file, when it did.
     */
    timedOut?: string;
};
