/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/core/shard.test.vitest.mjs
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
 * @fileoverview Tests for splitting a suite into shards and checking the shards'
 * manifests (src/core/shard.mjs), the `--shard` CLI flag, the merge CLI's
 * argument parsing and the path helpers of src/core/merge-shards.mjs.
 */

import { describe, it, expect, afterAll } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
	applyShard,
	check,
	assertShard,
	checkManifests,
	extractShardArg,
	listDigest,
	manifestName,
	parseShard,
	readManifests,
	selectShard,
	sortForShards,
	writeManifest,
	SHARD_MANIFEST_VERSION
} from "../../src/core/shard.mjs";
import {
	envHeap,
	nestedRootProblems,
	foreignPrefix,
	mapExtraPath,
	rebaseBlobText,
	readExtraMap,
	versionProblems
} from "../../src/core/merge-shards.mjs";
import { parseArguments } from "../../src/cli/args.mjs";
import { parseMergeArguments } from "../../src/cli/merge-command.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, "../..");
const WORK = path.join(PKG_ROOT, "tmp", `shard-tests-${process.pid}`);

afterAll(async () => {
	await fs.rm(WORK, { recursive: true, force: true });
});

/** 23 paths in a deliberately unsorted, mixed-separator order. */
const FILES = Array.from({ length: 23 }, (_, i) => {
	const dir = ["b", "a", "c\\deep", "A"][i % 4];
	return `${dir}/${String.fromCharCode(122 - i)}-${i}.test.vitest.mjs`;
});

describe("parseShard / assertShard", () => {
	it("parses k/n", () => {
		expect(parseShard("2/4")).toEqual({ index: 2, total: 4 });
		expect(parseShard(" 1 / 1 ")).toEqual({ index: 1, total: 1 });
	});

	it.each(["", "2", "0/4", "5/4", "1/0", "a/b", "1/2/3", "-1/2"])("rejects %j", (value) => {
		expect(() => parseShard(value)).toThrow(TypeError);
	});

	it("accepts { index, total } and k/n strings, rejects the rest", () => {
		expect(assertShard({ index: 3, total: 3 })).toEqual({ index: 3, total: 3 });
		expect(assertShard("1/2")).toEqual({ index: 1, total: 2 });
		expect(() => assertShard({ index: 0, total: 3 })).toThrow(/shard.index/);
		expect(() => assertShard({ index: 1.5, total: 3 })).toThrow(/shard.index/);
		expect(() => assertShard({ index: 1, total: 0 })).toThrow(/shard.total/);
		expect(() => assertShard(null)).toThrow(TypeError);
	});
});

describe("extractShardArg", () => {
	it("takes --shard k/n and --shard=k/n out of the vitest args", () => {
		expect(extractShardArg(["--coverage", "--shard", "2/4", "-t", "x"])).toEqual({
			args: ["--coverage", "-t", "x"],
			shard: { index: 2, total: 4 }
		});
		expect(extractShardArg(["--shard=1/3"])).toEqual({ args: [], shard: { index: 1, total: 3 } });
		expect(extractShardArg(["--coverage"])).toEqual({ args: ["--coverage"], shard: undefined });
	});

	it("rejects --shard with no value", () => {
		expect(() => extractShardArg(["--shard"])).toThrow(/needs a value/);
		expect(() => extractShardArg(["--shard", "--coverage"])).toThrow(/needs a value/);
	});
});

