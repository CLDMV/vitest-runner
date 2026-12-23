/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/core/merge-batch-deprecation.test.vitest.mjs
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
 * @fileoverview The deprecated `mergeBatchSize` alias warns once per process
 * with a `DeprecationWarning` (code `CLDMV_VITEST_RUNNER_MERGE_BATCH_SIZE`)
 * pointing at `merge: { batch }`; `merge.batch` never warns and wins when both
 * are given; the `VITEST_MERGE_BATCH_SIZE` environment variable never warns;
 * and the CLI's `--merge-batch-size` never warns, because the bin forwards it
 * as `merge.batch` rather than through the alias.
 */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, "../..");
const FIXTURE = path.join(PKG_ROOT, "tests", "fixtures", "merge-batches");
const CONFIG = path.join(FIXTURE, "vitest.config.mjs");
const WORK = path.join(PKG_ROOT, "tmp", `merge-batch-deprecation-${process.pid}`);
const BIN = path.join(PKG_ROOT, "src", "bin", "vitest-runner.mjs");

/**
 * Collect the process's warning events while `fn` runs, waiting for
 * `process.emitWarning`'s asynchronous delivery after it returns.
 * @param {() => Promise<unknown>} fn
 * @returns {Promise<Error[]>}
 */
async function collectWarnings(fn) {
	/** @type {Error[]} */
	const warnings = [];
	const onWarning = (/** @type {Error} */ warning) => warnings.push(warning);
	process.on("warning", onWarning);
	try {
		await fn();
		for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
	} finally {
		process.off("warning", onWarning);
	}
	return warnings;
}

/**
 * Load a fresh copy of the runner module, so the once-per-process warning flag
 * starts unset and rows don't depend on each other's order.
 * @returns {Promise<{ run: Function }>}
 */
const freshRunner = async () => {
	vi.resetModules();
	return /** @type {any} */ (await import("../../src/index.mjs"));
};

beforeAll(async () => {
	await fs.rm(WORK, { recursive: true, force: true });
	await fs.mkdir(path.join(WORK, "empty"), { recursive: true });
});

afterAll(async () => {
	await fs.rm(WORK, { recursive: true, force: true });
});

