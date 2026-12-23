/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: types/src/core/report.d.mts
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
 * Print verbose output for files that failed during a quiet coverage run.
 *
 * @param {Array<{file: string, code: number, rawOutput: string}>} failedResults
 * @returns {void}
 * @example
 * printQuietCoverageFailureDetails(failedResults);
 */
export function printQuietCoverageFailureDetails(failedResults: Array<{
    file: string;
    code: number;
    rawOutput: string;
}>): void;
/**
 * Print the captured output from a quiet `--mergeReports` step.
 *
 * On success prints only the coverage block (from "% Coverage report from v8").
 * On failure prints the full raw output to stderr.
 *
 * @param {number} exitCode - The merge process exit code.
 * @param {string} output - Raw stdout + stderr from the merge process.
 * @returns {void}
 */
export function printMergeOutput(exitCode: number, output: string): void;
/**
 * Compute a coverage-summary-style object from a raw V8/Istanbul `coverage-final.json`.
 *
 * Matches istanbul's own summary: a file with no entries for a metric counts as
 * 100% for that metric, and when there are no files at all every total `pct` is
 * the string `"Unknown"`.
 *
 * @param {Record<string, object>} finalData - Parsed `coverage-final.json` contents.
 * @returns {{ total: object, [filePath: string]: object }} Istanbul coverage-summary format.
 */
export function computeSummaryFromFinal(finalData: Record<string, object>): {
    total: object;
    [filePath: string]: object;
};
/**
 * The coverage reports directory: `--coverage.reportsDirectory=<dir>` from the
 * passthrough args (relative to `cwd`), else `<cwd>/coverage`.
 *
 * @param {string} cwd
 * @param {string[]} extraCoverageArgs - Passthrough `--coverage.*` args.
 * @returns {string}
 */
export function resolveCoverageDir(cwd: string, extraCoverageArgs: string[]): string;
/**
 * Read the coverage JSON produced after a `mergeReports` run and print a
 * worst-offenders table plus overall-coverage totals.
 *
 * Tries `coverage-summary.json` first; falls back to computing from
 * `coverage-final.json` if that is not present.
 *
 * A non-numeric `pct` (istanbul reports `"Unknown"` when the coverage `include`
 * matched no files) is printed as `Unknown` and never throws. When no files were
 * measured at all, a note says so: there is nothing for a coverage threshold to
 * measure, and vitest's own threshold check does not fail on an `Unknown` value.
 *
 * @param {string} cwd - Project root (used to make absolute file paths relative).
 * @param {string[]} extraCoverageArgs - Passthrough `--coverage.*` args (checked for `reportsDirectory`).
 * @param {number} [worstCount=10] - Number of worst-coverage files to show (0 = skip table).
 * @param {{silent?: boolean}} [options] - Output controls.
 * @returns {Promise<{
 *  coverageDir: string,
 *  total: object,
 *  noFilesMeasured: boolean,
 *  worstFiles: Array<{file: string, lines: number|string, stmts: number|string, fns: number|string, branches: number|string}>,
 *  worstFilesShown: number,
 *  worstFilesTotal: number,
 *  summary: object
 * }|null>}
 */
export function printCoverageSummary(cwd: string, extraCoverageArgs: string[], worstCount?: number, options?: {
    silent?: boolean;
}): Promise<{
    coverageDir: string;
    total: object;
    noFilesMeasured: boolean;
    worstFiles: Array<{
        file: string;
        lines: number | string;
        stmts: number | string;
        fns: number | string;
        branches: number | string;
    }>;
    worstFilesShown: number;
    worstFilesTotal: number;
    summary: object;
} | null>;
