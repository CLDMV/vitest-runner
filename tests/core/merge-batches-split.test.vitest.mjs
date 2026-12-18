/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: /tests/core/merge-batches-split.test.vitest.mjs
 *	@Date: 2026-12-18T05:10:31-08:00 (1797599431)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-18T05:12:23-08:00 (1797599543)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *
 */

/**
 * @fileoverview The batched merge must not serialize one blob bigger than V8's
 * max string length (#228).
 *
 * `reduceBlobsInBatches` used to reduce every blob set to exactly one blob, so
 * a suite whose whole union of coverage doesn't fit in one string (V8 refuses
 * strings longer than ~512M characters, whatever the heap) failed the merge
 * with `Invalid string length`. The reducer now caps every blob it writes at
 * `splitBytes` by spreading the merged content over several blobs, and the
 * final `vitest --mergeReports` runs over that set.
 *
 * The big test here synthesizes ~600 MB of coverage across 100 blobs — past
 * the string limit, but with each 50-blob round still under it, so the failure
 * lands exactly where the incident did: the final round's single
 * serialization. The small tests pin the split behavior end to end against the
 * real fixture blobs and the real `vitest --mergeReports`.
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { resolveBin, run, runMergeReports } from "@cldmv/vitest-runner";
import { assertBlobShape, findVitestPackage, reduceBlobsInBatches, resolveMergeSplitBytes } from "../../src/core/merge-batches.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, "../..");
const FIXTURE = path.join(PKG_ROOT, "tests", "fixtures", "merge-batches");
const CONFIG = path.join(FIXTURE, "vitest.config.mjs");
const WORK = path.join(PKG_ROOT, "tmp", `merge-batches-split-tests-${process.pid}`);
const vitestBin = resolveBin(PKG_ROOT, "vitest", "vitest");
const vitestPkg = findVitestPackage(vitestBin);
const flatted = createRequire(path.join(PKG_ROOT, "package.json"))("flatted");

// ~600 MB of coverage in total: past V8's ~512M-character string limit, while
// each 50-blob round (~300 MB) stays under it — the incident's exact shape.
const BLOBS = 100;
const STATEMENTS = 44_000;
/** Serialized size of one synthetic blob's coverage, measured, not assumed. */
let blobBytes = 0;

/**
 * One istanbul file-coverage record with `statements` statements, each with a
 * deterministic hit count, so the merged output can be checked against it.
 * @param {string} filePath
 * @param {number} statements
 */
function syntheticFileCoverage(filePath, statements) {
	const statementMap = new Array(statements);
	const s = {};
	for (let i = 1; i <= statements; i++) {
		statementMap[i - 1] = { start: { line: i * 9999999, column: i * 9999999 }, end: { line: i * 9999999, column: i * 9999999 } };
		s[i] = (i % 7) + 1;
	}
	return { path: filePath, statementMap, fnMap: {}, f: {}, branchMap: {}, b: {}, s };
}

/** The total hit count `syntheticFileCoverage` gives a file. */
const expectedHits = (statements) => {
	let total = 0;
	for (let i = 1; i <= statements; i++) total += (i % 7) + 1;
	return total;
};

/**
 * Write `count` synthetic blobs, each covering one source file no other blob
 * touches, so the union is the plain sum of the blobs.
 * @param {string} dir
 * @param {number} count
 * @param {number} statements
 */
async function makeSyntheticBlobs(dir, count, statements) {
	await fs.mkdir(dir, { recursive: true });
	for (let b = 0; b < count; b++) {
		const source = `/synth/f${b}.mjs`;
		const content = flatted.stringify([vitestPkg.version, [], [], { [source]: syntheticFileCoverage(source, statements) }, 1, {}]);
		blobBytes = content.length;
		await fs.writeFile(path.join(dir, `blob-${String(b).padStart(3, "0")}.blob`), content);
	}
	return (await fs.readdir(dir)).sort().map((n) => path.join(dir, n));
}

