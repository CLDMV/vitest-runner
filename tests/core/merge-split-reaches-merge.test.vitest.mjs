/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/core/merge-split-reaches-merge.test.vitest.mjs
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
 * @fileoverview The split cap must actually reach the merge on every path that
 * takes it: `run()`'s `merge.split`, `merge()`'s `split`,
 * `runMergeReports`'s `split`, the bin's `--merge-split`, and the bin's
 * `merge --split`. Each row runs the
 * merge-batches fixture with a 4096-character cap and a batch size below its
 * blob count, so the reduction runs and the cap spreads the union over several
 * blobs — visible as "Reduced N blobs to M" with M > 1. With the cap not
 * forwarded, the resolver's 268435456 default applies and the small fixture
 * union ends in one blob, so every row fails.
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { merge, resolveBin, run, runMergeReports } from "@cldmv/vitest-runner";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, "../..");
const FIXTURE = path.join(PKG_ROOT, "tests", "fixtures", "merge-batches");
const CONFIG = path.join(FIXTURE, "vitest.config.mjs");
const WORK = path.join(PKG_ROOT, "tmp", `merge-split-reaches-${process.pid}`);
const vitestBin = resolveBin(PKG_ROOT, "vitest", "vitest");
const BIN = path.join(PKG_ROOT, "src", "bin", "vitest-runner.mjs");

/** The line the reduction prints once it has spread or shrunk the blob set. */
const reducedTo = (output) => {
	const match = /Reduced (\d+) blobs to (\d+) in (\d+) round/.exec(output ?? "");
	return match ? { from: Number(match[1]), to: Number(match[2]), rounds: Number(match[3]) } : null;
};

/**
 * Run the fixture's green files with the blob reporter, leaving the blobs for
 * a caller-driven merge.
 * @param {string} name
 * @param {string} [testDir]
 * @param {Record<string, unknown>} [extra] - Extra run() options.
 * @returns {Promise<string>} blobs directory
 */
async function makeFixtureBlobs(name, testDir = path.join(FIXTURE, "cases"), extra = {}) {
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
		scratchDir: path.join(WORK, name, "run-scratch"),
		...extra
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

describe("the split cap reaches the merge on every path", () => {
	it("run() forwards merge.split to the reduction", async () => {
		const result = await run({
			cwd: FIXTURE,
			testDir: path.join(FIXTURE, "cases"),
			vitestConfig: CONFIG,
			vitestArgs: ["--coverage", `--coverage.reportsDirectory=${path.join(WORK, "run", "coverage")}`],
			merge: { batch: 2, split: 4096 },
			blobsDir: path.join(WORK, "run", "blobs"),
			json: true,
			workers: 1,
			fsModuleCachePath: false,
			scratchDir: path.join(WORK, "run", "scratch")
		});
		const reduced = reducedTo(/** @type {any} */ (result).merge.output);
		expect(reduced).not.toBeNull();
		expect(/** @type {{ to: number }} */ (reduced).to).toBeGreaterThan(1);
	}, 300_000);

	it("merge() forwards split to the reduction", async () => {
		const shardOne = await makeFixtureBlobs("merge-shard-1", path.join(FIXTURE, "cases"), { shard: "1/2" });
		const shardTwo = await makeFixtureBlobs("merge-shard-2", path.join(FIXTURE, "cases"), { shard: "2/2" });
		const result = await merge({
			cwd: FIXTURE,
			blobs: [shardOne, shardTwo],
			batch: 2,
			split: 4096,
			index: false,
			args: [`--coverage.reportsDirectory=${path.join(WORK, "merge", "coverage")}`],
			json: true
		});
		const reduced = reducedTo(/** @type {any} */ (result).merge.output);
		expect(reduced).not.toBeNull();
		expect(/** @type {{ to: number }} */ (reduced).to).toBeGreaterThan(1);
	}, 300_000);

	it("runMergeReports() forwards split to the reduction", async () => {
		const blobsDir = await makeFixtureBlobs("direct");
		const { exitCode, output } = await runMergeReports(blobsDir, {
			cwd: FIXTURE,
			vitestBin,
			vitestConfig: CONFIG,
			quietOutput: true,
			batchSize: 2,
			split: 4096,
			extraCoverageArgs: [`--coverage.reportsDirectory=${path.join(WORK, "direct", "coverage")}`],
			scratchDir: path.join(WORK, "direct", "scratch")
		});
		expect(exitCode).toBe(0);
		const reduced = reducedTo(output);
		expect(reduced).not.toBeNull();
		expect(/** @type {{ to: number }} */ (reduced).to).toBeGreaterThan(1);
	}, 300_000);

	it("--merge-split through the bin reaches the reduction", () => {
		const blobsDir = path.join(WORK, "bin", "blobs");
		const result = spawnSync(
			process.execPath,
			[
				BIN,
				"--json",
				"--coverage",
				"--config",
				CONFIG,
				"--merge-batch-size",
				"2",
				"--merge-split",
				"4096",
				"--blobs-dir",
				blobsDir,
				// `cases` before any --coverage.x=y flag: a bare token after a
				// passthrough flag is read as that flag's value.
				"cases",
				`--coverage.reportsDirectory=${path.join(WORK, "bin", "coverage")}`
			],
			{ cwd: FIXTURE, encoding: "utf8", env: { ...process.env } }
		);
		expect(result.status).toBe(0);
		const json = JSON.parse(result.stdout.slice(result.stdout.indexOf("{")));
		const reduced = reducedTo(json.merge.output);
		expect(reduced).not.toBeNull();
		expect(/** @type {{ to: number }} */ (reduced).to).toBeGreaterThan(1);
	}, 300_000);

	it("--split through the bin's merge subcommand reaches the reduction", async () => {
		const shardOne = await makeFixtureBlobs("bin-merge-shard-1", path.join(FIXTURE, "cases"), { shard: "1/2" });
		const shardTwo = await makeFixtureBlobs("bin-merge-shard-2", path.join(FIXTURE, "cases"), { shard: "2/2" });
		const result = spawnSync(
			process.execPath,
			[
				BIN,
				"merge",
				shardOne,
				shardTwo,
				"--batch",
				"2",
				"--split",
				"4096",
				`--coverage.reportsDirectory=${path.join(WORK, "bin-merge", "coverage")}`,
				"--json"
			],
			{ cwd: FIXTURE, encoding: "utf8", env: { ...process.env } }
		);
		expect(result.status).toBe(0);
		const json = JSON.parse(result.stdout.slice(result.stdout.indexOf("{")));
		const reduced = reducedTo(/** @type {{ merge: { output: string } }} */ (json).merge.output);
		expect(reduced).not.toBeNull();
		expect(/** @type {{ to: number }} */ (reduced).to).toBeGreaterThan(1);
	}, 300_000);
});