describe("the mergeBatchSize deprecation warning", () => {
	it("warns once per process, and a second call stays silent", async () => {
		const { run } = await freshRunner();
		const base = {
			cwd: PKG_ROOT,
			testDir: path.join(WORK, "empty"),
			vitestConfig: CONFIG,
			json: true
		};
		const warnings = await collectWarnings(async () => {
			await run({ ...base, mergeBatchSize: 2 });
			await run({ ...base, mergeBatchSize: 2 });
		});
		const deprecations = warnings.filter((w) => w.code === "CLDMV_VITEST_RUNNER_MERGE_BATCH_SIZE");
		expect(deprecations).toHaveLength(1);
		expect(deprecations[0].name).toBe("DeprecationWarning");
		expect(String(deprecations[0].message)).toContain("merge: { batch }");
	}, 60_000);

	it("merge.batch never warns", async () => {
		const { run } = await freshRunner();
		const warnings = await collectWarnings(() =>
			run({
				cwd: PKG_ROOT,
				testDir: path.join(WORK, "empty"),
				vitestConfig: CONFIG,
				merge: { batch: 2 },
				json: true
			})
		);
		expect(warnings.filter((w) => w.code === "CLDMV_VITEST_RUNNER_MERGE_BATCH_SIZE")).toHaveLength(0);
	}, 60_000);

	it("with both given, merge.batch wins and the alias still warns", async () => {
		const { run } = await freshRunner();
		let result;
		const warnings = await collectWarnings(async () => {
			result = await run({
				cwd: FIXTURE,
				testDir: path.join(FIXTURE, "cases"),
				vitestConfig: CONFIG,
				vitestArgs: ["--coverage", `--coverage.reportsDirectory=${path.join(WORK, "both", "coverage")}`],
				merge: { batch: 2, split: 4096 },
				mergeBatchSize: 50,
				blobsDir: path.join(WORK, "both", "blobs"),
				json: true,
				workers: 1,
				fsModuleCachePath: false,
				scratchDir: path.join(WORK, "both", "scratch")
			});
		});
		// merge.batch (2) won over the alias (50): the reduction ran and spread
		// the union, instead of leaving the 5 blobs unbatched.
		const output = /** @type {any} */ (result).merge.output;
		const match = /Reduced (\d+) blobs to (\d+) in (\d+) round/.exec(output ?? "");
		expect(match).not.toBeNull();
		expect(Number(/** @type {RegExpExecArray} */ (match)[2])).toBeGreaterThan(1);
		const deprecations = warnings.filter((w) => w.code === "CLDMV_VITEST_RUNNER_MERGE_BATCH_SIZE");
		expect(deprecations).toHaveLength(1);
	}, 300_000);

	it("a given mergeBatchSize still batches when merge.batch is absent", async () => {
		const { run } = await freshRunner();
		const result = await run({
			cwd: FIXTURE,
			testDir: path.join(FIXTURE, "cases"),
			vitestConfig: CONFIG,
			vitestArgs: ["--coverage", `--coverage.reportsDirectory=${path.join(WORK, "alias-batches", "coverage")}`],
			merge: {},
			mergeBatchSize: 2,
			blobsDir: path.join(WORK, "alias-batches", "blobs"),
			json: true,
			workers: 1,
			fsModuleCachePath: false,
			scratchDir: path.join(WORK, "alias-batches", "scratch")
		});
		// `merge` is given but `merge.batch` is absent, so the deprecated alias
		// is still what batching is keyed from (a mutant that ignores the alias
		// whenever `merge` is present fails here: with the default 50 the
		// fixture's blobs stay unbatched and no "Reduced" line is printed).
		// Without a split cap the union fits one blob, so "to 1" is the
		// expected end.
		const output = /** @type {any} */ (result).merge.output;
		const match = /Reduced (\d+) blobs to (\d+) in (\d+) round/.exec(output ?? "");
		expect(match).not.toBeNull();
		expect(Number(/** @type {RegExpExecArray} */ (match)[3])).toBeGreaterThan(0);
	}, 300_000);

	it("falls back to console.warn when process.emitWarning is unavailable", async () => {
		const { run } = await freshRunner();
		const originalEmitWarning = process.emitWarning;
		const originalWarn = console.warn;
		/** @type {unknown[][]} */
		const warned = [];
		console.warn = (...args) => warned.push(args);
		process.emitWarning = undefined;
		try {
			await run({
				cwd: PKG_ROOT,
				testDir: path.join(WORK, "empty"),
				vitestConfig: CONFIG,
				mergeBatchSize: 2,
				json: true
			});
		} finally {
			process.emitWarning = originalEmitWarning;
			console.warn = originalWarn;
		}
		expect(warned).toHaveLength(1);
		expect(String(warned[0][0])).toContain("merge: { batch }");
	}, 60_000);

	it("--merge-batch-size through the bin never warns (the bin forwards merge.batch)", () => {
		const result = spawnSync(
			process.execPath,
			[
				BIN,
				"--json",
				"--coverage",
				"--config",
				CONFIG,
				"--merge-batch-size",
				"50",
				// `cases` before any --coverage.x=y flag: a bare token after a
				// passthrough flag is read as that flag's value.
				"cases",
				"--blobs-dir",
				path.join(WORK, "bin", "blobs"),
				`--coverage.reportsDirectory=${path.join(WORK, "bin", "coverage")}`
			],
			{ cwd: FIXTURE, encoding: "utf8", env: { ...process.env } }
		);
		expect(result.status).toBe(0);
		expect(result.stderr).not.toContain("DeprecationWarning");
		expect(result.stderr).not.toContain("CLDMV_VITEST_RUNNER_MERGE_BATCH_SIZE");
		expect(result.stderr).not.toContain("deprecated");
	}, 300_000);

	it("VITEST_MERGE_BATCH_SIZE never warns (only the deprecated option does)", async () => {
		const { run } = await freshRunner();
		const original = process.env.VITEST_MERGE_BATCH_SIZE;
		process.env.VITEST_MERGE_BATCH_SIZE = "2";
		try {
			const warnings = await collectWarnings(() =>
				run({
					cwd: PKG_ROOT,
					testDir: path.join(WORK, "empty"),
					vitestConfig: CONFIG,
					json: true
				})
			);
			// The env var is a documented source for the batch size, not the
			// deprecated alias: it sets the same `merge.batch` and never warns.
			expect(warnings.filter((w) => w.code === "CLDMV_VITEST_RUNNER_MERGE_BATCH_SIZE")).toHaveLength(0);
		} finally {
			if (original === undefined) delete process.env.VITEST_MERGE_BATCH_SIZE;
			else process.env.VITEST_MERGE_BATCH_SIZE = original;
		}
	}, 60_000);
});
