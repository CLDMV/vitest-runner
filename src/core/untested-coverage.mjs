/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: src/core/untested-coverage.mjs
 *	@Date: 2026-12-11T17:45:27-08:00 (1797039927)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-22T21:59:20-08:00 (1798005560)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *	@License: Apache-2.0 (see LICENSE)
 *
 */

/**
 * @fileoverview The untested files' coverage, collected once per coverage run.
 * @module vitest-runner/src/core/untested-coverage
 *
 * Before the per-file runs, the runner starts one `vitest run` whose filter
 * matches no test file (with `--passWithNoTests`). Vitest still generates
 * coverage for such a run, and with no test loaded that is every
 * `coverage.include` file at 0%. Its blob is the one that carries the full file
 * set, so no per-file blob has to.
 *
 * The same run reports the configured coverage provider and the vitest version
 * (coverage-info-reporter.mjs). With vitest 5 and the v8 provider, the per-file
 * runs then use coverage-v8-tested-only.mjs, which skips coverage-v8's
 * untested-file pass: on a large include set that pass is most of a light test
 * file's run, repeated for every test file.
 */

import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildEnv } from "../utils/env.mjs";
import { COVERAGE_INFO_ENV } from "./coverage-info-reporter.mjs";

/** Env var naming the `@vitest/coverage-v8` entry file coverage-v8-tested-only.mjs wraps. */
export const COVERAGE_V8_ENV = "VITEST_RUNNER_COVERAGE_V8";

/** Env var that, set to `off`, makes coverage-v8-tested-only.mjs skip the threshold check (used by `merge({ thresholds: false })`). */
export const COVERAGE_THRESHOLDS_ENV = "VITEST_RUNNER_COVERAGE_THRESHOLDS";

/** A test-file filter that matches no test file. */
export const NO_TESTS_FILTER = "__vitest_runner_untested_files_only__";

/** Path of the reporter that records the provider and vitest version. */
export const COVERAGE_INFO_REPORTER_PATH = fileURLToPath(new URL("./coverage-info-reporter.mjs", import.meta.url));

/** Path of the coverage-v8 wrapper used by the per-file runs. */
export const TESTED_ONLY_PROVIDER_PATH = fileURLToPath(new URL("./coverage-v8-tested-only.mjs", import.meta.url));

/** Vitest majors the tested-only provider was verified against. */
export const TESTED_ONLY_VITEST_MAJORS = Object.freeze([5]);

/**
 * The project's `@vitest/coverage-v8` entry file, or `null` when it isn't installed.
 * @param {string} cwd - Project root.
 * @returns {string|null}
 */
export function resolveCoverageV8(cwd) {
	try {
		return createRequire(path.join(cwd, "package.json")).resolve("@vitest/coverage-v8");
	} catch {
		return null;
	}
}

/**
 * Whether the per-file runs can use the tested-only provider.
 * @param {{ provider?: unknown, version?: unknown } | null} info - What the untested run reported.
 * @returns {boolean}
 */
export function canSkipUntestedPass(info) {
	if (!info || info.provider !== "v8" || typeof info.version !== "string") return false;
	return TESTED_ONLY_VITEST_MAJORS.includes(parseInt(info.version.split(".")[0], 10));
}

/**
 * Run vitest once with no test files, writing the untested files' coverage blob.
 *
 * Never rejects. `ok` is true when the blob was written; `info` is what the
 * reporter recorded (`null` when it didn't run).
 *
 * @param {Object} opts
 * @param {string} opts.cwd
 * @param {string} opts.vitestBin
 * @param {string} [opts.vitestConfig]
 * @param {number} [opts.maxOldSpaceMb]
 * @param {string[]} [opts.conditions]
 * @param {string} [opts.nodeEnv='development']
 * @param {string[]} [opts.extraArgs] - The per-file runs' non-coverage args (e.g. `--project`, the module cache path).
 * @param {string} opts.blobPath - Where the blob is written.
 * @param {string} opts.reportsDirectory - Throwaway coverage reports directory.
 * @param {string} opts.infoFile - Where the reporter writes the provider and version.
 * @param {Record<string, string>} [opts.extraEnv]
 * @returns {Promise<{ ok: boolean, code: number, info: { provider?: string, version?: string } | null, output: string }>}
 */
export function runUntestedCoverage({
	cwd,
	vitestBin,
	vitestConfig,
	maxOldSpaceMb,
	conditions = [],
	nodeEnv = "development",
	extraArgs = [],
	blobPath,
	reportsDirectory,
	infoFile,
	extraEnv = {}
}) {
	const args = [
		vitestBin,
		...(vitestConfig ? ["--config", vitestConfig] : []),
		"run",
		...extraArgs,
		"--passWithNoTests",
		"--coverage",
		`--coverage.reportsDirectory=${reportsDirectory}`,
		"--coverage.reporter=json-summary",
		"--reporter=blob",
		`--outputFile=${blobPath}`,
		`--reporter=${COVERAGE_INFO_REPORTER_PATH}`,
		NO_TESTS_FILTER
	];
	const env = buildEnv({ maxOldSpaceMb, conditions, nodeEnv, extraEnv: { ...extraEnv, [COVERAGE_INFO_ENV]: infoFile } });
	return new Promise((resolve) => {
		const child = spawn(process.execPath, args, { cwd, stdio: ["ignore", "pipe", "pipe"], env });
		let output = "";
		const keep = (d) => (output = (output + d.toString()).slice(-4000));
		child.stdout?.on("data", keep);
		child.stderr?.on("data", keep);
		const finish = async (code) => {
			const blobWritten = await fs.stat(blobPath).then(
				(st) => st.isFile(),
				() => false
			);
			let info = null;
			try {
				info = JSON.parse(await fs.readFile(infoFile, "utf-8"));
			} catch {
				// the reporter didn't run (vitest failed before onInit)
			}
			resolve({ ok: code === 0 && blobWritten, code, info, output });
		};
		child.on("close", (code) => finish(code ?? 1));
		child.on("error", (err) => {
			output += err.message;
			finish(1);
		});
	});
}
