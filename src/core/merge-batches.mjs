/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: src/core/merge-batches.mjs
 *	@Date: 2026-11-21T11:52:17-08:00 (1795290737)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2027-01-02T01:50:36-08:00 (1798883436)
 *	-----
 *	@Copyright: Copyright (c) 2013-2027 Catalyzed Motivation Inc. All rights reserved.
 *	@License: Apache-2.0 (see LICENSE)
 *
 */

/**
 * @fileoverview Bounded-memory merging of coverage blobs before `vitest --mergeReports`.
 * @module vitest-runner/src/core/merge-batches
 *
 * `vitest --mergeReports` reads and parses every blob in the directory at once,
 * and each blob carries a coverage map of the whole include set. With hundreds
 * of blobs that one process runs out of heap after every test has passed.
 *
 * When the blob count is above the batch size, the blobs are reduced in rounds
 * first: each round merges batches of up to `batchSize` blobs, each reduction
 * in its own helper process (merge-batches-helper.mjs), until the count fits in
 * one batch. The final round then packs what's left into blobs of about three
 * quarters of the `split` cap (PACK_TARGET_RATIO), so a union near the cap can
 * end in more than one blob, and the final `vitest --mergeReports` runs over
 * that set, so reporters, thresholds and the exit code behave as before, and
 * the final
 * round's merge holds each source file's coverage once however many test files
 * there were. (A non-final round that makes no progress — it ends with at
 * least as many blobs as it started with — returns that round's set, where a
 * source file's coverage can appear in several blobs; the final merge unions
 * them again, so the report is the same.)
 *
 * A merged blob is one `flatted` string, and V8 refuses strings longer than
 * ~512M characters whatever the heap (#228): a suite whose union of coverage
 * doesn't fit in one string cannot end in one blob at all. Every blob the
 * reduction merges is therefore kept under `split` — counted in characters
 * (UTF-16 code units) of the serialized JSON, roughly bytes for ASCII paths —
 * a batch whose union doesn't fit is spread over several blobs, partitioned by
 * source file (istanbul merging is per source file, so the union over the
 * outputs is the same map). The module graphs are kept under it too: ids that
 * belong to one test file only make their union grow with the number of test
 * files, so when the union of the inputs' graphs would get too big, a new graph
 * is started. Every graph written is the union of whole input graphs, because
 * vitest can only restore a graph that lists every module it refers to. (A
 * non-final round copies a leftover single input through unchanged, so a blob
 * vitest wrote over the cap can pass through it; the final merge unions the set
 * again.) The only blob a reduction can weigh over the cap is one carrying only
 * that one part and weighing more than the cap with it: a source file's coverage
 * can't be split below the file, and the same goes for one huge test-file record
 * or one input's module graph — and the blob's own wrapper counts toward the cap
 * too, so a part can measure just under the cap (4,090 characters under a 4,096
 * cap) and still write a blob just over it
 * (4,136).
 *
 * A reduced blob is written in the exact layout vitest's blob reporter writes:
 * a `flatted` string of `[version, files, errors, coverage, executionTime,
 * environmentModules]`. `flatted` is the runner's own dependency (vitest bundles
 * its copy), and `@vitest/istanbul-lib-coverage` comes from the installed vitest or
 * its coverage provider; neither is bundled into the runner. The layout was
 * verified against vitest 5.x; any other major, any blob that doesn't have
 * that shape, or no `@vitest/istanbul-lib-coverage` to merge coverage with (the
 * helper's exit code 4) makes the caller fall back to the single merge.
 */

import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildEnv } from "../utils/env.mjs";

/** Blob count above which blobs are reduced in batches before the final merge. */
export const DEFAULT_MERGE_BATCH_SIZE = 50;

/** Env var that overrides the default batch size (an explicit option wins). */
export const MERGE_BATCH_SIZE_ENV = "VITEST_MERGE_BATCH_SIZE";

/**
 * Serialized size a merged blob may weigh, counted in characters (UTF-16 code
 * units) of the serialized JSON — what V8's string limit counts, and roughly
 * bytes for ASCII paths. A blob is one `flatted` string and V8 refuses strings
 * longer than ~512M characters (#228), so a union that doesn't fit under this
 * cap is spread over several blobs instead of written as one.
 */
export const DEFAULT_MERGE_SPLIT = 256 * 1024 * 1024;

/**
 * Lowest split cap {@link resolveMergeSplit} accepts; smaller values are
 * raised to it.
 */
export const MIN_MERGE_SPLIT = 4096;

/**
 * Ceiling for {@link resolveMergeSplit}. A blob is one `flatted` string and
 * V8 refuses strings longer than ~512M characters whatever the heap (#228), so a
 * cap near or past that limit would bring the failure back: every value above
 * this is lowered to it. Like the cap itself, this counts characters (UTF-16
 * code units) of the serialized JSON, not bytes.
 */
export const MAX_MERGE_SPLIT = 400 * 1024 * 1024;

/** Env var that overrides the default split cap (an explicit option wins). */
export const MERGE_SPLIT_ENV = "VITEST_MERGE_SPLIT";

/**
 * Fraction of the split cap a blob's content is packed into. The rest absorbs
 * the small difference between a part measured on its own and serialized
 * together with the others in one blob.
 * @type {number}
 */
const PACK_TARGET_RATIO = 0.75;

/** Vitest majors whose blob layout the reducer was verified against. */
export const SUPPORTED_VITEST_MAJORS = Object.freeze([5]);

