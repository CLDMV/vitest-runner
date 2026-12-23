/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: src/core/watchdog.mjs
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
 * @fileoverview Per-file watchdog limits and the process groups they kill.
 *
 * Every test file runs in its own child process, started in its own process group
 * (POSIX) so that a kill reaches vitest's workers and anything a test started (a
 * browser, a server) along with it. A file is killed when it runs longer than its
 * time limit, or goes longer than its idle limit without printing anything and
 * without its processes using CPU (vitest prints a file's results only when the
 * file completes, so a busy file prints nothing for as long as it runs; see
 * {@link readProcessGroupCpuMs} and {@link isBusyDelta}). A file that spins the CPU
 * forever, or hangs while using a little CPU, is caught by the time limit, not the idle limit.
 * A file that hangs right after a burst of work can take up to about twice the idle limit to be killed. The runner then reports
 * a killed file as failed and carries on with the rest of the run.
 *
 * Because the children are no longer in the terminal's process group, Ctrl-C does not
 * reach them on its own: the runner kills every live group on SIGINT/SIGTERM and on exit
 * ({@link killChildProcessGroups}).
 *
 * @module vitest-runner/src/core/watchdog
 */

import { readdirSync, readFileSync } from "node:fs";

/** Default limit on how long one file may run: 30 minutes. */
export const DEFAULT_FILE_TIMEOUT_MS = 30 * 60 * 1000;

/** Default limit on how long one file may go without printing anything: 10 minutes. */
export const DEFAULT_FILE_IDLE_TIMEOUT_MS = 10 * 60 * 1000;

/** Fraction of the idle limit a file's process group must spend on CPU to count as busy. */
export const IDLE_BUSY_CPU_FRACTION = 0.02;

/** Floor, in ms of CPU, for the busy threshold, so a tiny idle limit doesn't count a stray tick as work. */
export const IDLE_BUSY_CPU_MIN_MS = 500;

/** Env var for the per-file time limit, in seconds (`0` = no limit). */
export const FILE_TIMEOUT_ENV = "VITEST_FILE_TIMEOUT";

/** Env var for the per-file idle limit, in seconds (`0` = no limit). */
export const FILE_IDLE_TIMEOUT_ENV = "VITEST_FILE_IDLE_TIMEOUT";

/** How long a killed file gets between SIGTERM and SIGKILL. */
export const KILL_GRACE_MS = 5000;

/** Lines of a killed file's output included in its failure message. */
export const TAIL_LINES = 20;

/**
 * @typedef {Object} PerFileTimeoutOverride
 * @property {string} pattern - Substring matched against the normalised file path.
 * @property {number} [timeoutMs] - Time limit for matching files (`0` = no limit).
 * @property {number} [idleTimeoutMs] - Idle limit for matching files (`0` = no limit).
 */

/**
 * @typedef {Object} FileTimeouts
 * @property {number} timeoutMs - Time limit in ms; `0` = no limit.
 * @property {number} idleTimeoutMs - Idle limit in ms; `0` = no limit.
 */

/**
 * Read a limit: an explicit option (ms) wins, then the env var (seconds), then the default.
 * Anything that isn't a finite number of at least 0 is ignored.
 *
 * @param {unknown} value - Option value in ms.
 * @param {string|undefined} envValue - Env value in seconds.
 * @param {number} fallback - Default in ms.
 * @returns {number}
 */
function readLimit(value, envValue, fallback) {
	const option = Number(value);
	if (value !== undefined && value !== null && value !== "" && Number.isFinite(option) && option >= 0) return Math.floor(option);
	const seconds = Number(envValue);
	if (envValue !== undefined && envValue !== "" && Number.isFinite(seconds) && seconds >= 0) return Math.floor(seconds * 1000);
	return fallback;
}

/**
 * Resolve the run-wide limits from the options and the environment.
 *
 * @param {{ timeoutMs?: unknown, idleTimeoutMs?: unknown }} [opts]
 * @param {NodeJS.ProcessEnv} [env=process.env]
 * @returns {FileTimeouts}
 */
export function resolveFileTimeouts({ timeoutMs, idleTimeoutMs } = {}, env = process.env) {
	return {
		timeoutMs: readLimit(timeoutMs, env[FILE_TIMEOUT_ENV], DEFAULT_FILE_TIMEOUT_MS),
		idleTimeoutMs: readLimit(idleTimeoutMs, env[FILE_IDLE_TIMEOUT_ENV], DEFAULT_FILE_IDLE_TIMEOUT_MS)
	};
}

/**
 * The limits for one file: the first override whose pattern matches replaces the limits it sets.
 *
 * @param {string} filePath
 * @param {FileTimeouts} defaults - Run-wide limits from {@link resolveFileTimeouts}.
 * @param {PerFileTimeoutOverride[]} [overrides=[]]
 * @returns {FileTimeouts}
 */
