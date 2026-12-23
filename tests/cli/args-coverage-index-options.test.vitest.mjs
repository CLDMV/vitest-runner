/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/cli/args-coverage-index-options.test.vitest.mjs
 *	@Date: 2026-12-09T16:44:18-08:00 (1796863458)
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
