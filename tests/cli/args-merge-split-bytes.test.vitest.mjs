/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: /tests/cli/args-merge-split-bytes.test.vitest.mjs
 *	@Date: 2026-12-18T05:12:09-08:00 (1797599529)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-18T05:12:22-08:00 (1797599542)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *
 */

/**
 * @fileoverview parseArguments() handling of --merge-split-bytes.
 */
import { describe, it, expect } from "vitest";
import { parseArguments } from "../../src/cli/args.mjs";
import { DEFAULT_MERGE_SPLIT_BYTES, resolveMergeSplitBytes } from "@cldmv/vitest-runner";

describe("parseArguments — --merge-split-bytes", () => {
	it("is undefined by default", () => {
		expect(parseArguments([]).mergeSplitBytes).toBeUndefined();
	});
	it("reads the spaced form and keeps it out of the vitest passthrough", () => {
		const result = parseArguments(["--merge-split-bytes", "1048576", "--reporter=dot"]);
		expect(result.mergeSplitBytes).toBe(1048576);
		expect(result.vitestPassthroughArgs).toEqual(["--reporter=dot"]);
		expect(result.testPatterns).toEqual([]);
	});
	it("reads the = form, including 0", () => {
		expect(parseArguments(["--merge-split-bytes=0"]).mergeSplitBytes).toBe(0);
	});
	it("reads scientific notation as its whole-number value, not a parseInt floor", () => {
		// parseInt("1e9") is 1, which the resolver raises to the 4096 floor —
		// one blob per source file. The value must arrive whole.
		expect(parseArguments(["--merge-split-bytes", "1e9"]).mergeSplitBytes).toBe(1_000_000_000);
		expect(parseArguments(["--merge-split-bytes=1e9"]).mergeSplitBytes).toBe(1_000_000_000);
	});
	it("rejects a value that isn't a whole number of characters", () => {
		expect(() => parseArguments(["--merge-split-bytes", "abc"])).toThrow(TypeError);
		expect(() => parseArguments(["--merge-split-bytes", "abc"])).toThrow(/whole number/);
		expect(() => parseArguments(["--merge-split-bytes=1.5"])).toThrow(TypeError);
		expect(() => parseArguments(["--merge-split-bytes"])).toThrow(TypeError);
	});
	it("rejects an empty value, which Number would read as 0 — splitting off", () => {
		expect(() => parseArguments(["--merge-split-bytes="])).toThrow(TypeError);
		expect(() => parseArguments(["--merge-split-bytes="])).toThrow(/whole number/);
		expect(() => parseArguments(["--merge-split-bytes", ""])).toThrow(TypeError);
		expect(() => parseArguments(["--merge-split-bytes", " "])).toThrow(TypeError);
	});
	it("rejects a negative value, which the resolver would silently ignore", () => {
		expect(() => parseArguments(["--merge-split-bytes", "-5"])).toThrow(TypeError);
		expect(() => parseArguments(["--merge-split-bytes=-5"])).toThrow(TypeError);
		expect(() => parseArguments(["--merge-split-bytes", "-5"])).toThrow(/whole number/);
	});
});

describe("package exports", () => {
	it("exports the default split cap and resolver", () => {
		expect(DEFAULT_MERGE_SPLIT_BYTES).toBe(256 * 1024 * 1024);
		expect(resolveMergeSplitBytes(0, {})).toBe(0);
	});
});