/** Exit code the helper uses when a blob doesn't have the expected layout. */
export const UNSUPPORTED_EXIT_CODE = 3;

/** Exit code of the merge helper when `@vitest/istanbul-lib-coverage` can't be found. */
export const MISSING_LIB_COVERAGE_EXIT_CODE = 4;

/**
 * Resolve the batch size from the option, then the env var, then the default.
 *
 * `0` turns batching off (always one merge). Any other value below 2 would never
 * reduce the count, so it is raised to 2. Non-numeric values are ignored.
 *
 * @param {number|string|undefined} value - Explicit option value.
 * @param {NodeJS.ProcessEnv} [env=process.env]
 * @returns {number} `0` (disabled) or an integer ≥ 2.
 * @example
 * resolveMergeBatchSize(undefined); // 50, or VITEST_MERGE_BATCH_SIZE when set
 * resolveMergeBatchSize(0);         // 0 → batching off
 */
export function resolveMergeBatchSize(value, env = process.env) {
	for (const candidate of [value, env[MERGE_BATCH_SIZE_ENV]]) {
		if (candidate === undefined || candidate === null || candidate === "") continue;
		const n = Math.floor(Number(candidate));
		if (!Number.isFinite(n) || n < 0) continue;
		if (n === 0) return 0;
		return Math.max(2, n);
	}
	return DEFAULT_MERGE_BATCH_SIZE;
}

/**
 * Resolve the split cap from the option (`run()`'s `merge.split` /
 * `merge()`'s `split` / `runMergeReports`'s `split`), then the env var, then
 * the default.
 *
 * `0` turns splitting off: every merged blob is written as one, however big,
 * which is what the runner did before #228. Other values are raised to
 * {@link MIN_MERGE_SPLIT} and lowered to {@link MAX_MERGE_SPLIT}, so a
 * cap can't bring back V8's max string length (#228). Non-integer and
 * non-numeric values are ignored. An empty or whitespace-only value is
 * treated as unset (`Number("")`
 * would read as `0` — splitting off). Every ignored candidate is reported on
 * stderr as it is skipped, naming its source (the merge split option —
 * `run()`'s `merge.split` / `merge({ split })` / `runMergeReports`'s
 * `split` — or the environment variable), and
 * when nothing valid is left the default is reported too, so a typo can't
 * quietly un-cap the merge.
 *
 * @param {number|string|undefined} value - Explicit option value.
 * @param {NodeJS.ProcessEnv} [env=process.env]
 * @returns {number} `0` (splitting off) or an integer between {@link MIN_MERGE_SPLIT} and {@link MAX_MERGE_SPLIT}.
 * @example
 * resolveMergeSplit(undefined); // 268435456 characters, or VITEST_MERGE_SPLIT when set
 * resolveMergeSplit(0);         // 0 → every merged blob is one blob
 */
export function resolveMergeSplit(value, env = process.env) {
	/** @type {{ value: string|number|undefined, source: string }[]} */
	const candidates = [
		{ value, source: "the merge split option (run()'s merge.split / merge({ split }) / runMergeReports({ split }))" },
		{ value: env[MERGE_SPLIT_ENV], source: `the environment variable ${MERGE_SPLIT_ENV}` }
	];
	/** @type {boolean} */
	let ignoredAny = false;
	for (const { value: candidate, source } of candidates) {
		if (candidate === undefined || candidate === null || String(candidate).trim() === "") continue;
		const n = Number(candidate);
		if (!Number.isInteger(n) || n < 0) {
			ignoredAny = true;
			console.error(`vitest-runner: ignoring ${source}=${String(candidate)}: not a whole number ≥ 0`);
			continue;
		}
		if (n === 0) return 0;
		return Math.min(MAX_MERGE_SPLIT, Math.max(MIN_MERGE_SPLIT, n));
	}
	if (ignoredAny) {
		console.error(`vitest-runner: using the default split cap ${DEFAULT_MERGE_SPLIT} instead`);
	}
	return DEFAULT_MERGE_SPLIT;
}

/**
 * Find the installed vitest package (directory + version) that owns `vitestBin`.
 *
 * @param {string} vitestBin - Absolute path to the vitest binary.
 * @returns {{ dir: string, version: string } | null} `null` when no vitest package.json is found above the binary.
 */
export function findVitestPackage(vitestBin) {
	let dir = path.dirname(fsSync.realpathSync(vitestBin));
	for (;;) {
		const pkgPath = path.join(dir, "package.json");
		try {
			const pkg = JSON.parse(fsSync.readFileSync(pkgPath, "utf8"));
			if (pkg.name === "vitest" && typeof pkg.version === "string") return { dir, version: pkg.version };
		} catch {
			// no (readable) package.json here — keep walking up
		}
		const parent = path.dirname(dir);
		if (parent === dir) return null;
		dir = parent;
	}
}

/**
 * Whether the batched merge supports this vitest version.
 *
 * @param {string} version - Installed vitest version.
 * @returns {boolean}
 */
export function isSupportedVitestVersion(version) {
	const major = parseInt(String(version).split(".")[0], 10);
	return SUPPORTED_VITEST_MAJORS.includes(major);
}

/**
 * Load `flatted`, the serializer vitest writes blobs with. vitest bundles its own copy and
 * doesn't list flatted as a dependency, so it can't be loaded from vitest's folder unless
 * something else in the project (eslint, through flat-cache) happens to hoist it. The runner
 * depends on flatted itself instead (#218).
 *
 * @returns {Promise<{ parse: Function, stringify: Function }>}
 */
