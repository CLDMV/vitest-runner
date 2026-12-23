/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/fixtures/merge-batches/red/wrong-sum.test.vitest.mjs
 *	@Date: 2026-11-21T11:54:03-08:00 (1795290843)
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
import { add, clamp } from "../src/calc.mjs";

describe("deliberately wrong", () => {
	it("passes", () => expect(clamp(50, 0, 10)).toBe(10));
	it("fails", () => expect(add(2, 2)).toBe(5));
});
