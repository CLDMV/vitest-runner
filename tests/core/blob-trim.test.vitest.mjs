/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/core/blob-trim.test.vitest.mjs
 *	@Date: 2026-12-10T10:38:24-08:00 (1796927904)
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
 * @fileoverview Tests for per-file blob trimming (src/core/blob-trim.mjs, #202).
 *
 * The unit tests use hand-built coverage records. The end-to-end test runs the
 * merge-batches fixture twice: once through run() (blobs trimmed as each file
 * finishes) and once with plain per-file `vitest run --reporter=blob` (blobs
 * left whole), then merges each set and compares coverage-final.json.
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { run, runMergeReports, resolveBin } from "@cldmv/vitest-runner";
import { isUntouched, trimCoverage, stripPassingLogs, trimBlobFile, trimBlobInHelper } from "../../src/core/blob-trim.mjs";
import { findVitestPackage, loadBlobLibraries } from "../../src/core/merge-batches.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, "../..");
const FIXTURE = path.join(PKG_ROOT, "tests", "fixtures", "merge-batches");
const CONFIG = path.join(FIXTURE, "vitest.config.mjs");
const WORK = path.join(PKG_ROOT, "tmp", `blob-trim-tests-${process.pid}`);
const vitestBin = resolveBin(PKG_ROOT, "vitest", "vitest");
const vitestPkg = /** @type {{ dir: string, version: string }} */ (findVitestPackage(vitestBin));

/** @returns {Record<string, any>} an istanbul-style file record with the given counts */
const record = (path, { s = [0], f = [0], b = [[0, 0]] } = {}) => ({
	path,
	statementMap: {},
	fnMap: {},
	branchMap: {},
	s: Object.fromEntries(s.map((n, i) => [String(i), n])),
	f: Object.fromEntries(f.map((n, i) => [String(i), n])),
	b: Object.fromEntries(b.map((arms, i) => [String(i), arms]))
});

/** @param {string} dir */
const readJson = async (dir, file) => JSON.parse(await fs.readFile(path.join(dir, file), "utf-8"));

/** Source files listed in a blob's coverage map. */
const coveredFiles = (blob) => {
	const cov = blob[3] ?? {};
	// A serialized CoverageMap ({ data: { [path]: … } }) or a plain map ({ [path]: … }).
	const map = cov.data && typeof cov.data === "object" ? cov.data : cov;
	return Object.keys(map)
		.map((f) => path.basename(f))
		.sort();
};

beforeAll(async () => {
	await fs.rm(WORK, { recursive: true, force: true });
	await fs.mkdir(WORK, { recursive: true });
});

afterAll(async () => {
	await fs.rm(WORK, { recursive: true, force: true });
});

describe("isUntouched", () => {
	it("is true only when every statement, function and branch count is zero", () => {
		expect(isUntouched(record("/a.mjs"))).toBe(true);
		expect(isUntouched(record("/a.mjs", { s: [0, 1] }))).toBe(false);
		expect(isUntouched(record("/a.mjs", { f: [2] }))).toBe(false);
		expect(isUntouched(record("/a.mjs", { b: [[0, 3]] }))).toBe(false);
		expect(isUntouched({ ...record("/a.mjs"), bT: { 0: [0, 1] } })).toBe(false);
		expect(isUntouched({ s: {}, f: {}, b: {} })).toBe(true);
	});
});

describe("trimCoverage", () => {
	it("drops all-zero entries from a serialized CoverageMap", () => {
		const coverage = {
			data: {
				"/src/used.mjs": { data: record("/src/used.mjs", { s: [1, 0] }) },
				"/src/unused.mjs": { data: record("/src/unused.mjs") }
			}
		};
		expect(trimCoverage(coverage)).toEqual({ kept: 1, dropped: 1 });
		expect(Object.keys(coverage.data)).toEqual(["/src/used.mjs"]);
	});

	it("handles a plain map and leaves records without counts alone", () => {
		const coverage = { "/x.mjs": record("/x.mjs"), "/y.mjs": record("/y.mjs", { f: [1] }), "/odd": { note: "no counts" } };
		expect(trimCoverage(coverage)).toEqual({ kept: 2, dropped: 1 });
		expect(Object.keys(coverage).sort()).toEqual(["/odd", "/y.mjs"]);
	});

	it("does nothing to a missing coverage field", () => {
		expect(trimCoverage(undefined)).toEqual({ kept: 0, dropped: 0 });
	});
});

describe("stripPassingLogs", () => {
	it("drops logs from every task of a passing file and keeps them for other files", () => {
		const log = { content: "hi", type: "stdout" };
		const passing = { result: { state: "pass" }, logs: [log], tasks: [{ logs: [log, log], tasks: [{ logs: [log] }] }] };
		const failing = { result: { state: "fail" }, logs: [log], tasks: [{ logs: [log] }] };
		expect(stripPassingLogs([passing, failing, null])).toBe(4);
		expect(passing.logs).toBeUndefined();
		expect(passing.tasks[0].logs).toBeUndefined();
		expect(passing.tasks[0].tasks[0].logs).toBeUndefined();
		expect(failing.logs).toHaveLength(1);
		expect(failing.tasks[0].logs).toHaveLength(1);
	});

	it("ignores a files field that isn't an array", () => {
		expect(stripPassingLogs(undefined)).toBe(0);
	});
});

describe("trimBlobFile", () => {
	/** @type {{ parse: Function, stringify: Function }} */
	let flatted;
	beforeAll(async () => {
		({ flatted } = await loadBlobLibraries(vitestPkg.dir));
	});

	const write = async (name, blob) => {
		const file = path.join(WORK, name);
		await fs.writeFile(file, typeof blob === "string" ? blob : flatted.stringify(blob));
		return file;
	};
	const coverage = () => ({ data: { "/a.mjs": { data: record("/a.mjs", { s: [1] }) }, "/b.mjs": { data: record("/b.mjs") } } });
	const files = () => [{ result: { state: "pass" }, logs: [{ content: "x" }] }];

	it("trims coverage and logs and rewrites the blob", async () => {
		const file = await write("t1.blob", [vitestPkg.version, files(), [], coverage(), 1, {}]);
		expect(await trimBlobFile({ file, expectedVersion: vitestPkg.version, keepFull: false, flatted })).toEqual({
			trimmed: true,
			kept: 1,
			dropped: 1,
			logs: 1
		});
		const blob = flatted.parse(await fs.readFile(file, "utf-8"));
		expect(Object.keys(blob[3].data)).toEqual(["/a.mjs"]);
		expect(blob[1][0].logs).toBeUndefined();
	});

	it("keeps every coverage entry with keepFull, still dropping logs", async () => {
		const file = await write("t2.blob", [vitestPkg.version, files(), [], coverage(), 1, {}]);
		expect(await trimBlobFile({ file, expectedVersion: vitestPkg.version, keepFull: true, flatted })).toMatchObject({
			trimmed: true,
			logs: 1
		});
		const blob = flatted.parse(await fs.readFile(file, "utf-8"));
		expect(Object.keys(blob[3].data).sort()).toEqual(["/a.mjs", "/b.mjs"]);
	});

	it("doesn't rewrite a blob with nothing to drop", async () => {
		const original = flatted.stringify([vitestPkg.version, [], [], { data: { "/a.mjs": { data: record("/a.mjs", { s: [1] }) } } }, 1, {}]);
		const file = await write("t3.blob", original);
		expect(await trimBlobFile({ file, expectedVersion: vitestPkg.version, keepFull: false, flatted })).toEqual({
			trimmed: true,
			kept: 1,
			dropped: 0,
			logs: 0
		});
		expect(await fs.readFile(file, "utf-8")).toBe(original);
	});

	it("leaves an unreadable, malformed or other-version blob alone", async () => {
		const missing = path.join(WORK, "missing.blob");
		expect(await trimBlobFile({ file: missing, expectedVersion: vitestPkg.version, keepFull: false, flatted })).toEqual({ trimmed: false });

		const junk = await write("junk.blob", "blob");
		expect(await trimBlobFile({ file: junk, expectedVersion: vitestPkg.version, keepFull: false, flatted })).toEqual({ trimmed: false });

		const other = flatted.stringify(["0.0.0", files(), [], coverage(), 1, {}]);
		const otherFile = await write("other.blob", other);
		expect(await trimBlobFile({ file: otherFile, expectedVersion: vitestPkg.version, keepFull: false, flatted })).toEqual({
			trimmed: false
		});
		expect(await fs.readFile(otherFile, "utf-8")).toBe(other);
	});
});

describe("trimBlobInHelper", () => {
	it("trims a blob in the real helper process", async () => {
		const { flatted } = await loadBlobLibraries(vitestPkg.dir);
		const file = path.join(WORK, "helper.blob");
		await fs.writeFile(
			file,
			flatted.stringify([
				vitestPkg.version,
				[],
				[],
				{ data: { "/a.mjs": { data: record("/a.mjs", { s: [1] }) }, "/b.mjs": { data: record("/b.mjs") } } },
				1,
				{}
			])
		);
		const result = await trimBlobInHelper({ file, vitestBin, keepFull: false, cwd: PKG_ROOT, maxOldSpaceMb: undefined });
		expect(result).toEqual({ ok: true, trimmed: true, kept: 1, dropped: 1, logs: 0 });
	});

	it("leaves the blob alone when the vitest is another major", async () => {
		const fakeDir = path.join(WORK, "fake-v4", "node_modules", "vitest");
		await fs.mkdir(fakeDir, { recursive: true });
		await fs.writeFile(path.join(fakeDir, "package.json"), JSON.stringify({ name: "vitest", version: "4.1.0" }));
		const fakeBin = path.join(fakeDir, "vitest.mjs");
		await fs.writeFile(fakeBin, "");
		const file = path.join(WORK, "v4.blob");
		await fs.writeFile(file, "untouched");
		const result = await trimBlobInHelper({ file, vitestBin: fakeBin, keepFull: false, cwd: PKG_ROOT, maxOldSpaceMb: undefined });
		expect(result).toEqual({ ok: true, trimmed: false });
		expect(await fs.readFile(file, "utf-8")).toBe("untouched");
	});

	it("reports the helper's own error message", async () => {
		const result = await trimBlobInHelper({
			file: path.join(WORK, "x.blob"),
			vitestBin: path.join(WORK, "no-vitest-here", "vitest.mjs"),
			keepFull: false,
			cwd: PKG_ROOT,
			maxOldSpaceMb: undefined
		});
		expect(result.ok).toBe(false);
		expect(result.message).toMatch(/ENOENT/);
	});

	it("falls back to stderr, then to the exit code, when the helper prints no result", async () => {
		const noisy = path.join(WORK, "noisy-helper.mjs");
		await fs.writeFile(noisy, `process.stderr.write("boom\\n"); process.exit(1);`);
		const silent = path.join(WORK, "silent-helper.mjs");
		await fs.writeFile(silent, `process.exit(2);`);
		const base = { file: "x", vitestBin, keepFull: false, cwd: PKG_ROOT, maxOldSpaceMb: undefined };
		expect(await trimBlobInHelper({ ...base, helperPath: noisy })).toEqual({ ok: false, message: "boom" });
		expect(await trimBlobInHelper({ ...base, helperPath: silent })).toEqual({ ok: false, message: "trim helper exited with code 2" });
	});

	it("reports a helper that cannot be started", async () => {
		const result = await trimBlobInHelper({
			file: "x",
			vitestBin,
			keepFull: false,
			cwd: path.join(WORK, "does-not-exist"),
			maxOldSpaceMb: undefined
		});
		expect(result.ok).toBe(false);
		expect(result.message).toMatch(/ENOENT/);
	});
});

describe("run() — trimmed blobs merge to the same coverage", () => {
	/**
	 * Untrimmed blobs: each fixture file through plain `vitest run --reporter=blob`.
	 * @param {string} dir
	 */
	const plainBlobs = async (dir) => {
		await fs.mkdir(dir, { recursive: true });
		const cases = (await fs.readdir(path.join(FIXTURE, "cases"))).sort();
		for (const [i, name] of cases.entries()) {
			await new Promise((resolve, reject) => {
				const child = spawn(
					process.execPath,
					[
						vitestBin,
						"run",
						"--config",
						CONFIG,
						path.join("cases", name),
						"--coverage",
						`--coverage.reportsDirectory=${path.join(WORK, "plain-reports", String(i))}`,
						"--reporter=blob",
						`--outputFile=${path.join(dir, `plain-${i}.blob`)}`
					],
					{ cwd: FIXTURE, stdio: "ignore" }
				);
				child.on("close", resolve);
				child.on("error", reject);
			});
		}
		return dir;
	};

	it("keeps one whole blob, trims the rest, and merges to the untrimmed result", async () => {
		const trimmedDir = path.join(WORK, "trimmed", "blobs");
		await run({
			cwd: FIXTURE,
			testDir: path.join(FIXTURE, "cases"),
			vitestConfig: CONFIG,
			vitestArgs: ["--coverage"],
			mergeReports: false,
			blobsDir: trimmedDir,
			json: true,
			workers: 1,
			fsModuleCachePath: false,
			scratchDir: path.join(WORK, "trimmed", "scratch")
		});
		const { flatted } = await loadBlobLibraries(vitestPkg.dir);
		const trimmed = [];
		for (const name of await fs.readdir(trimmedDir))
			trimmed.push(coveredFiles(flatted.parse(await fs.readFile(path.join(trimmedDir, name), "utf-8"))));
		// The five per-file blobs plus the run's untested-files blob.
		expect(trimmed).toHaveLength(6);
		// The kept-whole blob (and any test that loads both sources) lists both files;
		// the blobs of tests that load one source list only that one.
		expect(trimmed.filter((files) => files.length === 2).length).toBeGreaterThanOrEqual(1);
		expect(trimmed.filter((files) => files.length === 1).length).toBeGreaterThanOrEqual(2);

		const plainDir = await plainBlobs(path.join(WORK, "plain", "blobs"));
		const plain = [];
		for (const name of await fs.readdir(plainDir))
			plain.push(coveredFiles(flatted.parse(await fs.readFile(path.join(plainDir, name), "utf-8"))));
		expect(plain.every((files) => files.length === 2)).toBe(true);

		const merge = async (blobsDir, name) => {
			const coverageDir = path.join(WORK, name, "coverage");
			const result = await runMergeReports(blobsDir, {
				cwd: FIXTURE,
				vitestBin,
				vitestConfig: CONFIG,
				quietOutput: true,
				batchSize: 0,
				extraCoverageArgs: [`--coverage.reportsDirectory=${coverageDir}`]
			});
			expect(result.exitCode).toBe(0);
			return readJson(coverageDir, "coverage-final.json");
		};
		expect(await merge(trimmedDir, "trimmed")).toEqual(await merge(plainDir, "plain"));
	}, 180_000);
});