describe("sorting and splitting", () => {
	it("sorts normalized paths by code unit, whatever the input order", () => {
		const sorted = sortForShards(FILES);
		expect(sorted.every((f) => !f.includes("\\"))).toBe(true);
		expect(sortForShards([...FILES].reverse())).toEqual(sorted);
		// Code-unit order: upper case before lower case, unlike localeCompare.
		expect(sortForShards(["b", "a", "B", "ä"])).toEqual(["B", "a", "b", "ä"]);
	});

	it("gives the same digest for the same list and a different one otherwise", () => {
		const sorted = sortForShards(FILES);
		expect(listDigest(sorted)).toBe(listDigest(sortForShards([...FILES].reverse())));
		expect(listDigest(sorted)).not.toBe(listDigest(sorted.slice(1)));
		expect(listDigest(sorted)).toMatch(/^sha256:[0-9a-f]{64}$/);
	});

	for (let total = 1; total <= 10; total++) {
		it(`n=${total}: every file lands in exactly one shard, the same way every time`, () => {
			const sorted = sortForShards(FILES);
			const slices = Array.from({ length: total }, (_, i) => selectShard(sorted, { index: i + 1, total }));
			expect(slices.flat().sort()).toEqual([...sorted].sort());
			expect(new Set(slices.flat()).size).toBe(sorted.length);
			// Count-balanced: sizes differ by at most one.
			const sizes = slices.map((s) => s.length);
			expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
			// Each shard computing its own slice from a shuffled discovery gets the same files.
			for (let k = 1; k <= total; k++) {
				const again = applyShard([...FILES].reverse(), { index: k, total });
				expect(sortForShards(again.files)).toEqual(slices[k - 1]);
				expect(again.digest).toBe(listDigest(sorted));
			}
		});
	}

	it("counts a repeated or differently written path once", () => {
		const cwd = path.join(WORK, "root");
		const list = sortForShards(
			["a/x.test.vitest.mjs", "./a/x.test.vitest.mjs", path.join(cwd, "a", "x.test.vitest.mjs"), "b/y.test.vitest.mjs"],
			cwd
		);
		expect(list).toEqual(["a/x.test.vitest.mjs", "b/y.test.vitest.mjs"]);
		const one = applyShard(["a/x.test.vitest.mjs", "b/y.test.vitest.mjs", "a/x.test.vitest.mjs"], { index: 1, total: 2 }, cwd);
		expect(one.files).toEqual(["a/x.test.vitest.mjs"]);
		const two = applyShard(["a/x.test.vitest.mjs", "b/y.test.vitest.mjs", "a/x.test.vitest.mjs"], { index: 2, total: 2 }, cwd);
		expect(two.files).toEqual(["b/y.test.vitest.mjs"]);
	});

	it("gives the same digest for absolute paths from different checkouts", () => {
		const here = applyShard([path.join("/ci/one", "a.test.vitest.mjs")], { index: 1, total: 1 }, "/ci/one");
		const there = applyShard([path.join("/ci/two", "a.test.vitest.mjs")], { index: 1, total: 1 }, "/ci/two");
		expect(here.list).toEqual(["a.test.vitest.mjs"]);
		expect(here.digest).toBe(there.digest);
	});

	it("applyShard keeps the run order of the files it picks", () => {
		const discovered = ["z/solo.test.vitest.mjs", "a/one.test.vitest.mjs", "m/two.test.vitest.mjs", "b/three.test.vitest.mjs"];
		// sorted: a/one, b/three, m/two, z/solo → shard 1/2 = a/one, m/two; 2/2 = b/three, z/solo
		expect(applyShard(discovered, { index: 1, total: 2 }).files).toEqual(["a/one.test.vitest.mjs", "m/two.test.vitest.mjs"]);
		expect(applyShard(discovered, { index: 2, total: 2 }).files).toEqual(["z/solo.test.vitest.mjs", "b/three.test.vitest.mjs"]);
	});
});

/**
 * Manifests for a clean n-shard split of FILES.
 * @param {number} total
 * @returns {any[]}
 */
function cleanManifests(total) {
	const list = sortForShards(FILES);
	return Array.from({ length: total }, (_, i) => {
		const files = selectShard(list, { index: i + 1, total });
		return {
			version: SHARD_MANIFEST_VERSION,
			index: i + 1,
			total,
			root: "/r",
			digest: listDigest(list),
			list,
			files,
			blobs: files.map((f, j) => ({ blob: `shard-${i + 1}-run-${j}.blob`, file: f })),
			coverage: true,
			failed: [],
			full: i === 0,
			provider: "v8",
			dir: `/d/${i + 1}`,
			file: `/d/${i + 1}/${manifestName({ index: i + 1, total })}`
		};
	});
}

