/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: src/core/merge-shards.mjs
 *	@Date: 2026-12-13T12:00:00-08:00 (1797192000)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-22T21:59:20-08:00 (1798005560)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *	@License: Apache-2.0 (see LICENSE)
 *
 */

/**
 * @fileoverview `merge()`: one coverage report from several shards' blobs.
 * @module vitest-runner/src/core/merge-shards
 *
 * Checks the shards' manifests (see shard.mjs) before anything is merged, so a
 * missing shard, a shard that discovered a different list, or a file that ran
 * twice or not at all fails the merge instead of producing a partial report.
 * Then it gathers the blobs into one directory (moving each shard's paths onto
 * this checkout when the shard ran somewhere else), adds any extra istanbul
 * coverage maps (browser coverage, say) as blobs of their own, and runs the same
 * batched `vitest --mergeReports`, summary and coverage index as `run()`.
 */

import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import chalk from "chalk";

import { resolveBin, resolveVitestConfig } from "../utils/resolve.mjs";
import { runMergeReports } from "./spawn.mjs";
import { printCoverageSummary, resolveCoverageDir } from "./report.mjs";
import {
	writeCoverageIndex,
	assertCoverageIndexOptions,
	DEFAULT_COVERAGE_INDEX_GRANULARITY,
	DEFAULT_COVERAGE_INDEX_PATHS
} from "./coverage-index.mjs";
import { SUPPORTED_VITEST_MAJORS, findVitestPackage, loadBlobLibraries } from "./merge-batches.mjs";
import {
	COVERAGE_THRESHOLDS_ENV,
	COVERAGE_V8_ENV,
	TESTED_ONLY_PROVIDER_PATH,
	TESTED_ONLY_VITEST_MAJORS,
	resolveCoverageV8
} from "./untested-coverage.mjs";
import { checkManifests, readManifests } from "./shard.mjs";
import { DEFAULT_SCRATCH_DIR, createRunScratchRoot, removeScratchRoot, removeScratchRootSync, sweepStaleScratchRoots } from "./scratch.mjs";

/**
 * @typedef {Object} MergeOptions
 * @property {string[]} blobs - Shard blob directories (one per shard, or one directory holding several shards' files). Relative paths resolve against `cwd`.
 * @property {string[]} [extra=[]] - Istanbul coverage maps (`coverage-final.json`) to add, e.g. from browser runs. Paths inside them may be relative to `cwd`, absolute under `cwd`, or absolute under another checkout of the same repo (the foreign prefix is replaced). A path that matches nothing in this checkout fails the merge, so the coverage can't shrink silently. They don't feed the coverage index.
 * @property {boolean} [thresholds=true] - `false` merges and reports without vitest's coverage threshold check (needs `@vitest/coverage-v8`), so a later step can check them.
 * @property {number} [worst=10] - Rows in the worst-coverage table (`0` = none).
 * @property {{ granularity?: "function"|"file", paths?: "table"|"full" } | false} [index] - The coverage index's layout (see `run()`'s `coverageIndexGranularity` / `coverageIndexPaths`); `false` skips it.
 * @property {number} [batch] - Merge batch size (see `run()`'s `merge.batch`).
 * @property {number} [heap] - `--max-old-space-size` in MB for the merge processes. Defaults to `VITEST_MERGE_HEAP_MB`, else `VITEST_HEAP_MB`, as in `run()`.
 * @property {number} [split] - Serialized characters (UTF-16 code units) a merged coverage blob may weigh (see `run()`'s `merge.split`).
 * @property {boolean} [json=false] - Return a JSON report instead of printing.
 * @property {string} [cwd=process.cwd()] - Project root.
 * @property {string} [config] - Vitest config path. Defaults to the one the shards ran with (recorded in their manifests), else auto-detected from `cwd`.
 * @property {string[]} [args=[]] - Extra vitest args for the merge, e.g. `--coverage.reportsDirectory=…`.
 * @property {string[]} [conditions=[]] - Extra `--conditions` for the merge processes.
 */

/** @param {string} text @returns {string} */
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Replace one project root with another in a blob's text.
 *
 * Paths in a blob are absolute (coverage keys, module ids, `file://` URLs) and
 * appear as JSON strings. A root is replaced only at the start of a string, or
 * right after `file://` / vite's `/@fs`, and only when a path separator or the
 * end of the string follows. So `/app` never matches inside `/app-other` or in
 * the middle of `/app/src/app/x.mjs`. A Windows root is also matched in its
 * forward-slash form (vite ids, `file:///C:/…`). Both roots must be from the
 * same kind of OS.
 *
 * @param {string} text
 * @param {string} from
 * @param {string} to
 * @returns {string}
 */
