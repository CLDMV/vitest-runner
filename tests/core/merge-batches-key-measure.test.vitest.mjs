/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/core/merge-batches-key-measure.test.vitest.mjs
 *	@Date: 2026-12-19T20:00:00-08:00 (1797739200)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-22T21:59:24-08:00 (1798005564)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *	@License: Apache-2.0 (see LICENSE)
 *
 */

/**
 * @fileoverview A coverage part is measured as its record serialized under its
 * source path's key — the key repeats the path, and a part whose blob alone
 * weighs more than the cap can only be recognized when that weight is counted.
 * Measured without the key (the old behavior), a lone part could exceed the
 * cap while measuring under it (record 3347 characters under a 1,510-character
 * path serialized to a 4,913-character blob), and key-blind packing kept parts
 * together that the measured-with-key budget splits.
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { resolveBin } from "@cldmv/vitest-runner";
import { findVitestPackage, loadBlobLibraries, reduceBlobFiles } from "../../src/core/merge-batches.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, "../..");
const WORK = path.join(PKG_ROOT, "tmp", `merge-batches-key-measure-${process.pid}`);
const vitestBin = resolveBin(PKG_ROOT, "vitest", "vitest");
const vitestPkg = findVitestPackage(vitestBin);
const flatted = createRequire(path.join(PKG_ROOT, "package.json"))("flatted");
/** @type {{ createCoverageMap: Function } | null} */
let libCoverage;

/**
 * One istanbul file-coverage record with `statements` statements, padded with a
 * comment field until it serializes to at least `size` characters.
 * @param {string} filePath
 * @param {number} statements
 * @param {number} size - Serialized length to reach.
 */
function fileCoverageSized(filePath, statements, size) {
	const statementMap = new Array(statements);
	const s = {};
	for (let i = 1; i <= statements; i++) {
		statementMap[i - 1] = { start: { line: i, column: i }, end: { line: i, column: i } };
		s[i] = (i % 7) + 1;
	}
	const record = { path: filePath, statementMap, fnMap: {}, f: {}, branchMap: {}, b: {}, s };
	const current = flatted.stringify(record).length;
	if (current < size) {
		// Adding a `,"comment":"…"` field shifts the serialized length by a
		// constant plus one character per pad character, so one correction
		// step after the first estimate lands on the exact size.
		record.comment = "p".repeat(Math.max(0, size - current - 13));
		const correction = size - flatted.stringify(record).length;
		if (correction !== 0) record.comment = "p".repeat(record.comment.length + correction);
	}
	return record;
}

/**
 * Write one synthetic blob with the given parts, in vitest's blob layout.
 * @param {string} dir
 * @param {string} name
 * @param {{ files?: unknown[], errors?: unknown[], coverage?: Record<string, any>, modules?: Record<string, any> }} [parts]
 * @returns {Promise<string>} blob path
 */
async function writeBlob(dir, name, { files = [], errors = [], coverage, modules = {} } = {}) {
	await fs.mkdir(dir, { recursive: true });
	const blobPath = path.join(dir, name);
	await fs.writeFile(blobPath, flatted.stringify([vitestPkg.version, files, errors, coverage, 0, modules]));
	return blobPath;
}

/**
 * Reduce `inputs` into `output` under `split`, returning the blob files written.
 * @param {string[]} inputs
 * @param {string} output
 * @param {number} split
 * @param {{ stringify: Function }} [flattedOverride]
 * @returns {Promise<string[]>}
 */
const reduce = (inputs, output, split, flattedOverride) =>
	reduceBlobFiles({
		inputs,
		output,
		expectedVersion: vitestPkg.version,
		flatted: flattedOverride ?? flatted,
		libCoverage,
		split
	}).then((r) => r.outputs);

beforeAll(async () => {
	await fs.rm(WORK, { recursive: true, force: true });
	await fs.mkdir(WORK, { recursive: true });
	libCoverage = (await loadBlobLibraries(vitestPkg.dir)).libCoverage;
});

afterAll(async () => {
	await fs.rm(WORK, { recursive: true, force: true });
});

