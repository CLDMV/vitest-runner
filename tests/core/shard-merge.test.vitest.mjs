/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/core/shard-merge.test.vitest.mjs
 *	@Date: 2026-12-13T12:00:00-08:00 (1797192000)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-22T21:59:25-08:00 (1798005565)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *	@License: Apache-2.0 (see LICENSE)
 *
 */

/**
 * @fileoverview End-to-end tests for `run({ shard })` + `merge()` against the
 * merge-batches fixture (5 passing files in cases/): the merged shards must give
 * the same coverage-summary.json and coverage-index.json as one unsharded run.
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { run, merge, check } from "@cldmv/vitest-runner";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, "../..");
const FIXTURE = path.join(PKG_ROOT, "tests", "fixtures", "merge-batches");
const CONFIG = path.join(FIXTURE, "vitest.config.mjs");
const WORK = path.join(PKG_ROOT, "tmp", `shard-merge-tests-${process.pid}`);
const CASES = path.join(FIXTURE, "cases");

/** @param {string} dir @param {string} file */
const readJson = async (dir, file) => JSON.parse(await fs.readFile(path.join(dir, file), "utf-8"));

/**
 * Run one shard of the fixture's cases/ with coverage.
 * @param {string} name
 * @param {{ index: number, total: number }} shard
 * @param {{ cwd?: string, config?: string, testDir?: string }} [where]
 * @returns {Promise<{ blobsDir: string, result: any }>}
 */
async function runShard(name, shard, where = {}) {
	const blobsDir = path.join(WORK, name, `shard-${shard.index}`);
	const result = await run({
		cwd: where.cwd ?? FIXTURE,
		testDir: where.testDir ?? CASES,
		vitestConfig: where.config ?? CONFIG,
		vitestArgs: ["--coverage"],
		shard,
		blobsDir,
		json: true,
		workers: 1,
		fsModuleCachePath: false,
		scratchDir: path.join(WORK, name, `scratch-${shard.index}`)
	});
	return { blobsDir, result };
}

/**
 * Merge shard directories into `<WORK>/<name>/coverage`.
 * @param {string} name
 * @param {string[]} blobs
 * @param {Object} [extra]
 * @returns {Promise<{ result: any, coverageDir: string }>}
 */
async function mergeShards(name, blobs, extra = {}) {
	const coverageDir = path.join(WORK, name, "coverage");
	const result = await merge({
		cwd: FIXTURE,
		config: CONFIG,
		blobs,
		args: [`--coverage.reportsDirectory=${coverageDir}`],
		json: true,
		...extra
	});
	return { result, coverageDir };
}

let unsharded;

beforeAll(async () => {
	await fs.rm(WORK, { recursive: true, force: true });
	await fs.mkdir(WORK, { recursive: true });
	const coverageDir = path.join(WORK, "unsharded", "coverage");
	const result = await run({
		cwd: FIXTURE,
		testDir: CASES,
		vitestConfig: CONFIG,
		vitestArgs: ["--coverage", `--coverage.reportsDirectory=${coverageDir}`],
		blobsDir: path.join(WORK, "unsharded", "blobs"),
		json: true,
		workers: 1,
		fsModuleCachePath: false,
		scratchDir: path.join(WORK, "unsharded", "scratch")
	});
	expect(result.exitCode).toBe(0);
	unsharded = {
		summary: await readJson(coverageDir, "coverage-summary.json"),
		index: await readJson(coverageDir, "coverage-index.json"),
		final: await readJson(coverageDir, "coverage-final.json")
	};
}, 240_000);

afterAll(async () => {
	await fs.rm(WORK, { recursive: true, force: true });
});