export function rebaseBlobText(text, from, to) {
	if (from === to) return text;
	/** @type {Map<string, string>} Each form as it appears inside a JSON string (backslashes escaped). */
	const forms = new Map();
	const add = (/** @type {string} */ a, /** @type {string} */ b) =>
		forms.set(JSON.stringify(a).slice(1, -1), JSON.stringify(b).slice(1, -1));
	add(from, to);
	if (from.includes("\\")) add(from.replace(/\\/g, "/"), to.replace(/\\/g, "/"));
	let out = text;
	for (const [a, b] of forms) {
		const pattern = new RegExp(String.raw`"((?:file:\/\/\/?|\/@fs\/?)?)` + escapeRegExp(a) + String.raw`(?=\/|\\\\|")`, "g");
		out = out.replace(pattern, (_, prefix) => `"${prefix}${b}`);
	}
	return out;
}

/**
 * For an absolute path from another checkout, the prefix to strip: the one that
 * leaves the longest tail existing under `cwd`.
 * @param {string} file
 * @param {string} cwd
 * @returns {string | null}
 */
export function foreignPrefix(file, cwd) {
	for (let i = 0; i < file.length - 1; i++) {
		if (file[i] !== "/" && file[i] !== "\\") continue;
		const rest = file.slice(i + 1);
		if (rest && existsSync(path.join(cwd, ...rest.split(/[\\/]+/)))) return file.slice(0, i + 1);
	}
	return null;
}

/**
 * Map a path from an extra coverage map onto `cwd`. The result must exist.
 *
 * Relative paths resolve against `cwd`, and absolute paths under `cwd` are kept.
 * Any other absolute path must start with `prefix` (the map's foreign checkout
 * root, see {@link readExtraMap}), which is swapped for `cwd`.
 *
 * @param {string} file
 * @param {string} cwd
 * @param {string | null} prefix
 * @returns {string | null} The path under `cwd`, or `null` when it doesn't map onto an existing file.
 */
export function mapExtraPath(file, cwd, prefix) {
	let mapped = null;
	if (!path.isAbsolute(file) && !/^[A-Za-z]:[\\/]/.test(file)) mapped = path.resolve(cwd, file);
	else if (path.resolve(file) === cwd || path.resolve(file).startsWith(`${cwd}${path.sep}`)) mapped = path.resolve(file);
	else if (prefix && file.startsWith(prefix)) mapped = path.join(cwd, ...file.slice(prefix.length).split(/[\\/]+/));
	return mapped && existsSync(mapped) ? mapped : null;
}

/**
 * Read one istanbul coverage map file and move its paths onto `cwd`.
 *
 * All the foreign paths in one map are taken to come from one checkout: the
 * prefix most of them agree on (the shortest on a tie) is the one stripped.
 * A path that doesn't then name an existing file is reported in `dropped`.
 *
 * @param {string} file
 * @param {string} cwd
 * @returns {Promise<{ map: Record<string, any>, kept: number, dropped: string[], prefix: string | null }>}
 */
export async function readExtraMap(file, cwd) {
	const raw = JSON.parse(await fs.readFile(file, "utf-8"));
	const entries = raw && typeof raw === "object" && raw.data && typeof raw.data === "object" ? raw.data : raw;
	const records = Object.entries(entries ?? {}).map(([key, value]) => {
		const fc = value?.data && typeof value.data === "object" && value.data.s ? value.data : value;
		return { key, fc, source: typeof fc?.path === "string" ? fc.path : key };
	});

	/** @type {Map<string, number>} */
	const votes = new Map();
	for (const { source } of records) {
		if (mapExtraPath(source, cwd, null)) continue;
		const candidate = path.isAbsolute(source) || /^[A-Za-z]:[\\/]/.test(source) ? foreignPrefix(source, cwd) : null;
		if (candidate) votes.set(candidate, (votes.get(candidate) ?? 0) + 1);
	}
	const prefix = [...votes].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0]?.[0] ?? null;

	/** @type {Record<string, any>} */
	const map = {};
	const dropped = [];
	for (const { key, fc, source } of records) {
		const mapped = mapExtraPath(source, cwd, prefix);
		if (!mapped) dropped.push(key);
		else map[mapped] = { ...fc, path: mapped };
	}
	return { map, kept: Object.keys(map).length, dropped, prefix };
}

