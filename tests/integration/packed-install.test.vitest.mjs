/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: /tests/integration/packed-install.test.vitest.mjs
 *	@Date: 2026-12-14T07:27:25-08:00 (1797262045)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-14T07:40:34-08:00 (1797262834)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *
 */

/**
 * @fileoverview The packed package, installed into a bare project, writes the coverage index.
 *
 * In this repository `flatted` is hoisted into node_modules by eslint, so the runner's own
 * tests never noticed that it loaded flatted from vitest's folder, where vitest (which bundles
 * it) doesn't provide it. A project with only the runner, vitest and @vitest/coverage-v8
 * installed lost coverage-index.json on every coverage run, sharded or not (#218).
 *
 * This packs the package the way npm publishes it, installs the tarball next to the same
 * vitest and @vitest/coverage-v8 versions this repository uses, in a folder under the OS
 * temp directory, and runs a batched coverage run and a two-shard merge there. It needs
 * network access to the npm registry.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, "../..");
const installed = (name) => JSON.parse(readFileSync(path.join(PKG_ROOT, "node_modules", name, "package.json"), "utf8")).version;

let work;
let consumer;
let bin;

/**
 * @param {string} rel
 * @param {string} content
 */
const write = async (rel, content) => {
	const file = path.join(consumer, rel);
	await fs.mkdir(path.dirname(file), { recursive: true });
	await fs.writeFile(file, content);
};

/**
 * Run the installed CLI in the consumer.
 *
 * @param {string[]} args
 */
const runCli = (args) =>
	spawnSync(process.execPath, [bin, ...args], { cwd: consumer, encoding: "utf8", env: { ...process.env, NODE_OPTIONS: "" } });

beforeAll(async () => {
	work = await fs.mkdtemp(path.join(os.tmpdir(), "vr-packed-"));
	consumer = path.join(work, "consumer");
	const out = execFileSync("npm", ["pack", "--json", "--pack-destination", work], { cwd: PKG_ROOT, encoding: "utf8" });
	const tarball = path.join(work, JSON.parse(out.slice(out.indexOf("[")))[0].filename);

	await write("package.json", JSON.stringify({ name: "bare-consumer", private: true, type: "module" }));
	await write("src/math.mjs", "export const add = (a, b) => a + b;\nexport const mul = (a, b) => a * b;\n");
	for (const n of [1, 2, 3]) {
		await write(
			`tests/t${n}.test.vitest.mjs`,
			`import { test, expect } from "vitest";\nimport { add } from "../src/math.mjs";\ntest("t${n}", () => { expect(add(${n}, 1)).toBe(${n + 1}); });\n`
		);
	}
	await write(
		"vitest.config.mjs",
		'import { defineConfig } from "vitest/config";\nexport default defineConfig({ test: { include: ["tests/**/*.test.vitest.mjs"], coverage: { provider: "v8", include: ["src/**"], reporter: ["json-summary"] } } });\n'
	);
	execFileSync(
		"npm",
		[
			"install",
			"--no-audit",
			"--no-fund",
			"--save-dev",
			tarball,
			`vitest@${installed("vitest")}`,
			`@vitest/coverage-v8@${installed("@vitest/coverage-v8")}`
		],
		{ cwd: consumer, stdio: "pipe" }
	);
	bin = path.join(consumer, "node_modules", "@cldmv", "vitest-runner", "dist", "bin", "vitest-runner.mjs");
}, 600_000);

afterAll(async () => {
	if (work) await fs.rm(work, { recursive: true, force: true });
});

describe("packed install into a bare project (#218)", () => {
	it("has no eslint or flat-cache that would hoist flatted", () => {
		expect(existsSync(path.join(consumer, "node_modules", "eslint"))).toBe(false);
		expect(existsSync(path.join(consumer, "node_modules", "flat-cache"))).toBe(false);
	});

	it("writes the coverage index on a batched coverage run", () => {
		const res = runCli(["--coverage", "--workers", "1", "--merge-batch-size", "2"]);
		const output = res.stdout + res.stderr;
		expect(res.status, output).toBe(0);
		expect(output).not.toMatch(/Cannot find module/);
		// The batches read the blobs this vitest wrote and write reduced ones that its
		// --mergeReports then reads: a blob format change on either side fails here.
		expect(output).toMatch(/Merge round 1: batch \d+\/\d+ done/);
		expect(output).not.toMatch(/blob layout not supported|falling back/i);
		expect(existsSync(path.join(consumer, "coverage", "coverage-summary.json")), output).toBe(true);
		const index = JSON.parse(readFileSync(path.join(consumer, "coverage", "coverage-index.json"), "utf8"));
		expect(index.tests).toHaveLength(3);
	}, 300_000);

	it("writes the coverage index when merging two shards", async () => {
		await fs.rm(path.join(consumer, "coverage"), { recursive: true, force: true });
		for (const k of [1, 2]) {
			const res = runCli(["--coverage", "--workers", "1", `--shard=${k}/2`, `--blobs-dir=blobs/${k}`]);
			expect(res.status, res.stdout + res.stderr).toBe(0);
		}
		const res = runCli(["merge", "blobs/1", "blobs/2"]);
		const output = res.stdout + res.stderr;
		expect(res.status, output).toBe(0);
		expect(output).not.toMatch(/Cannot find module/);
		const index = JSON.parse(readFileSync(path.join(consumer, "coverage", "coverage-index.json"), "utf8"));
		expect(index.tests).toHaveLength(3);
	}, 300_000);
});
