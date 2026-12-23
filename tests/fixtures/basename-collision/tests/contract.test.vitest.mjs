/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/fixtures/basename-collision/tests/contract.test.vitest.mjs
 *	@Date: 2026-09-27T01:22:08-07:00 (1790497328)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-22T21:59:26-08:00 (1798005566)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *	@License: Apache-2.0 (see LICENSE)
 *
 */

import { describe, it, expect } from "vitest";

describe("fixture root contract — always passes", () => {
	it("root test 1", () => {
		expect(1 + 1).toBe(2);
	});
	it("root test 2", () => {
		expect("hello").toBe("hello");
	});
});
