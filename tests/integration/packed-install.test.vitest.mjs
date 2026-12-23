/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/integration/packed-install.test.vitest.mjs
 *	@Date: 2026-12-14T07:27:25-08:00 (1797262045)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-22T21:59:31-08:00 (1798005571)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *	@License: Apache-2.0 (see LICENSE)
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
 * temp directory, and runs a batched coverage run and a two-shard merge there.
 *
 * It runs only under `npm run test:dist`, which has built dist/ already, and packs with
 * --ignore-scripts so prepack doesn't rebuild dist/ under the other test files. It needs
 * the npm registry; set VITEST_RUNNER_SKIP_PACKED=1 to skip it offline.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { aboveTempMessage, packagesAboveTemp } from "../helpers/temp-ancestors.mjs";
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

describe.runIf(import.meta.env.MODE === "dist" && process.env.VITEST_RUNNER_SKIP_PACKED !== "1")(
	"packed install into a bare project (#218)",
	() => {
		beforeAll(async () => {
			const found = packagesAboveTemp(["flatted", "@vitest/istanbul-lib-coverage", "@vitest/coverage-v8", "@vitest/coverage-istanbul"]);
			expect(found, aboveTempMessage(found)).toEqual([]);
			work = await fs.mkdtemp(path.join(os.tmpdir(), "vr-packed-"));
			consumer = path.join(work, "consumer");
			const out = execFileSync("npm", ["pack", "--json", "--ignore-scripts", "--pack-destination", work], {
				cwd: PKG_ROOT,
				encoding: "utf8"
			});
			const tarball = path.join(work, JSON.parse(out.slice(out.indexOf("[")))[0].filename);

			await write("package.json", JSON.stringify({ name: "bare-consumer", private: true, type: "module" }));
			await write("src/math.mjs", "export const add = (a, b) => a + b;\nexport const mul = (a, b) => a * b;\n");
			for (const n of [1, 2, 3]) {
				await write(
					`tests/t${n}.test.vitest.mjs`,
					`import { test, expect } from "vitest";\nimport { add } from "../src/math.mjs";\ntest("t${n}", () => { console.log("log from t${n}"); expect(add(${n}, 1)).toBe(${n + 1}); });\n`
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
					// Nested, so flatted sits only under the runner and istanbul-lib-coverage only under
					// coverage-v8: the old lookup from vitest's folder finds neither.
					"--install-strategy=nested",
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

		it("has no eslint or flat-cache in the tree, so flatted can only come from the runner", () => {
			expect(existsSync(path.join(consumer, "node_modules", "eslint"))).toBe(false);
			expect(existsSync(path.join(consumer, "node_modules", "flat-cache"))).toBe(false);
			expect(existsSync(path.join(consumer, "node_modules", "flatted"))).toBe(false);
			const flattedOwners = JSON.parse(readFileSync(path.join(consumer, "package-lock.json"), "utf8")).packages;
			const dependents = Object.entries(flattedOwners)
				.filter(([, meta]) => meta.dependencies?.flatted)
				.map(([name]) => name);
			expect(dependents).toEqual(["node_modules/@cldmv/vitest-runner"]);
		});

		it("writes the coverage index on a batched coverage run", () => {
			const res = runCli(["--coverage", "--workers", "1", "--merge-batch-size", "2"]);
			const output = res.stdout + res.stderr;
			expect(res.status, output).toBe(0);
			expect(output).not.toMatch(/Cannot find module/);
			// The batches read the blobs this vitest wrote and write reduced ones that its
			// --mergeReports then reads: a blob format change on either side fails here.
			expect(output).toMatch(/Merge round 1: batch \d+\/\d+ done/);
			expect(output).not.toMatch(/Merging all \d+ blobs in one process/);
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
			// Control: a blob vitest writes itself keeps a passing test's console output.
			const control = path.join(work, "control.blob");
			const vitestBin = path.join(consumer, "node_modules", "vitest", "vitest.mjs");
			const ctl = spawnSync(
				process.execPath,
				[vitestBin, "run", "tests/t1.test.vitest.mjs", "--reporter=blob", `--outputFile=${control}`],
				{
					cwd: consumer,
					encoding: "utf8",
					env: { ...process.env, NODE_OPTIONS: "" }
				}
			);
			expect(ctl.status, ctl.stdout + ctl.stderr).toBe(0);
			expect(readFileSync(control, "utf8")).toContain("log from t1");
			// The shards keep their blobs, so the per-file trimming can be checked: it drops a
			// passing file's captured logs, and it is skipped silently when it can't load flatted.
			const flatted = createRequire(path.join(consumer, "node_modules", "@cldmv", "vitest-runner", "package.json"))("flatted");
			for (const k of [1, 2]) {
				const blobs = (await fs.readdir(path.join(consumer, "blobs", String(k)))).filter((name) => name.endsWith(".blob"));
				expect(blobs.length).toBeGreaterThan(0);
				for (const name of blobs) {
					const text = await fs.readFile(path.join(consumer, "blobs", String(k), name), "utf8");
					expect(text, name).not.toContain("log from t");
					expect(Array.isArray(flatted.parse(text)[1])).toBe(true);
				}
			}
			const res = runCli(["merge", "blobs/1", "blobs/2"]);
			const output = res.stdout + res.stderr;
			expect(res.status, output).toBe(0);
			expect(output).not.toMatch(/Cannot find module/);
			const index = JSON.parse(readFileSync(path.join(consumer, "coverage", "coverage-index.json"), "utf8"));
			expect(index.tests).toHaveLength(3);
		}, 300_000);
	}
);
