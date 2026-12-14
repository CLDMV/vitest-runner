/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: /tests/core/merge-missing-lib.test.vitest.mjs
 *	@Date: 2026-12-14T08:55:30-08:00 (1797267330)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-14T08:55:40-08:00 (1797267340)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *
 */

/**
 * @fileoverview The batched merge with no `@vitest/istanbul-lib-coverage` to be found falls
 * back to vitest's single merge with its own message, instead of failing with heap advice
 * or calling it an unsupported blob layout (#218).
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const override = vi.hoisted(() => ({ reduce: null }));

vi.mock("../../src/core/merge-batches.mjs", async (importOriginal) => {
	const orig = await importOriginal();
	return { ...orig, reduceBlobsInBatches: vi.fn((opts) => (override.reduce ? override.reduce(opts) : orig.reduceBlobsInBatches(opts))) };
});

const { reduceBlobsInBatches, loadFlatted, MISSING_LIB_COVERAGE_EXIT_CODE } = await import("../../src/core/merge-batches.mjs");
const { runMergeReports } = await import("../../src/core/spawn.mjs");

const VERSION = "5.1.2";
let root;

/**
 * @param {string} rel
 * @param {string} content
 */
const write = async (rel, content) => {
	const file = path.join(root, rel);
	await fs.mkdir(path.dirname(file), { recursive: true });
	await fs.writeFile(file, content);
	return file;
};

/** Three blobs in vitest 5's layout, each carrying a coverage map. */
const writeBlobs = async (dir) => {
	const flatted = await loadFlatted();
	const files = [];
	for (const n of [1, 2, 3]) {
		const file = `/src/f${n}.mjs`;
		const coverage = { [file]: { path: file, statementMap: {}, fnMap: {}, branchMap: {}, s: {}, f: {}, b: {} } };
		files.push(await write(`${dir}/run-${n}.blob`, flatted.stringify([VERSION, [], [], coverage, 1, {}])));
	}
	return files;
};

beforeAll(async () => {
	root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "vr-missing-lib-")));
	await write("package.json", JSON.stringify({ name: "bare", private: true }));
	await write("node_modules/vitest/package.json", JSON.stringify({ name: "vitest", version: VERSION }));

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

afterAll(async () => {
	await fs.rm(root, { recursive: true, force: true });
});

describe("batched merge without @vitest/istanbul-lib-coverage (#218)", () => {
	const baseOpts = async (name) => ({
		blobFiles: await writeBlobs(`${name}/blobs`),
		scratchDir: path.join(root, name, "scratch"),
		batchSize: 2,
		vitestDir: path.join(root, "node_modules", "vitest"),
		vitestVersion: VERSION,
		cwd: root,
		maxOldSpaceMb: undefined
	});

	it(`reports missingLib from the helper's exit code ${MISSING_LIB_COVERAGE_EXIT_CODE}`, async () => {
		const helperPath = await write(
			"exit4.mjs",
			`process.stdout.write(JSON.stringify({ message: "no lib" }) + "\\n"); process.exit(${MISSING_LIB_COVERAGE_EXIT_CODE});`
		);
		const result = await reduceBlobsInBatches({ ...(await baseOpts("exit4")), helperPath });
		expect(result).toEqual({ ok: false, unsupported: false, missingLib: true, message: "no lib" });
	});

	it("gets missingLib from the real helper when nothing provides the library", async () => {
		const result = await reduceBlobsInBatches(await baseOpts("real"));
		expect(result.ok).toBe(false);
		expect(result.missingLib).toBe(true);
		expect(result.unsupported).toBe(false);
		expect(result.message).toMatch(/@vitest\/istanbul-lib-coverage not found/);
	}, 60_000);

	it("falls back to one vitest --mergeReports with its own message", async () => {
		const blobsDir = path.join(root, "fallback", "blobs");
		await writeBlobs("fallback/blobs");
		const argvFile = path.join(root, "fallback", "argv.json");
		const fakeBin = await write(
			"node_modules/vitest/vitest.mjs",
			`import fs from "node:fs";\nfs.writeFileSync(${JSON.stringify(argvFile)}, JSON.stringify(process.argv.slice(2)));\nprocess.exit(7);\n`
		);
		override.reduce = async () => ({ ok: false, missingLib: true, unsupported: false, message: "no lib" });
		try {
			const result = await runMergeReports(blobsDir, { cwd: root, vitestBin: fakeBin, quietOutput: true, batchSize: 2 });
			expect(result.exitCode).toBe(7);
			expect(result.output).toContain("can't merge coverage in batches (no lib). Merging all 3 blobs in one process.");
			expect(result.output).not.toContain("blob layout not supported");
			expect(result.output).not.toContain("mergeMaxOldSpaceMb");
			const argv = JSON.parse(await fs.readFile(argvFile, "utf-8"));
			expect(argv[argv.indexOf("--mergeReports") + 1]).toBe(blobsDir);
		} finally {
			override.reduce = null;
		}
	}, 60_000);
});