/**
 * Run the fixture files with the blob reporter and leave the blobs in a directory.
 * @param {string} name
 * @returns {Promise<string>} blobs directory
 */
async function makeFixtureBlobs(name) {
	const blobsDir = path.join(WORK, name, "blobs");
	await run({
		cwd: FIXTURE,
		testDir: path.join(FIXTURE, "cases"),
		vitestConfig: CONFIG,
		vitestArgs: ["--coverage"],
		mergeReports: false,
		blobsDir,
		json: true,
		workers: 1,
		fsModuleCachePath: false,
		scratchDir: path.join(WORK, name, "run-scratch")
	});
	return blobsDir;
}

beforeAll(async () => {
	await fs.rm(WORK, { recursive: true, force: true });
	await fs.mkdir(WORK, { recursive: true });
});

afterAll(async () => {
	await fs.rm(WORK, { recursive: true, force: true });
});

describe("reduceBlobsInBatches — union past the string limit (#228)", () => {
	it("writes several bounded blobs instead of one string too long for V8", async () => {
		const blobFiles = await makeSyntheticBlobs(path.join(WORK, "big", "blobs"), BLOBS, STATEMENTS);
		expect(blobBytes * BLOBS).toBeGreaterThan(512 * 1024 * 1024);

		const result = await reduceBlobsInBatches({
			blobFiles,
			scratchDir: path.join(WORK, "big", "scratch"),
			batchSize: 50,
			vitestDir: vitestPkg.dir,
			vitestVersion: vitestPkg.version,
			cwd: PKG_ROOT,
			maxOldSpaceMb: 12_288
		});

		// Before the fix this died with `Invalid string length` in the final
		// round's single serialization.
		expect(result.ok).toBe(true);
		expect(result.rounds).toBe(2);
		expect(result.count).toBeGreaterThan(1);

		const dir = /** @type {string} */ (result.dir);
		const outputs = (await fs.readdir(dir)).sort().map((n) => path.join(dir, n));
		expect(outputs).toHaveLength(result.count);

		// Every written blob stays within the split cap.
		const splitBytes = resolveMergeSplitBytes(undefined, {});
		for (const file of outputs) {
			expect((await fs.stat(file)).size).toBeLessThanOrEqual(splitBytes);
		}

		// The union over the outputs is the union over the inputs: every source
		// file appears exactly once, with its own statements and hit counts.
		const seen = new Map();
		for (const file of outputs) {
			const blob = flatted.parse(await fs.readFile(file, "utf-8"));
			assertBlobShape(blob, vitestPkg.version, file);
			const coverage = /** @type {Record<string, any>} */ (blob[3]);
			for (const [source, fc] of Object.entries(coverage ?? {})) {
				expect(seen.has(source)).toBe(false);
				seen.set(source, fc);
			}
		}
		expect(seen.size).toBe(BLOBS);
		for (let b = 0; b < BLOBS; b++) {
			const fc = seen.get(`/synth/f${b}.mjs`);
			expect(fc).toBeDefined();
			expect(Object.keys(fc.s)).toHaveLength(STATEMENTS);
			expect(Object.values(fc.s).reduce((/** @type {number} */ a, /** @type {number} */ v) => a + v, 0)).toBe(expectedHits(STATEMENTS));
			expect(fc.statementMap).toHaveLength(STATEMENTS);
		}
	}, 900_000);
});

