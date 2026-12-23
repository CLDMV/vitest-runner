/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: types/src/cli/merge-command.d.mts
 *	@Date: 2026-12-13T12:00:00-08:00 (1797192000)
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
 * Parse `vitest-runner merge` arguments.
 * @param {string[]} argv - Arguments after `merge`.
 * @returns {ParsedMergeArgs}
 * @throws {TypeError} On a malformed value.
 * @example
 * parseMergeArguments(["shards/1", "shards/2", "--extra", "browser/coverage-final.json"]);
 */
export function parseMergeArguments(argv: string[]): ParsedMergeArgs;
/** Print `vitest-runner merge --help`. */
export function showMergeHelp(): void;
/**
 * Run `vitest-runner merge` and return the exit code.
 * @param {string[]} argv - Arguments after `merge`.
 * @returns {Promise<number>}
 */
export function runMergeCommand(argv: string[]): Promise<number>;
/**
 * Run `vitest-runner check` and return the exit code.
 * @param {string[]} argv - Arguments after `check`: shard directories, `--json`, `--help`.
 * @returns {Promise<number>}
 */
export function runCheckCommand(argv: string[]): Promise<number>;
export type ParsedMergeArgs = {
    /**
     * - Shard blob directories (positional).
     */
    blobs: string[];
    /**
     * - `--extra <file>` (repeatable, one file each).
     */
    extra: string[];
    /**
     * - `--conditions <name>` (repeatable).
     */
    conditions: string[];
    /**
     * - `false` with `--no-thresholds`.
     */
    thresholds: boolean;
    /**
     * - `--worst <n>`.
     */
    worst: number | undefined;
    /**
     * - `false` with `--no-index`.
     */
    index: boolean;
    /**
     * - `--index-granularity <function|file>`.
     */
    granularity: string | undefined;
    /**
     * - `--index-paths <table|full>`.
     */
    paths: string | undefined;
    /**
     * - `--batch <n>`.
     */
    batch: number | undefined;
    /**
     * - `--heap <mb>`.
     */
    heap: number | undefined;
    /**
     * - `--split <characters>`; serialized characters (UTF-16 code units) a merged coverage blob may weigh.
     */
    split: number | undefined;
    /**
     * - `--config <path>`.
     */
    config: string | undefined;
    /**
     * - `--json`.
     */
    json: boolean;
    /**
     * - `--help` / `-h`.
     */
    help: boolean;
    /**
     * - Every other flag, passed to vitest (e.g. `--coverage.reportsDirectory=…`).
     */
    args: string[];
};
