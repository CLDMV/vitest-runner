/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/core/heartbeat-env.test.vitest.mjs
 *	@Date: 2026-12-14T17:59:00-08:00 (1797299940)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-22T21:59:23-08:00 (1798005563)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *	@License: Apache-2.0 (see LICENSE)
 *
 */

/**
 * @fileoverview A child started without the heartbeat pipe must not inherit
 * VITEST_RUNNER_HEARTBEAT_FD from the process that runs it (#223).
 *
 * Every test file in a coverage run gets the pipe and the variable. A file that then
 * starts its own children (the runner's own watchdog tests do) must not hand the
 * variable on to a child that has no fd 3.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runSingleFile } from "../../src/core/spawn.mjs";
import { HEARTBEAT_FD_ENV } from "../../src/core/heartbeat-reporter.mjs";
import { buildEnv } from "../../src/utils/env.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, "../..");
const STAND_IN = path.join(PKG_ROOT, "tests", "fixtures", "watchdog", "stand-in.mjs");
const WORK = path.join(PKG_ROOT, "tmp", `heartbeat-env-tests-${process.pid}`);

afterEach(async () => {
	vi.unstubAllEnvs();
	await fsp.rm(WORK, { recursive: true, force: true });
});

describe("buildEnv — heartbeat variable", () => {
	it("leaves out a VITEST_RUNNER_HEARTBEAT_FD inherited from the parent", () => {
		vi.stubEnv(HEARTBEAT_FD_ENV, "3");
		expect(buildEnv({})).not.toHaveProperty(HEARTBEAT_FD_ENV);
	});

	it("keeps one passed through extraEnv", () => {
		vi.stubEnv(HEARTBEAT_FD_ENV, "7");
		expect(buildEnv({ extraEnv: { [HEARTBEAT_FD_ENV]: "3" } })[HEARTBEAT_FD_ENV]).toBe("3");
	});
});

describe("runSingleFile — heartbeat variable", () => {
	it("doesn't pass the parent's variable to a file run without the pipe, so a silent file is still killed as idle", async () => {
		vi.stubEnv(HEARTBEAT_FD_ENV, "3");
		await fsp.mkdir(WORK, { recursive: true });
		const pidFile = path.join(WORK, "stand-in.pid");
		const result = await runSingleFile("watchdog-target", {
			cwd: PKG_ROOT,
			vitestBin: STAND_IN,
			streamOutput: false,
			// The stand-in writes heartbeats to the fd the variable names, and only then.
			extraEnv: { WATCHDOG_MODE: "heartbeat", WATCHDOG_PID_FILE: pidFile },
			cpuSampler: () => undefined,
			idleTimeoutMs: 500
		});
		if (fs.existsSync(pidFile)) {
			try {
				process.kill(Number(fs.readFileSync(pidFile, "utf8")), "SIGKILL");
			} catch {
				// already gone
			}
		}
		expect(result.timedOut).toBe("printed nothing for 500 ms");
	});
});
