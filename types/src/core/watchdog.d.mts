/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: types/src/core/watchdog.d.mts
 *	@Date: 2026-11-22T21:39:47-08:00 (1795412387)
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
 * Resolve the run-wide limits from the options and the environment.
 *
 * @param {{ timeoutMs?: unknown, idleTimeoutMs?: unknown }} [opts]
 * @param {NodeJS.ProcessEnv} [env=process.env]
 * @returns {FileTimeouts}
 */
export function resolveFileTimeouts({ timeoutMs, idleTimeoutMs }?: {
    timeoutMs?: unknown;
    idleTimeoutMs?: unknown;
}, env?: NodeJS.ProcessEnv): FileTimeouts;
/**
 * The limits for one file: the first override whose pattern matches replaces the limits it sets.
 *
 * @param {string} filePath
 * @param {FileTimeouts} defaults - Run-wide limits from {@link resolveFileTimeouts}.
 * @param {PerFileTimeoutOverride[]} [overrides=[]]
 * @returns {FileTimeouts}
 */
export function getTimeoutsForFile(filePath: string, defaults: FileTimeouts, overrides?: PerFileTimeoutOverride[]): FileTimeouts;
/**
 * Format a limit for a message: whole minutes, seconds, or milliseconds.
 *
 * @param {number} ms
 * @returns {string}
 */
export function formatLimit(ms: number): string;
/**
 * Whether children get their own process group. Windows has no process groups to kill,
 * so it keeps the old behaviour there (the kill reaches the child only).
 *
 * @returns {boolean}
 */
export function usesProcessGroups(): boolean;
/**
 * Track a child until it closes, so {@link killChildProcessGroups} can reach it.
 *
 * @param {import('node:child_process').ChildProcess} child
 * @returns {() => void} Stops tracking it.
 */
export function trackChild(child: import("node:child_process").ChildProcess): () => void;
/**
 * Send `signal` to a child's whole process group (or to the child alone on Windows).
 * A group that is already gone is not an error.
 *
 * @param {import('node:child_process').ChildProcess} child
 * @param {NodeJS.Signals} signal
 * @returns {void}
 */
export function killProcessGroup(child: import("node:child_process").ChildProcess, signal: NodeJS.Signals): void;
/**
 * Kill every live child's process group. Synchronous, so it is safe in an `exit` handler.
 *
 * @param {NodeJS.Signals} [signal='SIGKILL']
 * @returns {number} How many groups were signalled.
 */
export function killChildProcessGroups(signal?: NodeJS.Signals): number;
/**
 * How many children are live right now.
 *
 * @returns {number}
 */
export function liveChildCount(): number;
/**
 * CPU time used so far by every process in a process group, in ms: user + system time of each
 * member plus that of the children it has already reaped (so a worker that exited and was waited
 * for still counts). Read from `/proc/<pid>/stat` on Linux; processes that exit mid-scan are skipped.
 *
 * @param {number} pgid - Process group id (a file's child pid, as it is spawned detached).
 * @param {string} [procRoot="/proc"] - Where the proc filesystem is mounted (a parameter for tests).
 * @param {string} [platform=process.platform] - Only "linux" has the /proc layout read here (a parameter for tests).
 * @returns {number|undefined} `undefined` off Linux (macOS has process groups but no /proc, Windows neither), when `procRoot` can't be read, or when no process is in the group.
 */
export function readProcessGroupCpuMs(pgid: number, procRoot?: string, platform?: string): number | undefined;
/**
 * Whether the CPU a file's process group used since `baselineMs` counts as making progress: at least
 * {@link IDLE_BUSY_CPU_FRACTION} of the idle limit, and at least {@link IDLE_BUSY_CPU_MIN_MS}.
 *
 * @param {number|undefined} baselineMs - Earlier {@link readProcessGroupCpuMs} sample.
 * @param {number|undefined} nowMs - Current sample.
 * @param {number} idleTimeoutMs
 * @returns {boolean} `false` when either sample is missing, so the file is treated as idle.
 */
export function isBusyDelta(baselineMs: number | undefined, nowMs: number | undefined, idleTimeoutMs: number): boolean;
/**
 * The last `count` non-empty lines of `text`.
 *
 * @param {string} text
 * @param {number} [count=TAIL_LINES]
 * @returns {string}
 */
export function tailLines(text: string, count?: number): string;
/** Default limit on how long one file may run: 30 minutes. */
export const DEFAULT_FILE_TIMEOUT_MS: number;
/** Default limit on how long one file may go without printing anything: 10 minutes. */
export const DEFAULT_FILE_IDLE_TIMEOUT_MS: number;
/** Fraction of the idle limit a file's process group must spend on CPU to count as busy. */
export const IDLE_BUSY_CPU_FRACTION: 0.02;
/** Floor, in ms of CPU, for the busy threshold, so a tiny idle limit doesn't count a stray tick as work. */
export const IDLE_BUSY_CPU_MIN_MS: 500;
/** Env var for the per-file time limit, in seconds (`0` = no limit). */
export const FILE_TIMEOUT_ENV: "VITEST_FILE_TIMEOUT";
/** Env var for the per-file idle limit, in seconds (`0` = no limit). */
export const FILE_IDLE_TIMEOUT_ENV: "VITEST_FILE_IDLE_TIMEOUT";
/** How long a killed file gets between SIGTERM and SIGKILL. */
export const KILL_GRACE_MS: 5000;
/** Lines of a killed file's output included in its failure message. */
export const TAIL_LINES: 20;
export type PerFileTimeoutOverride = {
    /**
     * - Substring matched against the normalised file path.
     */
    pattern: string;
    /**
     * - Time limit for matching files (`0` = no limit).
     */
    timeoutMs?: number;
    /**
     * - Idle limit for matching files (`0` = no limit).
     */
    idleTimeoutMs?: number;
};
export type FileTimeouts = {
    /**
     * - Time limit in ms; `0` = no limit.
     */
    timeoutMs: number;
    /**
     * - Idle limit in ms; `0` = no limit.
     */
    idleTimeoutMs: number;
};
