/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/helpers/is-alive.test.vitest.mjs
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
 * Tests for the zombie-aware isAlive test helper.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import fs from "node:fs";
import { spawn } from "node:child_process";
import { isAlive } from "./is-alive.mjs";

/** Direct children of `ppid`, read from /proc. */
const childrenOf = (ppid) =>
	fs
		.readdirSync("/proc")
		.filter((name) => /^\d+$/.test(name))
		.filter((name) => {
			try {
				// Field 4 of /proc/<pid>/stat is the ppid; the comm field may contain spaces, so cut after the last ")".
				const stat = fs.readFileSync(`/proc/${name}/stat`, "utf8");
				return Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]) === ppid;
			} catch {
				return false;
			}
		})
		.map(Number);

const stateOf = (pid) => /^State:\s*(\S)/m.exec(fs.readFileSync(`/proc/${pid}/status`, "utf8"))?.[1];

const WAIT = { timeout: 10_000, interval: 50 };
const parents = [];
const pipes = [];
afterEach(() => {
	for (const pipe of pipes.splice(0)) pipe.destroy();
	for (const pid of parents.splice(0)) {
		try {
			process.kill(pid, "SIGKILL");
		} catch {
			// already gone
		}
	}
});

describe.runIf(process.platform === "linux")("isAlive", () => {
	it("reports a live process as alive and a missing pid as not alive", () => {
		expect(isAlive(process.pid)).toBe(true);
		expect(isAlive(2 ** 22 + 12345)).toBe(false);
	});

	it("treats a zombie as dead although signal 0 still succeeds", async () => {
		// The inner sh blocks reading fd 3 until the outer sh has exec'd into `sleep`; the new image never
		// reaps it, so once released it exits and stays a zombie. Releasing only after the exec keeps the
		// outer sh from reaping it in its own SIGCHLD handler.
		const parent = spawn("sh", ["-c", 'sh -c "read _ <&3" & exec sleep 30'], { stdio: ["ignore", "ignore", "ignore", "pipe"] });
		parents.push(parent.pid);
		pipes.push(parent.stdio[3]);
		await vi.waitFor(() => expect(fs.readFileSync(`/proc/${parent.pid}/cmdline`, "utf8")).toMatch(/^sleep\0/), WAIT);
		parent.stdio[3].end("\n");
		const zombie = await vi.waitFor(() => {
			const found = childrenOf(parent.pid).find((pid) => stateOf(pid) === "Z");
			expect(found).toBeGreaterThan(0);
			return found;
		}, WAIT);
		expect(() => process.kill(zombie, 0)).not.toThrow();
		expect(isAlive(zombie)).toBe(false);
		expect(isAlive(parent.pid)).toBe(true);
	});
});
