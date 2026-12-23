/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/runner/run-help.test.vitest.mjs
 *	@Date: 2026-12-01T00:00:00-08:00 (1796112000)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-22T21:59:31-08:00 (1798005571)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *	@License: Apache-2.0 (see LICENSE)
 *
 */

/**
 * @fileoverview `run()` given `--help` / `-h` in `vitestArgs` (what a repo's tests/run-vitest.mjs
 * harness forwards) prints the help and returns without discovering or running any test file.
 */

import { vi, describe, it, expect, afterEach } from "vitest";

vi.mock("../../src/core/spawn.mjs", async (importOriginal) => {
	const orig = await importOriginal();
	return { ...orig, runSingleFile: vi.fn(), runMergeReports: vi.fn() };
});

import path from "node:path";
import { fileURLToPath } from "node:url";
import { run } from "../../src/index.mjs";
import { runSingleFile, runMergeReports } from "../../src/core/spawn.mjs";
import { stripAnsi } from "../../src/utils/ansi.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, "../..");
const FIXTURES = path.join(PKG_ROOT, "tests", "fixtures");

const BASE = {
	cwd: PKG_ROOT,
	testDir: path.join(FIXTURES, "failing"),
	vitestConfig: path.join(FIXTURES, "vitest.config.mjs")
};

afterEach(() => {
	vi.restoreAllMocks();
	vi.mocked(runSingleFile).mockReset();
	vi.mocked(runMergeReports).mockReset();
});

describe("run() with a help flag in vitestArgs", () => {
	it.each([["--help"], ["-h"]])("%s prints the help and runs no test file", async (flag) => {
		const log = vi.spyOn(console, "log").mockImplementation(() => {});
		const code = await run({ ...BASE, vitestArgs: ["--reporter=dot", flag] });
		expect(code).toBe(0);
		expect(runSingleFile).not.toHaveBeenCalled();
		const printed = stripAnsi(log.mock.calls.map((c) => c.join(" ")).join("\n"));
		expect(printed).toContain("USAGE:");
		expect(printed).toContain("--help, -h");
	});

	it("returns a JSON report with exit code 0 in json mode", async () => {
		vi.spyOn(console, "log").mockImplementation(() => {});
		const result = await run({ ...BASE, json: true, vitestArgs: ["--help"] });
		expect(result).toMatchObject({ exitCode: 0, help: true });
		expect(runSingleFile).not.toHaveBeenCalled();
	});

	it("takes precedence over isolation", async () => {
		vi.spyOn(console, "log").mockImplementation(() => {});
		const code = await run({ ...BASE, isolate: "force", vitestArgs: ["--help"] });
		expect(code).toBe(0);
		expect(runSingleFile).not.toHaveBeenCalled();
	});

	it("does not treat a help-looking value of another flag as help", async () => {
		vi.mocked(runSingleFile).mockResolvedValue({
			file: "tests/fixtures/failing/broken.test.vitest.mjs",
			code: 0,
			duration: 1,
			testFilesPass: 1,
			testFilesFail: 0,
			testsPass: 1,
			testsFail: 0,
			testsSkip: 0,
			heapMb: null,
			errors: [],
			rawOutput: ""
		});
		vi.spyOn(console, "log").mockImplementation(() => {});
		await run({ ...BASE, json: true, vitestArgs: ["--testNamePattern=--help"] });
		expect(runSingleFile).toHaveBeenCalled();
	});
});
