/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: src/core/coverage-index.mjs
 *	@Date: 2026-11-25T02:46:52-08:00 (1795603612)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2027-01-02T03:54:51-08:00 (1798890891)
 *	-----
 *	@Copyright: Copyright (c) 2013-2027 Catalyzed Motivation Inc. All rights reserved.
 *	@License: Apache-2.0 (see LICENSE)
 *
 */

/**
 * @fileoverview Coverage index: which test files executed which source functions.
 * @module vitest-runner/src/core/coverage-index
 *
 * A coverage run writes one blob per test file. Before the blobs are deleted,
 * {@link writeCoverageIndex} reads them one at a time and writes
 * `<reportsDirectory>/coverage-index.json`:
 *
 * ```json
 * {
 *   "version": 2,
 *   "commit": "<sha or null>",
 *   "granularity": "function",
 *   "paths": "table",
 *   "tests": ["tests/run-snapshot-edges.test.vitest.mjs"],
 *   "files": {
 *     "src/lib/run-snapshot.mjs": {
 *       "takeSnapshot": [0],
 *       "copyOnWrite": []
 *     }
 *   }
 * }
 * ```
 *
 * A function lists a test (by index into `tests`) when its call count in that file's blob is above
 * zero. Only the coverage map's functions (`fnMap`) are indexed, so module
 * top-level code never counts: loading a package runs every module's top level,
 * which would list every test against every file. Every function in the map is
 * listed, with `[]` when no test reached it. A name that occurs more than once in
 * one file is keyed `name@<line>` for each occurrence. Paths are relative to the
 * project root with forward slashes, so the index is portable between CI and a
 * local checkout.
 *
 * With the index a repo can re-measure one source file by running only the test
 * files that reach it instead of the whole suite.
 *
 * A caller that merges the blobs itself (`mergeReports: false` plus its own
 * `runMergeReports`) writes the index with {@link writeCoverageIndexFromBlobs}.
 *
 * The example above is the default, `function` + `table`. Two options pick the shape:
 *
 * - granularity: `function` (per source file, per function; the default) or `file` (per source file, one list: the union over its functions, `[]` when none).
 * - paths: `table` (the default: a sorted top-level `tests` array holds each test path once and the lists hold ascending indexes into it) or `full` (each path written inline, which repeats every path under every function and gets very large).
 *
 * The index records both as `granularity` and `paths` after `commit`. `function` + `full` is
 * version 1; every other combination is version 2, so a reader that checks `version === 1`
 * refuses an index whose lists hold indexes (or a different shape) instead of misreading it.
 * `function` + `full` is written pretty-printed, the others as compact JSON, since their
 * size is the point. {@link readCoverageIndex} and {@link coverageIndexTests} read all four.
 */

import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { readJsonFile, writeJsonFile } from "../utils/json-stream.mjs";
import { resolveBin } from "../utils/resolve.mjs";
import { findVitestPackage, loadBlobLibraries } from "./merge-batches.mjs";

/** File name of the index inside the coverage reports directory. */
export const COVERAGE_INDEX_FILENAME = "coverage-index.json";

/** Version of the `function` + `full` combination (today's original layout). */
export const COVERAGE_INDEX_VERSION = 1;

/** Version of every other granularity/paths combination, whose lists or shape an old `version === 1` reader would misread. */
export const COVERAGE_INDEX_VERSION_2 = 2;

/** The granularities the index can be written in. */
export const COVERAGE_INDEX_GRANULARITIES = Object.freeze(["function", "file"]);

/** The ways the index can store test paths. */
export const COVERAGE_INDEX_PATHS = Object.freeze(["full", "table"]);

/** Default granularity. */
export const DEFAULT_COVERAGE_INDEX_GRANULARITY = "function";

/** Default paths mode. */
export const DEFAULT_COVERAGE_INDEX_PATHS = "table";

/**
 * Throws when `granularity` or `paths` isn't a valid value (see {@link COVERAGE_INDEX_GRANULARITIES}, {@link COVERAGE_INDEX_PATHS}).
 * @param {unknown} granularity
 * @param {unknown} paths
 * @returns {void}
 */
