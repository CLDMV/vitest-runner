/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/core/parse-summary.test.vitest.mjs
 *	@Date: 2026-12-14T01:27:43-08:00 (1797240463)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-22T21:59:24-08:00 (1798005564)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *	@License: Apache-2.0 (see LICENSE)
 *
 */

/**
 * @fileoverview The test counts come from the run's own summary, not a nested vitest summary
 * a test printed earlier (issue #214).
 */

import path from "node:path";
import { describe, it, expect } from "vitest";
import { parseVitestOutput, runSingleFile, resolveBin } from "@cldmv/vitest-runner";

const PKG_ROOT = path.resolve(import.meta.dirname, "..", "..");

const summary = (files, tests, duration) =>
	` Test Files  ${files}\n      Tests  ${tests}\n   Start at  10:00:00\n   Duration  ${duration}\n`;

describe("parseVitestOutput counts with a nested summary", () => {
	it("reads the last summary in stdout, not a nested one printed first", () => {
		const stdout = `${summary("1 passed (1)", "2 passed (2)", "5ms")}\n${summary("3 passed (3)", "42 passed (42)", "2.71s")}`;
		const result = parseVitestOutput(stdout, stdout);
		expect(result).toMatchObject({ testFilesPass: 3, testsPass: 42, duration: 2710 });
	});

	it("keeps the failed and skipped counts from the same summary", () => {
		const stdout = `${summary("1 passed (1)", "2 passed (2)", "5ms")}${summary("1 failed | 2 passed (3)", "4 failed | 37 passed | 1 skipped (42)", "3s")}`;
		expect(parseVitestOutput(stdout, stdout)).toMatchObject({
			testFilesPass: 2,
			testFilesFail: 1,
			testsPass: 37,
			testsFail: 4,
			testsSkip: 1
		});
	});

	it("finds the summary with an Affected or Last Failed line between Test Files and Tests", () => {
		const nested = summary("1 passed (1)", "2 passed (2)", "5ms");
		for (const extra of ["   Affected  3 of 9 test files (related to src/a.mjs)", "Last Failed  3 of 9 test files"]) {
			const stdout = `${nested} Test Files  3 passed (3)\n${extra}\n      Tests  42 passed (42)\n   Start at  10:00:01\n   Duration  2.71s\n`;
			expect(parseVitestOutput(stdout, stdout)).toMatchObject({ testFilesPass: 3, testsPass: 42 });
		}
	});

	it("keeps the first summary for a caller that passes only the combined output", () => {
		const output = `${summary("3 passed (3)", "42 passed (42)", "2.71s")}\n${summary("1 failed (1)", "2 failed (2)", "5ms")}`;
		expect(parseVitestOutput(output)).toMatchObject({ testFilesPass: 3, testsPass: 42, testsFail: 0, duration: 2710 });
	});

	it("ignores a summary a test wrote to stderr after the real one", () => {
		const stdout = summary("3 passed (3)", "42 passed (42)", "2.71s");
		const stderr = summary("1 failed (1)", "2 failed (2)", "5ms");
		expect(parseVitestOutput(`${stdout}\n${stderr}`, stdout)).toMatchObject({
			testFilesPass: 3,
			testFilesFail: 0,
			testsPass: 42,
			testsFail: 0
		});
	});

	it("reports the file's own counts when one of its tests streams a nested summary", async () => {
		const result = await runSingleFile("tests/fixtures/nested-summary/nested.test.vitest.mjs", {
			cwd: PKG_ROOT,
			vitestBin: resolveBin(PKG_ROOT, "vitest", "vitest"),
			vitestConfig: path.join(PKG_ROOT, "tests", "fixtures", "vitest.config.mjs")
		});
		expect(result.code).toBe(0);
		expect(result).toMatchObject({ testFilesPass: 1, testsPass: 3 });
	}, 60_000);
});
