/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: src/core/shard.mjs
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
 * @fileoverview Splitting one suite across several jobs (`shard`), and the
 * manifests `merge` checks the jobs against.
 * @module vitest-runner/src/core/shard
 *
 * Every shard discovers the files itself and sorts the full list the same way
 * (normalized relative path, compared by code unit), so every shard builds the
 * identical list. Shard `k` of `n` takes the files at positions `i` where
 * `i % n === k - 1`. A coverage shard writes a manifest next to its blobs with
 * the full list's digest, the list itself and the files it ran; `merge` refuses
 * to merge unless every shard is there once, every digest matches and the files
 * run add up to the list exactly.
 */

import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

/** Manifest format version. */
export const SHARD_MANIFEST_VERSION = 1;

/** Matches a manifest file name: `shard-<index>-of-<total>.json`. */
export const SHARD_MANIFEST_PATTERN = /^shard-(\d+)-of-(\d+)\.json$/;

/**
 * @typedef {Object} Shard
 * @property {number} index - 1-based shard number.
 * @property {number} total - Number of shards.
 */

/**
 * Parse a `k/n` shard string.
 * @param {string} value
 * @returns {Shard}
 * @throws {TypeError} When the string isn't `k/n` with `1 <= k <= n`.
 * @example
 * parseShard("2/4"); // { index: 2, total: 4 }
 */
export function parseShard(value) {
	const match = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(String(value ?? ""));
	if (!match) throw new TypeError(`vitest-runner: --shard must look like k/n (e.g. 2/4), got "${value}"`);
	return assertShard({ index: Number(match[1]), total: Number(match[2]) });
}

/**
 * Check a `shard` option and return it as `{ index, total }`.
 * @param {unknown} shard - `{ index, total }`, or a `k/n` string.
 * @returns {Shard}
 * @throws {TypeError}
 */
export function assertShard(shard) {
	if (typeof shard === "string") return parseShard(shard);
	const { index, total } = /** @type {any} */ (shard ?? {});
	if (!Number.isInteger(total) || total < 1)
		throw new TypeError(`vitest-runner: shard.total must be an integer of at least 1, got ${total}`);
	if (!Number.isInteger(index) || index < 1 || index > total) {
		throw new TypeError(`vitest-runner: shard.index must be an integer from 1 to ${total}, got ${index}`);
	}
	return { index, total };
}

/**
 * Take `--shard k/n` / `--shard=k/n` out of a vitest argument list.
 *
 * A repo's own harness forwards flags it doesn't know to `run()` as
 * `vitestArgs`, so `--shard` often arrives there. Vitest has a `--shard` of its
 * own; left in, every per-file run would shard its single file.
 *
 * @param {string[]} args
 * @returns {{ args: string[], shard: Shard | undefined }}
 * @throws {TypeError} When the flag has no value or a malformed one.
 */
export function extractShardArg(args) {
	const rest = [];
	/** @type {Shard | undefined} */
	let shard;
	for (let i = 0; i < args.length; i++) {
		const arg = args[i];
		if (arg === "--shard") {
			const value = args[i + 1];
			if (value === undefined || value.startsWith("-")) throw new TypeError("vitest-runner: --shard needs a value like 2/4");
			shard = parseShard(value);
			i++;
		} else if (arg.startsWith("--shard=")) {
			shard = parseShard(arg.slice("--shard=".length));
		} else {
			rest.push(arg);
		}
	}
	return { args: rest, shard };
}

/**
 * A path in the form shards compare: relative to `cwd`, `/`-separated, with no leading `./`.
 * @param {string} file
 * @param {string} [cwd] - Project root; an absolute `file` is made relative to it.
 * @returns {string}
 */
export function normalizeTestPath(file, cwd) {
	const relative = cwd && path.isAbsolute(file) ? path.relative(cwd, file) : file;
	return relative.replace(/\\/g, "/").replace(/^(?:\.\/)+/, "");
}

