/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/core/merge-batches-split.test.vitest.mjs
 *	@Date: 2026-12-18T05:10:31-08:00 (1797599431)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-20T11:45:23-08:00 (1797795923)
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
 * `split` by spreading the merged content over several blobs, and the
 * final `vitest --mergeReports` runs over that set.
 *
 * The big test here synthesizes a union of coverage across 20 blobs that is
 * past the string limit in total, while each 10-blob round stays under it, so
 * the failure lands exactly where the incident did: the final round's single
 * serialization. Only the `runMergeReports` row runs end to end on real
 * fixture blobs and the real `vitest --mergeReports`; the other merge rows
 * use synthetic blobs and call the reducers directly. They pin: the cap's
 * unit
 * (characters, UTF-16 code units, not bytes), the post-serialize size check
 * that re-splits a blob whose parts only weigh over the cap together (pinned
 * against 20,000 tiny records), the parts that end up alone in their own blob,
 * the packer's fullest-bin choice, and part identification by presence — a
 * falsy record still counts.
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { resolveBin, run, runMergeReports, stripAnsi } from "@cldmv/vitest-runner";
import {
	MAX_MERGE_SPLIT,
	assertBlobShape,
	findVitestPackage,
	loadBlobLibraries,
	reduceBlobFiles,
	reduceBlobsInBatches,
	resolveMergeSplit
} from "../../src/core/merge-batches.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, "../..");
const FIXTURE = path.join(PKG_ROOT, "tests", "fixtures", "merge-batches");
const CONFIG = path.join(FIXTURE, "vitest.config.mjs");
const WORK = path.join(PKG_ROOT, "tmp", `merge-batches-split-tests-${process.pid}`);
const vitestBin = resolveBin(PKG_ROOT, "vitest", "vitest");
const vitestPkg = findVitestPackage(vitestBin);
const flatted = createRequire(path.join(PKG_ROOT, "package.json"))("flatted");
/** @type {{ createCoverageMap: Function } | null} */
let libCoverage;

// The union of coverage is past V8's ~512M-character string limit in total,
// while each 10-blob round stays under it — the incident's exact shape.
const BLOBS = 20;
const STATEMENTS = 240_000;
/** Serialized size of one synthetic blob's coverage, measured, not assumed. */
let blobChars = 0;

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
 * touches (so the coverage union is the plain sum of the blobs) and carrying
 * its own test-file record, run error and module graph (so the split's spread
 * of those riders can be checked too).
 * @param {string} dir
 * @param {number} count
 * @param {number} statements
 */
