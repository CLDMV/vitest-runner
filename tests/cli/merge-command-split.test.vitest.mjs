/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/cli/merge-command-split.test.vitest.mjs
 *	@Date: 2026-12-18T08:00:00-08:00 (1797609600)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-22T21:59:23-08:00 (1798005563)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *	@License: Apache-2.0 (see LICENSE)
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
	it("rejects a value that isn't a whole number of characters", () => {
		expect(() => parseMergeArguments(["--split", "abc"])).toThrow(TypeError);
		expect(() => parseMergeArguments(["--split", "abc"])).toThrow(/whole number/);
		expect(() => parseMergeArguments(["--split=1.5"])).toThrow(TypeError);
		expect(() => parseMergeArguments(["--split"])).toThrow(TypeError);
	});
	it("rejects non-decimal forms, which Number would read silently (0x1000 as 4096, 1e9 as 1000000000)", () => {
		expect(() => parseMergeArguments(["--split=0x1000"])).toThrow(TypeError);
		expect(() => parseMergeArguments(["--split", "0b1000"])).toThrow(TypeError);
		expect(() => parseMergeArguments(["--split", "1e9"])).toThrow(TypeError);
	});
	it("rejects an empty value, which Number would read as 0 — splitting off", () => {
		expect(() => parseMergeArguments(["--split="])).toThrow(TypeError);
		expect(() => parseMergeArguments(["--split="])).toThrow(/whole number/);
		expect(() => parseMergeArguments(["--split", ""])).toThrow(TypeError);
		expect(() => parseMergeArguments(["--split", " "])).toThrow(TypeError);
	});
	it("rejects a negative value, which the resolver would ignore with a warning on stderr", () => {
		expect(() => parseMergeArguments(["--split", "-5"])).toThrow(TypeError);
		expect(() => parseMergeArguments(["--split=-5"])).toThrow(TypeError);
		expect(() => parseMergeArguments(["--split", "-5"])).toThrow(/whole number/);
	});
	it("keeps --worst=, --batch= and --heap= parsing as 0 — the empty rejection is --split's alone", () => {
		expect(parseMergeArguments(["--batch="]).batch).toBe(0);
		expect(parseMergeArguments(["--worst="]).worst).toBe(0);
		expect(parseMergeArguments(["--heap="]).heap).toBe(0);
	});
	it("documents --split in the merge help, with the floor and the ceiling", () => {
		const logs = [];
		const original = console.log;
		console.log = (...args) => logs.push(args.join(" "));
		try {
			showMergeHelp();
		} finally {
			console.log = original;
		}
		const help = logs.join("\n");
		expect(help).toContain("--split <characters>");
		// The floor the resolver raises values to and the ceiling it lowers
		// them to, as --merge-split and the README say.
		expect(help).toContain("below 4096 raised to it");
		expect(help).toContain("above 419430400 lowered to it");
	});
});