/**
 * A shard root that is this checkout's parent or a folder inside it means
 * merge runs from the wrong directory of the same checkout, not from another
 * checkout: rebasing would point every path at files that don't exist.
 * @param {Array<{ index: number, root?: string }>} manifests
 * @param {string} cwd - Resolved merge directory.
 * @returns {string[]}
 */
export function nestedRootProblems(manifests, cwd) {
	const roots = [...new Set(manifests.map((m) => m.root).filter((r) => typeof r === "string" && r !== cwd))];
	return roots
		.filter((root) => {
			const down = path.relative(cwd, root);
			const up = path.relative(root, cwd);
			const inside = (rel) => rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
			return existsSync(root) && (inside(down) || inside(up));
		})
		.map((root) => `the shards ran in ${root}; run merge from that directory (it's running in ${cwd})`);
}

/**
 * The merge heap from the environment, the way `run()` reads it.
 * @returns {number | undefined}
 */
export function envHeap() {
	const value = process.env.VITEST_MERGE_HEAP_MB || process.env.VITEST_HEAP_MB;
	const mb = value ? parseInt(value, 10) : NaN;
	return mb > 0 ? mb : undefined;
}

/**
 * What `merge()` can't do on the installed vitest: `extra` writes blobs in
 * vitest 5's layout, and `thresholds: false` loads coverage-v8-tested-only.mjs,
 * verified on the same majors.
 * @param {string | null} version - Installed vitest version, or `null` when unknown.
 * @param {{ extra: boolean, thresholds: boolean }} features
 * @returns {string[]} Problems; empty when everything asked for is supported.
 */
export function versionProblems(version, { extra, thresholds }) {
	if (!extra && thresholds) return [];
	const major = version ? parseInt(version.split(".")[0], 10) : NaN;
	const majors = SUPPORTED_VITEST_MAJORS.filter((m) => TESTED_ONLY_VITEST_MAJORS.includes(m));
	if (majors.includes(major)) return [];
	const found = version ? `vitest ${version}` : "an unknown vitest version";
	const what = [extra && "--extra", !thresholds && "--no-thresholds"].filter(Boolean).join(" and ");
	return [`${what} need${what.includes(" and ") ? "" : "s"} vitest ${majors.join(", ")}.x; found ${found}`];
}

/**
 * Merge several shards' coverage blobs into one report.
 *
 * Resolves to the exit code (`0` when the merge and its threshold check pass),
 * or with `json` to a report object carrying `exitCode`.
 *
 * @param {MergeOptions} opts
 * @returns {Promise<number | object>}
 * @throws {TypeError} On invalid options.
 * @example
 * const code = await merge({ blobs: ["shards/1", "shards/2", "shards/3"] });
 */