export function getTimeoutsForFile(filePath, defaults, overrides = []) {
	const normalized = filePath.replace(/\\/g, "/");
	const match = overrides.find(({ pattern }) => normalized.includes(pattern));
	if (!match) return defaults;
	return {
		timeoutMs: readLimit(match.timeoutMs, undefined, defaults.timeoutMs),
		idleTimeoutMs: readLimit(match.idleTimeoutMs, undefined, defaults.idleTimeoutMs)
	};
}

/**
 * Format a limit for a message: whole minutes, seconds, or milliseconds.
 *
 * @param {number} ms
 * @returns {string}
 */
export function formatLimit(ms) {
	if (ms >= 60_000 && ms % 60_000 === 0) return `${ms / 60_000} min`;
	if (ms >= 1000 && ms % 1000 === 0) return `${ms / 1000} s`;
	return `${ms} ms`;
}

/** @type {Set<import('node:child_process').ChildProcess>} */
const liveChildren = new Set();

/**
 * Whether children get their own process group. Windows has no process groups to kill,
 * so it keeps the old behaviour there (the kill reaches the child only).
 *
 * @returns {boolean}
 */
export function usesProcessGroups() {
	return process.platform !== "win32";
}

/**
 * Track a child until it closes, so {@link killChildProcessGroups} can reach it.
 *
 * @param {import('node:child_process').ChildProcess} child
 * @returns {() => void} Stops tracking it.
 */
export function trackChild(child) {
	liveChildren.add(child);
	return () => liveChildren.delete(child);
}

/**
 * Send `signal` to a child's whole process group (or to the child alone on Windows).
 * A group that is already gone is not an error.
 *
 * @param {import('node:child_process').ChildProcess} child
 * @param {NodeJS.Signals} signal
 * @returns {void}
 */
export function killProcessGroup(child, signal) {
	try {
		/* v8 ignore start -- runs on Windows, which has no process groups; CI and the test pods run Linux */
		if (!usesProcessGroups()) {
			child.kill(signal);
			return;
		}
		/* v8 ignore stop */
		process.kill(-child.pid, signal);
	} catch {
		// ESRCH: the group has already exited.
	}
}

/**
 * Kill every live child's process group. Synchronous, so it is safe in an `exit` handler.
 *
 * @param {NodeJS.Signals} [signal='SIGKILL']
 * @returns {number} How many groups were signalled.
 */
export function killChildProcessGroups(signal = "SIGKILL") {
	for (const child of liveChildren) killProcessGroup(child, signal);
	return liveChildren.size;
}

/**
 * How many children are live right now.
 *
 * @returns {number}
 */
export function liveChildCount() {
	return liveChildren.size;
}

/** Clock ticks per second in /proc/<pid>/stat. USER_HZ is 100 on every Linux platform Node supports. */
const CLOCK_TICKS_PER_SECOND = 100;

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
export function readProcessGroupCpuMs(pgid, procRoot = "/proc", platform = process.platform) {
	if (platform !== "linux") return undefined;
	let entries;
	try {
		entries = readdirSync(procRoot);
	} catch {
		return undefined;
	}
	let ticks = 0;
	let found = false;
	for (const entry of entries) {
		if (!/^\d+$/.test(entry)) continue;
		let stat;
		try {
			stat = readFileSync(`${procRoot}/${entry}/stat`, "utf8");
		} catch {
			continue; // the process exited between the listing and the read
		}
		// The comm field (2nd) is in parentheses and may itself hold spaces and ")", so split after the last ")".
		// What follows starts at field 3 (state): pgrp is field 5, utime..cstime are fields 14-17.
		const fields = stat
			.slice(stat.lastIndexOf(")") + 1)
			.trim()
			.split(/\s+/);
		if (Number(fields[2]) !== pgid) continue;
		found = true;
		ticks += Number(fields[11]) + Number(fields[12]) + Number(fields[13]) + Number(fields[14]) || 0;
	}
	return found ? (ticks * 1000) / CLOCK_TICKS_PER_SECOND : undefined;
}

/**
 * Whether the CPU a file's process group used since `baselineMs` counts as making progress: at least
 * {@link IDLE_BUSY_CPU_FRACTION} of the idle limit, and at least {@link IDLE_BUSY_CPU_MIN_MS}.
 *
 * @param {number|undefined} baselineMs - Earlier {@link readProcessGroupCpuMs} sample.
 * @param {number|undefined} nowMs - Current sample.
 * @param {number} idleTimeoutMs
 * @returns {boolean} `false` when either sample is missing, so the file is treated as idle.
 */
export function isBusyDelta(baselineMs, nowMs, idleTimeoutMs) {
	if (baselineMs === undefined || nowMs === undefined) return false;
	return nowMs - baselineMs >= Math.max(IDLE_BUSY_CPU_MIN_MS, IDLE_BUSY_CPU_FRACTION * idleTimeoutMs);
}

/**
 * The last `count` non-empty lines of `text`.
 *
 * @param {string} text
 * @param {number} [count=TAIL_LINES]
 * @returns {string}
 */
export function tailLines(text, count = TAIL_LINES) {
	return text
		.split(/\r?\n/)
		.filter((line) => line.trim() !== "")
		.slice(-count)
		.join("\n");
}