async function makeSyntheticBlobs(dir, count, statements) {
	await fs.mkdir(dir, { recursive: true });
	for (let b = 0; b < count; b++) {
		const source = `/synth/f${b}.mjs`;
		const files = [{ filepath: `/test/t${b}.test.vitest.mjs` }];
		const errors = [{ message: `error ${b}` }];
		const envModules = { p: { environments: { ssr: { idTable: [`/mod/${b}`], modules: [[0, 0, 0, []]] } }, external: [] } };
		const content = flatted.stringify([
			vitestPkg.version,
			files,
			errors,
			{ [source]: syntheticFileCoverage(source, statements) },
			1,
			envModules
		]);
		blobChars = content.length;
		await fs.writeFile(path.join(dir, `blob-${String(b).padStart(3, "0")}.blob`), content);
	}
	return (await fs.readdir(dir)).sort().map((n) => path.join(dir, n));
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
 * Merge `inputs` into one blob with no cap and return the parsed content, so a
 * split set's union can be compared against the unsplit merge's.
 * @param {string[]} inputs
 * @param {string} output
 * @returns {Promise<unknown[]>} the parsed 6-field blob
 */
async function unsplitMerge(inputs, output) {
	const { outputs } = await reduceBlobFiles({ inputs, output, expectedVersion: vitestPkg.version, flatted, libCoverage, split: 0 });
	return flatted.parse(await fs.readFile(outputs[0], "utf-8"));
}

/** A blob's content with its list fields order-normalized, for whole-blob comparison. */
const normalizeBlob = (blob) => ({
	version: blob[0],
	files: [...blob[1]].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
	errors: [...blob[2]].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
	coverage: blob[3] ?? {},
	executionTime: blob[4],
	environmentModules: blob[5]
});

/**
 * Run the fixture files with the blob reporter and leave the blobs in a directory.
 * @param {string} name
 * @param {string} [testDir] - Fixture subdirectory to run (default `cases`).
 * @returns {Promise<string>} blobs directory
 */
async function makeFixtureBlobs(name, testDir = path.join(FIXTURE, "cases")) {
	const blobsDir = path.join(WORK, name, "blobs");
	await run({
		cwd: FIXTURE,
		testDir,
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
	libCoverage = (await loadBlobLibraries(vitestPkg.dir)).libCoverage;
});

afterAll(async () => {
	await fs.rm(WORK, { recursive: true, force: true });
});

describe("reduceBlobsInBatches — union past the string limit (#228)", () => {
	it("writes several bounded blobs instead of one string too long for V8", async () => {
		const blobFiles = await makeSyntheticBlobs(path.join(WORK, "big", "blobs"), BLOBS, STATEMENTS);
		expect(blobChars * BLOBS).toBeGreaterThan(512 * 1024 * 1024);

		const result = await reduceBlobsInBatches({
			blobFiles,
			scratchDir: path.join(WORK, "big", "scratch"),
			batchSize: 10,
			vitestDir: vitestPkg.dir,
			vitestVersion: vitestPkg.version,
			cwd: PKG_ROOT,
			maxOldSpaceMb: 8192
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
		const split = resolveMergeSplit(undefined, {});
		for (const file of outputs) {
			expect((await fs.stat(file)).size).toBeLessThanOrEqual(split);
		}

		// The union over the outputs is the union over the inputs: every source
		// file appears exactly once, with its own statements and hit counts —
		// and the test files, errors and module graphs are all there too.
		const seen = new Map();
		const seenFiles = [];
		const seenErrors = [];
		const seenModules = [];
		for (const file of outputs) {
			const blob = flatted.parse(await fs.readFile(file, "utf-8"));
			assertBlobShape(blob, vitestPkg.version, file);
			const coverage = /** @type {Record<string, any>} */ (blob[3]);
			for (const [source, fc] of Object.entries(coverage ?? {})) {
				expect(seen.has(source)).toBe(false);
				seen.set(source, fc);
			}
			seenFiles.push(...blob[1]);
			seenErrors.push(...blob[2]);
			for (const project of Object.values(/** @type {Record<string, any>} */ (blob[5]))) {
				for (const graph of Object.values(project.environments)) for (const id of graph.idTable) seenModules.push(id);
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
		expect(seenFiles.map((f) => f.filepath).sort()).toEqual(Array.from({ length: BLOBS }, (_, b) => `/test/t${b}.test.vitest.mjs`).sort());
		expect(seenErrors.map((e) => e.message).sort()).toEqual(Array.from({ length: BLOBS }, (_, b) => `error ${b}`).sort());
		expect(seenModules.sort()).toEqual(Array.from({ length: BLOBS }, (_, b) => `/mod/${b}`).sort());
	}, 900_000);
});

describe("reduceBlobsInBatches — every blob under the cap when no part alone is over it", () => {
	it("a large module graph and a large source file don't share a blob over the cap", async () => {
		const split = 1024 * 1024;
		// A module graph whose serialized form alone weighs about as much as a
		// whole source file's coverage...
		const idTable = Array.from({ length: 5_000 }, (_, i) => `/mod/${"x".repeat(100)}/${String(i).padStart(5, "0")}`);
		const graph = { p: { environments: { ssr: { idTable, modules: idTable.map((_, i) => [i, i, i, []]) } }, external: [] } };
		const graphChars = flatted.stringify(graph).length;
		// ...and a source file whose coverage weighs about as much: together
		// past the cap, though each part alone is under it.
		const big = syntheticFileCoverage("/synth/big.mjs", 5_000);
		const bigChars = flatted.stringify({ "/synth/big.mjs": big }).length;
		const small = syntheticFileCoverage("/synth/small.mjs", 200);
		expect(graphChars + bigChars).toBeGreaterThan(split);

		const dir = path.join(WORK, "graph-and-file", "blobs");
		await fs.mkdir(dir, { recursive: true });
		const make = (name, coverage, modules) =>
			fs.writeFile(path.join(dir, name), flatted.stringify([vitestPkg.version, [], [], coverage, 0, modules]));
		await make("0-graph.blob", undefined, graph);
		await make("1-big.blob", { "/synth/big.mjs": big }, {});
		await make("2-small.blob", { "/synth/small.mjs": small }, {});
		const blobFiles = (await fs.readdir(dir)).sort().map((n) => path.join(dir, n));

		const result = await reduceBlobsInBatches({
			blobFiles,
			scratchDir: path.join(WORK, "graph-and-file", "scratch"),
			// Below the blob count, so the blobs are actually reduced.
			batchSize: 2,
			split,
			vitestDir: vitestPkg.dir,
			vitestVersion: vitestPkg.version,
			cwd: PKG_ROOT,
			maxOldSpaceMb: 2048
		});
		expect(result.ok).toBe(true);
		const outDir = /** @type {string} */ (result.dir);
		const outputs = (await fs.readdir(outDir)).sort().map((n) => path.join(outDir, n));
		// Blob 0 used to carry the module graph whole and the largest source
		// file with it — over the cap with no single part over it.
		for (const file of outputs) expect((await fs.stat(file)).size).toBeLessThanOrEqual(split);

		// The union over the outputs is the union over the inputs: both source
		// files with their own statements, and the graph whole on one blob.
		const seen = new Map();
		let seenModuleIds = 0;
		for (const file of outputs) {
			const blob = flatted.parse(await fs.readFile(file, "utf-8"));
			assertBlobShape(blob, vitestPkg.version, file);
			for (const [source, fc] of Object.entries(/** @type {Record<string, any>} */ (blob[3] ?? {}))) {
				expect(seen.has(source)).toBe(false);
				seen.set(source, fc);
			}
			for (const project of Object.values(/** @type {Record<string, any>} */ (blob[5]))) {
				for (const g of Object.values(project.environments)) seenModuleIds += g.idTable.length;
			}
		}
		expect([...seen.keys()].sort()).toEqual(["/synth/big.mjs", "/synth/small.mjs"]);
		expect(seen.get("/synth/big.mjs").statementMap).toHaveLength(5_000);
		expect(Object.values(seen.get("/synth/big.mjs").s).reduce((/** @type {number} */ a, /** @type {number} */ v) => a + v, 0)).toBe(
			expectedHits(5_000)
		);
		expect(seenModuleIds).toBe(5_000);
	}, 60_000);

	it("parts under the cap pack several to a blob, every blob under the cap", async () => {
		const dir = path.join(WORK, "packed", "blobs");
		// Four coverage parts of different sizes, written SMALLEST first: the
		// packer sorts biggest first, so the parts must not arrive pre-sorted.
		// The packer packs into 0.75 × the cap (PACK_TARGET_RATIO), and the
		// parts are measured with the key each record rides under — with it,
		// the biggest and third-biggest together (248,009) just top the pack
		// target (247,959), so they can't share a blob: the packer ends with
		// {p0, p3} and {p1, p2} — exactly 2 blobs, each under the cap.
		const statements = [1_200, 1_000, 800, 600];
		const sources = statements.map((_, i) => `/synth/p${i}.mjs`);
		const coverages = sources.map((source, i) => syntheticFileCoverage(source, statements[i]));
		const sizes = coverages.map((fc) => flatted.stringify(fc).length);
		expect(sizes[0]).toBeGreaterThan(sizes[1]);
		expect(sizes[1]).toBeGreaterThan(sizes[2]);
		expect(sizes[2]).toBeGreaterThan(sizes[3]);
		expect(sizes[1] + sizes[3]).toBeGreaterThan(sizes[0]);
		const split = Math.ceil((sizes[0] + sizes[2]) / 0.75);
		const inputs = [];
		// Smallest first, so the coverage map's insertion order (which
		// coverageMap.files() keeps) is ascending, not the packer's order.
		for (let i = statements.length - 1; i >= 0; i--) {
			inputs.push(
				await writeBlob(dir, `${i}.blob`, {
					files: [{ filepath: `/test/t${i}.test.vitest.mjs` }],
					errors: [{ message: `error ${i}` }],
					coverage: { [sources[i]]: coverages[i] },
					modules: { p: { environments: { ssr: { idTable: [`/mod/${i}`], modules: [[0, 0, 0, []]] } }, external: [] } }
				})
			);
		}
		const { outputs } = await reduceBlobFiles({
			inputs,
			output: path.join(WORK, "packed", "merged.blob"),
			expectedVersion: vitestPkg.version,
			flatted,
			libCoverage,
			split
		});
		expect(outputs).toHaveLength(2);
		for (const file of outputs) {
			const content = await fs.readFile(file, "utf-8");
			expect(content.length).toBeLessThanOrEqual(split);
		}
		// And the pairing is the measured-with-key one: the biggest part with
		// the smallest, the two middle ones together.
		const pairings = [];
		for (const file of outputs) {
			const blob = /** @type {unknown[]} */ (flatted.parse(await fs.readFile(file, "utf-8")));
			pairings.push(
				Object.keys(/** @type {Record<string, any>} */ (blob[3] ?? {}))
					.sort()
					.join(",")
			);
		}
		expect(pairings.sort()).toEqual(["/synth/p0.mjs,/synth/p3.mjs", "/synth/p1.mjs,/synth/p2.mjs"]);

		// The union over the outputs is the union over the inputs.
		const seen = new Map();
		const seenFiles = [];
		const seenErrors = [];
		const seenModules = [];
		for (const file of outputs) {
			const blob = flatted.parse(await fs.readFile(file, "utf-8"));
			assertBlobShape(blob, vitestPkg.version, file);
			for (const [source, fc] of Object.entries(/** @type {Record<string, any>} */ (blob[3] ?? {}))) {
				expect(seen.has(source)).toBe(false);
				seen.set(source, fc);
			}
			seenFiles.push(...blob[1]);
			seenErrors.push(...blob[2]);
			for (const project of Object.values(/** @type {Record<string, any>} */ (blob[5]))) {
				for (const graph of Object.values(project.environments)) for (const id of graph.idTable) seenModules.push(id);
			}
		}
		expect(seen.size).toBe(4);
		for (let i = 0; i < 4; i++) {
			const fc = seen.get(sources[i]);
			expect(fc).toBeDefined();
			expect(Object.values(fc.s).reduce((/** @type {number} */ a, /** @type {number} */ v) => a + v, 0)).toBe(expectedHits(statements[i]));
			expect(fc.statementMap).toHaveLength(statements[i]);
		}
		expect(seenFiles.map((f) => f.filepath).sort()).toEqual(sources.map((_, i) => `/test/t${i}.test.vitest.mjs`).sort());
		expect(seenErrors.map((e) => e.message).sort()).toEqual(sources.map((_, i) => `error ${i}`).sort());
		expect(seenModules.sort()).toEqual(sources.map((_, i) => `/mod/${i}`).sort());
	});

	it("a bin whose parts weigh under the pack target but serialize over the cap is re-packed under it", async () => {
		const split = 50_000;
		const dir = path.join(WORK, "repack", "blobs");
		// 20,000 tiny test-file records: packed by measured size they fill bins
		// of up to 37,500 characters (0.75 × the cap), but serialized together
		// flatted's per-record references weigh far more — past the cap. The
		// post-serialize check re-packs such a bin with a target lowered by the
		// measured inflation, so every blob it writes stays under the cap.
		const files = Array.from({ length: 20_000 }, (_, i) => `t${i}`);
		const inputs = [await writeBlob(dir, "0.blob", { files })];
		const { outputs } = await reduceBlobFiles({
			inputs,
			output: path.join(WORK, "repack", "merged.blob"),
			expectedVersion: vitestPkg.version,
			flatted,
			libCoverage,
			split
		});
		expect(outputs.length).toBeGreaterThan(1);
		let over = 0;
		for (const file of outputs) {
			const content = await fs.readFile(file, "utf-8");
			if (content.length > split) over++;
			expect(content.length).toBeLessThanOrEqual(split);
		}
		expect(over).toBe(0);
		// And the union over the outputs is the unsplit merge's union: all
		// 20,000 records, once each.
		const union = await unsplitMerge(outputs, path.join(WORK, "repack", "union.blob"));
		const expected = await unsplitMerge(inputs, path.join(WORK, "repack", "unsplit.blob"));
		expect(normalizeBlob(/** @type {unknown[]} */ (union))).toEqual(normalizeBlob(/** @type {unknown[]} */ (expected)));
	}, 120_000);
});

describe("runMergeReports — partitioned blobs merge to the same report", () => {
	it("a tiny split cap still produces the single merge's report, failing tests included", async () => {
		// Green blobs plus the failing file's blob, without re-running the green
		// files — same shape as the failing-merge case.
		const greenBlobs = await makeFixtureBlobs("fixture");
		const redBlobs = await makeFixtureBlobs("fixture-red", path.join(FIXTURE, "red"));
		const blobsDir = path.join(WORK, "fixture", "mixed-blobs");
		await fs.mkdir(blobsDir, { recursive: true });
		for (const name of await fs.readdir(greenBlobs)) await fs.copyFile(path.join(greenBlobs, name), path.join(blobsDir, name));
		for (const name of await fs.readdir(redBlobs)) await fs.copyFile(path.join(redBlobs, name), path.join(blobsDir, `red-${name}`));

		const merge = async (coverageName, extra) =>
			runMergeReports(blobsDir, {
				cwd: FIXTURE,
				vitestBin,
				vitestConfig: CONFIG,
				quietOutput: true,
				extraCoverageArgs: [`--coverage.reportsDirectory=${path.join(WORK, "fixture", coverageName)}`],
				...extra
			});
		const single = await merge("coverage-single", { batchSize: 0 });
		const split = await merge("coverage-split", {
			batchSize: 2,
			// Far below the union of the fixture blobs: the reduction ends in
			// several blobs, and the final merge runs over all of them.
			split: 8192
		});

		expect(single.exitCode).toBe(1);
		expect(split.exitCode).toBe(1);
		// The reduction ends in several blobs (the union is past the tiny cap),
		// and the final merge runs over all of them.
		expect(split.output).toContain("Reduced");
		expect(split.output).not.toMatch(/to 1 in \d+ round/);
		// The test files and failures survive the split: the summary counts
		// match the single merge's.
		const countLines = (output) =>
			stripAnsi(output)
				.split("\n")
				.map((l) => l.trim())
				.filter((l) => /^(Test Files|Tests)\s/.test(l));
		expect(countLines(split.output)).toEqual(countLines(single.output));
		const readJson = async (dir, file) => JSON.parse(await fs.readFile(path.join(dir, file), "utf-8"));
		expect(await readJson(path.join(WORK, "fixture", "coverage-split"), "coverage-final.json")).toEqual(
			await readJson(path.join(WORK, "fixture", "coverage-single"), "coverage-final.json")
		);
	}, 300_000);
});

describe("reduceBlobsInBatches — split knob", () => {
	it("0 disables splitting: one blob whatever the union weighs", async () => {
		const blobFiles = await makeSyntheticBlobs(path.join(WORK, "nolist", "blobs"), 4, 25_000);
		const result = await reduceBlobsInBatches({
			blobFiles,
			scratchDir: path.join(WORK, "nolist", "scratch"),
			batchSize: 2,
			split: 0,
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
		const split = 512 * 1024;
		const result = await reduceBlobsInBatches({
			blobFiles,
			scratchDir: path.join(WORK, "small-cap", "scratch"),
			batchSize: 2,
			split,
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
		const outputs = (await fs.readdir(/** @type {string} */ (result.dir)))
			.sort()
			.map((n) => path.join(/** @type {string} */ (result.dir), n));
		expect(outputs).toHaveLength(result.count);
		// Every blob is under the cap unless the one carrying only that part
		// weighs more than the cap with it — here each blob's coverage is far
		// over the cap, so each must ride alone.
		for (const file of outputs) {
			const content = await fs.readFile(file, "utf-8");
			if (content.length > split) {
				const blob = flatted.parse(content);
				expect(Object.keys(/** @type {Record<string, any>} */ (blob[3] ?? {}))).toHaveLength(1);
			}
		}
		// And the union over the outputs is the unsplit merge's union.
		const union = await unsplitMerge(outputs, path.join(WORK, "small-cap", "union.blob"));
		const expected = await unsplitMerge(blobFiles, path.join(WORK, "small-cap", "unsplit.blob"));
		expect(normalizeBlob(/** @type {unknown[]} */ (union))).toEqual(normalizeBlob(/** @type {unknown[]} */ (expected)));
	}, 300_000);
});

describe("reduceBlobsInBatches — a lone leftover input is copied through unchanged", () => {
	it("an over-cap multi-part blob rides a non-final round as its own bytes", async () => {
		const split = 4096;
		const packTarget = split * 0.75;
		const dir = path.join(WORK, "lone-leftover", "blobs");
		const source = (/** @type {number} */ i) => `/${"x".repeat(1100)}-${i}.mjs`;
		// Two blobs whose coverage parts weigh past the pack target together:
		// their batch's helper spreads the pair over two blobs. The third blob
		// carries two coverage parts that weigh past the cap together — over
		// the cap, and more than one part, so a helper run would re-serialize
		// and spread it too. In a non-final round the third blob is the only
		// input left in its batch, so it is copied through unchanged.
		const record = (/** @type {number} */ i) => syntheticFileCoverage(source(i), 1);
		const inputs = [
			await writeBlob(dir, "0.blob", { coverage: { [source(0)]: record(0) } }),
			await writeBlob(dir, "1.blob", { coverage: { [source(1)]: record(1) } }),
			await writeBlob(dir, "2.blob", { coverage: { [source(2)]: record(2), [source(3)]: record(3) } })
		];
		const partChars = flatted.stringify({ [source(0)]: record(0) }).length;
		expect(2 * partChars).toBeGreaterThan(packTarget);
		const thirdContent = await fs.readFile(inputs[2], "utf-8");
		expect(thirdContent.length).toBeGreaterThan(split);

		const result = await reduceBlobsInBatches({
			blobFiles: inputs,
			scratchDir: path.join(WORK, "lone-leftover", "scratch"),
			batchSize: 2,
			split,
			vitestDir: vitestPkg.dir,
			vitestVersion: vitestPkg.version,
			cwd: PKG_ROOT,
			maxOldSpaceMb: 2048
		});
		// The first batch spread into two blobs, so the round ended with three
		// — no progress — and its set is the result, the copied third blob
		// included.
		expect(result).toMatchObject({ ok: true, rounds: 1, count: 3 });
		const outDir = /** @type {string} */ (result.dir);
		const outputs = (await fs.readdir(outDir)).sort().map((n) => path.join(outDir, n));
		expect(outputs).toHaveLength(3);
		// The third blob's output is byte-identical to its input, however far
		// over the cap it weighs: the copy is the pass-through the final merge
		// unions again.
		const outputContents = await Promise.all(outputs.map((file) => fs.readFile(file, "utf-8")));
		expect(outputContents).toContain(thirdContent);
		const copied = outputContents.find((content) => content === thirdContent);
		expect(/** @type {string} */ (copied).length).toBeGreaterThan(split);
	}, 60_000);
});

describe("reduceBlobFiles — the cap's unit, its post-write check, and what rides alone", () => {
	it("the cap counts characters: a non-ASCII path fits under it while its bytes don't", async () => {
		const split = 4096;
		const dir = path.join(WORK, "non-ascii", "blobs");
		const source = (/** @type {number} */ i) => `/${"ü".repeat(1200)}-${i}.mjs`;
		const inputs = [
			await writeBlob(dir, "0.blob", { coverage: { [source(0)]: syntheticFileCoverage(source(0), 10) } }),
			await writeBlob(dir, "1.blob", { coverage: { [source(1)]: syntheticFileCoverage(source(1), 10) } })
		];
		const { outputs } = await reduceBlobFiles({
			inputs,
			output: path.join(WORK, "non-ascii", "merged.blob"),
			expectedVersion: vitestPkg.version,
			flatted,
			libCoverage,
			split
		});
		// Measured with their keys, each part is over the pack target: the two
		// coverage records don't share a blob, and the empty module-graph
		// rider gets a small one of its own.
		expect(outputs).toHaveLength(3);
		for (const file of outputs) {
			const content = await fs.readFile(file, "utf-8");
			// The cap counts characters (UTF-16 code units), not bytes…
			expect(content.length).toBeLessThanOrEqual(split);
			// …and the bytes really do differ here: a coverage blob is over the
			// cap on disk, where each ü is two UTF-8 bytes. A byte-based check
			// would reject these blobs; the character check accepts them. (The
			// graphs-rider blob carries no non-ASCII path, so only coverage
			// blobs are checked on disk.)
			const blob = /** @type {unknown[]} */ (flatted.parse(content));
			if (Object.keys(/** @type {Record<string, any>} */ (blob[3] ?? {})).length > 0) {
				expect((await fs.stat(file)).size).toBeGreaterThan(split);
			}
		}
		const union = await unsplitMerge(outputs, path.join(WORK, "non-ascii", "union.blob"));
		const expected = await unsplitMerge(inputs, path.join(WORK, "non-ascii", "unsplit.blob"));
		expect(normalizeBlob(/** @type {unknown[]} */ (union))).toEqual(normalizeBlob(/** @type {unknown[]} */ (expected)));
	});

	it("small non-ASCII parts fit one blob by characters but not by bytes", async () => {
		const split = 4096;
		const packTarget = split * 0.75;
		const dir = path.join(WORK, "non-ascii-packed", "blobs");
		const source = (/** @type {number} */ i) => `/${"ü".repeat(550)}-${i}.mjs`;
		const record = (/** @type {number} */ i) => syntheticFileCoverage(source(i), 1);
		// Two coverage parts whose total, in characters (UTF-16 code units)
		// with their keys, is under the pack target, while in bytes (each ü is
		// two UTF-8 bytes on disk) it is past it. The fast path and the cap
		// check count characters, so the merge writes one blob; counting
		// bytes would send it down the split path and spread the parts over
		// two.
		const charSizes = [0, 1].map((i) => flatted.stringify({ [source(i)]: record(i) }).length);
		const byteSizes = [0, 1].map((i) => Buffer.byteLength(flatted.stringify({ [source(i)]: record(i) })));
		expect(charSizes[0] + charSizes[1]).toBeLessThanOrEqual(packTarget);
		expect(byteSizes[0] + byteSizes[1]).toBeGreaterThan(packTarget);
		const inputs = [
			await writeBlob(dir, "0.blob", { coverage: { [source(0)]: record(0) } }),
			await writeBlob(dir, "1.blob", { coverage: { [source(1)]: record(1) } })
		];
		const { outputs } = await reduceBlobFiles({
			inputs,
			output: path.join(WORK, "non-ascii-packed", "merged.blob"),
			expectedVersion: vitestPkg.version,
			flatted,
			libCoverage,
			split
		});
		// One blob by characters; counting bytes would spread it over two.
		expect(outputs).toHaveLength(1);
	});

	it("long paths weigh past the pack target together, so they end in two blobs, each under the cap", async () => {
		const split = 128 * 1024;
		const packTarget = split * 0.75;
		const dir = path.join(WORK, "long-paths", "blobs");
		const source = (/** @type {number} */ i) => `/${"s".repeat(13990)}-${i}.mjs`;
		const inputs = [];
		for (let i = 0; i < 5; i++)
			inputs.push(await writeBlob(dir, `${i}.blob`, { coverage: { [source(i)]: syntheticFileCoverage(source(i), 10) } }));
		// A part is the record under the key it rides in, so each of the five
		// ~14,000-character paths measures about twice the record alone.
		// Three such parts fit the pack target together and four don't, so
		// five paths don't end packed onto one blob whose weight only shows
		// once serialized: they end in exactly two blobs, every one under the
		// cap. (What the key contributes to a part's measured size is pinned
		// by merge-batches-key-measure.test.vitest.mjs.)
		const partChars = flatted.stringify({ [source(0)]: syntheticFileCoverage(source(0), 10) }).length;
		expect(3 * partChars).toBeLessThanOrEqual(packTarget);
		expect(4 * partChars).toBeGreaterThan(packTarget);
		const { outputs } = await reduceBlobFiles({
			inputs,
			output: path.join(WORK, "long-paths", "merged.blob"),
			expectedVersion: vitestPkg.version,
			flatted,
			libCoverage,
			split
		});
		expect(outputs).toHaveLength(2);
		for (const file of outputs) {
			const content = await fs.readFile(file, "utf-8");
			expect(content.length).toBeLessThanOrEqual(split);
		}
		const union = await unsplitMerge(outputs, path.join(WORK, "long-paths", "union.blob"));
		const expected = await unsplitMerge(inputs, path.join(WORK, "long-paths", "unsplit.blob"));
		expect(normalizeBlob(/** @type {unknown[]} */ (union))).toEqual(normalizeBlob(/** @type {unknown[]} */ (expected)));
	});

	it("a test-file record heavier than the cap ends up alone in its own blob", async () => {
		const split = 64 * 1024;
		const dir = path.join(WORK, "big-test-file", "blobs");
		const bigRecord = { filepath: "/test/big.test.vitest.mjs", name: "x".repeat(70_000) };
		const inputs = [
			await writeBlob(dir, "0.blob", { files: [bigRecord], coverage: { "/synth/a.mjs": syntheticFileCoverage("/synth/a.mjs", 50) } }),
			await writeBlob(dir, "1.blob", { coverage: { "/synth/b.mjs": syntheticFileCoverage("/synth/b.mjs", 50) } }),
			await writeBlob(dir, "2.blob", { coverage: { "/synth/c.mjs": syntheticFileCoverage("/synth/c.mjs", 50) } }),
			await writeBlob(dir, "3.blob", { coverage: { "/synth/d.mjs": syntheticFileCoverage("/synth/d.mjs", 50) } })
		];
		const { outputs } = await reduceBlobFiles({
			inputs,
			output: path.join(WORK, "big-test-file", "merged.blob"),
			expectedVersion: vitestPkg.version,
			flatted,
			libCoverage,
			split
		});
		// The record alone outweighs the cap: its blob is the one exception,
		// and nothing — no coverage, no error — rides on it.
		let oversize = 0;
		for (const file of outputs) {
			const content = await fs.readFile(file, "utf-8");
			const blob = /** @type {unknown[]} */ (flatted.parse(content));
			if (content.length > split) {
				oversize++;
				expect(blob[1]).toHaveLength(1);
				expect(/** @type {any} */ (blob[1])[0].name).toHaveLength(70_000);
				expect(blob[2]).toEqual([]);
				expect(blob[3] ?? {}).toEqual({});
			}
		}
		expect(oversize).toBe(1);
		const union = await unsplitMerge(outputs, path.join(WORK, "big-test-file", "union.blob"));
		const expected = await unsplitMerge(inputs, path.join(WORK, "big-test-file", "unsplit.blob"));
		expect(normalizeBlob(/** @type {unknown[]} */ (union))).toEqual(normalizeBlob(/** @type {unknown[]} */ (expected)));
	});

	it("an error record heavier than the cap ends up alone in its own blob", async () => {
		const split = 64 * 1024;
		const dir = path.join(WORK, "big-error", "blobs");
		const inputs = [
			await writeBlob(dir, "0.blob", { errors: [{ message: "x".repeat(70_000) }] }),
			await writeBlob(dir, "1.blob", { coverage: { "/synth/a.mjs": syntheticFileCoverage("/synth/a.mjs", 50) } }),
			await writeBlob(dir, "2.blob", { coverage: { "/synth/b.mjs": syntheticFileCoverage("/synth/b.mjs", 50) } }),
			await writeBlob(dir, "3.blob", { coverage: { "/synth/c.mjs": syntheticFileCoverage("/synth/c.mjs", 50) } })
		];
		const { outputs } = await reduceBlobFiles({
			inputs,
			output: path.join(WORK, "big-error", "merged.blob"),
			expectedVersion: vitestPkg.version,
			flatted,
			libCoverage,
			split
		});
		let oversize = 0;
		for (const file of outputs) {
			const content = await fs.readFile(file, "utf-8");
			const blob = /** @type {unknown[]} */ (flatted.parse(content));
			if (content.length > split) {
				oversize++;
				expect(blob[2]).toHaveLength(1);
				expect(/** @type {any} */ (blob[2])[0].message).toHaveLength(70_000);
				expect(blob[1]).toEqual([]);
				expect(blob[3] ?? {}).toEqual({});
			}
		}
		expect(oversize).toBe(1);
		const union = await unsplitMerge(outputs, path.join(WORK, "big-error", "union.blob"));
		const expected = await unsplitMerge(inputs, path.join(WORK, "big-error", "unsplit.blob"));
		expect(normalizeBlob(/** @type {unknown[]} */ (union))).toEqual(normalizeBlob(/** @type {unknown[]} */ (expected)));
	});

	it("a source file's coverage heavier than the cap ends up alone in its own blob", async () => {
		const split = 64 * 1024;
		const dir = path.join(WORK, "big-coverage", "blobs");
		const big = syntheticFileCoverage("/synth/big.mjs", 800);
		expect(flatted.stringify(big).length).toBeGreaterThan(split);
		const inputs = [
			await writeBlob(dir, "0.blob", { coverage: { "/synth/big.mjs": big } }),
			await writeBlob(dir, "1.blob", { coverage: { "/synth/small.mjs": syntheticFileCoverage("/synth/small.mjs", 50) } })
		];
		const { outputs } = await reduceBlobFiles({
			inputs,
			output: path.join(WORK, "big-coverage", "merged.blob"),
			expectedVersion: vitestPkg.version,
			flatted,
			libCoverage,
			split
		});
		expect(outputs).toHaveLength(2);
		let sawBig = false;
		for (const file of outputs) {
			const content = await fs.readFile(file, "utf-8");
			const blob = /** @type {unknown[]} */ (flatted.parse(content));
			const coverage = /** @type {Record<string, any>} */ (blob[3] ?? {});
			if (content.length > split) {
				sawBig = true;
				// Over the cap, and nothing else on the blob.
				expect(Object.keys(coverage)).toEqual(["/synth/big.mjs"]);
			} else {
				expect(Object.keys(coverage)).toEqual(["/synth/small.mjs"]);
			}
		}
		expect(sawBig).toBe(true);
		const union = await unsplitMerge(outputs, path.join(WORK, "big-coverage", "union.blob"));
		const expected = await unsplitMerge(inputs, path.join(WORK, "big-coverage", "unsplit.blob"));
		expect(normalizeBlob(/** @type {unknown[]} */ (union))).toEqual(normalizeBlob(/** @type {unknown[]} */ (expected)));
	});

	it("a heavy rider gets its own blob instead of pushing a coverage blob over the cap", async () => {
		const split = 16 * 1024;
		const dir = path.join(WORK, "heavy-rider", "blobs");
		const inputs = [await writeBlob(dir, "0.blob", { errors: [{ message: "x".repeat(14_000) }] })];
		for (let i = 0; i < 3; i++) {
			const source = `/synth/r${i}.mjs`;
			inputs.push(await writeBlob(dir, `${i + 1}.blob`, { coverage: { [source]: syntheticFileCoverage(source, 50) } }));
		}
		const { outputs } = await reduceBlobFiles({
			inputs,
			output: path.join(WORK, "heavy-rider", "merged.blob"),
			expectedVersion: vitestPkg.version,
			flatted,
			libCoverage,
			split
		});
		// The error alone outweighs the pack target, so it rides in a blob of
		// its own and every blob stays under the cap. The packed-by-budget
		// packing handed the error to the blob with the most room left — over
		// the cap with its coverage still on it.
		expect(outputs.length).toBeGreaterThanOrEqual(2);
		for (const file of outputs) {
			const content = await fs.readFile(file, "utf-8");
			expect(content.length).toBeLessThanOrEqual(split);
		}
		const union = await unsplitMerge(outputs, path.join(WORK, "heavy-rider", "union.blob"));
		const expected = await unsplitMerge(inputs, path.join(WORK, "heavy-rider", "unsplit.blob"));
		expect(normalizeBlob(/** @type {unknown[]} */ (union))).toEqual(normalizeBlob(/** @type {unknown[]} */ (expected)));
	});

	it("falls through to the split path when the merged content outweighs its inputs' serialized size", async () => {
		const split = 16 * 1024;
		const dir = path.join(WORK, "fast-path", "blobs");
		// Three coverage parts. Each input blob is small — well under the pack
		// target, the fast path's own condition — but the merged content is one
		// re-serialization of everything, and it can weigh more than the
		// inputs' serialized sizes summed.
		const source = (/** @type {number} */ i) => `/${"x".repeat(500)}-${i}.mjs`;
		const inputs = [];
		for (let i = 0; i < 3; i++)
			inputs.push(await writeBlob(dir, `${i}.blob`, { coverage: { [source(i)]: syntheticFileCoverage(source(i), 20) } }));
		const inputChars = (await Promise.all(inputs.map((file) => fs.readFile(file, "utf-8")))).reduce(
			(sum, content) => sum + content.length,
			0
		);
		expect(inputChars).toBeLessThanOrEqual(split * 0.75);
		// The inputs' serialized size is what the fast path trusts, so the row
		// stubs the serializer instead: it escapes every `x` as its 6-character
		// JSON escape, writing the merged content far over the cap while the
		// inputs stay small. The escapes parse back to the same values, so the
		// blobs it writes still carry the original data.
		const inflating = { parse: flatted.parse, stringify: (value) => flatted.stringify(value).replace(/x/g, "\\u0078") };
		const { outputs } = await reduceBlobFiles({
			inputs,
			output: path.join(WORK, "fast-path", "merged.blob"),
			expectedVersion: vitestPkg.version,
			flatted: /** @type {any} */ (inflating),
			libCoverage,
			split
		});
		// The fast path writes exactly one blob; the split path wrote several,
		// every one under the cap.
		expect(outputs.length).toBeGreaterThan(1);
		for (const file of outputs) {
			const content = await fs.readFile(file, "utf-8");
			expect(content.length).toBeLessThanOrEqual(split);
		}
		// And the data is unchanged.
		const union = await unsplitMerge(outputs, path.join(WORK, "fast-path", "union.blob"));
		const expected = await unsplitMerge(inputs, path.join(WORK, "fast-path", "unsplit.blob"));
		expect(normalizeBlob(/** @type {unknown[]} */ (union))).toEqual(normalizeBlob(/** @type {unknown[]} */ (expected)));
	});

	it("packing puts each part in the fullest bin it still fits, not just the first one that fits", async () => {
		const split = 2_000;
		const dir = path.join(WORK, "fullest-bin", "blobs");
		// Six test-file records whose measured sizes (1064, 685, 479, 281, 229,
		// 204, plus the empty module graph's 4) leave the pack target at 1500
		// (0.75 × the cap). Filling the fullest bin still fits — best-fit
		// decreasing — ends in 2 blobs: the 685/479/281 trio tops its bin at
		// 1445, and the 229/204 pair (433 together) doesn't fit in the 55 left,
		// so it rides with the 1064 record (1497, no room left for the graph's
		// 4, which joins the trio). Taking the first bin that fits instead
		// parks the 281 on the 1064 record early and needs 3 blobs.
		const sizes = [1064, 685, 479, 281, 229, 204];
		const files = sizes.map((size) => "a".repeat(size - 4));
		const measured = files.map((file) => flatted.stringify(file).length);
		expect(measured).toEqual(sizes);
		const inputs = [await writeBlob(dir, "0.blob", { files })];
		const { outputs } = await reduceBlobFiles({
			inputs,
			output: path.join(WORK, "fullest-bin", "merged.blob"),
			expectedVersion: vitestPkg.version,
			flatted,
			libCoverage,
			split
		});
		expect(outputs).toHaveLength(2);
		for (const file of outputs) {
			const content = await fs.readFile(file, "utf-8");
			expect(content.length).toBeLessThanOrEqual(split);
		}
		// And the union over the outputs is the unsplit merge's union.
		const union = await unsplitMerge(outputs, path.join(WORK, "fullest-bin", "union.blob"));
		const expected = await unsplitMerge(inputs, path.join(WORK, "fullest-bin", "unsplit.blob"));
		expect(normalizeBlob(/** @type {unknown[]} */ (union))).toEqual(normalizeBlob(/** @type {unknown[]} */ (expected)));
	});

	it("a falsy error record still counts as an error", async () => {
		const split = 4_096;
		const dir = path.join(WORK, "falsy-error", "blobs");
		// A part is told apart by which field it carries — by presence, not
		// truthiness. `null` is as falsy as a record gets: the bin carrying it
		// must still list it under errors, not mistake it for the module graph.
		const inputs = [await writeBlob(dir, "0.blob", { files: ["a".repeat(3_500)], errors: [null] })];
		const { outputs } = await reduceBlobFiles({
			inputs,
			output: path.join(WORK, "falsy-error", "merged.blob"),
			expectedVersion: vitestPkg.version,
			flatted,
			libCoverage,
			split
		});
		// The record alone outweighs the pack target, so the bin carrying the
		// null error is a small one of its own — and the error survives on it.
		const seenErrors = [];
		for (const file of outputs) {
			const blob = /** @type {unknown[]} */ (flatted.parse(await fs.readFile(file, "utf-8")));
			seenErrors.push(.../** @type {unknown[]} */ (blob[2]));
		}
		expect(seenErrors).toEqual([null]);
	});
});

describe("resolveMergeSplit", () => {
	/**
	 * Run fn with console.error captured, returning the lines it printed (an
	 * ignored value is reported on stderr).
	 * @param {Function} fn
	 * @returns {string[]}
	 */
	const withErrors = (fn) => {
		/** @type {string[]} */
		const errors = [];
		const original = console.error;
		console.error = /** @type {any} */ (...args) => errors.push(args.join(" "));
		try {
			fn();
		} finally {
			console.error = original;
		}
		return errors;
	};

	it("defaults to DEFAULT_MERGE_SPLIT", () => {
		expect(resolveMergeSplit(undefined, {})).toBe(256 * 1024 * 1024);
	});
	it("reads VITEST_MERGE_SPLIT, and the option wins over it", () => {
		expect(resolveMergeSplit(undefined, { VITEST_MERGE_SPLIT: "1048576" })).toBe(1048576);
		expect(resolveMergeSplit(2_000_000, { VITEST_MERGE_SPLIT: "1048576" })).toBe(2_000_000);
	});
	it("reads hex and exponent forms through Number(), as the environment and the API are read", () => {
		expect(resolveMergeSplit("0x1000", {})).toBe(4096);
		expect(resolveMergeSplit(undefined, { VITEST_MERGE_SPLIT: "0x1000" })).toBe(4096);
	});
	it("treats 0 as off and raises tiny values to the floor", () => {
		expect(resolveMergeSplit(0, {})).toBe(0);
		expect(resolveMergeSplit(100, {})).toBe(4096);
	});
	it("treats an empty or whitespace value as unset, and ignores negatives", () => {
		const errors = withErrors(() => {
			expect(resolveMergeSplit(undefined, { VITEST_MERGE_SPLIT: "" })).toBe(256 * 1024 * 1024);
			expect(resolveMergeSplit(undefined, { VITEST_MERGE_SPLIT: " " })).toBe(256 * 1024 * 1024);
			expect(resolveMergeSplit(-5, {})).toBe(256 * 1024 * 1024);
			expect(resolveMergeSplit(undefined, { VITEST_MERGE_SPLIT: "-5" })).toBe(256 * 1024 * 1024);
		});
		// Empty and whitespace are unset, not ignored: only the negatives warn,
		// each with its own ignore line plus the default-fallback line.
		expect(errors).toHaveLength(4);
		expect(errors[0]).toContain("the merge split option");
		expect(errors[2]).toContain("environment variable");
	});
	it("clamps a cap past the V8 string limit down to MAX_MERGE_SPLIT", () => {
		expect(resolveMergeSplit(600_000_000, {})).toBe(MAX_MERGE_SPLIT);
		expect(resolveMergeSplit(undefined, { VITEST_MERGE_SPLIT: "600000000" })).toBe(MAX_MERGE_SPLIT);
		expect(resolveMergeSplit(undefined, { VITEST_MERGE_SPLIT: "1e9" })).toBe(MAX_MERGE_SPLIT);
	});
	it("ignores a non-integer value instead of flooring it", () => {
		const errors = withErrors(() => {
			expect(resolveMergeSplit(4096.9, {})).toBe(256 * 1024 * 1024);
			expect(resolveMergeSplit(undefined, { VITEST_MERGE_SPLIT: "5000000.5" })).toBe(256 * 1024 * 1024);
		});
		expect(errors).toHaveLength(4);
	});
	it("warns on stderr when it ignores a value, naming the value and the default it falls back to", () => {
		const errors = withErrors(() => {
			expect(resolveMergeSplit("abc", {})).toBe(256 * 1024 * 1024);
			expect(resolveMergeSplit(undefined, { VITEST_MERGE_SPLIT: "-3" })).toBe(256 * 1024 * 1024);
		});
		expect(errors).toHaveLength(4);
		expect(errors[0]).toContain(String("abc"));
		expect(errors[1]).toContain("268435456");
		expect(errors[2]).toContain(String(-3));
		expect(errors[3]).toContain("268435456");
	});
	it("warns for an ignored option even when the env value is valid, and uses the env value", () => {
		const errors = withErrors(() => {
			expect(resolveMergeSplit("abc", { VITEST_MERGE_SPLIT: "1048576" })).toBe(1_048_576);
		});
		// The option is the one ignored: its warning names the option, not the
		// env var, and there is no default-fallback line (the env value won).
		expect(errors).toHaveLength(1);
		expect(errors[0]).toContain("the merge split option");
		expect(errors[0]).toContain("abc");
		expect(errors[0]).not.toContain("VITEST_MERGE_SPLIT");
		expect(errors[0]).not.toContain("268435456");
	});
	it("names the option, not the env var, when only the option is ignored", () => {
		const errors = withErrors(() => {
			expect(resolveMergeSplit("abc", {})).toBe(256 * 1024 * 1024);
		});
		expect(errors).toHaveLength(2);
		expect(errors[0]).toContain("the merge split option (run()'s merge.split / merge({ split }) / runMergeReports({ split }))");
		expect(errors[0]).toContain("abc");
		expect(errors[0]).not.toContain("VITEST_MERGE_SPLIT");
		expect(errors[1]).toContain("using the default split cap 268435456");
	});
	it("warns for each ignored candidate, naming its own source", () => {
		const errors = withErrors(() => {
			expect(resolveMergeSplit("abc", { VITEST_MERGE_SPLIT: "-3" })).toBe(256 * 1024 * 1024);
		});
		expect(errors).toHaveLength(3);
		expect(errors[0]).toContain("the merge split option (run()'s merge.split / merge({ split }) / runMergeReports({ split }))");
		expect(errors[0]).toContain("abc");
		expect(errors[1]).toContain("environment variable VITEST_MERGE_SPLIT");
		expect(errors[1]).toContain("-3");
		expect(errors[2]).toContain("using the default split cap 268435456");
	});
});
