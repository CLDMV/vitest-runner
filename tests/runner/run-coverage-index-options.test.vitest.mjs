/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/runner/run-coverage-index-options.test.vitest.mjs
 *	@Date: 2026-12-09T16:44:18-08:00 (1796863458)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-22T21:59:31-08:00 (1798005571)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *	@License: Apache-2.0 (see LICENSE)
 *
 */

/**
 * @fileoverview run() passes coverageIndexGranularity / coverageIndexPaths to the index writer and names
 * non-default settings in its log line. The spawn and index-writer layers are mocked.
 */
import { vi, describe, it, expect, afterEach, afterAll } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

vi.mock("../../src/core/spawn.mjs", async (importOriginal) => {
	const orig = await importOriginal();
	return { ...orig, runSingleFile: vi.fn(), runMergeReports: vi.fn().mockResolvedValue({ exitCode: 0, output: "" }) };
});
vi.mock("../../src/core/merge-batches.mjs", async (importOriginal) => {
	const orig = await importOriginal();
	return { ...orig, findVitestPackage: vi.fn(() => ({ dir: "/vitest" })), loadBlobLibraries: vi.fn(async () => ({ flatted: {} })) };
});
vi.mock("../../src/core/coverage-index.mjs", async (importOriginal) => {
	const orig = await importOriginal();
	return {
		...orig,
		writeCoverageIndex: vi.fn(async ({ granularity, paths }) => ({
			path: "/x/coverage-index.json",
			files: 3,
			testFiles: 4,
			granularity,
			paths
		}))
	};
});

import { run as runnerRun } from "../../src/index.mjs";
import { runSingleFile } from "../../src/core/spawn.mjs";
import { writeCoverageIndex } from "../../src/core/coverage-index.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, "../..");
const FIXTURES = path.join(PKG_ROOT, "tests", "fixtures");
const BLOBS_ROOT = path.join(PKG_ROOT, "tmp", "test-blobs", `run-coverage-index-options-${process.pid}`);
let n = 0;
// Each run gets its own blobs and coverage folders. The merge is mocked, so a coverage folder
// left at the default <cwd>/coverage would be the repo's real one, holding whatever another run
// left there, and the summary step would read that.
const run = (opts) => {
	const dir = path.join(BLOBS_ROOT, String(n++));
	return runnerRun({
		cwd: PKG_ROOT,
		testDir: path.join(FIXTURES, "passing"),
		vitestConfig: path.join(FIXTURES, "vitest.config.mjs"),
		blobsDir: path.join(dir, ".vitest-coverage-blobs"),
		vitestArgs: ["--coverage", "--coverage.provider=v8", `--coverage.reportsDirectory=${path.join(dir, "coverage")}`],
		...opts
	});
};

afterAll(async () => {
	await fs.rm(BLOBS_ROOT, { recursive: true, force: true });
});
afterEach(() => {
	vi.clearAllMocks();
});

const writeBlobMock = async (filePath, options) => {
	const outputFile = options.vitestArgs.find((arg) => arg.startsWith("--outputFile=")).slice("--outputFile=".length);
	await fs.writeFile(outputFile, "blob");
	return {
		file: String(filePath),
		code: 0,
		duration: 1,
		testFilesPass: 1,
		testFilesFail: 0,
		testsPass: 1,
		testsFail: 0,
		testsSkip: 0,
		heapMb: null,
		errors: [],
		rawOutput: ""
	};
};

/** Run and return the index log line (undefined when none). */
async function indexLine(opts) {
	vi.mocked(runSingleFile).mockImplementation(writeBlobMock);
	const lines = [];
	const logSpy = vi.spyOn(console, "log").mockImplementation((...args) => lines.push(args.join(" ")));
	try {
		expect(await run(opts)).toBe(0);
	} finally {
		logSpy.mockRestore();
	}
	return lines.find((line) => line.includes("Coverage index:"));
}

describe("run() — coverage index options", () => {
	it("defaults to function + table and leaves the log line plain", async () => {
		const line = await indexLine({});
		expect(vi.mocked(writeCoverageIndex).mock.calls[0][0]).toMatchObject({ granularity: "function", paths: "table" });
		expect(line).toContain("(3 source files, 4 test files)");
	});
	it("passes both options through and names non-default settings", async () => {
		const line = await indexLine({ coverageIndexGranularity: "file", coverageIndexPaths: "full" });
		expect(vi.mocked(writeCoverageIndex).mock.calls[0][0]).toMatchObject({ granularity: "file", paths: "full" });
		expect(line).toContain("(file/full, 3 source files, 4 test files)");
	});
	it("names a single non-default setting too", async () => {
		expect(await indexLine({ coverageIndexPaths: "full" })).toContain("(function/full, ");
		expect(await indexLine({ coverageIndexGranularity: "file" })).toContain("(file/table, ");
	});
	it("rejects an invalid value before spawning anything", async () => {
		await expect(run({ coverageIndexPaths: "inline" })).rejects.toThrow(TypeError);
		await expect(run({ coverageIndexGranularity: "dir" })).rejects.toThrow(TypeError);
		expect(runSingleFile).not.toHaveBeenCalled();
	});
});
