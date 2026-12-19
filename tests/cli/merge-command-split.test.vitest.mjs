/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: /tests/cli/merge-command-split.test.vitest.mjs
 *	@Date: 2026-12-18T08:00:00-08:00 (1797667200)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-18T08:00:00-08:00 (1797667200)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *
 */

/**
 * @fileoverview parseMergeArguments() handling of --split, the merge
 * subcommand's flag for the merged-blob size cap.
 */
import { describe, it, expect } from "vitest";
import { parseMergeArguments, showMergeHelp } from "../../src/cli/merge-command.mjs";

describe("parseMergeArguments — --split", () => {
	it("reads the spaced form and keeps it out of the vitest args", () => {
		const result = parseMergeArguments(["shards/1", "shards/2", "--split", "4096"]);
		expect(result.split).toBe(4096);
		expect(result.args).toEqual([]);
	});
	it("reads the = form, including 0", () => {
		expect(parseMergeArguments(["--split=1048576", "shards/1"]).split).toBe(1048576);
		expect(parseMergeArguments(["shards/1", "--split", "0"]).split).toBe(0);
	});
	it("rejects a value that isn't a whole number of bytes", () => {
		expect(() => parseMergeArguments(["--split", "abc"])).toThrow(TypeError);
		expect(() => parseMergeArguments(["--split", "abc"])).toThrow(/whole number/);
		expect(() => parseMergeArguments(["--split=1.5"])).toThrow(TypeError);
	});
	it("documents --split in the merge help", () => {
		const logs = [];
		const original = console.log;
		console.log = (...args) => logs.push(args.join(" "));
		try {
			showMergeHelp();
		} finally {
			console.log = original;
		}
		expect(logs.join("\n")).toContain("--split <bytes>");
	});
});
