/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/core/coverage-index-layout.test.vitest.mjs
 *	@Date: 2026-12-09T16:44:18-08:00 (1796863458)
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
 * @fileoverview Coverage index granularity / paths options, the version rule and the reader helpers.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as pkg from "../../src/index.mjs";
const { run } = pkg;
import {
	COVERAGE_INDEX_FILENAME,
	COVERAGE_INDEX_GRANULARITIES,
	COVERAGE_INDEX_PATHS,
	COVERAGE_INDEX_VERSION,
	COVERAGE_INDEX_VERSION_2,
	CoverageIndexBuilder,
	assertCoverageIndexOptions,
	coverageIndexTests,
	readCoverageIndex,
	writeCoverageIndex,
	writeCoverageIndexFromBlobs
} from "../../src/core/coverage-index.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, "../..");
const WORK = path.join(PKG_ROOT, "tmp", `coverage-index-layout-tests-${process.pid}`);
const jsonFlatted = { parse: (text) => JSON.parse(text) };

const fileCov = (file, fns) => ({
	path: file,
	fnMap: Object.fromEntries(fns.map(([name, line], i) => [String(i), { name, decl: { start: { line } }, loc: { start: { line } } }])),
	f: Object.fromEntries(fns.map(([, , count], i) => [String(i), count]))
});

/** a.mjs: one (z, b), two (b); c.mjs: c (b); d.mjs: nothing reached. */
function builder() {
	const b = new CoverageIndexBuilder("/r");
	b.add("/r/tests/z.test.mjs", {
		"/r/src/a.mjs": fileCov("/r/src/a.mjs", [
			["one", 1, 2],
			["two", 5, 0]
		])
	});
	b.add("/r/tests/b.test.mjs", {
		"/r/src/a.mjs": fileCov("/r/src/a.mjs", [
			["one", 1, 1],
			["two", 5, 3]
		]),
		"/r/lib/c.mjs": fileCov("/r/lib/c.mjs", [["c", 1, 3]]),
		"/r/lib/d.mjs": fileCov("/r/lib/d.mjs", [["d", 1, 0]])
	});
	return b;
}

beforeAll(async () => {
	await fs.rm(WORK, { recursive: true, force: true });
	await fs.mkdir(WORK, { recursive: true });
});
afterAll(async () => {
	await fs.rm(WORK, { recursive: true, force: true });
});

describe("constants", () => {
	it("exports frozen option lists and the two versions", () => {
		expect(COVERAGE_INDEX_GRANULARITIES).toEqual(["function", "file"]);
		expect(COVERAGE_INDEX_PATHS).toEqual(["full", "table"]);
		expect(Object.isFrozen(COVERAGE_INDEX_GRANULARITIES)).toBe(true);
		expect(Object.isFrozen(COVERAGE_INDEX_PATHS)).toBe(true);
		expect(COVERAGE_INDEX_VERSION).toBe(1);
		expect(COVERAGE_INDEX_VERSION_2).toBe(2);
	});
	it("is re-exported from the package entry", () => {
		expect(pkg.COVERAGE_INDEX_GRANULARITIES).toBe(COVERAGE_INDEX_GRANULARITIES);
		expect(pkg.COVERAGE_INDEX_PATHS).toBe(COVERAGE_INDEX_PATHS);
		expect(pkg.COVERAGE_INDEX_VERSION).toBe(1);
		expect(pkg.COVERAGE_INDEX_VERSION_2).toBe(2);
		expect(pkg.readCoverageIndex).toBe(readCoverageIndex);
		expect(pkg.coverageIndexTests).toBe(coverageIndexTests);
	});
	it("assertCoverageIndexOptions names the valid values", () => {
		expect(() => assertCoverageIndexOptions("function", "table")).not.toThrow();
		expect(() => assertCoverageIndexOptions("dir", "table")).toThrow(/granularity "dir".*function, file/);
		expect(() => assertCoverageIndexOptions("file", "inline")).toThrow(/paths "inline".*full, table/);
	});
});

