/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/utils/json-stream.test.vitest.mjs
 *	@Date: 2027-01-02T03:54:46-08:00 (1798890886)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2027-01-02T04:16:30-08:00 (1798892190)
 *	-----
 *	@Copyright: Copyright (c) 2013-2027 Catalyzed Motivation Inc. All rights reserved.
 *	@License: Apache-2.0 (see LICENSE)
 *
 */

/**
 * @fileoverview JSON files longer than V8's longest string are written and read piece by piece.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const buffer = vi.hoisted(() => ({ limit: 0 }));
vi.mock("node:buffer", async (original) => {
	const actual = await original();
	return {
		...actual,
		constants: {
			...actual.constants,
			get MAX_STRING_LENGTH() {
				return buffer.limit;
			}
		}
	};
});

const { jsonPieces, readJsonFile, writeJsonFile } = await import("../../src/utils/json-stream.mjs");
const WORK = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../tmp", `json-stream-tests-${process.pid}`);

beforeAll(() => fs.mkdir(WORK, { recursive: true }));
afterAll(() => fs.rm(WORK, { recursive: true, force: true }));

const DOCUMENTS = [
	["an empty object", {}],
	["an empty array", []],
	["a scalar", "text"],
	["null", null],
	["nested empties", { a: {}, b: [], c: [[], {}], d: [[[]]] }],
	["numbers and literals", [0, -1, 1.5e300, 1e-7, true, false, null]],
	["number-like keys, which come first", { b: 1, 10: 2, 2: 3, a: 4 }],
	["undefined properties", { a: undefined, b: 1, c: undefined }],
	["a __proto__ key", { files: JSON.parse('{"__proto__":[1],"x":{"__proto__":{"y":2}}}') }],
	["escapes, non-ASCII and lone surrogates", { 'q"\\\n\u0000': "é😀\ud800\u2028\t", "😀": ["\\", '"', '\\\\"'] }],
	["an index", { version: 2, commit: null, tests: ["a.mjs", "b.mjs"], files: { "src/a.mjs": { one: [0, 1], two: [] }, "src/b.mjs": {} } }]
];

/** Write `text` and read it through the piecewise reader. */
async function readInPieces(text) {
	const file = path.join(WORK, "read.json");
	await fs.writeFile(file, text);
	buffer.limit = -1;
	return readJsonFile(file);
}

describe("jsonPieces", () => {
	it.each(DOCUMENTS)("gives what JSON.stringify gives: %s", (_, value) => {
		expect([...jsonPieces(value)].join("")).toBe(JSON.stringify(value));
		expect([...jsonPieces(value, "\t")].join("")).toBe(JSON.stringify(value, null, "\t"));
	});

	it.each([4095, 4096, 4097, 9000])("cuts a list of %i items into pieces that don't grow with it", (count) => {
		const value = { a: Array.from({ length: count }, (_, i) => (i % 3 ? "test.mjs" : null)) };
		for (const indent of ["", "\t"]) {
			const pieces = [...jsonPieces(value, indent)];
			expect(pieces.join("") === JSON.stringify(value, null, indent)).toBe(true);
			expect(Math.max(...pieces.map((piece) => piece.length))).toBeLessThan(4096 * 15);
		}
	});
});

describe("writeJsonFile", () => {
	it.each(["", "\t"])("writes the text of JSON.stringify and a line break (indent %j)", async (indent) => {
		const file = path.join(WORK, "write.json");
		const value = { list: Array.from({ length: 200_000 }, (_, i) => `é${i}`) };
		await writeJsonFile(file, value, indent);
		expect((await fs.readFile(file, "utf-8")) === `${JSON.stringify(value, null, indent)}\n`).toBe(true);
	});

	it("writes through a link, and a shorter file leaves nothing of the longer one", async () => {
		const file = path.join(WORK, "target.json");
		const link = path.join(WORK, "link.json");
		await fs.writeFile(file, "x".repeat(100));
		await fs.symlink(file, link);
		await writeJsonFile(link, [1]);
		expect((await fs.lstat(link)).isSymbolicLink()).toBe(true);
		expect(await fs.readFile(file, "utf-8")).toBe("[1]\n");
	});
});

describe("readJsonFile", () => {
	it("leaves a file that fits in a string to JSON.parse", async () => {
		const file = path.join(WORK, "small.json");
		await fs.writeFile(file, "[1, 2]");
		const size = 6;
		const parse = vi.spyOn(JSON, "parse");
		try {
			buffer.limit = size;
			expect(await readJsonFile(file)).toEqual([1, 2]);
			expect(parse.mock.calls.map(([text]) => text)).toEqual(["[1, 2]"]);
			parse.mockClear();
			buffer.limit = size - 1;
			expect(await readJsonFile(file)).toEqual([1, 2]);
			expect(parse.mock.calls.map(([text]) => text)).toEqual(["1", "2"]);
		} finally {
			parse.mockRestore();
		}
	});

	it.each(DOCUMENTS)("reads what JSON.parse reads: %s", async (_, value) => {
		for (const indent of ["", "\t"]) {
			const text = JSON.stringify(value, null, indent);
			expect(await readInPieces(text)).toStrictEqual(JSON.parse(text));
		}
	});

	it("reads a document whose strings, escapes, numbers and characters are cut by the chunks", async () => {
		// 1 MiB chunks: shift a repeated pattern so that the cut lands on each of its bytes in turn.
		const item = { 'k"\\é😀': [-12.5e3, true, null, '\\"\u0001é😀'] };
		const pattern = JSON.stringify(item);
		for (let shift = 0; shift < Buffer.byteLength(pattern) + 1; shift++) {
			const pad = "x".repeat((1 << 20) - 10 - shift);
			const read = await readInPieces(`["${pad}",${pattern},${pattern}]`);
			expect(read.slice(1)).toStrictEqual([item, item]);
			expect(read[0] === pad).toBe(true);
		}
	});

	it.each([
		"",
		" ",
		"[",
		"{",
		"]",
		"}",
		"[1",
		"[1,",
		"[1,]",
		"[,1]",
		"[1 2]",
		"[1}",
		'{"a"}',
		'{"a":}',
		'{"a":1,}',
		'{"a" 1}',
		"{1:2}",
		'{,"a":1}',
		"{]",
		"[:]",
		"1 2",
		"[] []",
		"tru",
		"[truefalse]",
		"01",
		'"a',
		'"a\\"',
		'"\n"',
		'"\\x"',
		"\u00a01",
		"[1],",
		'[1]"abc',
		'["a\\\\\\"]'
	])("refuses what JSON.parse refuses: %j", async (text) => {
		expect(() => JSON.parse(text)).toThrow(SyntaxError);
		await expect(readInPieces(text)).rejects.toThrow(SyntaxError);
	});

	it("refuses a character cut off at the end", async () => {
		const bytes = Buffer.concat([Buffer.from("[1]"), Buffer.from([0xc3])]);
		await expect(readInPieces(bytes)).rejects.toThrow(SyntaxError);
	});

	it("reads a long string of escapes that runs over several chunks", async () => {
		const value = ['\\"'.repeat(2_000_000), "b"];
		const read = await readInPieces(JSON.stringify(value));
		expect(read[0] === value[0] && read[1] === "b").toBe(true);
	});

	it("gives up on a string that never ends", async () => {
		await expect(readInPieces(`["${"x".repeat((1 << 26) + (1 << 20))}`)).rejects.toThrow("Unterminated or too long string");
	});
});
