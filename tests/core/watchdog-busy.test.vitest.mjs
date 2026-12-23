/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/core/watchdog-busy.test.vitest.mjs
 *	@Date: 2026-12-09T00:03:12-08:00 (1796803392)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-22T21:59:25-08:00 (1798005565)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *	@License: Apache-2.0 (see LICENSE)
 *
 */

/**
 * Tests for the idle watchdog's CPU check: a silent file whose processes are busy is working,
 * not idle (src/core/watchdog.mjs readProcessGroupCpuMs / isBusyDelta, src/core/spawn.mjs).
 */
import { describe, it, expect, afterEach } from "vitest";
import { spawn } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runSingleFile } from "@cldmv/vitest-runner";
import { IDLE_BUSY_CPU_MIN_MS, isBusyDelta, readProcessGroupCpuMs, usesProcessGroups } from "../../src/core/watchdog.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, "../..");
const STAND_IN = path.join(PKG_ROOT, "tests", "fixtures", "watchdog", "stand-in.mjs");
const WORK = path.join(PKG_ROOT, "tmp", `watchdog-busy-tests-${process.pid}`);

/** Pids started by the stand-in, killed after each test whatever happened. */
const strays = [];

afterEach(async () => {
	for (const pid of strays.splice(0)) {
		try {
			process.kill(pid, "SIGKILL");
		} catch {
			// already gone
		}
	}
	await fsp.rm(WORK, { recursive: true, force: true });
});

/**
 * @param {string} mode
 * @param {object} [opts]
 * @param {number} [busyMs]
 */
async function runStandIn(mode, opts = {}, busyMs = 3000) {
	await fsp.mkdir(WORK, { recursive: true });
	const pidFile = path.join(WORK, `${mode}-${Math.random().toString(36).slice(2)}.pid`);
	const result = await runSingleFile("watchdog-target", {
		cwd: PKG_ROOT,
		vitestBin: STAND_IN,
		streamOutput: false,
		extraEnv: { WATCHDOG_MODE: mode, WATCHDOG_PID_FILE: pidFile, WATCHDOG_BUSY_MS: String(busyMs) },
		...opts
	});
	if (fs.existsSync(pidFile)) strays.push(Number(fs.readFileSync(pidFile, "utf8")));
	return result;
}

/** A stat line the way /proc writes it: pid, (comm), state, ppid, pgrp, then the rest up to cstime. */
const statLine = (pid, comm, pgrp, [utime, stime, cutime, cstime]) =>
	`${pid} (${comm}) S 1 ${pgrp} 1 0 -1 0 0 0 0 0 ${utime} ${stime} ${cutime} ${cstime} 20 0 1 0 0 0 0\n`;

/** @param {Record<string, string>} stats - pid -> stat file contents */
async function fakeProc(stats) {
	const root = path.join(WORK, `proc-${Math.random().toString(36).slice(2)}`);
	await fsp.mkdir(root, { recursive: true });
	for (const [pid, content] of Object.entries(stats)) {
		await fsp.mkdir(path.join(root, pid));
		await fsp.writeFile(path.join(root, pid, "stat"), content);
	}
	await fsp.writeFile(path.join(root, "uptime"), "1 1\n");
	await fsp.mkdir(path.join(root, "9999")); // a process whose stat file is gone
	return root;
}

