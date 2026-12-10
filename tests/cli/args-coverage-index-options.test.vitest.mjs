/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: /tests/cli/args-coverage-index-options.test.vitest.mjs
 *	@Date: 2026-11-21T11:56:06-08:00 (1795290966)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-11-25T12:16:04-08:00 (1795637764)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *
 */

/**
 * @fileoverview parseArguments() handling of --coverage-index-granularity and --coverage-index-paths.
 */
import { describe, it, expect } from "vitest";
import { parseArguments } from "../../src/cli/args.mjs";

describe("parseArguments — coverage index options", () => {
	it("are undefined when not passed", () => {
		const result = parseArguments([]);
		expect(result.coverageIndexGranularity).toBeUndefined();
		expect(result.coverageIndexPaths).toBeUndefined();
	});
	it("read the spaced forms and keep them out of the vitest passthrough", () => {
		const result = parseArguments(["--coverage-index-granularity", "file", "--coverage-index-paths", "full", "--reporter=dot"]);
		expect(result.coverageIndexGranularity).toBe("file");
		expect(result.coverageIndexPaths).toBe("full");
		expect(result.vitestPassthroughArgs).toEqual(["--reporter=dot"]);
		expect(result.testPatterns).toEqual([]);
	});
	it("read the = forms", () => {
		const result = parseArguments(["--coverage-index-granularity=function", "--coverage-index-paths=table"]);
		expect(result.coverageIndexGranularity).toBe("function");
		expect(result.coverageIndexPaths).toBe("table");
	});
});