/**
 * Sort test paths the way every shard does: normalized, each path once,
 * compared by code unit, so neither the filesystem's order nor the locale can
 * change it.
 * @param {string[]} files
 * @param {string} [cwd] - Project root (see {@link normalizeTestPath}).
 * @returns {string[]} A new array of normalized paths.
 */
export function sortForShards(files, cwd) {
	return [...new Set(files.map((f) => normalizeTestPath(f, cwd)))].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * Digest of a sorted list, which every shard of one run must agree on.
 * @param {string[]} sorted - Output of {@link sortForShards}.
 * @returns {string} `sha256:<hex>`
 */
export function listDigest(sorted) {
	return `sha256:${createHash("sha256").update(JSON.stringify(sorted)).digest("hex")}`;
}

/**
 * The files shard `index` of `total` runs.
 * @param {string[]} sorted - Output of {@link sortForShards}.
 * @param {Shard} shard
 * @returns {string[]}
 */
export function selectShard(sorted, { index, total }) {
	return sorted.filter((_, i) => i % total === index - 1);
}

/**
 * Split a discovered file list for one shard.
 *
 * Returns the shard's files in the order the run would have used (so solo
 * files keep their priority order), each once, plus the full sorted list and
 * its digest.
 *
 * @param {string[]} discovered - Discovery's output, in run order.
 * @param {Shard} shard
 * @param {string} [cwd] - Project root (see {@link normalizeTestPath}).
 * @returns {{ files: string[], list: string[], digest: string }}
 */
export function applyShard(discovered, shard, cwd) {
	const list = sortForShards(discovered, cwd);
	const picked = new Set(selectShard(list, shard));
	const seen = new Set();
	const files = discovered.filter((f) => {
		const key = normalizeTestPath(f, cwd);
		if (!picked.has(key) || seen.has(key)) return false;
		seen.add(key);
		return true;
	});
	return { files, list, digest: listDigest(list) };
}

/**
 * The manifest file name for a shard.
 * @param {Shard} shard
 * @returns {string}
 */
export function manifestName({ index, total }) {
	return `shard-${index}-of-${total}.json`;
}

/**
 * The blob file name prefix for a shard, so several shards' blobs can share a directory.
 * @param {Shard} shard
 * @returns {string}
 */
export function blobPrefix({ index }) {
	return `shard-${index}-`;
}

/**
 * @typedef {Object} ShardManifest
 * @property {number} version - {@link SHARD_MANIFEST_VERSION}.
 * @property {number} index
 * @property {number} total
 * @property {string} root - The shard's project root, so `merge` can move paths onto its own.
 * @property {string|null} [config] - The vitest config the shard ran with, relative to `root` (`merge()` uses it unless given another).
 * @property {string|null} commit - The commit the shard ran (`git rev-parse HEAD`, else `GITHUB_SHA`), so shards of different runs can't be mixed.
 * @property {string} digest - {@link listDigest} of `list`.
 * @property {string[]} list - The full sorted list every shard split.
 * @property {string[]} files - The files this shard ran (normalized).
 * @property {Array<{ blob: string, file?: string }>} blobs - Blob file names in the directory, with the test file that wrote each (`file`, relative to `root`) (none for the untested-files blob).
 * @property {boolean} coverage - Whether this was a coverage run (with blobs) or a plain test run.
 * @property {string[]} failed - The files this shard ran that didn't pass (normalized).
 * @property {boolean} full - This shard holds the blob that carries every `coverage.include` file (coverage runs only).
 * @property {string|null} [provider] - The coverage provider the shard's vitest config used (coverage runs only).
 */

/**
 * Write a shard's manifest into its blobs directory.
 * @param {string} blobsDir
 * @param {Omit<ShardManifest, "version">} manifest
 * @returns {Promise<string>} The manifest's path.
 */
export async function writeManifest(blobsDir, manifest) {
	const file = path.join(blobsDir, manifestName(manifest));
	await fs.writeFile(file, `${JSON.stringify({ version: SHARD_MANIFEST_VERSION, ...manifest }, null, "\t")}\n`, "utf-8");
	return file;
}

/**
 * @typedef {ShardManifest & { dir: string, file: string }} LoadedManifest
 */

/**
 * Read every shard manifest in the given directories.
 * @param {string[]} dirs - Absolute directories.
 * @returns {Promise<LoadedManifest[]>}
 * @throws {Error} When a directory can't be read or a manifest isn't valid JSON.
 */
export async function readManifests(dirs) {
	const manifests = [];
	for (const dir of dirs) {
		let names;
		try {
			names = await fs.readdir(dir);
		} catch (err) {
			throw new Error(`vitest-runner: can't read ${dir}: ${/** @type {Error} */ (err).message}`, { cause: err });
		}
		for (const name of names.filter((n) => SHARD_MANIFEST_PATTERN.test(n)).sort()) {
			const file = path.join(dir, name);
			let data;
			try {
				data = JSON.parse(await fs.readFile(file, "utf-8"));
			} catch (err) {
				throw new Error(`vitest-runner: ${file} is not valid JSON: ${/** @type {Error} */ (err).message}`, { cause: err });
			}
			manifests.push({ ...data, dir, file });
		}
	}
	return manifests;
}

/**
 * Check that a set of manifests is exactly one run's shards: each shard once,
 * one list, and the files run adding up to that list with no gaps or overlaps.
 *
 * `ok` is about the set being complete and consistent. Files that ran but
 * failed are returned in `failed` (a complete set can still have failures).
 *
 * @param {LoadedManifest[]} manifests
 * @returns {{ ok: boolean, problems: string[], total?: number, list?: string[], coverage?: boolean, failed?: Array<{ file: string, shard: number }> }}
 */
export function checkManifests(manifests) {
	const problems = [];
	if (manifests.length === 0) return { ok: false, problems: ["no shard manifests (shard-<k>-of-<n>.json) found"] };

	for (const m of manifests) {
		if (m.version !== SHARD_MANIFEST_VERSION) problems.push(`${m.file}: manifest version ${m.version}, expected ${SHARD_MANIFEST_VERSION}`);
		if (!Array.isArray(m.list) || !Array.isArray(m.files) || !Array.isArray(m.blobs) || !Array.isArray(m.failed)) {
			problems.push(`${m.file}: missing list, files, failed or blobs`);
		}
	}
	if (problems.length > 0) return { ok: false, problems };

	const totals = [...new Set(manifests.map((m) => m.total))];
	if (totals.length > 1) {
		return { ok: false, problems: [`shards disagree on the shard count: ${manifests.map((m) => `${path.basename(m.file)}`).join(", ")}`] };
	}
	const total = totals[0];

	const byIndex = new Map();
	for (const m of manifests) {
		const seen = byIndex.get(m.index) ?? [];
		seen.push(m);
		byIndex.set(m.index, seen);
	}
	for (let k = 1; k <= total; k++) {
		const seen = byIndex.get(k) ?? [];
		if (seen.length === 0) problems.push(`shard ${k}/${total} is missing`);
		if (seen.length > 1) problems.push(`shard ${k}/${total} appears ${seen.length} times: ${seen.map((m) => m.file).join(", ")}`);
	}

	const commits = [...new Set(manifests.map((m) => m.commit ?? null))];
	const configs = [...new Set(manifests.map((m) => m.config ?? null))];
	if (configs.length > 1) {
		problems.push(
			`shards ran with different vitest configs: ${manifests.map((m) => `shard ${m.index} ${m.config ?? "auto-detected"}`).join(", ")}`
		);
	}
	if (commits.length > 1) {
		problems.push(`shards ran on different commits: ${manifests.map((m) => `shard ${m.index} ${m.commit ?? "unknown"}`).join(", ")}`);
	}

	const digests = [...new Set(manifests.map((m) => m.digest))];
	if (digests.length > 1) {
		const groups = digests.map(
			(d) =>
				`${d.slice(0, 19)}… (shards ${manifests
					.filter((m) => m.digest === d)
					.map((m) => m.index)
					.join(", ")})`
		);
		problems.push(`shards discovered different file lists: ${groups.join("; ")}`);
	}
	for (const m of manifests) {
		if (listDigest(m.list) !== m.digest) problems.push(`${m.file}: list doesn't match its digest`);
	}
	if (problems.length > 0) return { ok: false, problems };

	const list = manifests[0].list;
	const owner = new Map();
	for (const m of manifests) {
		for (const file of m.files) {
			const prev = owner.get(file);
			if (prev !== undefined) problems.push(`${file} ran in shard ${prev} and shard ${m.index}`);
			else owner.set(file, m.index);
		}
	}
	const listed = new Set(list);
	for (const file of owner.keys()) if (!listed.has(file)) problems.push(`${file} ran in shard ${owner.get(file)} but isn't in the list`);
	const missing = list.filter((file) => !owner.has(file));
	if (missing.length > 0) {
		const shown = missing.slice(0, 20).map((file) => `${file} (planned for shard ${(list.indexOf(file) % total) + 1})`);
		problems.push(`${missing.length} file(s) didn't run in any shard: ${shown.join(", ")}${missing.length > 20 ? ", …" : ""}`);
	}

	const kinds = new Set(manifests.map((m) => Boolean(m.coverage)));
	if (kinds.size > 1) {
		problems.push(
			`some shards ran with coverage and some without (coverage: ${manifests
				.filter((m) => m.coverage)
				.map((m) => m.index)
				.join(", ")})`
		);
	}
	const coverage = kinds.has(true) && kinds.size === 1;
	if (coverage) {
		const full = manifests.filter((m) => m.full);
		if (full.length === 0) problems.push("no shard holds the blob with every coverage.include file (expected shard 1)");
		if (full.length > 1) problems.push(`more than one shard holds a full blob: ${full.map((m) => m.index).join(", ")}`);
	}

	const failed = manifests.flatMap((m) => m.failed.map((file) => ({ file, shard: m.index }))).sort((a, b) => a.shard - b.shard);
	return problems.length > 0 ? { ok: false, problems } : { ok: true, problems, total, list, coverage, failed };
}

/**
 * Check a set of shard directories without merging anything: every shard is
 * there once, they all split the same list, every file ran exactly once and
 * passed. For plain (no coverage) sharded test runs; a coverage merge does the
 * same check itself.
 *
 * Resolves to the exit code (`0` only when the set is complete and nothing
 * failed), or with `json` to a report object carrying `exitCode`.
 *
 * @param {{ dirs: string[], cwd?: string, json?: boolean }} opts
 * @returns {Promise<number | object>}
 * @throws {TypeError} When no directory is given.
 * @example
 * const code = await check({ dirs: ["shards/1", "shards/2"] });
 */
export async function check({ dirs, cwd = process.cwd(), json = false }) {
	if (!Array.isArray(dirs) || dirs.length === 0) throw new TypeError("vitest-runner check: give at least one shard directory");
	let manifests;
	try {
		manifests = await readManifests(dirs.map((d) => path.resolve(cwd, d)));
	} catch (err) {
		const problems = [/** @type {Error} */ (err).message];
		if (!json) console.error(`❌ ${problems[0]}`);
		return json ? { exitCode: 1, mode: "check", problems } : 1;
	}
	const result = checkManifests(manifests);
	const failed = result.failed ?? [];
	const exitCode = result.ok && failed.length === 0 ? 0 : 1;
	if (!json) {
		if (!result.ok) {
			console.error("❌ The shards don't add up:");
			for (const p of result.problems) console.error(`   - ${p}`);
		} else {
			console.log(`🧩 ${result.total} shard(s), ${result.list?.length} test files, each run exactly once.`);
			if (failed.length > 0) {
				console.error(`❌ ${failed.length} file(s) failed:`);
				for (const f of failed) console.error(`   - ${f.file} (shard ${f.shard})`);
			}
		}
	}
	if (!json) return exitCode;
	return {
		exitCode,
		mode: "check",
		...(result.ok
			? { shards: result.total, testFiles: result.list?.length, coverage: result.coverage, failed }
			: { problems: result.problems })
	};
}
