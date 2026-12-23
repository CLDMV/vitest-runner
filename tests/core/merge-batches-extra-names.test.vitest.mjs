/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/core/merge-batches-extra-names.test.vitest.mjs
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
 * @fileoverview The extra blobs a spread merge writes are named after the
 * output's own extension — `x.json` gets `x-2.json`, not `x-2.blob`.
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { resolveBin } from "@cldmv/vitest-runner";
import { findVitestPackage, loadBlobLibraries, reduceBlobFiles } from "../../src/core/merge-batches.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, "../..");
const WORK = path.join(PKG_ROOT, "tmp", `merge-batches-extra-names-${process.pid}`);
const vitestBin = resolveBin(PKG_ROOT, "vitest", "vitest");
const vitestPkg = findVitestPackage(vitestBin);
const flatted = createRequire(path.join(PKG_ROOT, "package.json"))("flatted");
/** @type {{ createCoverageMap: Function } | null} */
let libCoverage;

/**
 * One istanbul file-coverage record with `statements` statements, padded with a
 * comment field until it serializes to at least `size` characters.
 * @param {string} filePath
 * @param {number} statements
 * @param {number} size
 */
function fileCoverageSized(filePath, statements, size) {
	const statementMap = new Array(statements);
	const s = {};
	for (let i = 1; i <= statements; i++) {
		statementMap[i - 1] = { start: { line: i, column: i }, end: { line: i, column: i } };
		s[i] = (i % 7) + 1;
	}
	const record = { path: filePath, statementMap, fnMap: {}, f: {}, branchMap: {}, b: {}, s };
	let pad = 0;
	while (flatted.stringify(record).length < size) {
		record.comment = "p".repeat(pad);
		pad += 64;
	}
	return record;
}

/**
 * Write one synthetic blob carrying one source file's coverage.
 * @param {string} dir
 * @param {string} name
 * @param {string} source
 * @returns {Promise<string>} blob path
 */
async function writeBlob(dir, name, source) {
	await fs.mkdir(dir, { recursive: true });
	const blobPath = path.join(dir, name);
	await fs.writeFile(blobPath, flatted.stringify([vitestPkg.version, [], [], { [source]: fileCoverageSized(source, 10, 2500) }, 0, {}]));
	return blobPath;
}

beforeAll(async () => {
	await fs.rm(WORK, { recursive: true, force: true });
	await fs.mkdir(WORK, { recursive: true });
	libCoverage = (await loadBlobLibraries(vitestPkg.dir)).libCoverage;
});

afterAll(async () => {
	await fs.rm(WORK, { recursive: true, force: true });
});

describe("extra blob names follow the output's extension", () => {
	it("an output without .blob gets numbered extras with its own extension", async () => {
		const dir = path.join(WORK, "json-output", "blobs");
		const inputs = [await writeBlob(dir, "0.blob", "/synth/a.mjs"), await writeBlob(dir, "1.blob", "/synth/b.mjs")];
		const { outputs } = await reduceBlobFiles({
			inputs,
			output: path.join(WORK, "json-output", "merged.json"),
			expectedVersion: vitestPkg.version,
			flatted,
			libCoverage,
			split: 4096
		});
		expect(outputs).toHaveLength(2);
		expect(path.basename(outputs[0])).toBe("merged.json");
		expect(path.basename(outputs[1])).toBe("merged-2.json");
		for (const file of outputs) expect(await fs.readFile(file, "utf-8")).toBeTruthy();
	});

	it("a .blob output keeps the numbered .blob names", async () => {
		const dir = path.join(WORK, "blob-output", "blobs");
		const inputs = [await writeBlob(dir, "0.blob", "/synth/c.mjs"), await writeBlob(dir, "1.blob", "/synth/d.mjs")];
		const { outputs } = await reduceBlobFiles({
			inputs,
			output: path.join(WORK, "blob-output", "merged.blob"),
			expectedVersion: vitestPkg.version,
			flatted,
			libCoverage,
			split: 4096
		});
		expect(outputs).toHaveLength(2);
		expect(path.basename(outputs[0])).toBe("merged.blob");
		expect(path.basename(outputs[1])).toBe("merged-2.blob");
	});
});