describe("CoverageIndexBuilder#toJSON", () => {
	it("defaults to function + table (version 2)", () => {
		expect(builder().toJSON("abc")).toEqual({
			version: 2,
			commit: "abc",
			granularity: "function",
			paths: "table",
			tests: ["tests/b.test.mjs", "tests/z.test.mjs"],
			files: {
				"lib/c.mjs": { c: [0] },
				"lib/d.mjs": { d: [] },
				"src/a.mjs": { one: [0, 1], two: [0] }
			}
		});
	});
	it("function + full is version 1 with the fields after commit", () => {
		const index = builder().toJSON("abc", { granularity: "function", paths: "full" });
		expect(Object.keys(index)).toEqual(["version", "commit", "granularity", "paths", "files"]);
		expect(index).toEqual({
			version: 1,
			commit: "abc",
			granularity: "function",
			paths: "full",
			files: {
				"lib/c.mjs": { c: ["tests/b.test.mjs"] },
				"lib/d.mjs": { d: [] },
				"src/a.mjs": { one: ["tests/b.test.mjs", "tests/z.test.mjs"], two: ["tests/b.test.mjs"] }
			}
		});
	});
	it("file + full lists paths once per source file", () => {
		expect(builder().toJSON(null, { granularity: "file", paths: "full" })).toEqual({
			version: 2,
			commit: null,
			granularity: "file",
			paths: "full",
			files: { "lib/c.mjs": ["tests/b.test.mjs"], "lib/d.mjs": [], "src/a.mjs": ["tests/b.test.mjs", "tests/z.test.mjs"] }
		});
	});
	it("file + table lists indexes into the tests table", () => {
		expect(builder().toJSON(null, { granularity: "file", paths: "table" })).toEqual({
			version: 2,
			commit: null,
			granularity: "file",
			paths: "table",
			tests: ["tests/b.test.mjs", "tests/z.test.mjs"],
			files: { "lib/c.mjs": [0], "lib/d.mjs": [], "src/a.mjs": [0, 1] }
		});
	});
	it("only puts tests that reached something in the table", () => {
		const b = new CoverageIndexBuilder("/r");
		b.add("/r/tests/none.test.mjs", { "/r/src/a.mjs": fileCov("/r/src/a.mjs", [["one", 1, 0]]) });
		expect(b.toJSON(null).tests).toEqual([]);
	});
	it("rejects unknown options", () => {
		expect(() => builder().toJSON(null, { granularity: "x" })).toThrow(TypeError);
		expect(() => builder().toJSON(null, { paths: "x" })).toThrow(TypeError);
	});
});

describe("writeCoverageIndex output", () => {
	const blob = async (name) => {
		const dir = path.join(WORK, name);
		await fs.mkdir(dir, { recursive: true });
		const file = path.join(dir, "a.blob");
		await fs.writeFile(file, JSON.stringify(["5", [], [], { "/r/src/a.mjs": fileCov("/r/src/a.mjs", [["one", 1, 1]]) }, 0, {}]));
		return { file, outputDir: path.join(dir, "out") };
	};
	const write = async (name, options) => {
		const { file, outputDir } = await blob(name);
		const result = await writeCoverageIndex({
			entries: [{ blob: file, testFile: "/r/tests/a.test.mjs" }],
			cwd: "/r",
			outputDir,
			flatted: jsonFlatted,
			commit: null,
			...options
		});
		return { result, text: await fs.readFile(result.path, "utf-8") };
	};

	it("defaults to compact function + table and reports the settings", async () => {
		const { result, text } = await write("default");
		expect(result).toEqual({
			path: expect.stringContaining(COVERAGE_INDEX_FILENAME),
			files: 1,
			testFiles: 1,
			granularity: "function",
			paths: "table"
		});
		expect(text).toBe(`${JSON.stringify(JSON.parse(text))}\n`);
		expect(JSON.parse(text).files).toEqual({ "src/a.mjs": { one: [0] } });
	});
	it("pretty-prints only function + full", async () => {
		const { result, text } = await write("legacy", { paths: "full" });
		expect(result.paths).toBe("full");
		expect(text).toContain('\n\t"version": 1,');
		expect(JSON.parse(text).files).toEqual({ "src/a.mjs": { one: ["tests/a.test.mjs"] } });
	});
	it("writes file granularity compactly in both path modes", async () => {
		for (const paths of ["full", "table"]) {
			const { text } = await write(`file-${paths}`, { granularity: "file", paths });
			expect(text).toBe(`${JSON.stringify(JSON.parse(text))}\n`);
			expect(JSON.parse(text).version).toBe(2);
		}
	});
	it("rejects unknown options before reading any blob", async () => {
		const entries = [{ blob: path.join(WORK, "does-not-exist.blob"), testFile: "/r/t.mjs" }];
		const base = {
			entries,
			cwd: "/r",
			outputDir: path.join(WORK, "never"),
			flatted: {
				parse: () => {
					throw new Error("read");
				}
			},
			commit: null
		};
		await expect(writeCoverageIndex({ ...base, granularity: "x" })).rejects.toThrow(/granularity/);
		await expect(writeCoverageIndex({ ...base, paths: "x" })).rejects.toThrow(/paths/);
		await expect(fs.access(path.join(WORK, "never"))).rejects.toThrow();
	});
	it("writeCoverageIndexFromBlobs validates before touching the blobs directory", async () => {
		await expect(writeCoverageIndexFromBlobs({ blobsDir: path.join(WORK, "no-such-dir"), granularity: "x" })).rejects.toThrow(TypeError);
		await expect(writeCoverageIndexFromBlobs({ blobsDir: path.join(WORK, "no-such-dir"), paths: "x" })).rejects.toThrow(TypeError);
	});
	it("writeCoverageIndexFromBlobs passes both options through", async () => {
		const dir = path.join(WORK, "from-blobs");
		const blobsDir = path.join(dir, "blobs");
		await fs.mkdir(blobsDir, { recursive: true });
		await fs.writeFile(path.join(blobsDir, "0.blob"), "[[]]");
		const result = await writeCoverageIndexFromBlobs({
			blobsDir,
			cwd: PKG_ROOT,
			outputDir: path.join(dir, "out"),
			commit: null,
			granularity: "file",
			paths: "full"
		}).catch((e) => e);
		// "[[]]" is an empty flatted blob; the index is still written, empty.
		expect(result).toMatchObject({ granularity: "file", paths: "full", files: 0 });
	});
});

