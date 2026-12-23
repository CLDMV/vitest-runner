/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/cli/args-merge-batch-size-values.test.vitest.mjs
 *	@Date: 2026-12-20T00:00:00-08:00 (1797753600)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-22T21:59:22-08:00 (1798005562)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *	@License: Apache-2.0 (see LICENSE)
 *
 */

/**
 * @fileoverview parseArguments() reading of `--merge-batch-size` values: the
 * parseInt semantics the README's "Bad values" paragraph documents — the
 * leading whole number is used, so unlike `--merge-split` nothing throws here.
 * (`abc` and a negative value fall through to the next source in the bin and
 * the resolver; `1` is raised to the 2 floor by the resolver, whose own rows
 * live in tests/core/merge-batches.test.vitest.mjs.)
 */
import { describe, it, expect } from "vitest";
import { parseArguments } from "../../src/cli/args.mjs";

describe("parseArguments — --merge-batch-size values", () => {
	it("uses the leading whole number (10abc is 10)", () => {
		expect(parseArguments(["--merge-batch-size", "10abc"]).mergeBatchSize).toBe(10);
	});
	it("reads a fraction and an exponent as their leading whole number (1.5 and 1e3 are 1)", () => {
		expect(parseArguments(["--merge-batch-size", "1.5"]).mergeBatchSize).toBe(1);
		expect(parseArguments(["--merge-batch-size", "1e3"]).mergeBatchSize).toBe(1);
	});
	it("reads a hex form as its prefix (0x10 is 0, which turns batching off)", () => {
		expect(parseArguments(["--merge-batch-size=0x10"]).mergeBatchSize).toBe(0);
	});
	it("reads a value with no leading whole number as NaN, which the bin skips", () => {
		expect(parseArguments(["--merge-batch-size", "abc"]).mergeBatchSize).toBeNaN();
	});
	it("reads a negative value as itself, which the resolver ignores", () => {
		expect(parseArguments(["--merge-batch-size", "-5"]).mergeBatchSize).toBe(-5);
	});
});
