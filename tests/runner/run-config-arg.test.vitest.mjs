/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/runner/run-config-arg.test.vitest.mjs
 *	@Date: 2026-12-14T17:59:00-08:00 (1797299940)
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
 * @fileoverview A `--config` passed through to vitest is the config for the whole run,
 * the coverage merge included (#222).
 *
 * The CLI passes `--config` through to vitest, since it isn't a runner option. The
 * per-file runs used it, but the merge only got the `--coverage.*` args and fell back
 * to vitest's defaults, so a config's reporters (json-summary here) were lost.
 *
 * The runs start in the fixture's cases folder, which has no vitest config of its own,
 * so nothing is auto-detected and the passed config is the only one there is.
 */
import { describe, it, expect, afterAll } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { run } from "../../src/index.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, "../..");
const FIXTURE = path.join(PKG_ROOT, "tests", "fixtures", "merge-batches");
const CONFIG = path.join(FIXTURE, "vitest.config.mjs");
const CASES = path.join(FIXTURE, "cases");
const WORK = path.join(PKG_ROOT, "tmp", `run-config-arg-tests-${process.pid}`);

afterAll(async () => {
	await fs.rm(WORK, { recursive: true, force: true });
});

/**
 * Run the fixture's cases with coverage and the config passed as `configArgs`.
 * @param {string} name
 * @param {string[]} configArgs
 */
async function runWith(name, configArgs) {
	const coverageDir = path.join(WORK, name, "coverage");
	const result = await run({
		cwd: CASES,
		testDir: CASES,
		vitestArgs: ["--coverage", ...configArgs, `--coverage.reportsDirectory=${coverageDir}`],
		blobsDir: path.join(WORK, name, "blobs"),
		scratchDir: path.join(WORK, name, "scratch"),
		json: true,
		workers: 2,
		fsModuleCachePath: false
	});
	return { result, coverageDir };
}

describe("run() — --config passed through to vitest", () => {
	it.each([
		["--config <path>", "space", ["--config", CONFIG]],
		["--config=<path>", "equals", [`--config=${CONFIG}`]],
		["-c <path>", "short", ["-c", CONFIG]],
		["-c=<path>", "short-equals", [`-c=${CONFIG}`]]
	])(
		"the merge writes the config's json-summary report with %s",
		async (_label, name, configArgs) => {
			const { result, coverageDir } = await runWith(name, configArgs);
			expect(result.exitCode).toBe(0);
			expect(result.coverageSummary).toBeTruthy();
			const summary = JSON.parse(await fs.readFile(path.join(coverageDir, "coverage-summary.json"), "utf8"));
			expect(Object.keys(summary)).toContain("total");
			// The JSON report names the config the run used, and the args no longer carry it.
			expect(result.options.vitestConfig).toBe(CONFIG);
			expect(result.options.vitestArgs.some((a) => a === "-c" || a.startsWith("-c=") || a.startsWith("--config"))).toBe(false);
		},
		120_000
	);

	it.each([
		["a trailing --config", ["--coverage", "--config"], "--config"],
		["a trailing -c", ["--coverage", "-c"], "-c"],
		["an empty --config=", ["--config="], "--config"],
		["an empty -c=", ["-c="], "-c"],
		["a flag in place of the path", ["--config", "--coverage"], "--config"]
	])("rejects %s", async (_label, vitestArgs, flag) => {
		await expect(run({ cwd: CASES, testDir: CASES, vitestConfig: CONFIG, vitestArgs, json: true })).rejects.toThrow(
			`vitest-runner: ${flag} needs a value`
		);
	});
});