describe.runIf(usesProcessGroups())("runSingleFile idle limit — busy files", () => {
	const real = it.runIf(process.platform === "linux");

	real("does not kill a silent file that keeps its process busy past the idle limit", async () => {
		const result = await runStandIn("busy-silent", { idleTimeoutMs: 3000, timeoutMs: 60_000 }, 7000);
		expect(result.timedOut).toBeUndefined();
		expect(result.code).toBe(0);
	});

	real("counts busy work done in a grandchild in the same process group", async () => {
		const result = await runStandIn("busy-grandchild", { idleTimeoutMs: 3000, timeoutMs: 60_000 }, 7000);
		expect(result.timedOut).toBeUndefined();
		expect(result.code).toBe(0);
	});

	real("still kills a busy file with the time limit", async () => {
		const result = await runStandIn("busy-forever", { idleTimeoutMs: 3000, timeoutMs: 7500 });
		expect(result.timedOut).toBe("ran longer than 7500 ms");
		expect(result.code).toBe(1);
	});

	it("still kills a silent file that uses no CPU", async () => {
		const result = await runStandIn("silent", { idleTimeoutMs: 1000, timeoutMs: 60_000 });
		expect(result.timedOut).toBe("printed nothing for 1 s");
	});

	it("kills a file as idle when the sampler throws or has no data", async () => {
		const thrown = await runStandIn("silent", {
			idleTimeoutMs: 400,
			cpuSampler: () => {
				throw new Error("no /proc");
			}
		});
		expect(thrown.timedOut).toBe("printed nothing for 400 ms");
		const none = await runStandIn("silent", { idleTimeoutMs: 400, cpuSampler: () => undefined });
		expect(none.timedOut).toBe("printed nothing for 400 ms");
	});

	it("keeps a file alive while the sampler reports CPU use, and kills it once that stops", async () => {
		let cpu = 0;
		const result = await runStandIn("silent", {
			idleTimeoutMs: 400,
			cpuSampler: () => {
				cpu += cpu < 2000 ? 1000 : 0; // busy at the first two expiries, flat from the third
				return cpu;
			}
		});
		expect(result.timedOut).toBe("printed nothing for 400 ms");
		expect(result.duration).toBeGreaterThanOrEqual(1100);
	});

	it("resamples at most once per interval while a file prints often", async () => {
		let calls = 0;
		const result = await runStandIn("heartbeat", {
			idleTimeoutMs: 5000,
			heartbeat: true,
			cpuSampler: () => ++calls
		});
		expect(result.code).toBe(0);
		expect(calls).toBeLessThan(5);
	});

	it("does not rescan on every chunk when the sampler has no data", async () => {
		let calls = 0;
		const result = await runStandIn("heartbeat", {
			idleTimeoutMs: 5000,
			heartbeat: true,
			cpuSampler: () => {
				calls++;
				return undefined;
			}
		});
		expect(result.code).toBe(0);
		expect(calls).toBeLessThan(5);
	});

	it("leaves the idle check alone once the time limit has fired", async () => {
		const callTimes = [];
		const start = performance.now();
		// ignore-term keeps the group alive through the grace period, so the idle timer expires after the time limit fired.
		const result = await runStandIn("ignore-term", {
			idleTimeoutMs: 1500,
			timeoutMs: 1000,
			killGraceMs: 1500,
			cpuSampler: () => callTimes.push(performance.now() - start)
		});
		expect(result.timedOut).toBe("ran longer than 1 s");
		// The idle timer expires no earlier than 1500 ms in; any sample taken then would be after the time limit fired.
		expect(callTimes.filter((t) => t >= 1400)).toEqual([]);
	});
});

describe("isBusyDelta", () => {
	it("needs both samples and enough CPU", () => {
		expect(isBusyDelta(undefined, 5000, 1000)).toBe(false);
		expect(isBusyDelta(0, undefined, 1000)).toBe(false);
		expect(isBusyDelta(0, IDLE_BUSY_CPU_MIN_MS - 1, 1000)).toBe(false);
		expect(isBusyDelta(0, IDLE_BUSY_CPU_MIN_MS, 1000)).toBe(true);
		// 2% of ten minutes is 12 s
		expect(isBusyDelta(0, 11_999, 600_000)).toBe(false);
		expect(isBusyDelta(1000, 13_000, 600_000)).toBe(true);
		// a negative delta (a member reaped outside the group) is not busy
		expect(isBusyDelta(5000, 1000, 1000)).toBe(false);
	});
});

describe.runIf(process.platform === "linux")("readProcessGroupCpuMs", () => {
	it("grows for a busy process group", async () => {
		// Detached, so the child leads its own group and its pid is the group id.
		const child = spawn(process.execPath, ["-e", "const end = Date.now() + 2500; while (Date.now() < end) Math.sqrt(Math.random());"], {
			detached: true,
			stdio: "ignore"
		});
		strays.push(child.pid);
		const before = readProcessGroupCpuMs(child.pid);
		await new Promise((resolve) => setTimeout(resolve, 1000));
		const after = readProcessGroupCpuMs(child.pid);
		expect(typeof before).toBe("number");
		expect(after - before).toBeGreaterThan(300);
	});

	it("returns undefined for a group with no members", () => {
		expect(readProcessGroupCpuMs(2 ** 22 + 12345)).toBeUndefined();
	});
});

describe("readProcessGroupCpuMs with a fake /proc", () => {
	it("sums utime, stime, cutime and cstime of the group, and parses comm with spaces and parens", async () => {
		const root = await fakeProc({
			100: statLine(100, "node (a) b c)", 100, [100, 50, 25, 25]),
			101: statLine(101, "worker", 100, [10, 10, 0, 0]),
			102: statLine(102, "other", 200, [9999, 9999, 9999, 9999]),
			103: "garbage"
		});
		expect(readProcessGroupCpuMs(100, root, "linux")).toBe(2200);
		expect(readProcessGroupCpuMs(200, root, "linux")).toBe(399_960);
		expect(readProcessGroupCpuMs(300, root, "linux")).toBeUndefined();
	});

	it("treats unparsable numbers as zero CPU", async () => {
		const root = await fakeProc({ 100: "100 (x) S 1 100 1 0 -1 0 0 0 0 0 a b c d\n" });
		expect(readProcessGroupCpuMs(100, root, "linux")).toBe(0);
	});

	it("returns undefined off Linux even when the tree exists", async () => {
		const root = await fakeProc({ 100: statLine(100, "node", 100, [1, 1, 1, 1]) });
		expect(readProcessGroupCpuMs(100, root, "darwin")).toBeUndefined();
		expect(readProcessGroupCpuMs(100, root, "win32")).toBeUndefined();
	});

	it("returns undefined when the proc root can't be read", () => {
		expect(readProcessGroupCpuMs(1, path.join(WORK, "does-not-exist"), "linux")).toBeUndefined();
	});
});