describe("run({ shard }) + merge()", () => {
	for (const total of [1, 2, 3, 7]) {
		it(`n=${total}: the merged shards match the unsharded run`, async () => {
			const name = `n${total}`;
			const shards = [];
			for (let index = 1; index <= total; index++) shards.push(await runShard(name, { index, total }));

			// Each shard ran its slice, kept its blobs and wrote a manifest; only shard 1 kept the untested-files blob.
			const ran = shards.map((s) => s.result.shard.files);
			expect(ran.reduce((a, b) => a + b, 0)).toBe(5);
			for (const { blobsDir, result } of shards) {
				expect(result.exitCode).toBe(0);
				expect(result.shard.of).toBe(5);
				const names = await fs.readdir(blobsDir);
				expect(names).toContain(`shard-${result.shard.index}-of-${total}.json`);
				expect(names.includes("shard-1-untested.json")).toBe(result.shard.index === 1);
				expect(names.some((n) => n.endsWith("untested.json") && n !== "shard-1-untested.json")).toBe(false);
				expect(names.filter((n) => n.endsWith(".blob")).every((n) => n.startsWith(`shard-${result.shard.index}-`))).toBe(true);
			}

			const { result, coverageDir } = await mergeShards(
				name,
				shards.map((s) => s.blobsDir)
			);
			expect(result.problems).toBeUndefined();
			expect(result.exitCode).toBe(0);
			expect(result.shards).toBe(total);
			expect(await readJson(coverageDir, "coverage-summary.json")).toEqual(unsharded.summary);
			expect(await readJson(coverageDir, "coverage-index.json")).toEqual(unsharded.index);
		}, 300_000);
	}

	it("records the shards' vitest config, and merge uses it when not given one", async () => {
		expect((await readJson(path.join(WORK, "n2", "shard-1"), "shard-1-of-2.json")).config).toBe("vitest.config.mjs");
		// A --config passed through to vitest is what the shard ran with, so that's what it records.
		const passDir = path.join(WORK, "config-arg");
		await run({
			cwd: FIXTURE,
			testDir: CASES,
			shard: { index: 3, total: 5 },
			blobsDir: passDir,
			vitestArgs: [`--config=${CONFIG}`],
			json: true,
			workers: 1,
			fsModuleCachePath: false,
			scratchDir: path.join(WORK, "config-arg-scratch")
		});
		expect((await readJson(passDir, "shard-3-of-5.json")).config).toBe(path.relative(FIXTURE, CONFIG).split(path.sep).join("/"));
		const coverageDir = path.join(WORK, "no-config", "coverage");
		const result = await merge({
			cwd: FIXTURE,
			blobs: [path.join(WORK, "n2", "shard-1"), path.join(WORK, "n2", "shard-2")],
			args: [`--coverage.reportsDirectory=${coverageDir}`],
			json: true
		});
		expect(result.exitCode).toBe(0);
		expect(await readJson(coverageDir, "coverage-summary.json")).toEqual(unsharded.summary);
	}, 120_000);

	it("merges from one combined directory too", async () => {
		const combined = path.join(WORK, "combined", "all");
		await fs.mkdir(combined, { recursive: true });
		for (const dir of [path.join(WORK, "n3", "shard-1"), path.join(WORK, "n3", "shard-2"), path.join(WORK, "n3", "shard-3")]) {
			for (const name of await fs.readdir(dir)) await fs.copyFile(path.join(dir, name), path.join(combined, name));
		}
		const { result, coverageDir } = await mergeShards("combined", [combined]);
		expect(result.exitCode).toBe(0);
		expect(await readJson(coverageDir, "coverage-summary.json")).toEqual(unsharded.summary);
	}, 120_000);

	it("refuses a missing shard and names it", async () => {
		const { result } = await mergeShards("missing", [path.join(WORK, "n3", "shard-1"), path.join(WORK, "n3", "shard-3")]);
		expect(result.exitCode).toBe(1);
		expect(result.problems).toContain("shard 2/3 is missing");
	});

	it("refuses shards from different splits", async () => {
		const { result } = await mergeShards("mixed", [path.join(WORK, "n2", "shard-1"), path.join(WORK, "n3", "shard-2")]);
		expect(result.exitCode).toBe(1);
		expect(result.problems.join("\n")).toMatch(/disagree on the shard count/);
	});

	it("fails the merge on a threshold, and thresholds: false reports without failing", async () => {
		const dirs = [path.join(WORK, "n2", "shard-1"), path.join(WORK, "n2", "shard-2")];
		const strict = await merge({
			cwd: FIXTURE,
			config: CONFIG,
			blobs: dirs,
			args: [`--coverage.reportsDirectory=${path.join(WORK, "thresholds", "strict")}`, "--coverage.thresholds.lines=101"],
			json: true
		});
		expect(strict.exitCode).not.toBe(0);
		const off = await merge({
			cwd: FIXTURE,
			config: CONFIG,
			blobs: dirs,
			thresholds: false,
			// The shards' own provider option, repeated as the docs say, must not clash with merge's.
			args: [
				`--coverage.reportsDirectory=${path.join(WORK, "thresholds", "off")}`,
				"--coverage.thresholds.lines=101",
				"--coverage.provider=v8"
			],
			json: true
		});
		expect(off.exitCode).toBe(0);
		expect(await readJson(path.join(WORK, "thresholds", "off"), "coverage-summary.json")).toEqual(unsharded.summary);
	}, 120_000);

	it("moves a shard that ran in another checkout onto this one", async () => {
		// A copy of the fixture at another path stands in for a CI runner's workspace.
		const other = path.join(WORK, "other-checkout");
		await fs.cp(FIXTURE, other, { recursive: true });
		const foreign = await runShard(
			"foreign",
			{ index: 2, total: 2 },
			{ cwd: other, config: path.join(other, "vitest.config.mjs"), testDir: path.join(other, "cases") }
		);
		expect(foreign.result.exitCode).toBe(0);
		const manifest = await readJson(foreign.blobsDir, "shard-2-of-2.json");
		expect(manifest.root).toBe(other);

		const { result, coverageDir } = await mergeShards("foreign-merge", [path.join(WORK, "n2", "shard-1"), foreign.blobsDir]);
		expect(result.exitCode).toBe(0);
		expect(result.rebased).toBe(1);
		const final = await readJson(coverageDir, "coverage-final.json");
		expect(Object.keys(final).every((k) => k.startsWith(FIXTURE))).toBe(true);
		expect(await readJson(coverageDir, "coverage-summary.json")).toEqual(unsharded.summary);
		expect(await readJson(coverageDir, "coverage-index.json")).toEqual(unsharded.index);
	}, 180_000);

	it("adds extra coverage maps, moving foreign paths onto this checkout", async () => {
		// The unsharded run's own map under a foreign prefix: merging it again changes hit counts, not percentages.
		const extra = {};
		for (const [key, value] of Object.entries(unsharded.final)) {
			const foreignPath = `/runner/_work/fixture/${path.relative(FIXTURE, key).split(path.sep).join("/")}`;
			extra[foreignPath] = { ...value, path: foreignPath };
		}
		const extraFile = path.join(WORK, "browser-coverage-final.json");
		await fs.writeFile(extraFile, JSON.stringify(extra));
		const { result, coverageDir } = await mergeShards("extra", [path.join(WORK, "n2", "shard-1"), path.join(WORK, "n2", "shard-2")], {
			extra: [extraFile]
		});
		expect(result.exitCode).toBe(0);
		expect(result.extra).toEqual([{ file: path.relative(FIXTURE, extraFile), files: Object.keys(extra).length }]);
		const final = await readJson(coverageDir, "coverage-final.json");
		expect(Object.keys(final).sort()).toEqual(Object.keys(unsharded.final).sort());

		// A path that isn't in this checkout fails the merge instead of shrinking the coverage.
		const stray = {
			...extra,
			"/runner/_work/fixture/src/gone.mjs": { ...Object.values(extra)[0], path: "/runner/_work/fixture/src/gone.mjs" }
		};
		const strayFile = path.join(WORK, "stray-coverage-final.json");
		await fs.writeFile(strayFile, JSON.stringify(stray));
		const refused = await mergeShards("extra-stray", [path.join(WORK, "n2", "shard-1"), path.join(WORK, "n2", "shard-2")], {
			extra: [strayFile]
		});
		expect(refused.result.exitCode).toBe(1);
		expect(refused.result.problems[0]).toMatch(/1 path\(s\) aren't in this checkout: \/runner\/_work\/fixture\/src\/gone.mjs/);
		const summary = await readJson(coverageDir, "coverage-summary.json");
		expect(summary.total.lines.pct).toBe(unsharded.summary.total.lines.pct);
		expect(await readJson(coverageDir, "coverage-index.json")).toEqual(unsharded.index);
	}, 120_000);

	it("a plain (no coverage) shard runs only its slice", async () => {
		const result = await run({
			cwd: FIXTURE,
			testDir: CASES,
			vitestConfig: CONFIG,
			vitestArgs: ["--shard", "3/3"],
			json: true,
			workers: 1,
			fsModuleCachePath: false,
			scratchDir: path.join(WORK, "plain", "scratch")
		});
		expect(result.exitCode).toBe(0);
		expect(result.shard).toMatchObject({ index: 3, total: 3, files: 1, of: 5 });
		expect(result.results.all).toHaveLength(1);
	}, 120_000);

	it("plain shards write manifests that check() adds up, failures included", async () => {
		// The whole fixture: cases/ (5 passing files) plus red/ (1 failing file).
		const dirs = [];
		for (let index = 1; index <= 2; index++) {
			const blobsDir = path.join(WORK, "plain-check", `shard-${index}`);
			await run({
				cwd: FIXTURE,
				testDir: FIXTURE,
				vitestConfig: CONFIG,
				vitestArgs: [`--shard=${index}/2`],
				blobsDir,
				json: true,
				workers: 1,
				fsModuleCachePath: false,
				scratchDir: path.join(WORK, "plain-check", `scratch-${index}`)
			});
			dirs.push(blobsDir);
		}
		const result = await check({ dirs, json: true });
		expect(result).toMatchObject({ exitCode: 1, shards: 2, testFiles: 6, coverage: false });
		expect(result.failed.map((f) => f.file)).toEqual(["red/wrong-sum.test.vitest.mjs"]);
		// Without the shard that ran it, the failing file shows up as missing instead.
		const owner = result.failed[0].shard;
		const partial = await check({ dirs: dirs.filter((_, i) => i + 1 !== owner), json: true });
		expect(partial.exitCode).toBe(1);
		expect(partial.problems).toContain(`shard ${owner}/2 is missing`);
		// merge() refuses plain shards.
		const merged = await merge({ cwd: FIXTURE, config: CONFIG, blobs: dirs, json: true });
		expect(merged.exitCode).toBe(1);
		expect(merged.problems.join("\n")).toMatch(/ran without coverage/);
	}, 180_000);

	it("a failed test file fails the merge, like an unsharded run", async () => {
		const dirs = [];
		for (let index = 1; index <= 2; index++) dirs.push((await runShard("red", { index, total: 2 }, { testDir: FIXTURE })).blobsDir);
		const { result, coverageDir } = await mergeShards("red-merge", dirs);
		expect(result.exitCode).toBe(1);
		expect(result.failed.map((f) => f.file)).toEqual(["red/wrong-sum.test.vitest.mjs"]);
		// The report is still written.
		expect((await readJson(coverageDir, "coverage-summary.json")).total).toBeDefined();
	}, 180_000);

	it("records the resolved root, and clears an earlier manifest even when the run fails early", async () => {
		const blobsDir = path.join(WORK, "root-check");
		await run({
			cwd: `${FIXTURE}${path.sep}`,
			testDir: CASES,
			vitestConfig: CONFIG,
			shard: { index: 1, total: 5 },
			blobsDir,
			json: true,
			workers: 1,
			fsModuleCachePath: false,
			scratchDir: path.join(WORK, "root-check-scratch")
		});
		expect((await readJson(blobsDir, "shard-1-of-5.json")).root).toBe(FIXTURE);

		await fs.writeFile(path.join(blobsDir, "shard-2-of-5.json"), "{}");
		await run({
			cwd: FIXTURE,
			testListFile: path.join(WORK, "no-such-list.json"),
			shard: { index: 2, total: 5 },
			blobsDir,
			json: true,
			fsModuleCachePath: false,
			scratchDir: path.join(WORK, "root-check-scratch")
		}).catch(() => {});
		const left = await fs.readdir(blobsDir).catch(() => []);
		expect(left.filter((n) => n.startsWith("shard-"))).not.toContain("shard-2-of-5.json");
		expect(left).not.toContain("shard-1-of-5.json");
	}, 120_000);

	it("thresholds: false accepts a shard that recorded no provider, as long as another recorded v8", async () => {
		const dirs = [];
		for (const k of [1, 2]) {
			const dir = path.join(WORK, "provider", `shard-${k}`);
			await fs.cp(path.join(WORK, "n2", `shard-${k}`), dir, { recursive: true });
			dirs.push(dir);
		}
		const manifestFile = path.join(dirs[1], "shard-2-of-2.json");
		await fs.writeFile(manifestFile, JSON.stringify({ ...(await readJson(dirs[1], "shard-2-of-2.json")), provider: null }));
		const ok = await merge({
			cwd: FIXTURE,
			config: CONFIG,
			blobs: dirs,
			thresholds: false,
			args: [`--coverage.reportsDirectory=${path.join(WORK, "provider", "coverage")}`],
			json: true
		});
		expect(ok.exitCode).toBe(0);
		const first = path.join(dirs[0], "shard-1-of-2.json");
		await fs.writeFile(first, JSON.stringify({ ...(await readJson(dirs[0], "shard-1-of-2.json")), provider: "istanbul" }));
		const refused = await merge({ cwd: FIXTURE, config: CONFIG, blobs: dirs, thresholds: false, json: true });
		expect(refused.exitCode).toBe(1);
		expect(refused.problems.join("\n")).toMatch(/needs the v8 coverage provider/);
	}, 120_000);

	it("takes --blobs-dir out of vitestArgs on a shard, as a harness forwards it", async () => {
		const blobsDir = path.join(WORK, "harness-blobs");
		await run({
			cwd: FIXTURE,
			testDir: CASES,
			vitestConfig: CONFIG,
			vitestArgs: ["--shard=4/5", `--blobs-dir=${blobsDir}`],
			json: true,
			workers: 1,
			fsModuleCachePath: false,
			scratchDir: path.join(WORK, "harness-scratch")
		});
		expect((await readJson(blobsDir, "shard-4-of-5.json")).index).toBe(4);
		await expect(run({ cwd: FIXTURE, testDir: CASES, vitestArgs: ["--shard=1/5", "--blobs-dir"], json: true })).rejects.toThrow(
			/--blobs-dir needs a directory/
		);
		await expect(
			run({ cwd: FIXTURE, testDir: CASES, blobsDir: "a", vitestArgs: ["--shard=1/5", "--blobs-dir=b"], json: true })
		).rejects.toThrow(/blobsDir a and --blobs-dir b disagree/);
	}, 120_000);

	it("rejects mergeReports: true on a shard, and conflicting shard values", async () => {
		await expect(run({ cwd: FIXTURE, shard: { index: 1, total: 2 }, mergeReports: true })).rejects.toThrow(/can't merge its own coverage/);
		await expect(run({ cwd: FIXTURE, shard: "1/2", vitestArgs: ["--shard=2/2"] })).rejects.toThrow(/disagree/);
	});
});
