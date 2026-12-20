/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/cli/help-merge-split.test.vitest.mjs
 *	@Date: 2026-12-19T20:22:22-08:00 (1797740542)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-19T23:21:33-08:00 (1797751293)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *
 */

/**
 * @fileoverview showHelp() wording for the merged-blob split cap (`--merge-split`).
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { showHelp } from "../../src/cli/help.mjs";

describe("showHelp — --merge-split", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	/**
	 * Capture the single console.log call showHelp() makes.
	 * @returns {string}
	 */
	const helpOutput = () => {
		let output = "";
		vi.spyOn(console, "log").mockImplementation((msg) => {
			output = String(msg);
		});
		showHelp();
		return output;
	};

	it("states the merged-blob split cap's floor and ceiling", () => {
		const output = helpOutput();
		expect(output).toContain("--merge-split");
		expect(output).toContain("below 4096 raised to it");
		expect(output).toContain("above 419430400 lowered to it");
	});
	it("documents the VITEST_MERGE_SPLIT environment variable", () => {
		const output = helpOutput();
		expect(output).toContain("VITEST_MERGE_SPLIT");
		expect(output).toContain("overridden by --merge-split");
	});
});
