/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: types/src/core/untested-coverage.d.mts
 *	@Date: 2026-12-11T17:45:27-08:00 (1797039927)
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
 * The project's `@vitest/coverage-v8` entry file, or `null` when it isn't installed.
 * @param {string} cwd - Project root.
 * @returns {string|null}
 */
export function resolveCoverageV8(cwd: string): string | null;
/**
 * Whether the per-file runs can use the tested-only provider.
 * @param {{ provider?: unknown, version?: unknown } | null} info - What the untested run reported.
 * @returns {boolean}
 */
export function canSkipUntestedPass(info: {
    provider?: unknown;
    version?: unknown;
} | null): boolean;
/**
 * Run vitest once with no test files, writing the untested files' coverage blob.
 *
 * Never rejects. `ok` is true when the blob was written; `info` is what the
 * reporter recorded (`null` when it didn't run).
 *
 * @param {Object} opts
 * @param {string} opts.cwd
 * @param {string} opts.vitestBin
 * @param {string} [opts.vitestConfig]
 * @param {number} [opts.maxOldSpaceMb]
 * @param {string[]} [opts.conditions]
 * @param {string} [opts.nodeEnv='development']
 * @param {string[]} [opts.extraArgs] - The per-file runs' non-coverage args (e.g. `--project`, the module cache path).
 * @param {string} opts.blobPath - Where the blob is written.
 * @param {string} opts.reportsDirectory - Throwaway coverage reports directory.
 * @param {string} opts.infoFile - Where the reporter writes the provider and version.
 * @param {Record<string, string>} [opts.extraEnv]
 * @returns {Promise<{ ok: boolean, code: number, info: { provider?: string, version?: string } | null, output: string }>}
 */
export function runUntestedCoverage({ cwd, vitestBin, vitestConfig, maxOldSpaceMb, conditions, nodeEnv, extraArgs, blobPath, reportsDirectory, infoFile, extraEnv }: {
    cwd: string;
    vitestBin: string;
    vitestConfig?: string;
    maxOldSpaceMb?: number;
    conditions?: string[];
    nodeEnv?: string;
    extraArgs?: string[];
    blobPath: string;
    reportsDirectory: string;
    infoFile: string;
    extraEnv?: Record<string, string>;
}): Promise<{
    ok: boolean;
    code: number;
    info: {
        provider?: string;
        version?: string;
    } | null;
    output: string;
}>;
/** Env var naming the `@vitest/coverage-v8` entry file coverage-v8-tested-only.mjs wraps. */
export const COVERAGE_V8_ENV: "VITEST_RUNNER_COVERAGE_V8";
/** Env var that, set to `off`, makes coverage-v8-tested-only.mjs skip the threshold check (used by `merge({ thresholds: false })`). */
export const COVERAGE_THRESHOLDS_ENV: "VITEST_RUNNER_COVERAGE_THRESHOLDS";
/** A test-file filter that matches no test file. */
export const NO_TESTS_FILTER: "__vitest_runner_untested_files_only__";
/** Path of the reporter that records the provider and vitest version. */
export const COVERAGE_INFO_REPORTER_PATH: string;
/** Path of the coverage-v8 wrapper used by the per-file runs. */
export const TESTED_ONLY_PROVIDER_PATH: string;
/** Vitest majors the tested-only provider was verified against. */
export const TESTED_ONLY_VITEST_MAJORS: readonly number[];
