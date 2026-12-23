/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/cli/args-merge-split.test.vitest.mjs
 *	@Date: 2026-12-18T05:12:09-08:00 (1797599529)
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
 * @fileoverview parseArguments() handling of --merge-split.
 */
import { describe, it, expect } from "vitest";
import { parseArguments } from "../../src/cli/args.mjs";
import * as runner from "@cldmv/vitest-runner";
import { resolveMergeSplit } from "../../src/core/merge-batches.mjs";

describe("parseArguments — --merge-split", () => {
	it("is undefined by default", () => {
		expect(parseArguments([]).mergeSplit).toBeUndefined();
	});
	it("reads the spaced form and keeps it out of the vitest passthrough", () => {
		const result = parseArguments(["--merge-split", "1048576", "--reporter=dot"]);
		expect(result.mergeSplit).toBe(1048576);
		expect(result.vitestPassthroughArgs).toEqual(["--reporter=dot"]);
		expect(result.testPatterns).toEqual([]);
	});
	it("reads the = form, including 0", () => {
		expect(parseArguments(["--merge-split=0"]).mergeSplit).toBe(0);
	});
	it("rejects a value that isn't a whole number of characters", () => {
		expect(() => parseArguments(["--merge-split", "abc"])).toThrow(TypeError);
		expect(() => parseArguments(["--merge-split", "abc"])).toThrow(/whole number/);
		expect(() => parseArguments(["--merge-split=1.5"])).toThrow(TypeError);
		expect(() => parseArguments(["--merge-split"])).toThrow(TypeError);
	});
	it("rejects non-decimal forms, which Number would read silently (0x1000 as 4096, 1e9 as 1000000000)", () => {
		expect(() => parseArguments(["--merge-split=0x1000"])).toThrow(TypeError);
		expect(() => parseArguments(["--merge-split", "0b1000"])).toThrow(TypeError);
		expect(() => parseArguments(["--merge-split", "1e9"])).toThrow(TypeError);
	});
	it("rejects an empty value, which Number would read as 0 — splitting off", () => {
		expect(() => parseArguments(["--merge-split="])).toThrow(TypeError);
		expect(() => parseArguments(["--merge-split="])).toThrow(/whole number/);
		expect(() => parseArguments(["--merge-split", ""])).toThrow(TypeError);
		expect(() => parseArguments(["--merge-split", " "])).toThrow(TypeError);
	});
	it("rejects a negative value, which the resolver would ignore with a warning on stderr", () => {
		expect(() => parseArguments(["--merge-split", "-5"])).toThrow(TypeError);
		expect(() => parseArguments(["--merge-split=-5"])).toThrow(TypeError);
		expect(() => parseArguments(["--merge-split", "-5"])).toThrow(/whole number/);
	});
});

describe("package exports", () => {
	it("exports the default split cap with its floor and ceiling", () => {
		expect(runner.DEFAULT_MERGE_SPLIT).toBe(256 * 1024 * 1024);
		expect(runner.MIN_MERGE_SPLIT).toBe(4096);
		expect(runner.MAX_MERGE_SPLIT).toBe(400 * 1024 * 1024);
	});
	it("does not export the split-cap resolver (it is internal)", () => {
		expect("resolveMergeSplit" in runner).toBe(false);
		expect("resolveMergeSplitBytes" in runner).toBe(false);
	});
	it("still resolves the cap from src, 0 meaning splitting off", () => {
		expect(resolveMergeSplit(0, {})).toBe(0);
	});
});
