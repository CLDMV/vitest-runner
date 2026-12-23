/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/core/merge-batches-helper-exit.test.vitest.mjs
 *	@Date: 2026-12-19T12:44:39-08:00 (1797713079)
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
 * @fileoverview Tests for `reduceBlobsInBatches`' helper-failure rows where the
 * helper exits 0 without a usable result: nothing on stdout, an unparseable
 * last stdout line, a parseable line without outputs, and an empty outputs
 * list. Split out of tests/core/merge-batches.test.vitest.mjs.
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveBin, run } from "@cldmv/vitest-runner";
import { findVitestPackage, reduceBlobsInBatches } from "../../src/core/merge-batches.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, "../..");
const FIXTURE = path.join(PKG_ROOT, "tests", "fixtures", "merge-batches");
const CONFIG = path.join(FIXTURE, "vitest.config.mjs");
const WORK = path.join(PKG_ROOT, "tmp", `merge-batches-helper-exit-tests-${process.pid}`);
const vitestBin = resolveBin(PKG_ROOT, "vitest", "vitest");
const vitestPkg = findVitestPackage(vitestBin);

/**
 * Run the fixture files with the blob reporter and leave the blobs in a directory.
 * @param {string} name
 * @param {string} testDir
 * @returns {Promise<string>} blobs directory
 */
async function makeBlobs(name, testDir) {
	const blobsDir = path.join(WORK, name, "blobs");
	await run({
		cwd: FIXTURE,
		testDir,
		vitestConfig: CONFIG,
		vitestArgs: ["--coverage"],
		mergeReports: false,
		blobsDir,
		json: true,
		// One file at a time keeps this file's CPU load low next to the rest of the suite.
		workers: 1,
		fsModuleCachePath: false,
		scratchDir: path.join(WORK, name, "run-scratch")
	});
	return blobsDir;
}

let greenBlobs;

beforeAll(async () => {
	await fs.rm(WORK, { recursive: true, force: true });
	await fs.mkdir(WORK, { recursive: true });
	greenBlobs = await makeBlobs("green", path.join(FIXTURE, "cases"));
}, 180_000);

afterAll(async () => {
	await fs.rm(WORK, { recursive: true, force: true });
});

describe("reduceBlobsInBatches — helper exits 0", () => {
	/** @param {string} body */
	const helper = async (name, body) => {
		const file = path.join(WORK, `${name}.mjs`);
		await fs.writeFile(file, body);
		return file;
	};
	const baseOpts = async (name) => ({
		blobFiles: (await fs.readdir(greenBlobs)).map((n) => path.join(greenBlobs, n)),
		scratchDir: path.join(WORK, name),
		batchSize: 2,
		vitestDir: vitestPkg.dir,
		vitestVersion: vitestPkg.version,
		cwd: FIXTURE,
		maxOldSpaceMb: undefined
	});

	it("fails a helper that exits 0 without writing a result", async () => {
		// Falling back to the expected output would silently drop every extra
		// split blob the helper should have written.
		const helperPath = await helper("exit0-silent", `process.exit(0);`);
		const result = await reduceBlobsInBatches({ ...(await baseOpts("exit0-silent-scratch")), helperPath });
		expect(result.ok).toBe(false);
		expect(result.unsupported).toBe(false);
		expect(result.message).toMatch(/without writing a result/);
	});

	it("fails a helper that exits 0 with an unparseable last stdout line", async () => {
		const helperPath = await helper("exit0-garbage", `process.stdout.write('{"ok":true,"outputs":["merged-1'); process.exit(0);`);
		const result = await reduceBlobsInBatches({ ...(await baseOpts("exit0-garbage-scratch")), helperPath });
		expect(result.ok).toBe(false);
		expect(result.unsupported).toBe(false);
		expect(result.message).toMatch(/without writing a result/);
	});

	it("fails a helper whose last stdout line parses but carries no result", async () => {
		const helperPath = await helper("exit0-no-result", `process.stdout.write('{"ok":true}\\n'); process.exit(0);`);
		const result = await reduceBlobsInBatches({ ...(await baseOpts("exit0-no-result-scratch")), helperPath });
		expect(result.ok).toBe(false);
		expect(result.unsupported).toBe(false);
		expect(result.message).toMatch(/without writing a result/);
	});

	it("fails a helper whose result lists no outputs", async () => {
		const helperPath = await helper("exit0-empty-outputs", `process.stdout.write('{"ok":true,"outputs":[]}\\n'); process.exit(0);`);
		const result = await reduceBlobsInBatches({ ...(await baseOpts("exit0-empty-outputs-scratch")), helperPath });
		expect(result.ok).toBe(false);
		expect(result.unsupported).toBe(false);
		expect(result.message).toMatch(/without writing a result/);
	});
});