describe("readCoverageIndex / coverageIndexTests", () => {
	const writeIndex = async (name, index) => {
		const file = path.join(WORK, `${name}.json`);
		await fs.writeFile(file, JSON.stringify(index));
		return file;
	};
	const combos = () => {
		const b = builder();
		return {
			"function+full": b.toJSON("c", { granularity: "function", paths: "full" }),
			"function+table": b.toJSON("c", { granularity: "function", paths: "table" }),
			"file+full": b.toJSON("c", { granularity: "file", paths: "full" }),
			"file+table": b.toJSON("c", { granularity: "file", paths: "table" })
		};
	};

	for (const [name, index] of Object.entries(combos())) {
		it(`${name}: reads the file and answers file-level lookups`, async () => {
			const read = await readCoverageIndex(await writeIndex(name, index));
			expect(read).toEqual(index);
			expect(coverageIndexTests(read, "src/a.mjs")).toEqual(["tests/b.test.mjs", "tests/z.test.mjs"]);
			expect(coverageIndexTests(read, ".\\src\\a.mjs")).toEqual(["tests/b.test.mjs", "tests/z.test.mjs"]);
			expect(coverageIndexTests(read, "./lib/d.mjs")).toEqual([]);
			expect(coverageIndexTests(read, "src/missing.mjs")).toBeNull();
			expect(coverageIndexTests(read, "toString")).toBeNull();
		});
	}
	for (const name of ["function+full", "function+table"]) {
		it(`${name}: answers per-function lookups`, () => {
			const index = combos()[name];
			expect(coverageIndexTests(index, "src/a.mjs", "one")).toEqual(["tests/b.test.mjs", "tests/z.test.mjs"]);
			expect(coverageIndexTests(index, "src/a.mjs", "two")).toEqual(["tests/b.test.mjs"]);
			expect(coverageIndexTests(index, "lib/d.mjs", "d")).toEqual([]);
			expect(coverageIndexTests(index, "src/a.mjs", "nope")).toBeNull();
			expect(coverageIndexTests(index, "src/a.mjs", "toString")).toBeNull();
		});
	}
	for (const name of ["file+full", "file+table"]) {
		it(`${name}: a per-function lookup throws`, () => {
			expect(() => coverageIndexTests(combos()[name], "src/a.mjs", "one")).toThrow(/no per-function data/);
		});
	}
	it("treats an index without granularity/paths as function + full", async () => {
		const old = { version: 1, commit: null, files: { "src/a.mjs": { one: ["t/b.mjs", "t/a.mjs"], two: [] } } };
		const read = await readCoverageIndex(await writeIndex("old", old));
		expect(coverageIndexTests(read, "src/a.mjs")).toEqual(["t/a.mjs", "t/b.mjs"]);
		expect(coverageIndexTests(read, "src/a.mjs", "one")).toEqual(["t/a.mjs", "t/b.mjs"]);
	});
	it("rejects things that aren't an index", async () => {
		await expect(readCoverageIndex(await writeIndex("null", null))).rejects.toThrow("is not a coverage index");
		await expect(readCoverageIndex(await writeIndex("nofiles", { version: 1 }))).rejects.toThrow("is not a coverage index");
		await expect(readCoverageIndex(await writeIndex("strfiles", { files: "x" }))).rejects.toThrow("is not a coverage index");
	});
	it("rejects unknown granularity / paths and a missing tests table", async () => {
		await expect(readCoverageIndex(await writeIndex("g", { files: {}, granularity: "dir" }))).rejects.toThrow(/unknown granularity "dir"/);
		await expect(readCoverageIndex(await writeIndex("p", { files: {}, paths: "inline" }))).rejects.toThrow(/unknown paths mode "inline"/);
		await expect(readCoverageIndex(await writeIndex("t", { files: {}, paths: "table" }))).rejects.toThrow("no tests table");
	});
});

describe("run() option validation", () => {
	it("throws a TypeError for an unknown coverageIndexGranularity or coverageIndexPaths before doing any work", async () => {
		await expect(run({ coverageIndexGranularity: "dir" })).rejects.toThrow(TypeError);
		await expect(run({ coverageIndexPaths: "inline" })).rejects.toThrow(/expected one of: full, table/);
	});
});