export function assertCoverageIndexOptions(granularity, paths) {
	if (!COVERAGE_INDEX_GRANULARITIES.includes(/** @type {any} */ (granularity)))
		throw new TypeError(
			`Unknown coverage index granularity ${JSON.stringify(granularity)}; expected one of: ${COVERAGE_INDEX_GRANULARITIES.join(", ")}`
		);
	if (!COVERAGE_INDEX_PATHS.includes(/** @type {any} */ (paths)))
		throw new TypeError(`Unknown coverage index paths ${JSON.stringify(paths)}; expected one of: ${COVERAGE_INDEX_PATHS.join(", ")}`);
}

/**
 * Path relative to `cwd`, with forward slashes.
 * @param {string} cwd
 * @param {string} file
 * @returns {string}
 */
export function toProjectPath(cwd, file) {
	return path.relative(cwd, path.resolve(cwd, file)).split(path.sep).join("/");
}

/**
 * Per-file coverage records of a blob's coverage field.
 *
 * vitest serializes an istanbul `CoverageMap` (`{ data: { [path]: FileCoverage } }`),
 * and each `FileCoverage` as `{ data: { path, fnMap, f, … } }`. Plain JSON maps
 * (`{ [path]: { path, fnMap, f } }`) are accepted too.
 *
 * @param {unknown} coverage - The coverage field of a parsed blob.
 * @returns {Array<{ path: string, fnMap: Record<string, { name: string, decl?: { start?: { line?: number } }, loc?: { start?: { line?: number } } }>, f: Record<string, number> }>}
 */
export function fileCoverages(coverage) {
	if (!coverage || typeof coverage !== "object") return [];
	/** @type {any} */
	const cov = coverage;
	const map = cov.data && typeof cov.data === "object" ? cov.data : cov;
	const out = [];
	for (const [key, value] of Object.entries(map)) {
		const fc = value?.data && typeof value.data === "object" && value.data.fnMap ? value.data : value;
		if (!fc || typeof fc !== "object" || !fc.fnMap || typeof fc.fnMap !== "object") continue;
		out.push({ path: typeof fc.path === "string" ? fc.path : key, fnMap: fc.fnMap, f: fc.f && typeof fc.f === "object" ? fc.f : {} });
	}
	return out;
}

/**
 * Index keys for a file's functions, in `fnMap` order.
 *
 * Each function is keyed by its name; when a name occurs more than once in the
 * file, every occurrence is keyed `name@<line>` instead (line of the declaration).
 *
 * @param {Record<string, { name: string, decl?: { start?: { line?: number } }, loc?: { start?: { line?: number } } }>} fnMap
 * @returns {Array<[string, string]>} `[fnMap id, key]` pairs.
 */
export function functionKeys(fnMap) {
	const entries = Object.entries(fnMap);
	const counts = new Map();
	for (const [, fn] of entries) counts.set(fn.name, (counts.get(fn.name) ?? 0) + 1);
	return entries.map(([id, fn]) => {
		if (counts.get(fn.name) === 1) return [id, fn.name];
		const line = fn.decl?.start?.line ?? fn.loc?.start?.line ?? id;
		return [id, `${fn.name}@${line}`];
	});
}

/**
 * The test files a blob was produced by, from its `files` field (vitest's file
 * tasks). The runner writes one test file per blob; a blob from a plain vitest
 * run can hold several, and its coverage then counts for each of them.
 * @param {unknown} files - The `files` field of a parsed blob.
 * @returns {string[]}
 */
export function blobTestFiles(files) {
	if (!Array.isArray(files)) return [];
	const out = [];
	for (const task of files) {
		const file = typeof task?.filepath === "string" ? task.filepath : typeof task?.name === "string" ? task.name : null;
		if (file) out.push(file);
	}
	return out;
}

/**
 * Builds the index from blobs added one at a time, so only one parsed blob is
 * held in memory at once.
 */
