/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/fixtures/nested-summary/nested.test.vitest.mjs
 *	@Date: 2026-12-14T01:27:29-08:00 (1797240449)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-22T21:59:29-08:00 (1798005569)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *	@License: Apache-2.0 (see LICENSE)
 *
 */

import { describe, it, expect } from "vitest";

// Writes a nested vitest run's summary to stdout, the way a test that runs vitest itself and
// streams its output would, before this file's own summary.
describe("fixture — streams a nested vitest summary to stdout", () => {
	it("prints the nested summary", () => {
		process.stdout.write(" Test Files  1 passed (1)\n      Tests  2 passed (2)\n   Start at  10:00:00\n   Duration  5ms (transform 1ms)\n");
		expect(1).toBe(1);
	});
	it("second test", () => expect(2).toBe(2));
	it("third test", () => expect(3).toBe(3));
});
