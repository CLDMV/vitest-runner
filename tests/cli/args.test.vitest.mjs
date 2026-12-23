/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/cli/args.test.vitest.mjs
 *	@Date: 2026-02-24T23:27:21-08:00 (1772004441)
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
 * @fileoverview Unit tests for src/cli/args.mjs
 */
import { describe, it, expect } from "vitest";
import { parseArguments } from "../../src/cli/args.mjs";

describe("parseArguments", () => {
	it("returns safe defaults for an empty argument list", () => {
		const result = parseArguments([]);
		expect(result.testListFile).toBeUndefined();
		expect(result.showErrorDetails).toBe(true);
		expect(result.coverageQuiet).toBe(false);
		expect(result.logFile).toBeUndefined();
		expect(result.suppressFileOutput).toBe(false);
		expect(result.suppressPassingFiles).toBe(false);
		expect(result.topSummary).toBe(true);
		expect(result.json).toBe(false);
		expect(result.help).toBe(false);
		expect(result.workers).toBeUndefined();
		expect(result.soloPatterns).toEqual([]);
		expect(result.exclude).toEqual([]);
		expect(result.testFilePattern).toBeUndefined();
		expect(result.vitestPassthroughArgs).toEqual([]);
		expect(result.testPatterns).toEqual([]);
		expect(result.keepTmp).toBe(false);
		expect(result.scratchDir).toBeUndefined();
	});

	// ── --test-list ────────────────────────────────────────────────────────────

	it("parses --test-list <file> (space-separated)", () => {
		const result = parseArguments(["--test-list", "my-tests.json"]);
		expect(result.testListFile).toBe("my-tests.json");
	});

	it("parses --test-list=<file> (equals form)", () => {
		const result = parseArguments(["--test-list=path/to/tests.json"]);
		expect(result.testListFile).toBe("path/to/tests.json");
	});

	// ── --workers ─────────────────────────────────────────────────────────────

	it("parses --workers <n> (space-separated) as integer", () => {
		const result = parseArguments(["--workers", "8"]);
		expect(result.workers).toBe(8);
	});

	it("parses --workers=<n> (equals form)", () => {
		const result = parseArguments(["--workers=4"]);
		expect(result.workers).toBe(4);
	});

	// ── --keep-tmp / --scratch-dir ───────────────────────────────────────────────

	it("parses --keep-tmp", () => {
		const result = parseArguments(["--keep-tmp"]);
		expect(result.keepTmp).toBe(true);
	});

	it("parses --scratch-dir <path> (space-separated)", () => {
		const result = parseArguments(["--scratch-dir", "tmp/custom"]);
		expect(result.scratchDir).toBe("tmp/custom");
	});

	it("parses --scratch-dir=<path> (equals form)", () => {
		const result = parseArguments(["--scratch-dir=tmp/custom"]);
		expect(result.scratchDir).toBe("tmp/custom");
	});

	it("does not forward --keep-tmp or --scratch-dir to vitest passthrough args", () => {
		const result = parseArguments(["--keep-tmp", "--scratch-dir", "tmp/custom", "--reporter", "verbose"]);
		expect(result.vitestPassthroughArgs).toEqual(["--reporter", "verbose"]);
	});

	// ── --isolate ────────────────────────────────────────────────────────────

	it("parses --isolate, and leaves isolate unset without it", () => {
		expect(parseArguments(["--isolate"]).isolate).toBe(true);
		expect(parseArguments([]).isolate).toBeUndefined();
		expect(parseArguments(["--isolate=force"]).isolate).toBe("force");
	});

	it("does not forward --isolate to vitest passthrough args", () => {
		expect(parseArguments(["--isolate", "--reporter", "verbose"]).vitestPassthroughArgs).toEqual(["--reporter", "verbose"]);
		expect(parseArguments(["--isolate=force"]).vitestPassthroughArgs).toEqual([]);
	});

	// ── --solo-pattern ────────────────────────────────────────────────────────

	it("parses --solo-pattern <pat>", () => {
		const result = parseArguments(["--solo-pattern", "heavy/"]);
		expect(result.soloPatterns).toEqual(["heavy/"]);
	});

	it("parses --solo-pattern=<pat> (equals form)", () => {
		const result = parseArguments(["--solo-pattern=listener-cleanup/"]);
		expect(result.soloPatterns).toEqual(["listener-cleanup/"]);
	});

	it("accumulates multiple --solo-pattern values", () => {
		const result = parseArguments(["--solo-pattern", "heavy/", "--solo-pattern", "listener/"]);
		expect(result.soloPatterns).toEqual(["heavy/", "listener/"]);
	});

	// ── --exclude ─────────────────────────────────────────────────────────────

	it("parses --exclude <glob> (space-separated)", () => {
		const result = parseArguments(["--exclude", "tmp/**"]);
		expect(result.exclude).toEqual(["tmp/**"]);
	});

	it("parses --exclude=<glob> (equals form)", () => {
		const result = parseArguments(["--exclude=dist/**"]);
		expect(result.exclude).toEqual(["dist/**"]);
	});

	it("accumulates multiple --exclude values", () => {
		const result = parseArguments(["--exclude", "tmp/**", "--exclude", "dist/**"]);
		expect(result.exclude).toEqual(["tmp/**", "dist/**"]);
	});

	it("does not forward --exclude to vitest passthrough args", () => {
		const result = parseArguments(["--exclude", "tmp/**", "--reporter", "verbose"]);
		expect(result.vitestPassthroughArgs).toEqual(["--reporter", "verbose"]);
	});

	// ── --file-pattern ────────────────────────────────────────────────────────

	it("parses --file-pattern <regex> into a RegExp", () => {
		const result = parseArguments(["--file-pattern", "\\.spec\\.ts$"]);
		expect(result.testFilePattern).toBeInstanceOf(RegExp);
		expect(result.testFilePattern.test("foo.spec.ts")).toBe(true);
	});

	it("parses --file-pattern=<regex> (equals form)", () => {
		const result = parseArguments(["--file-pattern=\\.spec\\.mjs$"]);
		expect(result.testFilePattern).toBeInstanceOf(RegExp);
		expect(result.testFilePattern.test("foo.spec.mjs")).toBe(true);
	});

	it("creates the regex with case-insensitive flag", () => {
		const result = parseArguments(["--file-pattern", "\\.TEST\\.MJS$"]);
		expect(result.testFilePattern.test("foo.test.mjs")).toBe(true);
	});

	// ── --no-error-details ────────────────────────────────────────────────────

	it("sets showErrorDetails to false for --no-error-details", () => {
		const result = parseArguments(["--no-error-details"]);
		expect(result.showErrorDetails).toBe(false);
	});

	// ── --coverage-quiet ──────────────────────────────────────────────────────

	it("sets coverageQuiet to true for --coverage-quiet", () => {
		const result = parseArguments(["--coverage-quiet"]);
		expect(result.coverageQuiet).toBe(true);
	});

	// ── --log-file ────────────────────────────────────────────────────────────

	it("parses --log-file <path>", () => {
		const result = parseArguments(["--log-file", "output/run.log"]);
		expect(result.logFile).toBe("output/run.log");
	});

	it("parses --log-file=<path> (equals form)", () => {
		const result = parseArguments(["--log-file=run.log"]);
		expect(result.logFile).toBe("run.log");
	});

	it("sets suppressFileOutput to true for --suppress-file-output", () => {
		const result = parseArguments(["--suppress-file-output"]);
		expect(result.suppressFileOutput).toBe(true);
	});

	it("sets suppressPassingFiles to true for --suppress-passing-files", () => {
		const result = parseArguments(["--suppress-passing-files"]);
		expect(result.suppressPassingFiles).toBe(true);
	});

	it("sets topSummary to false for --no-top-summary", () => {
		const result = parseArguments(["--no-top-summary"]);
		expect(result.topSummary).toBe(false);
	});

	it("sets json to true for --json", () => {
		const result = parseArguments(["--json"]);
		expect(result.json).toBe(true);
	});

	// ── --blobs-dir ───────────────────────────────────────────────────────────

	it("defaults blobsDir to undefined and mergeReports to true", () => {
		const result = parseArguments([]);
		expect(result.blobsDir).toBeUndefined();
		expect(result.mergeReports).toBe(true);
	});

	it("parses --blobs-dir <path> (space-separated)", () => {
		const result = parseArguments(["--blobs-dir", ".coverage-blobs/node"]);
		expect(result.blobsDir).toBe(".coverage-blobs/node");
	});

	it("parses --blobs-dir=<path> (equals form)", () => {
		const result = parseArguments(["--blobs-dir=/abs/blobs"]);
		expect(result.blobsDir).toBe("/abs/blobs");
	});

	// ── --no-merge-reports ────────────────────────────────────────────────────

	it("sets mergeReports to false for --no-merge-reports", () => {
		const result = parseArguments(["--no-merge-reports"]);
		expect(result.mergeReports).toBe(false);
	});

	it("does not forward --blobs-dir / --no-merge-reports to vitest passthrough args", () => {
		const result = parseArguments(["--blobs-dir", "out/blobs", "--no-merge-reports"]);
		expect(result.vitestPassthroughArgs).toEqual([]);
		expect(result.testPatterns).toEqual([]);
	});

	// ── --no-coverage-index ───────────────────────────────────────────────────

	it("defaults coverageIndex to true and sets it to false for --no-coverage-index", () => {
		expect(parseArguments([]).coverageIndex).toBe(true);
		const result = parseArguments(["--no-coverage-index"]);
		expect(result.coverageIndex).toBe(false);
		expect(result.vitestPassthroughArgs).toEqual([]);
	});

	// ── --help / -h ───────────────────────────────────────────────────────────

	it("sets help to true for --help", () => {
		expect(parseArguments(["--help"]).help).toBe(true);
	});

	it("sets help to true for -h", () => {
		expect(parseArguments(["-h"]).help).toBe(true);
	});

	// ── passthrough args ──────────────────────────────────────────────────────

	it("forwards unrecognised flags to vitestPassthroughArgs", () => {
		const result = parseArguments(["--reporter=verbose"]);
		expect(result.vitestPassthroughArgs).toContain("--reporter=verbose");
	});

	it("consumes a flag value when next token is not a flag", () => {
		const result = parseArguments(["--reporter", "verbose"]);
		expect(result.vitestPassthroughArgs).toEqual(["--reporter", "verbose"]);
	});

	it("does not consume a flag value when next token is also a flag", () => {
		const result = parseArguments(["--bail", "--reporter=verbose"]);
		expect(result.vitestPassthroughArgs).toContain("--bail");
		expect(result.vitestPassthroughArgs).toContain("--reporter=verbose");
	});

	it("forwards -t shorthand vitest flag with value", () => {
		const result = parseArguments(["-t", "my test name"]);
		expect(result.vitestPassthroughArgs).toContain("-t");
		expect(result.vitestPassthroughArgs).toContain("my test name");
	});

	// ── positional test patterns ──────────────────────────────────────────────

	it("collects non-flag arguments as testPatterns", () => {
		const result = parseArguments(["src/tests/config", "src/tests/auth"]);
		expect(result.testPatterns).toEqual(["src/tests/config", "src/tests/auth"]);
	});

	// ── combined ──────────────────────────────────────────────────────────────

	it("handles a realistic combined CLI invocation", () => {
		const result = parseArguments([
			"--test-list",
			"tests.json",
			"--workers",
			"2",
			"--solo-pattern",
			"heavy/",
			"--no-error-details",
			"--reporter=verbose"
		]);
		expect(result.testListFile).toBe("tests.json");
		expect(result.workers).toBe(2);
		expect(result.soloPatterns).toEqual(["heavy/"]);
		expect(result.showErrorDetails).toBe(false);
		expect(result.vitestPassthroughArgs).toContain("--reporter=verbose");
	});
});