export async function loadFlatted() {
	return createRequire(import.meta.url)("flatted");
}

/** The coverage-map library the reducer and the shard merge build maps with. */
const LIB_COVERAGE = "@vitest/istanbul-lib-coverage";

/** Coverage providers that depend on {@link LIB_COVERAGE}. */
const COVERAGE_PROVIDER_PACKAGES = ["@vitest/coverage-v8", "@vitest/coverage-istanbul"];

/**
 * Resolve {@link LIB_COVERAGE}: from inside a coverage provider that depends on it (the
 * copy vitest's own merge uses), looking for every provider from `cwd` first, as vitest
 * finds its provider from the project, then from vitest's folder; else from vitest's
 * folder itself, where npm usually hoists it. Node's resolver follows symlinked installs (pnpm) to their real folders.
 *
 * @param {string} vitestDir - The vitest package directory.
 * @param {string} cwd - Project directory.
 * @returns {string|null} The resolved entry file, or null when it can't be found.
 */
function resolveLibCoverage(vitestDir, cwd) {
	const fromCwd = createRequire(path.join(cwd, "package.json"));
	const fromVitest = createRequire(path.join(vitestDir, "package.json"));
	for (const req of [fromCwd, fromVitest]) {
		for (const name of COVERAGE_PROVIDER_PACKAGES) {
			try {
				return createRequire(req.resolve(name)).resolve(LIB_COVERAGE);
			} catch {
				// no provider here, or it doesn't carry the library; keep looking
			}
		}
	}
	try {
		return fromVitest.resolve(LIB_COVERAGE);
	} catch {
		return null;
	}
}

/**
 * Load `flatted` and `@vitest/istanbul-lib-coverage`, the two libraries blobs are read
 * and written with. `libCoverage` is `null` when it can't be found or loaded: the coverage
 * index and blob trimming only need `flatted`, the batch reducer then falls back to the
 * single merge, and `merge --extra` fails with a problem naming the package.
 *
 * @param {string} vitestDir - The vitest package directory (see {@link findVitestPackage}).
 * @param {{ cwd?: string }} [opts] - `cwd`: project directory (default `process.cwd()`).
 * @returns {Promise<{ flatted: { parse: Function, stringify: Function }, libCoverage: { createCoverageMap: Function } | null }>}
 */
export async function loadBlobLibraries(vitestDir, { cwd = process.cwd() } = {}) {
	const flatted = await loadFlatted();
	let libCoverage = null;
	try {
		const file = resolveLibCoverage(vitestDir, cwd);
		if (file) libCoverage = await import(pathToFileURL(file).href);
	} catch {
		// a broken install of the library: leave it null, flatted-only callers still work
	}
	return { flatted, libCoverage };
}

/** Thrown when a blob doesn't have the layout the reducer was written for. */
export class UnsupportedBlobError extends Error {}

/** Thrown when a blob carries coverage and `@vitest/istanbul-lib-coverage` couldn't be loaded. */
export class MissingLibCoverageError extends Error {}

/**
 * Check that a parsed blob has vitest 5's layout.
 *
 * @param {unknown} blob - The `flatted.parse` result of one blob file.
 * @param {string} expectedVersion - Installed vitest version.
 * @param {string} file - Blob path, for the error message.
 * @returns {void}
 * @throws {UnsupportedBlobError}
 */
export function assertBlobShape(blob, expectedVersion, file) {
	const fail = (why) => {
		throw new UnsupportedBlobError(`${path.basename(file)}: ${why}`);
	};
	if (!Array.isArray(blob) || blob.length !== 6) fail("not a 6-field blob array");
	const [version, files, errors, coverage, executionTime, environmentModules] = /** @type {unknown[]} */ (blob);
	if (version !== expectedVersion) fail(`written by vitest ${String(version)}, installed is ${expectedVersion}`);
	if (!Array.isArray(files)) fail("files is not an array");
	if (!Array.isArray(errors)) fail("errors is not an array");
	if (coverage !== undefined && coverage !== null && typeof coverage !== "object") fail("coverage is not an object");
	if (typeof executionTime !== "number") fail("executionTime is not a number");
	if (!environmentModules || typeof environmentModules !== "object") fail("environmentModules is not an object");
	for (const project of Object.values(environmentModules)) {
		if (!project || typeof project !== "object" || !project.environments || typeof project.environments !== "object") {
			fail("environmentModules project has no environments");
		}
		if (!Array.isArray(project.external)) fail("environmentModules project has no external list");
		for (const graph of Object.values(project.environments)) {
			if (!graph || !Array.isArray(graph.idTable) || !Array.isArray(graph.modules)) fail("module graph has no idTable/modules");
		}
	}
}

/** Most characters a `flatted` reference takes in a list: 8 digits, two quotes and a comma. */
const REF_CHARS = 11;

/** Most characters an id-table index takes in a list: 8 digits and a comma. */
const INDEX_CHARS = 9;

/**
 * Accumulates the serialized module graphs of several blobs into one, keeping
 * each module once (by module id) and the union of its imports.
 */
export class EnvironmentModulesAccumulator {
	/** @type {Map<string, { environments: Map<string, Map<string, { file: string, url: string, imports: Set<string> }>>, external: Map<string, unknown> }>} */
	#projects = new Map();

	/** Upper bound on what the accumulated graphs serialize to, in characters; only {@link tryAdd} keeps it up to date. */
	#chars = 0;

