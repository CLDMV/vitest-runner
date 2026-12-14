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
import { spawnSync } from "node:child_process";
import { loadBlobLibraries, loadFlatted, reduceBlobFiles, MissingLibCoverageError } from "../../src/core/merge-batches.mjs";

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

/**
 * A fake package with a CommonJS entry.
 *
 * @param {string} dir - Package folder under the root.
 * @param {string} name
 * @param {string} body - index.js source.
 */
const pkg = async (dir, name, body = "module.exports = {};\n") => {
	await write(`${dir}/package.json`, JSON.stringify({ name, version: "1.0.0", main: "index.js" }));
	await write(`${dir}/index.js`, body);
};

/** @param {string} tag - What the fake createCoverageMap returns. */
const libCoverage = (tag) => `exports.createCoverageMap = () => ({ ${tag}: true });\n`;

const vitestDir = () => path.join(root, "node_modules", "vitest");

beforeEach(async () => {
	root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "vr-blob-libs-")));
	await write("package.json", JSON.stringify({ name: "bare", private: true }));
	await pkg("node_modules/vitest", "vitest");

	// Node's resolver also walks the temp folder's ancestors: these rows need none of them to
	// provide the coverage packages (a TMPDIR inside a project would).
	// Checked in a child process: a failed resolve here would leave Node's package.json cache
	// saying "missing" for paths the rows create next.
	const found = spawnSync(
		process.execPath,
		[
			"-e",
			'for (const n of ["@vitest/istanbul-lib-coverage", "@vitest/coverage-v8", "@vitest/coverage-istanbul"]) { try { require.resolve(n); console.log(n); } catch {} }'
		],
		{ cwd: root, encoding: "utf8", env: { ...process.env, NODE_OPTIONS: "" } }
	).stdout.trim();
	expect(found, `${root} sees an installed ${found}; point TMPDIR outside any project`).toBe("");
});

afterEach(async () => {
	await fs.rm(root, { recursive: true, force: true });
});