describe("runMergeReports — partitioned blobs merge to the same report", () => {
	it("a tiny split cap still produces the single merge's coverage", async () => {
		const blobsDir = await makeFixtureBlobs("fixture");
		const single = await runMergeReports(blobsDir, {
			cwd: FIXTURE,
			vitestBin,
			vitestConfig: CONFIG,
			quietOutput: true,
			batchSize: 0,
			extraCoverageArgs: [`--coverage.reportsDirectory=${path.join(WORK, "fixture", "coverage-single")}`]
		});
		const split = await runMergeReports(blobsDir, {
			cwd: FIXTURE,
			vitestBin,
			vitestConfig: CONFIG,
			quietOutput: true,
			batchSize: 2,
			// Far below the union of the fixture blobs: the reduction ends in
			// several blobs, and the final merge runs over all of them.
			splitBytes: 8192,
			extraCoverageArgs: [`--coverage.reportsDirectory=${path.join(WORK, "fixture", "coverage-split")}`]
		});

		expect(single.exitCode).toBe(0);
		expect(split.exitCode).toBe(0);
		// The reduction ends in several blobs (the union is past the tiny cap),
		// and the final merge runs over all of them.
		expect(split.output).toContain("Reduced");
		expect(split.output).not.toMatch(/to 1 in \d+ round/);
		const readJson = async (dir, file) => JSON.parse(await fs.readFile(path.join(dir, file), "utf-8"));
		expect(await readJson(path.join(WORK, "fixture", "coverage-split"), "coverage-final.json")).toEqual(
			await readJson(path.join(WORK, "fixture", "coverage-single"), "coverage-final.json")
		);
	}, 300_000);
});

describe("reduceBlobsInBatches — splitBytes knob", () => {
	it("0 disables splitting: one blob whatever the union weighs", async () => {
		const blobFiles = await makeSyntheticBlobs(path.join(WORK, "nolist", "blobs"), 4, 25_000);
		const result = await reduceBlobsInBatches({
			blobFiles,
			scratchDir: path.join(WORK, "nolist", "scratch"),
			batchSize: 2,
			splitBytes: 0,
			vitestDir: vitestPkg.dir,
			vitestVersion: vitestPkg.version,
			cwd: PKG_ROOT,
			maxOldSpaceMb: 4096
		});
		expect(result).toMatchObject({ ok: true, rounds: 2, count: 1 });
		expect(await fs.readdir(/** @type {string} */ (result.dir))).toEqual(["merged-0.blob"]);
	}, 300_000);

	it("a small cap spreads the union over several blobs, without merging forever", async () => {
		const blobFiles = await makeSyntheticBlobs(path.join(WORK, "small-cap", "blobs"), 4, 25_000);
		const lines = [];
		const result = await reduceBlobsInBatches({
			blobFiles,
			scratchDir: path.join(WORK, "small-cap", "scratch"),
			batchSize: 2,
			splitBytes: 512 * 1024,
			vitestDir: vitestPkg.dir,
			vitestVersion: vitestPkg.version,
			cwd: PKG_ROOT,
			maxOldSpaceMb: 4096,
			progress: (msg) => lines.push(msg)
		});
		// Each pair of blobs merges to a union past the cap, so the round ends
		// with more blobs than it started with: the guard stops there instead
		// of looping.
		expect(result.ok).toBe(true);
		expect(result.count).toBeGreaterThanOrEqual(4);
		expect(await fs.readdir(/** @type {string} */ (result.dir))).toHaveLength(result.count);
	}, 300_000);
});

describe("resolveMergeSplitBytes", () => {
	it("defaults to DEFAULT_MERGE_SPLIT_BYTES", () => {
		expect(resolveMergeSplitBytes(undefined, {})).toBe(256 * 1024 * 1024);
	});
	it("reads VITEST_MERGE_SPLIT_BYTES, and the option wins over it", () => {
		expect(resolveMergeSplitBytes(undefined, { VITEST_MERGE_SPLIT_BYTES: "1048576" })).toBe(1048576);
		expect(resolveMergeSplitBytes(2_000_000, { VITEST_MERGE_SPLIT_BYTES: "1048576" })).toBe(2_000_000);
	});
	it("treats 0 as off, raises tiny values to the floor, ignores junk", () => {
		expect(resolveMergeSplitBytes(0, {})).toBe(0);
		expect(resolveMergeSplitBytes(100, {})).toBe(4096);
		expect(resolveMergeSplitBytes("abc", {})).toBe(256 * 1024 * 1024);
	});
});