describe("parts are measured with the key their record rides under", () => {
	it("the measuring pass serializes each record under its source path's key", async () => {
		const dir = path.join(WORK, "spy", "blobs");
		const source = "/synth/spied.mjs";
		const record = fileCoverageSized(source, 20, 2000);
		const inputs = [
			await writeBlob(dir, "0.blob", { coverage: { [source]: record } }),
			await writeBlob(dir, "1.blob", { coverage: { "/synth/other.mjs": fileCoverageSized("/synth/other.mjs", 20, 2000) } })
		];
		/** @type {unknown[]} */
		const measured = [];
		const spying = {
			parse: flatted.parse,
			stringify: (/** @type {unknown} */ value) => {
				if (value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).some((k) => k.startsWith("/synth/"))) {
					measured.push(value);
				}
				return flatted.stringify(value);
			}
		};
		await reduce(inputs, path.join(WORK, "spy", "merged.blob"), 4096, spying);
		// The measurement carried the key: the record serialized under its path,
		// not on its own.
		expect(measured.length).toBeGreaterThan(0);
		const withKey = /** @type {Record<string, unknown>} */ (measured[0]);
		expect(Object.keys(withKey)).toContain(source);
		expect(flatted.stringify(withKey).length).toBeGreaterThan(flatted.stringify(record).length);
	});
});

describe("a lone part whose own blob weighs more than the cap", () => {
	it("is written over the cap as the one exception", async () => {
		// The reproduced case: the record alone measures 3347 characters — under
		// the 4096 cap — but serialized under its 1,510-character path key the
		// blob weighs 4,913. No cap can split a part below itself, so the
		// blob is written over the cap and nothing else rides on it.
		const split = 4096;
		const dir = path.join(WORK, "lone-part", "blobs");
		const source = `/${"p".repeat(1505)}.mjs`;
		const record = fileCoverageSized(source, 4, 3347);
		const withKey = flatted.stringify({ [source]: record }).length;
		expect(flatted.stringify(record).length).toBe(3347);
		expect(withKey).toBeGreaterThan(split);
		const inputs = [await writeBlob(dir, "0.blob", { coverage: { [source]: record } })];
		const outputs = await reduce(inputs, path.join(WORK, "lone-part", "merged.blob"), split);
		// Exactly one blob sits over the cap, and it carries the lone part and
		// nothing else (the empty module graph rides on its own small blob).
		let oversize = 0;
		for (const file of outputs) {
			const content = await fs.readFile(file, "utf-8");
			const blob = /** @type {unknown[]} */ (flatted.parse(content));
			if (content.length > split) {
				oversize++;
				expect(Object.keys(/** @type {Record<string, any>} */ (blob[3] ?? {}))).toEqual([source]);
				expect(blob[1]).toEqual([]);
				expect(blob[2]).toEqual([]);
			}
		}
		expect(oversize).toBe(1);
	});
});

describe("packing uses the measured-with-key weight", () => {
	it("splits parts the key-blind budget would have packed onto one blob", async () => {
		// Two records whose key-blind weight fits the pack target together, but
		// whose weight with their path keys does not: the measured-with-key
		// budget puts them on separate blobs, each under the cap.
		/** @type {number} */
		let split;
		const dir = path.join(WORK, "packing", "blobs");
		const longPath = `/${"q".repeat(100)}.mjs`;
		const big = fileCoverageSized(longPath, 4, 2600);
		const smallPath = "/synth/s.mjs";
		const small = fileCoverageSized(smallPath, 4, 400);
		const keyBlind = flatted.stringify(big).length + flatted.stringify(small).length;
		const withKeys = flatted.stringify({ [longPath]: big }).length + flatted.stringify({ [smallPath]: small }).length;
		// The cap sits between the two budgets: the key-blind one fits the pack
		// target (one blob), the measured-with-key one does not (two blobs).
		// One below the exact ratio keeps the second bound strict when the
		// with-key sum divides evenly by it.
		split = Math.floor(withKeys / 0.75) - 1;
		expect(keyBlind).toBeLessThanOrEqual(split * 0.75);
		expect(withKeys).toBeGreaterThan(split * 0.75);
		const inputs = [
			await writeBlob(dir, "0.blob", { coverage: { [longPath]: big } }),
			await writeBlob(dir, "1.blob", { coverage: { [smallPath]: small } })
		];
		const outputs = await reduce(inputs, path.join(WORK, "packing", "merged.blob"), split);
		expect(outputs).toHaveLength(2);
		for (const file of outputs) {
			const content = await fs.readFile(file, "utf-8");
			expect(content.length).toBeLessThanOrEqual(split);
		}
	});
});
