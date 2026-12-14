/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: /tests/core/blob-libraries.test.vitest.mjs
 *	@Date: 2026-12-14T07:26:48-08:00 (1797262008)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-14T07:40:33-08:00 (1797262833)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *
 */

/**
 * @fileoverview loadBlobLibraries() must work when the project has no hoisted `flatted`.
 *
 * vitest bundles flatted and doesn't depend on it, so `require("flatted")` from vitest's
 * own folder only worked when something else (eslint, through flat-cache) had put flatted
 * at the top of node_modules. In a bare project every coverage run skipped the coverage
 * index with "Cannot find module 'flatted'" (#218).
 *
 * The fake layouts live in the OS temp folder so no node_modules above them can supply
 * the packages by accident.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { loadBlobLibraries, loadFlatted } from "../../src/core/merge-batches.mjs";

let root;

/**
 * @param {string} rel - Path under the fake project root.
 * @param {string} content
 */
const write = async (rel, content) => {
	const file = path.join(root, rel);
	await fs.mkdir(path.dirname(file), { recursive: true });
	await fs.writeFile(file, content);
};

beforeEach(async () => {
	root = await fs.mkdtemp(path.join(os.tmpdir(), "vr-blob-libs-"));
	await write("package.json", JSON.stringify({ name: "bare", private: true }));
	await write("node_modules/vitest/package.json", JSON.stringify({ name: "vitest", version: "5.1.2" }));
});

afterEach(async () => {
	await fs.rm(root, { recursive: true, force: true });
});

describe("loadBlobLibraries without a hoisted flatted (#218)", () => {
	it("loads flatted when nothing in the project provides it", async () => {
		const flatted = await loadFlatted();

		expect(typeof flatted.parse).toBe("function");
		expect(typeof flatted.stringify).toBe("function");
		const value = { a: [1, 2] };
		value.self = value;
		const back = flatted.parse(flatted.stringify(value));
		expect(back.a).toEqual([1, 2]);
		expect(back.self).toBe(back);
	});

	it("loads both libraries from a bare project whose only coverage package is coverage-v8", async () => {
		await write("node_modules/@vitest/coverage-v8/package.json", JSON.stringify({ name: "@vitest/coverage-v8", version: "5.1.2" }));
		await write(
			"node_modules/@vitest/istanbul-lib-coverage/package.json",
			JSON.stringify({ name: "@vitest/istanbul-lib-coverage", version: "2.1.1", main: "index.js" })
		);
		await write("node_modules/@vitest/istanbul-lib-coverage/index.js", "exports.createCoverageMap = () => ({ hoisted: true });\n");

		const { flatted, libCoverage } = await loadBlobLibraries(path.join(root, "node_modules", "vitest"));

		expect(flatted.parse(flatted.stringify([1, { b: 2 }]))).toEqual([1, { b: 2 }]);
		expect(libCoverage.createCoverageMap()).toEqual({ hoisted: true });
	});

	it("finds @vitest/istanbul-lib-coverage nested under @vitest/coverage-v8", async () => {
		await write("node_modules/@vitest/coverage-v8/package.json", JSON.stringify({ name: "@vitest/coverage-v8", version: "5.1.2" }));
		await write(
			"node_modules/@vitest/coverage-v8/node_modules/@vitest/istanbul-lib-coverage/package.json",
			JSON.stringify({ name: "@vitest/istanbul-lib-coverage", version: "2.1.1", main: "index.js" })
		);
		await write(
			"node_modules/@vitest/coverage-v8/node_modules/@vitest/istanbul-lib-coverage/index.js",
			"exports.createCoverageMap = () => ({ nested: true });\n"
		);

		const { libCoverage } = await loadBlobLibraries(path.join(root, "node_modules", "vitest"));

		expect(libCoverage.createCoverageMap()).toEqual({ nested: true });
	});

	it("finds @vitest/istanbul-lib-coverage nested under @vitest/coverage-istanbul", async () => {
		await write(
			"node_modules/@vitest/coverage-istanbul/package.json",
			JSON.stringify({ name: "@vitest/coverage-istanbul", version: "5.1.2" })
		);
		await write(
			"node_modules/@vitest/coverage-istanbul/node_modules/@vitest/istanbul-lib-coverage/package.json",
			JSON.stringify({ name: "@vitest/istanbul-lib-coverage", version: "2.1.1", main: "index.js" })
		);
		await write(
			"node_modules/@vitest/coverage-istanbul/node_modules/@vitest/istanbul-lib-coverage/index.js",
			"exports.createCoverageMap = () => ({ istanbul: true });\n"
		);

		const { libCoverage } = await loadBlobLibraries(path.join(root, "node_modules", "vitest"));

		expect(libCoverage.createCoverageMap()).toEqual({ istanbul: true });
	});

	it("names the package it couldn't find", async () => {
		await expect(loadBlobLibraries(path.join(root, "node_modules", "vitest"))).rejects.toThrow(/@vitest\/istanbul-lib-coverage/);
	});
});