export async function merge(opts) {
	const {
		cwd: cwdOpt = process.cwd(),
		blobs = [],
		extra = [],
		thresholds = true,
		worst = 10,
		index = {},
		batch,
		heap,
		split,
		json = false,
		config,
		args = [],
		conditions = []
	} = opts ?? {};
	const emit = !json;
	const cwd = path.resolve(cwdOpt);

	if (!Array.isArray(blobs) || blobs.length === 0) throw new TypeError("vitest-runner merge: give at least one shard blobs directory");
	const indexOptions =
		index === false
			? null
			: { granularity: index?.granularity ?? DEFAULT_COVERAGE_INDEX_GRANULARITY, paths: index?.paths ?? DEFAULT_COVERAGE_INDEX_PATHS };
	if (indexOptions) assertCoverageIndexOptions(indexOptions.granularity, indexOptions.paths);

	/** @param {string[]} problems */
	const fail = (problems) => {
		if (emit) {
			console.error(chalk.red("❌ Can't merge the shards:"));
			for (const p of problems) console.error(chalk.red(`   - ${p}`));
		}
		return json ? { exitCode: 1, mode: "merge", problems } : 1;
	};

	const dirs = blobs.map((d) => path.resolve(cwd, d));
	let manifests;
	try {
		manifests = await readManifests(dirs);
	} catch (err) {
		return fail([/** @type {Error} */ (err).message]);
	}
	const check = checkManifests(manifests);
	if (!check.ok) return fail(check.problems);

	const problems = [];
	if (!check.coverage) problems.push("these shards ran without coverage; use check() / vitest-runner check for them");
	for (const m of manifests) {
		for (const { blob } of m.blobs) if (!existsSync(path.join(m.dir, blob))) problems.push(`${m.file} lists ${blob}, which isn't there`);
	}
	const names = manifests.flatMap((m) => m.blobs.map((b) => b.blob));
	const duplicate = names.filter((n, i) => names.indexOf(n) !== i);
	if (duplicate.length > 0) problems.push(`blob names repeat across shards: ${[...new Set(duplicate)].join(", ")}`);
	const extraFiles = extra.map((f) => path.resolve(cwd, f));
	for (const f of extraFiles) if (!existsSync(f)) problems.push(`extra coverage map ${f} doesn't exist`);
	// A shard whose untested-files pass failed records no provider; the others say what the config uses.
	if (!thresholds && (manifests.some((m) => m.provider && m.provider !== "v8") || !manifests.some((m) => m.provider === "v8"))) {
		problems.push("thresholds: false needs the v8 coverage provider (the shards used another, or none recorded one)");
	}
	const coverageV8 = thresholds ? null : resolveCoverageV8(cwd);
	if (!thresholds && !coverageV8) problems.push("thresholds: false needs @vitest/coverage-v8 installed");

	const vitestBin = resolveBin(cwd, "vitest", "vitest");
	let vitestVersion = null;
	try {
		vitestVersion = findVitestPackage(vitestBin)?.version ?? null;
	} catch {
		// reported below when a feature needs it
	}
	problems.push(...versionProblems(vitestVersion, { extra: extra.length > 0, thresholds }));
	problems.push(...nestedRootProblems(manifests, cwd));
	if (problems.length > 0) return fail(problems);

	// Without --config, use the config the shards recorded, so the merge applies the same thresholds and reporters.
	const shardConfig = manifests[0].config;
	const vitestConfig = await resolveVitestConfig(cwd, config ?? (shardConfig ? path.join(cwd, shardConfig) : undefined));
	// With thresholds off, merge sets the provider itself; a repeated --coverage.provider would give vitest two values.
	const coverageArgs = args.filter(
		(a) => a.startsWith("--coverage.") && (thresholds || !/^--coverage\.(?:provider|customProviderModule)=/.test(a))
	);
	const otherArgs = args.filter((a) => a !== "--coverage" && !a.startsWith("--coverage."));

	await sweepStaleScratchRoots(cwd, DEFAULT_SCRATCH_DIR);
	const { root: scratchRoot, release } = await createRunScratchRoot(cwd, DEFAULT_SCRATCH_DIR);
	// On a signal, remove the scratch root before exiting, as run() does.
	const onSignal = () => {
		removeScratchRootSync(scratchRoot);
		process.exitCode = 130;
		process.exit();
	};
	process.once("SIGINT", onSignal);
	process.once("SIGTERM", onSignal);
	try {
		const work = path.join(scratchRoot, "merge-blobs");
		await fs.mkdir(work, { recursive: true });

		/** @type {Array<{ blob: string, testFile?: string }>} */
		const entries = [];
		let rebased = 0;
		for (const m of manifests) {
			const foreign = typeof m.root === "string" && m.root !== cwd;
			if (foreign) rebased++;
			for (const { blob, file } of m.blobs) {
				const src = path.join(m.dir, blob);
				const dest = path.join(work, blob);
				if (foreign) await fs.writeFile(dest, rebaseBlobText(await fs.readFile(src, "utf-8"), m.root, cwd), "utf-8");
				else await fs.copyFile(src, dest);
				entries.push({ blob: dest, ...(file !== undefined && { testFile: file }) });
			}
		}

		const extraReport = [];
		if (extraFiles.length > 0) {
			const vitestPkg = findVitestPackage(vitestBin);
			if (!vitestPkg) return fail(["can't find the installed vitest package to write the extra coverage blobs"]);
			const { flatted, libCoverage } = await loadBlobLibraries(vitestPkg.dir, { cwd });
			if (!libCoverage) {
				return fail([
					"can't find @vitest/istanbul-lib-coverage to read the --extra maps: install @vitest/coverage-v8 (or @vitest/coverage-istanbul) next to vitest"
				]);
			}
			for (const [i, file] of extraFiles.entries()) {
				const { map, kept, dropped } = await readExtraMap(file, cwd);
				const coverage = libCoverage.createCoverageMap(map).toJSON();
				// The blob layout vitest 5 writes: version, files, errors, coverage, executionTime, environmentModules.
				await fs.writeFile(path.join(work, `extra-${i}.json`), flatted.stringify([vitestPkg.version, [], [], coverage, 0, {}]), "utf-8");
				extraReport.push({ file: path.relative(cwd, file), files: kept });
				if (dropped.length > 0) {
					const shown = dropped.slice(0, 5).join(", ");
					return fail([
						`${path.relative(cwd, file)}: ${dropped.length} path(s) aren't in this checkout: ${shown}${dropped.length > 5 ? ", …" : ""}`
					]);
				}
			}
		}

		if (emit) {
			console.log(`\n${"=".repeat(80)}`);
			console.log(
				`📊 Merging ${check.total} shard(s): ${entries.length} blobs, ${check.list?.length ?? 0} test files` +
					(extraReport.length > 0 ? `, plus ${extraReport.length} extra coverage map(s)` : "")
			);
			if (rebased > 0) console.log(chalk.dim(`   ${rebased} shard(s) ran in another directory; their paths were moved onto ${cwd}`));
			if (!thresholds) console.log(chalk.dim("   Coverage thresholds are not checked (thresholds: false)"));
			console.log("=".repeat(80));
		}

		const providerArgs = thresholds ? [] : ["--coverage.provider=custom", `--coverage.customProviderModule=${TESTED_ONLY_PROVIDER_PATH}`];
		const { exitCode, output } = await runMergeReports(work, {
			cwd,
			vitestBin,
			vitestConfig,
			conditions,
			maxOldSpaceMb: heap ?? envHeap(),
			extraCoverageArgs: [...coverageArgs, ...providerArgs],
			extraArgs: otherArgs,
			quietOutput: json,
			batchSize: batch,
			split,
			scratchDir: path.join(scratchRoot, "merge-batches"),
			extraEnv: thresholds ? {} : { [COVERAGE_V8_ENV]: /** @type {string} */ (coverageV8), [COVERAGE_THRESHOLDS_ENV]: "off" }
		});

		const coverageSummary = await printCoverageSummary(cwd, coverageArgs, worst, { silent: json });

		let coverageIndex = null;
		if (indexOptions) {
			try {
				const vitestPkg = findVitestPackage(vitestBin);
				if (!vitestPkg) throw new Error("installed vitest package not found");
				const { flatted } = await loadBlobLibraries(vitestPkg.dir);
				coverageIndex = await writeCoverageIndex({
					entries,
					cwd,
					outputDir: coverageSummary?.coverageDir ?? resolveCoverageDir(cwd, coverageArgs),
					flatted,
					...indexOptions
				});
				if (emit)
					console.log(
						chalk.dim(
							`🗂️  Coverage index: ${path.relative(cwd, coverageIndex.path)} (${coverageIndex.files} source files, ${coverageIndex.testFiles} test files)`
						)
					);
			} catch (err) {
				if (emit) console.warn(chalk.yellow(`⚠️  Coverage index not written: ${/** @type {Error} */ (err)?.message ?? err}`));
			}
		}

		const failed = check.failed ?? [];
		if (emit && failed.length > 0) {
			console.error(chalk.red(`❌ ${failed.length} test file(s) failed in the shards:`));
			for (const f of failed) console.error(chalk.red(`   - ${f.file} (shard ${f.shard})`));
		}
		// Like an unsharded coverage run: a failed test file fails the run, whatever the merge did.
		const finalCode = failed.length > 0 ? 1 : exitCode;

		if (!json) return finalCode;
		return {
			exitCode: finalCode,
			failed,
			mode: "merge",
			shards: check.total,
			testFiles: check.list?.length ?? 0,
			blobs: entries.length,
			rebased,
			extra: extraReport,
			thresholds,
			merge: { exitCode, output },
			coverageSummary,
			coverageIndex
		};
	} finally {
		process.removeListener("SIGINT", onSignal);
		process.removeListener("SIGTERM", onSignal);
		await release();
		await removeScratchRoot(scratchRoot);
	}
}
