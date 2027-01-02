/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/core/coverage-index-string-limit.test.vitest.mjs
 *	@Date: 2027-01-02T03:54:46-08:00 (1798890886)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2027-01-02T03:54:56-08:00 (1798890896)
 *	-----
 *	@Copyright: Copyright (c) 2013-2027 Catalyzed Motivation Inc. All rights reserved.
 *	@License: Apache-2.0 (see LICENSE)
 *
 */

/**
 * @fileoverview The coverage index can be longer than V8's longest string: writing it and reading it
 * back must not go through one string. Uses a lowered string limit.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const LIMIT = 4000;
vi.mock("node:buffer", async (original) => {
	const actual = await original();
	return { ...actual, constants: { ...actual.constants, MAX_STRING_LENGTH: 4000 } };
});

const { coverageIndexTests, readCoverageIndex, writeCoverageIndex } = await import("../../src/core/coverage-index.mjs");
const WORK = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../tmp", `coverage-index-limit-tests-${process.pid}`);
const SOURCES = ["src/a.mjs", "src/b.mjs"];
const TESTS = Array.from({ length: 100 }, (_, i) => `tests/some/folder/number-${String(i).padStart(2, "0")}.test.vitest.mjs`);

/** Test `i` reaches `all` in both files, and `some` when it's even. */
function coverage(i) {
	const fnMap = Object.fromEntries(["all", "some", "none"].map((name, n) => [n, { name, decl: { start: { line: n + 1 } } }]));
	return Object.fromEntries(
		SOURCES.map((file) => [path.join(WORK, file), { path: path.join(WORK, file), fnMap, f: { 0: 1, 1: i % 2 ? 0 : 1, 2: 0 } }])
	);
}

let entries;
beforeAll(async () => {
	await fs.mkdir(path.join(WORK, "blobs"), { recursive: true });
	entries = await Promise.all(
		TESTS.map(async (testFile, i) => {
			const blob = path.join(WORK, "blobs", `${i}.blob`);
			await fs.writeFile(blob, JSON.stringify(["5", [], [], coverage(i)]));
			return { blob, testFile };
		})
	);
});
afterEach(() => vi.restoreAllMocks());
afterAll(() => fs.rm(WORK, { recursive: true, force: true }));

/** Make strings over the limit fail the way V8 fails them. */
function lowerStringLimit() {
	const stringify = JSON.stringify;
	vi.spyOn(JSON, "stringify").mockImplementation((...args) => {
		const text = stringify(...args);
		if (text?.length > LIMIT) throw new RangeError("Invalid string length");
		return text;
	});
	const readFile = fs.readFile;
	vi.spyOn(fs, "readFile").mockImplementation(async (...args) => {
		const text = await readFile(...args);
		if (typeof text === "string" && text.length > LIMIT) throw new Error("Cannot create a string longer than 0xfa0 characters");
		return text;
	});
}

describe.each([
	["function", "table"],
	["function", "full"],
	["file", "table"],
	["file", "full"]
])("a %s + %s index over the string limit", (granularity, paths) => {
	const options = () => ({ entries, cwd: WORK, flatted: { parse: JSON.parse }, commit: "abc", granularity, paths });

	it("is written with the same text, and can be read", async () => {
		const plain = await writeCoverageIndex({ ...options(), outputDir: path.join(WORK, "plain") });
		const text = await fs.readFile(plain.path, "utf-8");
		expect(text.length).toBeGreaterThan(LIMIT);
		const parsed = JSON.parse(text);
		expect(text).toBe(`${JSON.stringify(parsed, null, granularity === "function" && paths === "full" ? "\t" : "")}\n`);

		lowerStringLimit();
		const limited = await writeCoverageIndex({ ...options(), outputDir: path.join(WORK, "limited") });
		const index = await readCoverageIndex(limited.path);
		vi.restoreAllMocks();

		expect(limited).toEqual({ ...plain, path: limited.path });
		expect(await fs.readFile(limited.path, "utf-8")).toBe(text);
		expect(index).toEqual(parsed);
		expect(coverageIndexTests(index, "src/a.mjs")).toEqual(TESTS);
		if (granularity === "function") expect(coverageIndexTests(index, "src/b.mjs", "some")).toEqual(TESTS.filter((_, i) => i % 2 === 0));
	});
});
