/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: types/src/core/heartbeat-reporter.d.mts
 *	@Date: 2026-11-25T18:51:59-08:00 (1795661519)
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

/** Env var naming the file descriptor the heartbeat is written to. */
export const HEARTBEAT_FD_ENV: "VITEST_RUNNER_HEARTBEAT_FD";
/** Minimum gap between two heartbeats, in ms. */
export const HEARTBEAT_INTERVAL_MS: 1000;
/**
 * Writes a heartbeat to the runner's pipe on reporter events.
 * @example
 * // vitest run --reporter=default --reporter=/abs/path/heartbeat-reporter.mjs
 */
export default class HeartbeatReporter {
    /**
     * Vitest passes the reporter's options (unused) as the first argument.
     * @param {unknown} [_options]
     * @param {{ env?: NodeJS.ProcessEnv, now?: () => number }} [deps] - Overrides for tests.
     */
    constructor(_options?: unknown, { env, now }?: {
        env?: NodeJS.ProcessEnv;
        now?: () => number;
    });
    fd: number;
    now: () => number;
    last: number;
    /**
     * Write one heartbeat unless one went out within the interval.
     * @returns {void}
     */
    beat(): void;
}