	/** Every string of the accumulated graphs: `flatted` writes the text of each one once. Only {@link tryAdd} keeps it up to date. */
	#strings = new Set();

	/** @type {Map<string, Map<string, Set<string>>>} Project → environment → the ids in its table. Only {@link tryAdd} keeps it up to date. */
	#tables = new Map();

	/** Upper bound on what the graphs added with {@link tryAdd} serialize to, in characters. */
	get chars() {
		return this.#chars;
	}

	/**
	 * Add one blob's `environmentModules` unless the accumulated graphs could then
	 * serialize to more than `limit` characters. The first one is always added: a
	 * blob's own graph can't be split.
	 * @param {Parameters<EnvironmentModulesAccumulator["add"]>[0]} environmentModules
	 * @param {number} limit
	 * @returns {boolean} `false` when it didn't fit and nothing was added.
	 */
	tryAdd(environmentModules, limit) {
		const { chars, strings } = this.#growth(environmentModules);
		if (this.#projects.size > 0 && this.#chars + chars > limit) return false;
		this.#chars += chars;
		for (const string of strings) this.#strings.add(string);
		for (const [projectName, project] of Object.entries(environmentModules)) {
			let tables = this.#tables.get(projectName);
			if (!tables) this.#tables.set(projectName, (tables = new Map()));
			for (const [envName, { idTable }] of Object.entries(project.environments)) {
				let table = tables.get(envName);
				if (!table) tables.set(envName, (table = new Set()));
				for (const id of idTable) table.add(id);
			}
		}
		this.add(environmentModules);
		return true;
	}

	/**
	 * Upper bound on the characters {@link add} would add to the serialized graphs:
	 * only what isn't accumulated yet counts. vitest only writes strings as
	 * `external` values, so nothing else is measured exactly.
	 * @param {Parameters<EnvironmentModulesAccumulator["add"]>[0]} environmentModules
	 * @returns {{ chars: number, strings: Set<unknown> }} `strings`: the strings seen for the first time.
	 */
	#growth(environmentModules) {
		/** @type {Set<unknown>} */
		const strings = new Set();
		// A string's own text, the first time it's used.
		const text = (/** @type {unknown} */ value) => {
			if (this.#strings.has(value) || strings.has(value)) return 0;
			strings.add(value);
			return JSON.stringify(value ?? null).length + 1;
		};
		let chars = 0;
		for (const [projectName, project] of Object.entries(environmentModules)) {
			const acc = this.#projects.get(projectName);
			// The name is an object key. The rest: the project's own object, its `environments` object and its `external` list.
			if (!acc) chars += JSON.stringify(projectName).length + 100;
			for (const [id, externalized] of project.external) {
				// `["id","value"],` and its reference in `external`. A known id only gets a new value.
				if (!acc?.external.has(id)) chars += text(id) + 3 * REF_CHARS + 3;
				chars += text(externalized);
			}
			for (const [envName, graph] of Object.entries(project.environments)) {
				const modules = acc?.environments.get(envName);
				const table = this.#tables.get(projectName)?.get(envName);
				// The name is an object key. The rest: the environment's object, its `idTable` and its `modules` list.
				if (!modules) chars += JSON.stringify(envName).length + 100;
				const { idTable } = graph;
				// Every environment's table refers to its ids itself, the text is shared.
				for (const id of idTable) if (!table?.has(id)) chars += REF_CHARS + text(id);
				for (const [id, , , importedIds] of graph.modules) {
					const entry = modules?.get(idTable[id]);
					// `[id,file,url,"imports"],`, its reference in `modules`, and the `[],` of its imports.
					if (!entry) chars += 3 * INDEX_CHARS + REF_CHARS + 3 + REF_CHARS + 3;
					for (const importedId of importedIds) if (!entry?.imports.has(idTable[importedId])) chars += INDEX_CHARS;
				}
			}
		}
		return { chars, strings };
	}

	/**
	 * Add one blob's `environmentModules`.
	 * @param {Record<string, { environments: Record<string, { idTable: string[], modules: [number, number, number, number[]][] }>, external: [string, unknown][] }>} environmentModules
	 * @returns {void}
	 */
	add(environmentModules) {
		for (const [projectName, project] of Object.entries(environmentModules)) {
			let acc = this.#projects.get(projectName);
			if (!acc) {
				acc = { environments: new Map(), external: new Map() };
				this.#projects.set(projectName, acc);
			}
			for (const [id, externalized] of project.external) acc.external.set(id, externalized);
			for (const [envName, graph] of Object.entries(project.environments)) {
				let modules = acc.environments.get(envName);
				if (!modules) {
					modules = new Map();
					acc.environments.set(envName, modules);
				}
				const { idTable } = graph;
				for (const [id, file, url, importedIds] of graph.modules) {
					const moduleId = idTable[id];
					let entry = modules.get(moduleId);
					if (!entry) {
						entry = { file: idTable[file], url: idTable[url], imports: new Set() };
						modules.set(moduleId, entry);
					}
					for (const importedId of importedIds) entry.imports.add(idTable[importedId]);
				}
			}
		}
	}

	/**
	 * Serialize back to the layout vitest's blob reporter writes.
	 * @returns {Record<string, { environments: Record<string, { idTable: string[], modules: [number, number, number, number[]][] }>, external: [string, unknown][] }>}
	 */
	toJSON() {
		/** @type {Record<string, any>} */
		const out = {};
		for (const [projectName, acc] of this.#projects) {
			const environments = {};
			for (const [envName, modules] of acc.environments) {
				const idTable = [];
				const idMap = new Map();
				const indexOf = (id) => {
					let index = idMap.get(id);
					if (index === undefined) {
						index = idTable.length;
						idMap.set(id, index);
						idTable.push(id);
					}
					return index;
				};
				const serialized = [];
				for (const [moduleId, { file, url, imports }] of modules) {
					serialized.push([indexOf(moduleId), indexOf(file), indexOf(url), [...imports].map(indexOf)]);
				}
				environments[envName] = { idTable, modules: serialized };
			}
			out[projectName] = { environments, external: [...acc.external] };
		}
		return out;
	}
}

/**
 * Serialize the merged content of a batch into one or more blob files.
 *
 * @param {Object} opts
 * @param {string} opts.output - Path of the merged blob to write.
 * @param {string} opts.expectedVersion - Installed vitest version.
 * @param {unknown[]} opts.files - Test-file metadata, concatenated.
 * @param {unknown[]} opts.errors - Run errors, concatenated.
 * @param {{ files: Function, fileCoverageFor: Function } | null} opts.coverageMap - The merged coverage map, or `null` when no input had coverage.
 * @param {number} opts.executionTime - Summed execution time.
 * @param {EnvironmentModulesAccumulator[]} opts.environmentModules - The unioned module graphs: one accumulator, or several when one would be too big for a blob.
 * @param {{ stringify: Function }} opts.flatted - `flatted` (see loadFlatted).
 * @param {number} opts.split - Serialized characters (UTF-16 code units) a blob may weigh; `0` never splits.
 * @param {number} opts.inputChars - Serialized length (characters) of the batch's inputs.
 * @returns {Promise<string[]>} The blob files written; one unless the content was spread.
 */
async function writeReducedBlobs({
	output,
	expectedVersion,
	files,
	errors,
	coverageMap,
	executionTime,
	environmentModules,
	flatted,
	split,
	inputChars
}) {
	const packTarget = split * PACK_TARGET_RATIO;

	/**
	 * Serialize, or return `null` when the result is longer than a string can be.
	 * @param {unknown} value
	 * @returns {string|null}
	 */
	const tryStringify = (value) => {
		try {
			return flatted.stringify(value);
		} catch (error) {
			if (error instanceof RangeError && error.message === "Invalid string length") return null;
			throw error;
		}
	};

	// The merged content is never much bigger than its inputs, so below the
	// pack target one blob is safe and the measuring pass isn't worth it —
	// unless it serializes over the cap anyway. The merged content can weigh
	// more than its inputs, so the written blob is checked too; over the cap,
	// the measured/split path below takes over. `split === 0` never splits:
	// the blob is written however big it is.
	if (!split || (inputChars <= packTarget && environmentModules.length === 1)) {
		const blob = [expectedVersion, files, errors, coverageMap ?? undefined, executionTime, environmentModules[0].toJSON()];
		const content = split ? tryStringify(blob) : flatted.stringify(blob);
		if (content !== null && (!split || content.length <= split)) {
			await fs.writeFile(output, content, "utf-8");
			return [output];
		}
	}

	// Measure what every part serializes to: the coverage per source file (so
	// it can be packed per blob), the test files and errors per entry, and the
	// module graphs per accumulator. All sizes are characters (UTF-16 code units) of the
	// serialized JSON — the same unit the cap counts.
	const covSizes = new Map();
	if (coverageMap) {
		for (const file of coverageMap.files()) {
			// Measured with the key the record rides under in the blob: the key
			// repeats the path, and a part whose blob alone weighs more than the
			// cap can only be recognized when that weight is counted here.
			covSizes.set(file, flatted.stringify({ [file]: coverageMap.fileCoverageFor(file).toJSON() }).length);
		}
	}
	const fileSizes = files.map((file) => flatted.stringify(file).length);
	const errorSizes = errors.map((error) => flatted.stringify(error).length);
	const graphSizes = environmentModules.map((graphs) => flatted.stringify(graphs.toJSON()).length);

	// Pack every part into a blob of at most the pack target, biggest first,
	// each part into the fullest blob it still fits. A part heavier than the
	// pack target gets a blob of its own, and nothing else is packed onto it —
	// so the only blob that can weigh more than the cap is one carrying a
	// single part whose blob — the part with the blob's wrapper around it,
	// which counts toward the cap too — weighs more than the cap. An
	// accumulator's module graphs are one part: vitest can only restore a graph
	// that lists every module it refers to.
	/** @typedef {{ size: number, coverageFile?: string, testFile?: unknown, error?: unknown, graphs?: EnvironmentModulesAccumulator }} MergePart */
	/** @type {MergePart[]} */
	const parts = [
		...[...covSizes.keys()].map((file) => ({ size: /** @type {number} */ (covSizes.get(file)), coverageFile: file })),
		...files.map((file, i) => ({ size: fileSizes[i], testFile: file })),
		...errors.map((error, i) => ({ size: errorSizes[i], error })),
		...environmentModules.map((graphs, i) => ({ size: graphSizes[i], graphs }))
	].sort((a, b) => b.size - a.size);

	/**
	 * Pack parts into bins of at most `target` measured characters, each into
	 * the fullest bin it still fits (the caller pre-sorts biggest first).
	 * @param {MergePart[]} sortedParts
	 * @param {number} target
	 * @returns {{ parts: MergePart[], chars: number }[]}
	 */
	const packParts = (sortedParts, target) => {
		/** @type {{ parts: MergePart[], chars: number }[]} */
		const bins = [];
		for (const part of sortedParts) {
			let best = null;
			for (const bin of bins) {
				if (bin.chars + part.size > target) continue;
				if (!best || bin.chars > best.chars) best = bin;
			}
			if (!best) {
				best = { parts: [], chars: 0 };
				bins.push(best);
			}
			best.parts.push(part);
			best.chars += part.size;
		}
		return bins;
	};

	// Serialize one bin's parts. A part is told apart by which field it
	// carries — by presence, not truthiness (a falsy record still counts).
	// `null` when the bin is too long for a string.
	const serializeBin = (binParts, time) => {
		/** @type {string[]} */
		const binCoverage = [];
		/** @type {unknown[]} */
		const binFiles = [];
		/** @type {unknown[]} */
		const binErrors = [];
		/** @type {EnvironmentModulesAccumulator[]} */
		const binGraphs = [];
		for (const part of binParts) {
			if ("coverageFile" in part) binCoverage.push(/** @type {string} */ (part.coverageFile));
			else if ("testFile" in part) binFiles.push(part.testFile);
			else if ("error" in part) binErrors.push(part.error);
			else binGraphs.push(/** @type {EnvironmentModulesAccumulator} */ (part.graphs));
		}
		let graphs = binGraphs[0];
		if (binGraphs.length > 1) {
			graphs = new EnvironmentModulesAccumulator();
			for (const part of binGraphs) graphs.add(part.toJSON());
		}
		return tryStringify([
			expectedVersion,
			binFiles,
			binErrors,
			coverageMap && binCoverage.length > 0
				? Object.fromEntries(binCoverage.map((file) => [file, coverageMap.fileCoverageFor(file).toJSON()]))
				: undefined,
			time,
			graphs ? graphs.toJSON() : {}
		]);
	};

	const outputs = [];
	/**
	 * Write one blob per bin — or, when a bin's parts weighed apart under the
	 * pack target but serialize together over the cap, re-pack them with a
	 * target lowered by the measured inflation and write those bins instead.
	 * A single part is never re-split: a source file's coverage, a test-file
	 * record or an input's module graph can't be split below itself, so the one blob
	 * that can end up over the cap is one carrying a single part that weighs
	 * more than the cap with the wrapper around it (#228's exception — the
	 * wrapper counts toward the cap, so a part measuring just under the cap can
	 * still push its lone-part blob over it).
	 * @param {{ parts: MergePart[], chars: number }[]} bins
	 * @returns {Promise<void>}
	 */
	const writeBins = async (bins) => {
		for (const bin of bins) {
			const content = serializeBin(bin.parts, outputs.length === 0 ? executionTime : 0);
			if (content === null && bin.parts.length === 1) throw new RangeError("Invalid string length");
			if ((content === null || content.length > split) && bin.parts.length > 1) {
				// Together they weigh more than apart: the re-packed target is
				// below the parts' own sum, so this always ends in at least two
				// smaller bins and the recursion terminates.
				// Without a length to measure the inflation by, halve the bin.
				const target = content === null ? bin.chars / 2 : packTarget * (bin.chars / content.length);
				const rescaled = Math.max(1, Math.floor(target));
				await writeBins(packParts(bin.parts, rescaled));
				continue;
			}
			// The extras take the output's own extension, not a hardcoded one:
			// `x.json` gets `x-2.json`, not `x-2.blob`.
			const ext = path.extname(output);
			const blobPath =
				outputs.length === 0 ? output : path.join(path.dirname(output), `${path.basename(output, ext)}-${outputs.length + 1}${ext}`);
			await fs.writeFile(blobPath, content, "utf-8");
			outputs.push(blobPath);
		}
	};
	await writeBins(packParts(parts, packTarget));
	return outputs;
}

/**
 * Merge several blob files into one blob file, reading them one at a time so
 * only one input blob is parsed in memory at once.
 *
 * `files` and `errors` are concatenated, coverage maps are merged with
 * istanbul's `CoverageMap.merge`, execution times are summed (vitest sums them
 * for its duration line too) and module graphs are unioned by module id.
 *
 * The merged content is written as one blob while it fits: a blob is one
 * `flatted` string and V8 refuses strings longer than ~512M characters whatever
 * the heap (#228), so a union too big for one string is spread over several
 * blobs instead — coverage partitioned by source file (istanbul merging is per
 * source file, so the union over the outputs is the same map), and the test
 * files, errors and the module graphs (several, each the union of whole input
 * graphs, when one would be too big) placed on the blobs with room for them;
 * execution time stays on the first blob.
 *
 * @param {Object} opts
 * @param {string[]} opts.inputs - Blob files to merge.
 * @param {string} opts.output - Path of the merged blob to write; when the content is spread, the first blob keeps this name and the rest are numbered from it.
 * @param {string} opts.expectedVersion - Installed vitest version; every input must match.
 * @param {{ parse: Function, stringify: Function }} opts.flatted - `flatted` (see loadFlatted).
 * @param {{ createCoverageMap: Function } | null} opts.libCoverage - `@vitest/istanbul-lib-coverage` (see loadBlobLibraries); `null` refuses blobs that carry coverage.
 * @param {number} [opts.split=DEFAULT_MERGE_SPLIT] - Serialized characters (UTF-16 code units) a merged blob may weigh (`0` never splits).
 * @returns {Promise<{ outputs: string[] }>} The blob files written.
 * @throws {UnsupportedBlobError} When an input doesn't have the expected layout.
 * @throws {MissingLibCoverageError} When an input carries coverage and `libCoverage` is `null`.
 */
export async function reduceBlobFiles({ inputs, output, expectedVersion, flatted, libCoverage, split = DEFAULT_MERGE_SPLIT }) {
	const files = [];
	const errors = [];
	const environmentModules = [new EnvironmentModulesAccumulator()];
	const graphLimit = split ? split * PACK_TARGET_RATIO : Infinity;
	let coverageMap = null;
	let executionTime = 0;
	// Serialized length (characters) of the inputs, summed: a size hint for the
	// merged content, not an upper bound — the merged content is one
	// re-serialization of everything, and it can weigh more than the inputs'
	// serialized sizes summed up — so the written blob is checked too (see
	// writeReducedBlobs). Taken from the content itself — the same string the
	// blob is parsed from — never from a separate stat of the file. Only the
	// running total is kept, never the blobs themselves.
	let inputChars = 0;

	for (const input of inputs) {
		const content = await fs.readFile(input, "utf-8");
		inputChars += content.length;
		const blob = flatted.parse(content);
		assertBlobShape(blob, expectedVersion, input);
		const [, blobFiles, blobErrors, coverage, blobExecutionTime, blobEnvironmentModules] = blob;

		for (const file of blobFiles) files.push(file);
		for (const error of blobErrors) errors.push(error);
		executionTime += blobExecutionTime;
		if (!environmentModules[environmentModules.length - 1].tryAdd(blobEnvironmentModules, graphLimit)) {
			const next = new EnvironmentModulesAccumulator();
			next.tryAdd(blobEnvironmentModules, graphLimit);
			environmentModules.push(next);
		}

		if (coverage !== undefined && coverage !== null) {
			// Without the library the caller falls back to vitest's own single merge.
			if (!libCoverage) throw new MissingLibCoverageError(`${LIB_COVERAGE} not found to merge the coverage in ${path.basename(input)}`);
			try {
				coverageMap ??= libCoverage.createCoverageMap({});
				coverageMap.merge(coverage);
			} catch (err) {
				throw new UnsupportedBlobError(`${path.basename(input)}: coverage is not an istanbul coverage map (${err.message})`);
			}
		}
	}

	const outputs = await writeReducedBlobs({
		output,
		expectedVersion,
		files,
		errors,
		coverageMap,
		executionTime,
		environmentModules,
		flatted,
		split,
		inputChars
	});
	return { outputs };
}

/**
 * Split `items` into consecutive groups of at most `size`.
 * @template T
 * @param {T[]} items
 * @param {number} size
 * @returns {T[][]}
 */
export function chunk(items, size) {
	const groups = [];
	for (let i = 0; i < items.length; i += size) groups.push(items.slice(i, i + size));
	return groups;
}

/**
 * Run one reduction in a helper process.
 *
 * @param {Object} opts
 * @param {string} opts.jobFile - JSON job file for the helper.
 * @param {string} opts.cwd
 * @param {number|undefined} opts.maxOldSpaceMb - Heap ceiling for the helper.
 * @param {string} opts.nodeEnv
 * @param {string} [opts.helperPath] - Override the helper script (tests).
 * @returns {Promise<{ code: number, message: string, outputs?: string[] }>} `outputs` is the blob files the helper wrote (several when it spread the batch).
 */
function runReduceHelper({ jobFile, cwd, maxOldSpaceMb, nodeEnv, helperPath }) {
	const helper = helperPath ?? fileURLToPath(new URL("./merge-batches-helper.mjs", import.meta.url));
	return new Promise((resolve) => {
		const env = buildEnv({ maxOldSpaceMb, nodeEnv });
		const child = spawn(process.execPath, [helper, jobFile], { cwd, stdio: ["ignore", "pipe", "pipe"], env });
		let stdout = "";
		let stderr = "";
		child.stdout?.on("data", (d) => (stdout += d.toString()));
		child.stderr?.on("data", (d) => (stderr = (stderr + d.toString()).slice(-4000)));
		child.on("close", (code) => {
			// split() always returns at least one element, so pop() is never undefined.
			const last = /** @type {string} */ (stdout.trim().split("\n").pop());
			let message;
			let outputs;
			let result = false;
			try {
				const parsed = JSON.parse(last);
				message = parsed.message ?? "";
				if (Array.isArray(parsed.outputs) && parsed.outputs.length > 0) {
					outputs = parsed.outputs;
					result = true;
				}
			} catch {
				message = stderr.trim().split("\n").slice(-5).join("\n");
			}
			// Exit 0 without a result means the helper produced nothing this
			// runner can trust: falling back to the expected output would
			// silently drop every extra split blob it should have written.
			if ((code ?? 1) === 0 && !result) {
				resolve({ code: 1, message: message || "merge helper exited with code 0 without writing a result" });
				return;
			}
			resolve({ code: code ?? 1, message, outputs });
		});
		child.on("error", (err) => resolve({ code: 1, message: err.message }));
	});
}

/**
 * Reduce the blobs in rounds until every remaining blob fits one batch, when
 * there are more than `batchSize`.
 *
 * At or below `batchSize` nothing is merged and the blobs' own folder is
 * returned. Above it, rounds merge batches of up to `batchSize` blobs each, a
 * batch's helper writing one or several blobs for it: stopping there would
 * leave the final `vitest --mergeReports` parsing up to `batchSize`
 * whole-include-set coverage maps at once, which is what runs a large suite
 * out of memory. The last round takes every blob that's left and its helper
 * packs the union into blobs aimed at about three quarters of the `split` cap
 * (PACK_TARGET_RATIO), so a union near the cap can end in more than one blob
 * (#228), and every blob it writes stays under the cap — except that a blob
 * carrying only one part (a source file's coverage, a test-file record or one
 * input's module graph) can weigh over the cap, since that part can't be split below
 * itself and the blob's wrapper counts toward the cap too. A normal round that
 * ends with at least as many blobs as it started with also stops the loop (see
 * below), returning its own set for the final merge to union again.
 *
 * Every round writes its blobs to a fresh `round-<n>` directory under
 * `scratchDir` and removes the previous round's directory. `blobsDir` itself is
 * never modified. The caller owns `scratchDir` and removes it afterwards.
 *
 * @param {Object} opts
 * @param {string[]} opts.blobFiles - Absolute paths of the input blobs.
 * @param {string} opts.scratchDir - Empty directory this function may write into.
 * @param {number} opts.batchSize - Blobs per reduction (≥ 2).
 * @param {number} [opts.split=DEFAULT_MERGE_SPLIT] - Serialized characters (UTF-16 code units) a merged blob may weigh (`0` never splits).
 * @param {string} opts.vitestDir - Installed vitest package directory.
 * @param {string} opts.vitestVersion - Installed vitest version.
 * @param {string} opts.cwd
 * @param {number|undefined} opts.maxOldSpaceMb - Heap ceiling for each helper.
 * @param {string} [opts.nodeEnv='development']
 * @param {(msg: string) => void} [opts.log] - Round messages.
 * @param {(msg: string) => void} [opts.progress] - One line per merged batch, so a long merge keeps printing.
 * @param {string} [opts.helperPath] - Override the helper script (tests).
 * @returns {Promise<{ ok: boolean, dir?: string, rounds?: number, count?: number, unsupported?: boolean, missingLib?: boolean, message?: string }>}
 *   `ok: true` with the final directory, round count and blob count; or `ok: false`
 *   with `unsupported` (a blob had an unknown layout), `missingLib` (no `@vitest/istanbul-lib-coverage`)
 *   and the helper's `message`.
 */
export async function reduceBlobsInBatches(opts) {
	const {
		blobFiles,
		scratchDir,
		batchSize,
		split = DEFAULT_MERGE_SPLIT,
		vitestDir,
		vitestVersion,
		cwd,
		maxOldSpaceMb,
		nodeEnv = "development",
		log = () => {},
		progress = () => {},
		helperPath
	} = opts;

	if (blobFiles.length <= batchSize) return { ok: true, dir: path.dirname(blobFiles[0]), rounds: 0, count: blobFiles.length };

	const jobsDir = path.join(scratchDir, "jobs");
	await fs.mkdir(jobsDir, { recursive: true });

	let current = blobFiles;
	let previousDir = null;
	let round = 0;

	while (current.length > 1) {
		// The last round merges everything that's left in one helper, which
		// spreads the union over as many blobs as the cap requires.
		const finalRound = current.length <= batchSize;
		round++;
		const roundDir = path.join(scratchDir, `round-${round}`);
		await fs.mkdir(roundDir, { recursive: true });
		const groups = finalRound ? [current] : chunk(current, batchSize);
		log(
			`🧩 Merge round ${round}: ${current.length} blobs in ${groups.length} batch${groups.length === 1 ? "" : "es"} (up to ${batchSize} blobs per batch)`
		);

		const outputs = [];
		let merged = 0;
		for (const [index, group] of groups.entries()) {
			const output = path.join(roundDir, `merged-${index}.blob`);
			if (group.length === 1) {
				await fs.copyFile(group[0], output);
				outputs.push(output);
			} else {
				const jobFile = path.join(jobsDir, `round-${round}-${index}.json`);
				await fs.writeFile(jobFile, JSON.stringify({ vitestDir, expectedVersion: vitestVersion, inputs: group, output, split }));
				const { code, message, outputs: batchOutputs } = await runReduceHelper({ jobFile, cwd, maxOldSpaceMb, nodeEnv, helperPath });
				if (code !== 0) {
					return {
						ok: false,
						unsupported: code === UNSUPPORTED_EXIT_CODE,
						...(code === MISSING_LIB_COVERAGE_EXIT_CODE ? { missingLib: true } : {}),
						message: message || `merge helper exited with code ${code}`
					};
				}
				// A zero exit always comes with the blobs the helper wrote:
				// runReduceHelper reports a zero exit without a result as a failure.
				outputs.push(.../** @type {string[]} */ (batchOutputs));
			}
			merged += group.length;
			progress(`🧩 Merge round ${round}: batch ${index + 1}/${groups.length} done (${merged}/${current.length} blobs)`);
		}

		if (previousDir) await fs.rm(previousDir, { recursive: true, force: true });
		previousDir = roundDir;

		// The final round's set is the result. A normal round that ends with at
		// least as many blobs as it started with isn't guaranteed to shrink the
		// set by merging again, so stop there instead of merging the same
		// characters again forever — stopping is what guarantees the loop ends,
		// and the final merge unions the returned set either way.
		if (finalRound || outputs.length >= current.length) {
			return { ok: true, dir: roundDir, rounds: round, count: outputs.length };
		}
		current = outputs;
	}

	return { ok: true, dir: /** @type {string} */ (previousDir), rounds: round, count: current.length };
}
