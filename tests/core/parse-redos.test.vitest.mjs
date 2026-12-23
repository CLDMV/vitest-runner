/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/core/parse-redos.test.vitest.mjs
 *	@Date: 2026-12-14T00:59:52-08:00 (1797238792)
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
 * @fileoverview Unit tests for src/core/parse.mjs
 */
import { describe, it, expect } from "vitest";
import { parseVitestOutput } from "@cldmv/vitest-runner";

// Code scanning alert #3: a FAIL line followed by a long run of spaces made the
// error-block regex backtrack quadratically, so a test's own output could stall the parse.
describe("parseVitestOutput on long runs of spaces, blank lines and digits", () => {
	it("parses 50k spaces after FAIL quickly", () => {
		const output = `Failed Tests\nFAIL${" ".repeat(50_000)}x\n Test Files  1 failed (1)`;
		const start = performance.now();
		parseVitestOutput(output);
		expect(performance.now() - start).toBeLessThan(1000);
	});

	it("parses 100k blank lines before the Tests line quickly", () => {
		const output = `${"\n".repeat(100_000)}x\n      Tests  3 passed (3)\n`;
		const start = performance.now();
		const result = parseVitestOutput(output);
		expect(performance.now() - start).toBeLessThan(1000);
		expect(result.testsPass).toBe(3);
	});

	it("parses a 50k-digit run quickly", () => {
		const digits = "1".repeat(50_000);
		const output = `${digits}x\n Test Files  ${digits}x\n      Tests  ${digits}x\n`;
		const start = performance.now();
		parseVitestOutput(output);
		expect(performance.now() - start).toBeLessThan(1000);
	});

	it("still reads the counts and heap after the regex changes", () => {
		const result = parseVitestOutput(
			" Test Files  1 failed | 12 passed (13)\n      Tests  2 failed | 40 passed | 3 skipped (45)\n 128 MB heap used\n"
		);
		expect(result).toMatchObject({ testFilesFail: 1, testFilesPass: 12, testsFail: 2, testsPass: 40, testsSkip: 3, heapMb: 128 });
	});

	it("still finds a FAIL block whose path follows spaces and colour codes", () => {
		const output = `Failed Tests\n FAIL  \x1B[2m  tests/a.test.vitest.mjs > x\nAssertionError: boom\n Test Files  1 failed (1)`;
		const result = parseVitestOutput(output);
		expect(result.errors.join("\n")).toContain("tests/a.test.vitest.mjs");
	});
});

// Vitest prints a short run's duration in milliseconds ("Duration  284ms"), which the parse used to miss.
describe("parseVitestOutput duration", () => {
	it("reads a duration in milliseconds as well as in seconds", () => {
		expect(parseVitestOutput("   Start at  10:00:00\n   Duration  284ms (transform 3ms)\n").duration).toBe(284);
		expect(parseVitestOutput("   Start at  10:00:00\n   Duration  2.71s (tests 96%)\n").duration).toBe(2710);
	});

	it("takes the last Duration line, not one a test printed earlier", () => {
		const output =
			"   Start at  10:00:00\n   Duration  81ms (transform 46%)\nlog: Duration  12ms\n Test Files  1 passed (1)\n   Start at  10:00:01\n   Duration  2.45s (tests 93%)\n";
		expect(parseVitestOutput(output, output).duration).toBe(2450);
	});

	it("reads the duration from the summary output, not a child summary on stderr", () => {
		const stdout = " Test Files  1 passed (1)\n   Start at  10:00:00\n   Duration  4.20s (tests 90%)\n";
		const stderr = "stderr | a.test.vitest.mjs > x\n   Start at  10:00:02\n   Duration  88ms (tests 50%)\n";
		expect(parseVitestOutput(`${stdout}\n${stderr}`, stdout).duration).toBe(4200);
	});

	it("ignores a Duration line a test wrote to stderr after the summary", () => {
		// spawn.mjs parses stdout, then stderr, so a test's console.error lands after vitest's summary.
		const output =
			" Test Files  1 passed (1)\n   Start at  10:00:00\n   Duration  2.60s (tests 90%)\n\nstderr | a.test.vitest.mjs > x\nDuration 12ms\n";
		expect(parseVitestOutput(output).duration).toBe(2600);
	});
});
