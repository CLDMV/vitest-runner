/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/core/merge-extra-no-libcoverage.test.vitest.mjs
 *	@Date: 2026-12-14T08:39:34-08:00 (1797266374)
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
 * @fileoverview `merge --extra` with no `@vitest/istanbul-lib-coverage` to be found fails
 * the merge with a problem (and a JSON result), instead of throwing out of merge() (#218).
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

vi.mock("../../src/core/merge-batches.mjs", async (importOriginal) => {
	const orig = await importOriginal();
	return {
		...orig,
		loadBlobLibraries: vi.fn(async (...args) => ({ ...(await orig.loadBlobLibraries(...args)), libCoverage: null }))
	};
});

const { run } = await import("../../src/index.mjs");
const { merge } = await import("../../src/core/merge-shards.mjs");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, "../..");
const FIXTURE = path.join(PKG_ROOT, "tests", "fixtures", "merge-batches");
const CONFIG = path.join(FIXTURE, "vitest.config.mjs");
const CASES = path.join(FIXTURE, "cases");
const WORK = path.join(PKG_ROOT, "tmp", `merge-extra-no-lib-tests-${process.pid}`);

beforeAll(async () => {
	await fs.rm(WORK, { recursive: true, force: true });
	await fs.mkdir(WORK, { recursive: true });
	for (const index of [1, 2]) {
		const result = await run({
			cwd: FIXTURE,
			testDir: CASES,
			vitestConfig: CONFIG,
			vitestArgs: ["--coverage"],
			shard: { index, total: 2 },
			blobsDir: path.join(WORK, `shard-${index}`),
			json: true,
			workers: 1,
			fsModuleCachePath: false,
			scratchDir: path.join(WORK, `scratch-${index}`)
		});
		expect(result.exitCode).toBe(0);
	}
}, 180_000);

afterAll(async () => {
	await fs.rm(WORK, { recursive: true, force: true });
});

describe("merge --extra without @vitest/istanbul-lib-coverage", () => {
	it("fails the merge with a problem naming the package", async () => {
		const file = path.join(FIXTURE, "src", "calc.mjs");
		const extraFile = path.join(WORK, "extra-coverage-final.json");
		await fs.writeFile(
			extraFile,
			JSON.stringify({ [file]: { path: file, statementMap: {}, fnMap: {}, branchMap: {}, s: {}, f: {}, b: {} } })
		);

		const result = await merge({
			cwd: FIXTURE,
			config: CONFIG,
			blobs: [path.join(WORK, "shard-1"), path.join(WORK, "shard-2")],
			extra: [extraFile],
			args: [`--coverage.reportsDirectory=${path.join(WORK, "coverage")}`],
			json: true
		});

		expect(result.exitCode).toBe(1);
		expect(result.problems).toEqual([expect.stringMatching(/@vitest\/istanbul-lib-coverage/)]);
	}, 120_000);
});
