/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/helpers/is-alive.mjs
 *	@Date: 2026-12-09T00:09:13-08:00 (1796803753)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-22T21:59:30-08:00 (1798005570)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *	@License: Apache-2.0 (see LICENSE)
 *
 */

/**
 * Test helper: is a process still running, treating a zombie as dead.
 */
import fs from "node:fs";

/**
 * `process.kill(pid, 0)` succeeds for a zombie (killed, not yet reaped), so on Linux read the state
 * from /proc. Elsewhere (no /proc) fall back to the signal-0 probe.
 * @param {number} pid
 * @returns {boolean}
 */
export function isAlive(pid) {
	try {
		const status = fs.readFileSync(`/proc/${pid}/status`, "utf8");
		const state = /^State:\s*(\S)/m.exec(status)?.[1];
		return state !== "Z" && state !== "X";
	} catch (error) {
		// ENOENT: the pid is gone, or there is no /proc at all; ESRCH: it exited while being read.
		if ((error?.code === "ENOENT" || error?.code === "ESRCH") && process.platform === "linux" && fs.existsSync("/proc/self")) return false;
	}
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		// EPERM means the process exists but belongs to another user; only ESRCH means it is gone.
		return error?.code === "EPERM";
	}
}
