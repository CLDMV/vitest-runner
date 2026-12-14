/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: /tests/core/parse-redos.test.vitest.mjs
 *	@Date: 2026-02-24T23:27:21-08:00 (1772004441)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-11-07T21:39:30-08:00 (1794116370)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *
 */

/**
 * @fileoverview Unit tests for src/core/parse.mjs
 */
import { describe, it, expect } from "vitest";
import { parseVitestOutput } from "@cldmv/vitest-runner";

// Code scanning alert #3: a FAIL line followed by a long run of spaces made the
// error-block regex backtrack quadratically, so a test's own output could stall the parse.
describe("parseVitestOutput with a long run of spaces after FAIL", () => {
	it("parses 50k spaces after FAIL quickly", () => {
		const output = `Failed Tests\nFAIL${" ".repeat(50_000)}x\n Test Files  1 failed (1)`;
		const start = performance.now();
		parseVitestOutput(output);
		expect(performance.now() - start).toBeLessThan(1000);
	});

	it("still finds a FAIL block whose path follows spaces and colour codes", () => {
		const output = `Failed Tests\n FAIL  \x1B[2m  tests/a.test.vitest.mjs > x\nAssertionError: boom\n Test Files  1 failed (1)`;
		const result = parseVitestOutput(output);
		expect(result.errors.join("\n")).toContain("tests/a.test.vitest.mjs");
	});
});
