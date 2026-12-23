/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: types/src/utils/env.d.mts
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
 * Build a `NODE_OPTIONS` string suitable for passing to child vitest processes.
 *
 * Merges any existing base value with optional `--max-old-space-size` and
 * `--conditions` flags.  Each flag is only added once even if called multiple
 * times with the same value.
 *
 * @param {Object} opts
 * @param {number|undefined} opts.maxOldSpaceMb - Heap ceiling to add (omit or `undefined` to skip).
 * @param {string[]} [opts.conditions=[]] - Additional `--conditions` values to append.
 * @param {string} [opts.base] - Starting `NODE_OPTIONS` string; defaults to `process.env.NODE_OPTIONS`.
 * @returns {string} Combined `NODE_OPTIONS` string (trimmed).
 * @example
 * buildNodeOptions({ maxOldSpaceMb: 4096, conditions: ['my-dev'] });
 * // '--conditions=my-dev --max-old-space-size=4096'
 */
export function buildNodeOptions({ maxOldSpaceMb, conditions, base }: {
    maxOldSpaceMb: number | undefined;
    conditions?: string[];
    base?: string;
}): string;
/**
 * Build the environment object for a vitest child process (or the fs module
 * cache helper, which must resolve the config the same way). It starts from
 * `process.env` without `VITEST_RUNNER_HEARTBEAT_FD`, so a child only gets that
 * variable through `extraEnv`, together with the pipe it names.
 * @param {{ maxOldSpaceMb?: number, conditions?: string[], nodeEnv?: string, extraEnv?: NodeJS.ProcessEnv }} opts
 * @returns {NodeJS.ProcessEnv}
 */
export function buildEnv({ maxOldSpaceMb, conditions, nodeEnv, extraEnv }: {
    maxOldSpaceMb?: number;
    conditions?: string[];
    nodeEnv?: string;
    extraEnv?: NodeJS.ProcessEnv;
}): NodeJS.ProcessEnv;
