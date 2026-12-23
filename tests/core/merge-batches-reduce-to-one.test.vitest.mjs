/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/core/merge-batches-reduce-to-one.test.vitest.mjs
 *	@Date: 2026-12-10T06:35:56-08:00 (1796913356)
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
 * @fileoverview The batched coverage merge reduces to one blob, prints a line
 * per batch, and fails instead of falling back when a batch fails (#198).
 *
 * A fake "vitest 5" package under tmp/ stands in for vitest: its bin records the
 * argv it was started with, and the reducer's `flatted` / istanbul-lib-coverage
 * resolve from this repo's own node_modules. The blobs are minimal but valid
 * (no files, no coverage), so no fixture tests have to run.
 */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { runMergeReports } from "@cldmv/vitest-runner";
import { reduceBlobsInBatches } from "../../src/core/merge-batches.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, "../..");
const WORK = path.join(PKG_ROOT, "tmp", `merge-reduce-to-one-tests-${process.pid}`);
const FAKE_VERSION = "5.1.0";
const flatted = createRequire(path.join(PKG_ROOT, "package.json"))("flatted");

let fakeVitestDir;
let fakeVitestBin;
let argvFile;

/**
 * Write `count` minimal valid blobs into `<WORK>/<name>/blobs`.
 * @param {string} name
 * @param {number} count
 * @returns {Promise<string>} blobs directory
 */
async function makeBlobs(name, count) {
	const dir = path.join(WORK, name, "blobs");
	await fs.mkdir(dir, { recursive: true });
	for (let i = 0; i < count; i++) {
		await fs.writeFile(path.join(dir, `blob-${i}.json`), flatted.stringify([FAKE_VERSION, [], [], undefined, 1, {}]));
	}
	return dir;
}

/** @returns {Promise<string[] | null>} argv the fake vitest bin was started with, or null if it never ran. */
const fakeVitestArgv = async () => {
	try {
		return JSON.parse(await fs.readFile(argvFile, "utf-8"));
	} catch {
		return null;
	}
};

beforeAll(async () => {
	await fs.rm(WORK, { recursive: true, force: true });
	fakeVitestDir = path.join(WORK, "fake", "node_modules", "vitest");
	await fs.mkdir(fakeVitestDir, { recursive: true });
	await fs.writeFile(path.join(fakeVitestDir, "package.json"), JSON.stringify({ name: "vitest", version: FAKE_VERSION }));
	argvFile = path.join(WORK, "fake", "argv.json");
	fakeVitestBin = path.join(fakeVitestDir, "vitest.mjs");
	await fs.writeFile(
		fakeVitestBin,
		`import fs from "node:fs";\nfs.writeFileSync(${JSON.stringify(argvFile)}, JSON.stringify(process.argv.slice(2)));\nprocess.exit(0);\n`
	);
});

afterAll(async () => {
	await fs.rm(WORK, { recursive: true, force: true });
});

describe("reduceBlobsInBatches — reduces to one blob", () => {
	it("keeps merging rounds until one blob is left, with a progress line per batch", async () => {
		const blobsDir = await makeBlobs("seven", 7);
		const blobFiles = (await fs.readdir(blobsDir)).sort().map((n) => path.join(blobsDir, n));
		const lines = [];
		const result = await reduceBlobsInBatches({
			blobFiles,
			scratchDir: path.join(WORK, "seven", "scratch"),
			batchSize: 2,
			vitestDir: fakeVitestDir,
			vitestVersion: FAKE_VERSION,
			cwd: PKG_ROOT,
			maxOldSpaceMb: undefined,
			progress: (msg) => lines.push(msg)
		});

		// 7 → 4 → 2 → 1
		expect(result.ok).toBe(true);
		expect(result.rounds).toBe(3);
		expect(result.count).toBe(1);
		expect(await fs.readdir(/** @type {string} */ (result.dir))).toEqual(["merged-0.blob"]);
		const merged = flatted.parse(await fs.readFile(path.join(/** @type {string} */ (result.dir), "merged-0.blob"), "utf-8"));
		expect(merged[0]).toBe(FAKE_VERSION);
		expect(merged[4]).toBe(7); // every input's execution time was summed

		expect(lines).toEqual([
			"🧩 Merge round 1: batch 1/4 done (2/7 blobs)",
			"🧩 Merge round 1: batch 2/4 done (4/7 blobs)",
			"🧩 Merge round 1: batch 3/4 done (6/7 blobs)",
			"🧩 Merge round 1: batch 4/4 done (7/7 blobs)",
			"🧩 Merge round 2: batch 1/2 done (2/4 blobs)",
			"🧩 Merge round 2: batch 2/2 done (4/4 blobs)",
			"🧩 Merge round 3: batch 1/1 done (2/2 blobs)"
		]);
	});

	it("merges nothing and prints nothing at or below the batch size", async () => {
		const blobsDir = await makeBlobs("three", 3);
		const blobFiles = (await fs.readdir(blobsDir)).map((n) => path.join(blobsDir, n));
		const lines = [];
		const scratchDir = path.join(WORK, "three", "scratch");
		const result = await reduceBlobsInBatches({
			blobFiles,
			scratchDir,
			batchSize: 3,
			vitestDir: fakeVitestDir,
			vitestVersion: FAKE_VERSION,
			cwd: PKG_ROOT,
			maxOldSpaceMb: undefined,
			progress: (msg) => lines.push(msg)
		});
		expect(result).toEqual({ ok: true, dir: blobsDir, rounds: 0, count: 3 });
		expect(lines).toEqual([]);
		await expect(fs.access(scratchDir)).rejects.toThrow();
	});
});

describe("runMergeReports — #198", () => {
	it("runs the final merge over one blob and writes progress to stderr with quietOutput", async () => {
		await fs.rm(argvFile, { force: true });
		const blobsDir = await makeBlobs("quiet", 5);
		const stderr = [];
		const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
			stderr.push(String(chunk));
			return true;
		});
		const logSpy = vi.spyOn(console, "log");
		let result;
		try {
			result = await runMergeReports(blobsDir, {
				cwd: PKG_ROOT,
				vitestBin: fakeVitestBin,
				quietOutput: true,
				batchSize: 2,
				scratchDir: path.join(WORK, "quiet", "scratch")
			});
		} finally {
			stderrSpy.mockRestore();
			logSpy.mockRestore();
		}

		expect(result.exitCode).toBe(0);
		expect(result.output).toContain("Reduced 5 blobs to 1 in 3 round(s)");
		const printed = stderr.join("");
		expect(printed).toContain("🧩 Merge round 1: batch 3/3 done (5/5 blobs)");
		expect(printed).toContain("🧩 Merge round 3: batch 1/1 done (2/2 blobs)");
		expect(printed).toContain("🧩 Running the final vitest --mergeReports over 1 blob(s)");
		// Nothing goes to stdout in quiet mode.
		expect(logSpy).not.toHaveBeenCalled();

		const argv = await fakeVitestArgv();
		expect(argv).not.toBeNull();
		const mergedDir = /** @type {string[]} */ (argv)[/** @type {string[]} */ (argv).indexOf("--mergeReports") + 1];
		expect(path.basename(mergedDir)).toBe("round-3");
	});

	it("prints progress to stdout without quietOutput", async () => {
		await fs.rm(argvFile, { force: true });
		const blobsDir = await makeBlobs("loud", 3);
		const logs = [];
		const logSpy = vi.spyOn(console, "log").mockImplementation((...args) => logs.push(args.join(" ")));
		try {
			const result = await runMergeReports(blobsDir, {
				cwd: PKG_ROOT,
				vitestBin: fakeVitestBin,
				batchSize: 2,
				scratchDir: path.join(WORK, "loud", "scratch")
			});
			expect(result.exitCode).toBe(0);
		} finally {
			logSpy.mockRestore();
		}
		expect(logs).toContain("🧩 Merge round 1: batch 2/2 done (3/3 blobs)");
		expect(logs).toContain("🧩 Reduced 3 blobs to 1 in 2 round(s); running the final merge.");
		expect(logs.some((l) => l.startsWith("🧩 Running the final vitest --mergeReports over 1 blob(s)"))).toBe(true);
	});

	it("fails with the batch's error instead of merging every blob in one process", async () => {
		await fs.rm(argvFile, { force: true });
		const blobsDir = await makeBlobs("corrupt", 2);
		// Sorts first, so the first batch has to parse it.
		await fs.writeFile(path.join(blobsDir, "0-corrupt.blob"), "not a flatted blob");
		const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
		let result;
		try {
			result = await runMergeReports(blobsDir, {
				cwd: PKG_ROOT,
				vitestBin: fakeVitestBin,
				quietOutput: true,
				batchSize: 2,
				scratchDir: path.join(WORK, "corrupt", "scratch")
			});
		} finally {
			stderrSpy.mockRestore();
		}

		expect(result.exitCode).toBe(1);
		expect(result.output).toContain("❌ Coverage batch merge failed:");
		expect(result.output).toContain("mergeMaxOldSpaceMb");
		expect(result.output).not.toContain("Merging all");
		// vitest was never started: no fallback merge.
		expect(await fakeVitestArgv()).toBeNull();
		await expect(fs.access(path.join(WORK, "corrupt", "scratch"))).rejects.toThrow();
	});
});