export class CoverageIndexBuilder {
	/** @type {Map<string, Map<string, Set<string>>>} */
	#files = new Map();
	#cwd;

	/** @param {string} cwd - Project root that paths are made relative to. */
	constructor(cwd) {
		this.#cwd = cwd;
	}

	/**
	 * Add one blob's coverage.
	 * @param {string|string[]} testFile - The test file(s) the blob was produced by.
	 * @param {unknown} coverage - The coverage field of its blob.
	 * @returns {void}
	 */
	add(testFile, coverage) {
		const tests = (Array.isArray(testFile) ? testFile : [testFile]).map((file) => toProjectPath(this.#cwd, file));
		for (const fc of fileCoverages(coverage)) {
			const source = toProjectPath(this.#cwd, fc.path);
			let functions = this.#files.get(source);
			if (!functions) {
				functions = new Map();
				this.#files.set(source, functions);
			}
			for (const [id, key] of functionKeys(fc.fnMap)) {
				let reached = functions.get(key);
				if (!reached) {
					reached = new Set();
					functions.set(key, reached);
				}
				if (Number(fc.f[id]) > 0) for (const test of tests) reached.add(test);
			}
		}
	}

	/**
	 * The index, with source files sorted and each function's test files sorted.
	 * @param {string|null} commit
	 * @param {{ granularity?: string, paths?: string }} [options] - Default `function` + `table`.
	 * @returns {{ version: number, commit: string|null, granularity: string, paths: string, tests?: string[], files: Record<string, any> }}
	 */
	toJSON(commit, { granularity = DEFAULT_COVERAGE_INDEX_GRANULARITY, paths = DEFAULT_COVERAGE_INDEX_PATHS } = {}) {
		assertCoverageIndexOptions(granularity, paths);
		const sources = [...this.#files.keys()].sort();
		/** @param {string} source */
		const functionsOf = (source) => /** @type {Map<string, Set<string>>} */ (this.#files.get(source));

		/** @type {(tests: Iterable<string>) => any[]} */
		let list = (tests) => [...tests].sort();
		let table;
		if (paths === "table") {
			const used = new Set();
			for (const functions of this.#files.values()) for (const tests of functions.values()) for (const test of tests) used.add(test);
			table = [...used].sort();
			const position = new Map(table.map((test, i) => [test, i]));
			list = (tests) => [...tests].map((test) => /** @type {number} */ (position.get(test))).sort((a, b) => a - b);
		}

		/** @type {Record<string, any>} */
		const files = {};
		for (const source of sources) {
			if (granularity === "function") {
				/** @type {Record<string, any[]>} */
				const byFunction = {};
				for (const [key, tests] of functionsOf(source)) byFunction[key] = list(tests);
				files[source] = byFunction;
			} else {
				const reached = new Set();
				for (const tests of functionsOf(source).values()) for (const test of tests) reached.add(test);
				files[source] = list(reached);
			}
		}
		const legacy = granularity === "function" && paths === "full";
		return {
			version: legacy ? COVERAGE_INDEX_VERSION : COVERAGE_INDEX_VERSION_2,
			commit,
			granularity,
			paths,
			...(table && { tests: table }),
			files
		};
	}
}

/**
 * The commit being measured: `git rev-parse HEAD` in `cwd`, else `GITHUB_SHA`, else `null`.
 * @param {string} cwd
 * @param {NodeJS.ProcessEnv} [env=process.env]
 * @returns {Promise<string|null>}
 */
export function resolveCommit(cwd, env = process.env) {
	return new Promise((resolve) => {
		execFile("git", ["rev-parse", "HEAD"], { cwd, timeout: 10_000 }, (err, stdout) => {
			const sha = String(stdout).trim();
			if (!err && /^[0-9a-f]{40,64}$/i.test(sha)) resolve(sha);
			else resolve(env.GITHUB_SHA?.trim() || null);
		});
	});
}

/**
 * Read the blobs and write the coverage index.
 *
 * @param {Object} opts
 * @param {Array<{ blob: string, testFile?: string }>} opts.entries - Each blob, with the test file that produced it when known; without one, the test files are read from the blob. Missing blobs are skipped.
 * @param {string} opts.cwd - Project root.
 * @param {string} opts.outputDir - Coverage reports directory; created when missing.
 * @param {{ parse: Function }} opts.flatted - `flatted` (see loadFlatted), to read the blobs.
 * @param {string|null} [opts.commit] - Commit sha; resolved with {@link resolveCommit} when omitted.
 * @param {"function"|"file"} [opts.granularity="function"] - Per function, or one list per source file.
 * @param {"full"|"table"} [opts.paths="table"] - Test paths inline, or a `tests` table plus indexes. `function` + `full` is written pretty-printed, the other combinations as compact JSON. An unknown value throws before any blob is read.
 * @returns {Promise<{ path: string, files: number, testFiles: number, granularity: string, paths: string }>} `testFiles` counts distinct test files.
 */
export async function writeCoverageIndex({
	entries,
	cwd,
	outputDir,
	flatted,
	commit,
	granularity = DEFAULT_COVERAGE_INDEX_GRANULARITY,
	paths = DEFAULT_COVERAGE_INDEX_PATHS
}) {
	assertCoverageIndexOptions(granularity, paths);
	const builder = new CoverageIndexBuilder(cwd);
	const seen = new Set();
	for (const { blob, testFile } of entries) {
		let text;
		try {
			text = await fs.readFile(blob, "utf-8");
		} catch {
			continue; // no blob for this file (it crashed before the reporter wrote one)
		}
		const parsed = flatted.parse(text);
		if (!Array.isArray(parsed)) throw new Error(`${path.basename(blob)} is not a vitest blob`);
		const tests = testFile ? [testFile] : blobTestFiles(parsed[1]);
		builder.add(tests, parsed[3]);
		for (const test of tests) seen.add(toProjectPath(cwd, test));
	}
	const index = builder.toJSON(commit === undefined ? await resolveCommit(cwd) : commit, { granularity, paths });
	await fs.mkdir(outputDir, { recursive: true });
	const outPath = path.join(outputDir, COVERAGE_INDEX_FILENAME);
	// Only the legacy combination is pretty-printed; for the others size is the point.
	const pretty = granularity === "function" && paths === "full";
	// Written piece by piece: the index can be longer than V8's longest string.
	await writeJsonFile(outPath, index, pretty ? "\t" : "");
	return { path: outPath, files: Object.keys(index.files).length, testFiles: seen.size, granularity, paths };
}

/**
 * Write the coverage index from directories of vitest blobs, for a caller that
 * runs the runner with `mergeReports: false` and merges the blobs itself.
 * Call it after the merge (the merge clears the reports directory) and before
 * the blobs are deleted. Each blob's test files are read from the blob; only
 * the files directly inside each directory are read.
 *
 * @param {Object} opts
 * @param {string|string[]} opts.blobsDir - The blobs directory, or several (relative paths resolve against `cwd`).
 * @param {string} [opts.cwd=process.cwd()] - Project root.
 * @param {string} [opts.outputDir] - Coverage reports directory; defaults to `<cwd>/coverage`.
 * @param {string} [opts.vitestBin] - The vitest binary that wrote the blobs; defaults to the one installed for `cwd`.
 * @param {string|null} [opts.commit] - Commit sha; resolved with {@link resolveCommit} when omitted.
 * @param {"function"|"file"} [opts.granularity="function"] - See {@link writeCoverageIndex}.
 * @param {"full"|"table"} [opts.paths="table"] - See {@link writeCoverageIndex}.
 * @returns {Promise<{ path: string, files: number, testFiles: number, granularity: string, paths: string }>}
 * @example
 * await runMergeReports(".coverage-blobs", { cwd, vitestBin, extraCoverageArgs });
 * await writeCoverageIndexFromBlobs({ blobsDir: ".coverage-blobs", cwd });
 */
export async function writeCoverageIndexFromBlobs({
	blobsDir,
	cwd = process.cwd(),
	outputDir,
	vitestBin,
	commit,
	granularity = DEFAULT_COVERAGE_INDEX_GRANULARITY,
	paths = DEFAULT_COVERAGE_INDEX_PATHS
}) {
	assertCoverageIndexOptions(granularity, paths);
	const blobs = [];
	for (const each of Array.isArray(blobsDir) ? blobsDir : [blobsDir]) {
		const dir = path.resolve(cwd, each);
		const names = (await fs.readdir(dir, { withFileTypes: true })).filter((e) => e.isFile()).map((e) => e.name);
		names.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
		for (const name of names) blobs.push(path.join(dir, name));
	}
	const vitestPkg = findVitestPackage(vitestBin ?? resolveBin(cwd, "vitest"));
	if (!vitestPkg) throw new Error("installed vitest package not found");
	const { flatted } = await loadBlobLibraries(vitestPkg.dir);
	return writeCoverageIndex({
		entries: blobs.map((blob) => ({ blob })),
		cwd,
		outputDir: outputDir ? path.resolve(cwd, outputDir) : path.join(cwd, "coverage"),
		flatted,
		commit,
		granularity,
		paths
	});
}

/**
 * Granularity and paths of a parsed index; an index without the fields is `function` + `full`.
 * @param {any} index
 * @returns {{ granularity: string, paths: string }}
 */
function indexShape(index) {
	return { granularity: index.granularity ?? "function", paths: index.paths ?? "full" };
}

/**
 * Read and validate a `coverage-index.json`, in any granularity/paths combination.
 * An index without `granularity` / `paths` fields is read as `function` + `full`.
 *
 * @param {string} file - Path to the index.
 * @returns {Promise<any>} The parsed index.
 */
export async function readCoverageIndex(file) {
	const name = path.basename(file);
	const index = await readJsonFile(file);
	if (!index || typeof index !== "object" || !index.files || typeof index.files !== "object")
		throw new Error(`${name} is not a coverage index`);
	const { granularity, paths } = indexShape(index);
	if (!COVERAGE_INDEX_GRANULARITIES.includes(granularity))
		throw new Error(`${name} has an unknown granularity ${JSON.stringify(granularity)}`);
	if (!COVERAGE_INDEX_PATHS.includes(paths)) throw new Error(`${name} has an unknown paths mode ${JSON.stringify(paths)}`);
	if (paths === "table" && !Array.isArray(index.tests)) throw new Error(`${name} has no tests table`);
	return index;
}

/**
 * The test files that reached a source file, or one of its functions.
 *
 * @param {any} index - An index from {@link readCoverageIndex}, in any combination (an index without the fields is `function` + `full`).
 * @param {string} source - Source file, relative to the project root (`\\` and a leading `./` are normalized).
 * @param {string} [fn] - A function key (`name` or `name@<line>`). Without it, the union over the whole file.
 * @returns {string[]|null} Sorted test paths; `null` when the file (or the function) isn't in the index. Throws for `fn` on a `file` granularity index, which has no per-function data.
 */
export function coverageIndexTests(index, source, fn) {
	const { granularity, paths } = indexShape(index);
	const key = source.replace(/\\/g, "/").replace(/^\.\//, "");
	if (!Object.hasOwn(index.files, key)) return null;
	const entry = index.files[key];
	/** @param {Array<string|number>} list */
	const resolve = (list) => (paths === "full" ? [...list] : list.map((i) => index.tests[/** @type {number} */ (i)]));

	if (granularity === "file") {
		if (fn !== undefined) throw new Error("This coverage index has file granularity: it has no per-function data");
		return resolve(entry).sort();
	}
	if (fn !== undefined) return Object.hasOwn(entry, fn) ? resolve(entry[fn]).sort() : null;
	const all = new Set();
	for (const list of Object.values(entry)) for (const test of resolve(/** @type {Array<string|number>} */ (list))) all.add(test);
	return [...all].sort();
}