describe("loadBlobLibraries without a hoisted flatted (#218)", () => {
	it("loadFlatted returns a working flatted", async () => {
		const flatted = await loadFlatted();

		expect(typeof flatted.parse).toBe("function");
		expect(typeof flatted.stringify).toBe("function");
		const value = { a: [1, 2] };
		value.self = value;
		const back = flatted.parse(flatted.stringify(value));
		expect(back.a).toEqual([1, 2]);
		expect(back.self).toBe(back);
	});

	it("loads both libraries when @vitest/istanbul-lib-coverage is next to vitest", async () => {
		await pkg("node_modules/@vitest/istanbul-lib-coverage", "@vitest/istanbul-lib-coverage", libCoverage("hoisted"));

		const { flatted, libCoverage: lib } = await loadBlobLibraries(vitestDir(), { cwd: root });

		expect(flatted.parse(flatted.stringify([1, { b: 2 }]))).toEqual([1, { b: 2 }]);
		expect(lib.createCoverageMap()).toEqual({ hoisted: true });
	});

	it("finds @vitest/istanbul-lib-coverage nested under @vitest/coverage-v8", async () => {
		await pkg("node_modules/@vitest/coverage-v8", "@vitest/coverage-v8");
		await pkg(
			"node_modules/@vitest/coverage-v8/node_modules/@vitest/istanbul-lib-coverage",
			"@vitest/istanbul-lib-coverage",
			libCoverage("nested")
		);

		const { libCoverage: lib } = await loadBlobLibraries(vitestDir(), { cwd: root });

		expect(lib.createCoverageMap()).toEqual({ nested: true });
	});

	it("finds the library next to a provider whose entry is in dist/", async () => {
		await write(
			"node_modules/@vitest/coverage-v8/package.json",
			JSON.stringify({ name: "@vitest/coverage-v8", version: "5.1.2", main: "dist/index.js" })
		);
		await write("node_modules/@vitest/coverage-v8/dist/package.json", JSON.stringify({ type: "commonjs" }));
		await write("node_modules/@vitest/coverage-v8/dist/index.js", "module.exports = {};\n");
		await pkg(
			"node_modules/@vitest/coverage-v8/node_modules/@vitest/istanbul-lib-coverage",
			"@vitest/istanbul-lib-coverage",
			libCoverage("dist")
		);

		const { libCoverage: lib } = await loadBlobLibraries(vitestDir(), { cwd: root });

		expect(lib.createCoverageMap()).toEqual({ dist: true });
	});

	it("prefers the provider's own copy over one hoisted next to vitest", async () => {
		await pkg("node_modules/@vitest/istanbul-lib-coverage", "@vitest/istanbul-lib-coverage", libCoverage("hoisted"));
		await pkg("node_modules/@vitest/coverage-v8", "@vitest/coverage-v8");
		await pkg(
			"node_modules/@vitest/coverage-v8/node_modules/@vitest/istanbul-lib-coverage",
			"@vitest/istanbul-lib-coverage",
			libCoverage("provider")
		);

		const { libCoverage: lib } = await loadBlobLibraries(vitestDir(), { cwd: root });

		expect(lib.createCoverageMap()).toEqual({ provider: true });
	});

	it("leaves libCoverage null when a provider is installed without the library", async () => {
		await pkg("node_modules/@vitest/coverage-v8", "@vitest/coverage-v8");

		const { libCoverage: lib } = await loadBlobLibraries(vitestDir(), { cwd: root });

		expect(lib).toBeNull();
	});

	it("prefers the provider the project resolves over one only vitest's folder sees", async () => {
		await pkg("store/node_modules/vitest", "vitest");
		await pkg("store/node_modules/@vitest/coverage-v8", "@vitest/coverage-v8");
		await pkg(
			"store/node_modules/@vitest/coverage-v8/node_modules/@vitest/istanbul-lib-coverage",
			"@vitest/istanbul-lib-coverage",
			libCoverage("store")
		);
		await write("project/package.json", JSON.stringify({ name: "project", private: true }));
		await pkg("project/node_modules/@vitest/coverage-v8", "@vitest/coverage-v8");
		await pkg(
			"project/node_modules/@vitest/coverage-v8/node_modules/@vitest/istanbul-lib-coverage",
			"@vitest/istanbul-lib-coverage",
			libCoverage("project")
		);

		const { libCoverage: lib } = await loadBlobLibraries(path.join(root, "store", "node_modules", "vitest"), {
			cwd: path.join(root, "project")
		});

		expect(lib.createCoverageMap()).toEqual({ project: true });
	});

	it("prefers any provider the project resolves over one only vitest's folder sees", async () => {
		await pkg("store/node_modules/vitest", "vitest");
		await pkg("store/node_modules/@vitest/coverage-v8", "@vitest/coverage-v8");
		await pkg(
			"store/node_modules/@vitest/coverage-v8/node_modules/@vitest/istanbul-lib-coverage",
			"@vitest/istanbul-lib-coverage",
			libCoverage("storeV8")
		);
		await write("project/package.json", JSON.stringify({ name: "project", private: true }));
		await pkg("project/node_modules/@vitest/coverage-istanbul", "@vitest/coverage-istanbul");
		await pkg(
			"project/node_modules/@vitest/coverage-istanbul/node_modules/@vitest/istanbul-lib-coverage",
			"@vitest/istanbul-lib-coverage",
			libCoverage("projectIstanbul")
		);

		const { libCoverage: lib } = await loadBlobLibraries(path.join(root, "store", "node_modules", "vitest"), {
			cwd: path.join(root, "project")
		});

		expect(lib.createCoverageMap()).toEqual({ projectIstanbul: true });
	});

	it("leaves libCoverage null when the library is installed but broken", async () => {
		await pkg("node_modules/@vitest/istanbul-lib-coverage", "@vitest/istanbul-lib-coverage", "throw new Error('broken install');\n");

		const { flatted, libCoverage: lib } = await loadBlobLibraries(vitestDir(), { cwd: root });

		expect(typeof flatted.parse).toBe("function");
		expect(lib).toBeNull();
	});

	it("finds @vitest/istanbul-lib-coverage nested under @vitest/coverage-istanbul", async () => {
		await pkg("node_modules/@vitest/coverage-istanbul", "@vitest/coverage-istanbul");
		await pkg(
			"node_modules/@vitest/coverage-istanbul/node_modules/@vitest/istanbul-lib-coverage",
			"@vitest/istanbul-lib-coverage",
			libCoverage("istanbul")
		);

		const { libCoverage: lib } = await loadBlobLibraries(vitestDir(), { cwd: root });

		expect(lib.createCoverageMap()).toEqual({ istanbul: true });
	});

	it("follows a symlinked coverage provider to its real folder, as pnpm installs it", async () => {
		const store = ".pnpm/@vitest+coverage-v8@5.1.2/node_modules";
		await pkg(`${store}/@vitest/coverage-v8`, "@vitest/coverage-v8");
		await pkg(`${store}/@vitest/istanbul-lib-coverage`, "@vitest/istanbul-lib-coverage", libCoverage("pnpm"));
		await fs.mkdir(path.join(root, "node_modules", "@vitest"), { recursive: true });
		await fs.symlink(path.join(root, store, "@vitest", "coverage-v8"), path.join(root, "node_modules", "@vitest", "coverage-v8"), "dir");

		const { libCoverage: lib } = await loadBlobLibraries(vitestDir(), { cwd: root });

		expect(lib.createCoverageMap()).toEqual({ pnpm: true });
	});

	it("finds the coverage provider from cwd when vitest's folder can't see it", async () => {
		await pkg("store/node_modules/vitest", "vitest");
		await write("project/package.json", JSON.stringify({ name: "project", private: true }));
		await pkg("project/node_modules/@vitest/coverage-v8", "@vitest/coverage-v8");
		await pkg(
			"project/node_modules/@vitest/coverage-v8/node_modules/@vitest/istanbul-lib-coverage",
			"@vitest/istanbul-lib-coverage",
			libCoverage("cwd")
		);

		const { libCoverage: lib } = await loadBlobLibraries(path.join(root, "store", "node_modules", "vitest"), {
			cwd: path.join(root, "project")
		});

		expect(lib.createCoverageMap()).toEqual({ cwd: true });
	});

	it("still loads flatted when @vitest/istanbul-lib-coverage can't be found", async () => {
		const { flatted, libCoverage: lib } = await loadBlobLibraries(vitestDir(), { cwd: root });

		expect(typeof flatted.parse).toBe("function");
		expect(lib).toBeNull();
	});

	it("makes the batch reducer refuse a blob with coverage when the library is missing", async () => {
		const flatted = await loadFlatted();
		const input = path.join(root, "a.blob");
		await fs.writeFile(input, flatted.stringify(["5.1.2", [], [], { "/src/a.mjs": {} }, 1, {}]));

		await expect(
			reduceBlobFiles({ inputs: [input], output: path.join(root, "out.blob"), expectedVersion: "5.1.2", flatted, libCoverage: null })
		).rejects.toThrow(MissingLibCoverageError);
	});
});