describe("checkManifests", () => {
	it("accepts a complete set", () => {
		const result = checkManifests(cleanManifests(4));
		expect(result.problems).toEqual([]);
		expect(result.ok).toBe(true);
		expect(result.total).toBe(4);
		expect(result.list).toHaveLength(FILES.length);
	});

	it("fails with no manifests", () => {
		expect(checkManifests([]).problems[0]).toMatch(/no shard manifests/);
	});

	it("names a missing shard and the files it should have run", () => {
		const set = cleanManifests(3).filter((m) => m.index !== 2);
		const { ok, problems } = checkManifests(set);
		expect(ok).toBe(false);
		expect(problems).toContain("shard 2/3 is missing");
	});

	it("names a repeated shard", () => {
		const set = cleanManifests(3);
		set.push({ ...set[1], file: "/elsewhere/shard-2-of-3.json" });
		expect(checkManifests(set).problems.join("\n")).toMatch(/shard 2\/3 appears 2 times/);
	});

	it("fails when shards ran on different commits", () => {
		const set = cleanManifests(2).map((m, i) => ({ ...m, commit: i === 0 ? "a".repeat(40) : "b".repeat(40) }));
		expect(checkManifests(set).problems.join("\n")).toMatch(/shards ran on different commits/);
		const same = cleanManifests(2).map((m) => ({ ...m, commit: "c".repeat(40) }));
		expect(checkManifests(same).ok).toBe(true);
	});

	it("fails when shards ran with different vitest configs", () => {
		const set = cleanManifests(2).map((m, i) => ({ ...m, config: i === 0 ? ".configs/vitest.config.mjs" : null }));
		expect(checkManifests(set).problems.join("\n")).toMatch(
			/different vitest configs: shard 1 .configs\/vitest.config.mjs, shard 2 auto-detected/
		);
	});

	it("fails when shards discovered different lists", () => {
		const set = cleanManifests(2);
		const list = [...set[1].list, "extra/new.test.vitest.mjs"].sort();
		set[1] = { ...set[1], list, digest: listDigest(list) };
		expect(checkManifests(set).problems.join("\n")).toMatch(/discovered different file lists/);
	});

	it("fails when a list doesn't match its digest", () => {
		const set = cleanManifests(2);
		set[0] = { ...set[0], list: set[0].list.slice(1) };
		expect(checkManifests(set).problems.join("\n")).toMatch(/list doesn't match its digest/);
	});

	it("fails when the shard counts disagree", () => {
		const set = cleanManifests(2);
		set[1] = { ...set[1], total: 3 };
		expect(checkManifests(set).problems.join("\n")).toMatch(/disagree on the shard count/);
	});

	it("names a file no shard ran, with its planned shard", () => {
		const set = cleanManifests(3);
		const dropped = set[2].files[0];
		set[2] = { ...set[2], files: set[2].files.slice(1) };
		const text = checkManifests(set).problems.join("\n");
		expect(text).toMatch(/1 file\(s\) didn't run in any shard/);
		expect(text).toContain(`${dropped} (planned for shard 3)`);
	});

	it("names a file two shards ran", () => {
		const set = cleanManifests(3);
		set[1] = { ...set[1], files: [...set[1].files, set[0].files[0]] };
		expect(checkManifests(set).problems.join("\n")).toContain(`${set[0].files[0]} ran in shard 1 and shard 2`);
	});

	it("names a file that isn't in the list", () => {
		const set = cleanManifests(2);
		set[0] = { ...set[0], files: [...set[0].files, "ghost.test.vitest.mjs"] };
		expect(checkManifests(set).problems.join("\n")).toMatch(/ghost.test.vitest.mjs ran in shard 1 but isn't in the list/);
	});

	it("returns the failed files of a complete set, by shard", () => {
		const set = cleanManifests(3);
		set[2] = { ...set[2], failed: [set[2].files[0]] };
		set[0] = { ...set[0], failed: [set[0].files[1]] };
		const result = checkManifests(set);
		expect(result.ok).toBe(true);
		expect(result.failed).toEqual([
			{ file: set[0].files[1], shard: 1 },
			{ file: set[2].files[0], shard: 3 }
		]);
	});

	it("refuses a mix of coverage and plain shards", () => {
		const set = cleanManifests(2);
		set[1] = { ...set[1], coverage: false, full: false };
		expect(checkManifests(set).problems.join("\n")).toMatch(/some shards ran with coverage and some without/);
	});

	it("doesn't ask plain shards for a full blob", () => {
		const set = cleanManifests(2).map((m) => ({ ...m, coverage: false, full: false, blobs: [] }));
		const result = checkManifests(set);
		expect(result.ok).toBe(true);
		expect(result.coverage).toBe(false);
	});

	it("needs exactly one full blob", () => {
		const none = cleanManifests(2).map((m) => ({ ...m, full: false }));
		expect(checkManifests(none).problems.join("\n")).toMatch(/no shard holds the blob/);
		const two = cleanManifests(2).map((m) => ({ ...m, full: true }));
		expect(checkManifests(two).problems.join("\n")).toMatch(/more than one shard holds a full blob/);
	});

	it("rejects another manifest version or a missing field", () => {
		const set = cleanManifests(2);
		set[0] = { ...set[0], version: 99 };
		expect(checkManifests(set).problems.join("\n")).toMatch(/manifest version 99/);
		const set2 = cleanManifests(2);
		delete set2[1].files;
		expect(checkManifests(set2).problems.join("\n")).toMatch(/missing list, files, failed or blobs/);
	});
});

describe("writeManifest / readManifests", () => {
	it("round-trips manifests from one or several directories", async () => {
		const [m1, m2] = cleanManifests(2);
		const one = path.join(WORK, "manifests", "one");
		const two = path.join(WORK, "manifests", "two");
		await fs.mkdir(one, { recursive: true });
		await fs.mkdir(two, { recursive: true });
		/** @param {any} m */
		const strip = (m) => Object.fromEntries(Object.entries(m).filter(([k]) => !["version", "dir", "file"].includes(k)));
		await writeManifest(one, /** @type {any} */ (strip(m1)));
		await writeManifest(two, /** @type {any} */ (strip(m2)));
		await fs.writeFile(path.join(one, "run-0.blob"), "x");
		const read = await readManifests([one, two]);
		expect(read.map((m) => m.index)).toEqual([1, 2]);
		expect(read[0].dir).toBe(one);
		expect(read[0].file).toBe(path.join(one, "shard-1-of-2.json"));
		expect(checkManifests(read).ok).toBe(true);
	});

	it("reports an unreadable directory and invalid JSON", async () => {
		await expect(readManifests([path.join(WORK, "nope")])).rejects.toThrow(/can't read/);
		const bad = path.join(WORK, "manifests", "bad");
		await fs.mkdir(bad, { recursive: true });
		await fs.writeFile(path.join(bad, "shard-1-of-1.json"), "{");
		await expect(readManifests([bad])).rejects.toThrow(/not valid JSON/);
	});
});

describe("check()", () => {
	/**
	 * Write plain manifests into one directory per shard.
	 * @param {string} name
	 * @param {any[]} set
	 * @returns {Promise<string[]>}
	 */
	async function writeSet(name, set) {
		const dirs = [];
		for (const m of set) {
			const dir = path.join(WORK, "check", name, String(m.index));
			await fs.mkdir(dir, { recursive: true });
			await writeManifest(dir, { ...m, coverage: false, full: false, blobs: [] });
			dirs.push(dir);
		}
		return dirs;
	}

	it("passes a complete set with no failures", async () => {
		const dirs = await writeSet("clean", cleanManifests(3));
		expect(await check({ dirs, json: true })).toEqual({
			exitCode: 0,
			mode: "check",
			shards: 3,
			testFiles: FILES.length,
			coverage: false,
			failed: []
		});
		expect(await check({ dirs })).toBe(0);
	});

	it("fails a set with a failed file, naming it", async () => {
		const set = cleanManifests(2);
		set[1] = { ...set[1], failed: [set[1].files[0]] };
		const dirs = await writeSet("failed", set);
		const result = /** @type {any} */ (await check({ dirs, json: true }));
		expect(result.exitCode).toBe(1);
		expect(result.failed).toEqual([{ file: set[1].files[0], shard: 2 }]);
		expect(await check({ dirs })).toBe(1);
	});

	it("fails a set with a missing shard, and an unreadable directory", async () => {
		const dirs = await writeSet("missing", cleanManifests(3));
		const result = /** @type {any} */ (await check({ dirs: [dirs[0], dirs[2]], json: true }));
		expect(result.exitCode).toBe(1);
		expect(result.problems).toContain("shard 2/3 is missing");
		expect(await check({ dirs: [dirs[0]] })).toBe(1);
		const gone = /** @type {any} */ (await check({ dirs: [path.join(WORK, "check", "gone")], json: true }));
		expect(gone.exitCode).toBe(1);
		expect(gone.problems[0]).toMatch(/can't read/);
		await expect(check({ dirs: [] })).rejects.toThrow(TypeError);
	});
});

describe("rebaseBlobText", () => {
	it("moves whole paths, file URLs, vite /@fs ids and exact strings onto the new root, and nothing else", () => {
		const text = JSON.stringify({
			a: "/ci/work/repo/src/a.mjs",
			b: "file:///ci/work/repo/src/b.mjs",
			c: "/ci/work/repo",
			d: "/ci/work/repo-other/src/c.mjs",
			e: "/ci/work/repository",
			f: "/@fs/ci/work/repo/src/f.mjs",
			g: "/elsewhere/ci/work/repo/src/g.mjs"
		});
		expect(JSON.parse(rebaseBlobText(text, "/ci/work/repo", "/home/me/repo"))).toEqual({
			a: "/home/me/repo/src/a.mjs",
			b: "file:///home/me/repo/src/b.mjs",
			c: "/home/me/repo",
			d: "/ci/work/repo-other/src/c.mjs",
			e: "/ci/work/repository",
			f: "/@fs/home/me/repo/src/f.mjs",
			g: "/elsewhere/ci/work/repo/src/g.mjs"
		});
		expect(rebaseBlobText(text, "/x", "/x")).toBe(text);
	});

	it("never replaces a short root in the middle of a path", () => {
		const text = JSON.stringify({ a: "/app/src/app/foo.ts", b: "file:///app/lib/app/x.ts", c: "/app/node_modules/@x/app/dist/i.js" });
		expect(JSON.parse(rebaseBlobText(text, "/app", "/home/me/repo"))).toEqual({
			a: "/home/me/repo/src/app/foo.ts",
			b: "file:///home/me/repo/lib/app/x.ts",
			c: "/home/me/repo/node_modules/@x/app/dist/i.js"
		});
	});

	it("handles Windows roots, escaped and with forward slashes", () => {
		const text = JSON.stringify({ a: "C:\\ci\\repo\\src\\a.mjs", b: "C:/ci/repo/src/b.mjs", c: "file:///C:/ci/repo/src/c.mjs" });
		expect(JSON.parse(rebaseBlobText(text, "C:\\ci\\repo", "D:\\me\\repo"))).toEqual({
			a: "D:\\me\\repo\\src\\a.mjs",
			b: "D:/me/repo/src/b.mjs",
			c: "file:///D:/me/repo/src/c.mjs"
		});
	});
});

describe("foreignPrefix / mapExtraPath / readExtraMap", () => {
	const root = path.join(WORK, "checkout");

	it("maps relative, local and foreign paths, and only onto files that exist", async () => {
		await fs.mkdir(path.join(root, "src", "lib"), { recursive: true });
		await fs.writeFile(path.join(root, "src", "a.mjs"), "");
		await fs.writeFile(path.join(root, "src", "lib", "b.mjs"), "");
		await fs.writeFile(path.join(root, "index.mjs"), "");
		expect(mapExtraPath("src/a.mjs", root, null)).toBe(path.join(root, "src", "a.mjs"));
		expect(mapExtraPath("src/gone.mjs", root, null)).toBeNull();
		expect(mapExtraPath(path.join(root, "src", "a.mjs"), root, null)).toBe(path.join(root, "src", "a.mjs"));
		expect(mapExtraPath(path.join(root, "src", "gone.mjs"), root, null)).toBeNull();
		expect(foreignPrefix("/runner/_work/repo/repo/src/lib/b.mjs", root)).toBe("/runner/_work/repo/repo/");
		expect(mapExtraPath("/runner/_work/repo/repo/src/lib/b.mjs", root, "/runner/_work/repo/repo/")).toBe(
			path.join(root, "src", "lib", "b.mjs")
		);
		expect(mapExtraPath("/runner/_work/repo/repo/src/gone.mjs", root, "/runner/_work/repo/repo/")).toBeNull();
		expect(mapExtraPath("/other/src/a.mjs", root, "/runner/_work/repo/repo/")).toBeNull();
		expect(foreignPrefix("/nowhere/at/all.mjs", root)).toBeNull();
	});

	it("rewrites a coverage map's keys and paths and lists what it dropped", async () => {
		const map = {
			"/runner/x/src/a.mjs": { path: "/runner/x/src/a.mjs", s: { 0: 1 }, f: {}, b: {} },
			"/runner/x/src/lib/b.mjs": { path: "/runner/x/src/lib/b.mjs", s: { 0: 1 }, f: {}, b: {} },
			"/runner/x/src/missing.mjs": { path: "/runner/x/src/missing.mjs", s: { 0: 0 }, f: {}, b: {} },
			// Only its bare name exists here (the root index.mjs): it must not land on that file.
			"/runner/x/src/removed/index.mjs": { path: "/runner/x/src/removed/index.mjs", s: { 0: 1 }, f: {}, b: {} }
		};
		const file = path.join(WORK, "extra.json");
		await fs.writeFile(file, JSON.stringify(map));
		const read = await readExtraMap(file, root);
		expect(read.prefix).toBe("/runner/x/");
		expect(read.kept).toBe(2);
		expect(read.dropped.sort()).toEqual(["/runner/x/src/missing.mjs", "/runner/x/src/removed/index.mjs"]);
		expect(Object.keys(read.map).sort()).toEqual([path.join(root, "src", "a.mjs"), path.join(root, "src", "lib", "b.mjs")]);
		expect(read.map[path.join(root, "src", "a.mjs")].path).toBe(path.join(root, "src", "a.mjs"));
	});
});

describe("nestedRootProblems", () => {
	it("refuses a shard root that is this checkout's parent or inside it, not another checkout", () => {
		const here = path.resolve(import.meta.dirname, "..", "..");
		const inner = path.join(here, "tests");
		expect(nestedRootProblems([{ index: 1, root: here }], here)).toEqual([]);
		expect(nestedRootProblems([{ index: 1, root: inner }], here)[0]).toMatch(/run merge from that directory/);
		expect(nestedRootProblems([{ index: 1, root: here }], inner)[0]).toMatch(/run merge from that directory/);
		expect(nestedRootProblems([{ index: 1, root: path.join(here, "no-such-dir") }], here)).toEqual([]);
		expect(nestedRootProblems([{ index: 1, root: "/elsewhere/app" }], here)).toEqual([]);
	});
});

describe("envHeap", () => {
	it("reads VITEST_MERGE_HEAP_MB, then VITEST_HEAP_MB, like run()", () => {
		const saved = { merge: process.env.VITEST_MERGE_HEAP_MB, heap: process.env.VITEST_HEAP_MB };
		try {
			delete process.env.VITEST_MERGE_HEAP_MB;
			delete process.env.VITEST_HEAP_MB;
			expect(envHeap()).toBeUndefined();
			process.env.VITEST_HEAP_MB = "2048";
			expect(envHeap()).toBe(2048);
			process.env.VITEST_MERGE_HEAP_MB = "8192";
			expect(envHeap()).toBe(8192);
		} finally {
			for (const [key, value] of [
				["VITEST_MERGE_HEAP_MB", saved.merge],
				["VITEST_HEAP_MB", saved.heap]
			]) {
				if (value === undefined) delete process.env[key];
				else process.env[key] = value;
			}
		}
	});
});

describe("versionProblems", () => {
	it("allows --extra and --no-thresholds only on a verified vitest major", () => {
		expect(versionProblems("4.0.16", { extra: false, thresholds: true })).toEqual([]);
		expect(versionProblems("5.1.1", { extra: true, thresholds: false })).toEqual([]);
		expect(versionProblems("4.0.16", { extra: true, thresholds: true })).toEqual(["--extra needs vitest 5.x; found vitest 4.0.16"]);
		expect(versionProblems(null, { extra: false, thresholds: false })).toEqual([
			"--no-thresholds needs vitest 5.x; found an unknown vitest version"
		]);
		expect(versionProblems("6.0.0", { extra: true, thresholds: false })[0]).toMatch(/^--extra and --no-thresholds need vitest 5.x/);
	});
});

describe("CLI parsing", () => {
	it("--shard k/n becomes the shard option and isn't passed to vitest", () => {
		expect(parseArguments(["--shard", "2/3", "--coverage"]).shard).toEqual({ index: 2, total: 3 });
		expect(parseArguments(["--shard=1/2"]).shard).toEqual({ index: 1, total: 2 });
		expect(parseArguments(["--shard", "2/3"]).vitestPassthroughArgs).toEqual([]);
		expect(parseArguments([]).shard).toBeUndefined();
		expect(() => parseArguments(["--shard", "4/3"])).toThrow(TypeError);
		expect(() => parseArguments(["--shard"])).toThrow(/--shard needs a value/);
		expect(() => parseArguments(["--shard", "--coverage", "2/4"])).toThrow(/--shard needs a value/);
	});

	it("parses merge's arguments", () => {
		expect(
			parseMergeArguments([
				"b/1",
				"b/2",
				"--extra",
				"x.json",
				"--extra=z.json",
				"--conditions",
				"dev",
				"--no-thresholds",
				"--worst=3",
				"--no-index",
				"--index-granularity",
				"file",
				"--index-paths=full",
				"--batch",
				"5",
				"--heap=4096",
				"--config",
				"c.mjs",
				"--json",
				"--coverage.reportsDirectory=out"
			])
		).toEqual({
			blobs: ["b/1", "b/2"],
			extra: ["x.json", "z.json"],
			conditions: ["dev"],
			thresholds: false,
			worst: 3,
			index: false,
			granularity: "file",
			paths: "full",
			batch: 5,
			heap: 4096,
			config: "c.mjs",
			json: true,
			help: false,
			args: ["--coverage.reportsDirectory=out"]
		});
		expect(parseMergeArguments(["-h"]).help).toBe(true);
		expect(() => parseMergeArguments(["--worst", "x"])).toThrow(/whole number/);
		expect(() => parseMergeArguments(["--extra"])).toThrow(/needs a value/);
		expect(() => parseMergeArguments(["b/1", "--config"])).toThrow(/--config needs a value/);
		expect(() => parseMergeArguments(["b/1", "--config", "--json"])).toThrow(/--config needs a value/);
		expect(() => parseMergeArguments(["b/1", "--index-paths"])).toThrow(/needs a value/);
		expect(parseMergeArguments(["b/1", "--coverage"]).args).toEqual([]);
		expect(() => parseMergeArguments(["b/1", "-c=foo"])).toThrow(/use the long form/);
		// A vitest option's value as a separate word would be taken for a shard directory.
		expect(() => parseMergeArguments(["b/1", "--coverage.reportsDirectory", "out"])).toThrow(/--coverage.reportsDirectory=<value>/);
	});
});
