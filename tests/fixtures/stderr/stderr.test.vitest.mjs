/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/fixtures/stderr/stderr.test.vitest.mjs
 *	@Date: 2026-02-25T14:20:44-08:00 (1772058044)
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

describe("fixture — produces stderr via process.stderr.write", () => {
	it("passes while writing directly to process stderr", () => {
		// Use process.stderr.write() directly so the data goes to the child's
		// piped stderr fd (vitest intercepts console.error but not raw fd writes).
		process.stderr.write("test-stderr-marker: intentional stderr output for coverage testing\n");
		expect(1).toBe(1);
	});
});
