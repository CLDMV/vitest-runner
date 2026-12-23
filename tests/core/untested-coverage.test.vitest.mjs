/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/core/untested-coverage.test.vitest.mjs
 *	@Date: 2026-12-11T17:45:27-08:00 (1797039927)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-22T21:59:25-08:00 (1798005565)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *	@License: Apache-2.0 (see LICENSE)
 *
 */

/**
 * @fileoverview Tests for collecting the untested files' coverage once per run
 * (src/core/untested-coverage.mjs, coverage-info-reporter.mjs and
 * coverage-v8-tested-only.mjs).
 */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { run, resolveBin } from "@cldmv/vitest-runner";
import {
	COVERAGE_V8_ENV,
	NO_TESTS_FILTER,
	canSkipUntestedPass,
	resolveCoverageV8,
	runUntestedCoverage
} from "../../src/core/untested-coverage.mjs";
import CoverageInfoReporter, { COVERAGE_INFO_ENV } from "../../src/core/coverage-info-reporter.mjs";
import { findVitestPackage, loadBlobLibraries } from "../../src/core/merge-batches.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, "../..");
const FIXTURE = path.join(PKG_ROOT, "tests", "fixtures", "merge-batches");
const CONFIG = path.join(FIXTURE, "vitest.config.mjs");
const WORK = path.join(PKG_ROOT, "tmp", `untested-coverage-tests-${process.pid}`);
const vitestBin = resolveBin(PKG_ROOT, "vitest", "vitest");
const vitestPkg = /** @type {{ dir: string, version: string }} */ (findVitestPackage(vitestBin));

/** Source files listed in a parsed blob's coverage map. */
const coveredFiles = (blob) => {
	const cov = blob[3] ?? {};
	const map = cov.data && typeof cov.data === "object" ? cov.data : cov;
	return Object.keys(map)
		.map((f) => path.basename(f))
		.sort();
};

beforeAll(async () => {
	await fs.rm(WORK, { recursive: true, force: true });
	await fs.mkdir(WORK, { recursive: true });
});

afterAll(async () => {
	await fs.rm(WORK, { recursive: true, force: true });
});

describe("canSkipUntestedPass", () => {
	it("is true only for the v8 provider on vitest 5", () => {
		expect(canSkipUntestedPass({ provider: "v8", version: "5.1.2" })).toBe(true);
		expect(canSkipUntestedPass({ provider: "istanbul", version: "5.1.2" })).toBe(false);
		expect(canSkipUntestedPass({ provider: "custom", version: "5.1.2" })).toBe(false);
		expect(canSkipUntestedPass({ provider: "v8", version: "4.1.0" })).toBe(false);
		expect(canSkipUntestedPass({ provider: "v8" })).toBe(false);
		expect(canSkipUntestedPass(null)).toBe(false);
	});
});

describe("resolveCoverageV8", () => {
	it("finds the project's coverage-v8, and null where there is none", () => {
		expect(resolveCoverageV8(PKG_ROOT)).toMatch(/@vitest[\\/]coverage-v8/);
		expect(resolveCoverageV8(path.parse(PKG_ROOT).root)).toBeNull();
	});
});

describe("CoverageInfoReporter", () => {
	it("writes the provider and version to the file named by the env var", async () => {
		const file = path.join(WORK, "info.json");
		vi.stubEnv(COVERAGE_INFO_ENV, file);
		try {
			new CoverageInfoReporter().onInit({ version: "5.1.2", config: { coverage: { provider: "v8" } } });
		} finally {
			vi.unstubAllEnvs();
		}
		expect(JSON.parse(await fs.readFile(file, "utf-8"))).toEqual({ provider: "v8", version: "5.1.2" });
	});

	it("does nothing without the env var", () => {
		vi.stubEnv(COVERAGE_INFO_ENV, "");
		try {
			expect(() => new CoverageInfoReporter().onInit({})).not.toThrow();
		} finally {
			vi.unstubAllEnvs();
		}
	});
});

describe("runUntestedCoverage", () => {
	const base = (name) => ({
		cwd: FIXTURE,
		vitestBin,
		vitestConfig: CONFIG,
		blobPath: path.join(WORK, name, "untested.json"),
		reportsDirectory: path.join(WORK, name, "reports"),
		infoFile: path.join(WORK, name, "info.json")
	});

	it("writes a blob with every include file and reports the provider", async () => {
		await fs.mkdir(path.join(WORK, "ok"), { recursive: true });
		const result = await runUntestedCoverage(base("ok"));
		expect(result.ok).toBe(true);
		expect(result.info).toEqual({ provider: "v8", version: vitestPkg.version });
		const { flatted } = await loadBlobLibraries(vitestPkg.dir);
		const blob = flatted.parse(await fs.readFile(base("ok").blobPath, "utf-8"));
		expect(blob[1]).toEqual([]);
		expect(coveredFiles(blob)).toEqual(["calc.mjs", "text.mjs"]);
		expect(NO_TESTS_FILTER).not.toMatch(/test\.vitest\.mjs/);
	}, 60_000);

	it("reports failure when vitest can't run, with no info", async () => {
		await fs.mkdir(path.join(WORK, "bad"), { recursive: true });
		const result = await runUntestedCoverage({ ...base("bad"), vitestConfig: path.join(WORK, "no-such-config.mjs") });
		expect(result.ok).toBe(false);
		expect(result.code).not.toBe(0);
		expect(result.info).toBeNull();
	}, 60_000);

	it("reports a process that cannot be started", async () => {
		const result = await runUntestedCoverage({ ...base("nocwd"), cwd: path.join(WORK, "does-not-exist") });
		expect(result.ok).toBe(false);
		expect(result.output).toMatch(/ENOENT/);
	});
});

describe("coverage-v8-tested-only", () => {
	it("is coverage-v8 whose provider always generates coverage with allTestsRun: false", async () => {
		const coverageV8 = /** @type {string} */ (resolveCoverageV8(PKG_ROOT));
		vi.stubEnv(COVERAGE_V8_ENV, coverageV8);
		const { default: v8 } = await import(coverageV8);
		const probe = await v8.getProvider();
		const spy = vi.spyOn(Object.getPrototypeOf(probe), "generateCoverage").mockResolvedValue("map");
		try {
			const { default: mod } = await import("../../src/core/coverage-v8-tested-only.mjs");
			expect(Object.getPrototypeOf(mod)).toBe(v8);
			expect(mod.takeCoverage).toBe(v8.takeCoverage);
			const provider = await mod.getProvider();
			expect(await provider.generateCoverage({ allTestsRun: true })).toBe("map");
			expect(spy).toHaveBeenCalledWith({ allTestsRun: false });
		} finally {
			spy.mockRestore();
			vi.unstubAllEnvs();
		}
	});
});

describe("run() — per-file runs skip the untested-file pass", () => {
	it("writes tested-only per-file blobs plus one untested-files blob", async () => {
		const blobsDir = path.join(WORK, "run", "blobs");
		await run({
			cwd: FIXTURE,
			testDir: path.join(FIXTURE, "cases"),
			vitestConfig: CONFIG,
			vitestArgs: ["--coverage"],
			mergeReports: false,
			blobsDir,
			json: true,
			workers: 1,
			fsModuleCachePath: false,
			scratchDir: path.join(WORK, "run", "scratch")
		});
		const { flatted } = await loadBlobLibraries(vitestPkg.dir);
		const names = (await fs.readdir(blobsDir)).sort();
		expect(names.filter((n) => n.endsWith(".blob"))).toHaveLength(5);
		expect(names).toContain("untested.json");

		const untested = flatted.parse(await fs.readFile(path.join(blobsDir, "untested.json"), "utf-8"));
		expect(coveredFiles(untested)).toEqual(["calc.mjs", "text.mjs"]);

		// add.test only loads calc.mjs: its blob doesn't carry text.mjs at all.
		const perFile = [];
		for (const name of names.filter((n) => n.endsWith(".blob"))) {
			const blob = flatted.parse(await fs.readFile(path.join(blobsDir, name), "utf-8"));
			perFile.push({ test: path.basename(blob[1][0].filepath), files: coveredFiles(blob) });
		}
		expect(perFile.find((b) => b.test === "add.test.vitest.mjs")?.files).toEqual(["calc.mjs"]);
		expect(perFile.find((b) => b.test === "shout.test.vitest.mjs")?.files).toEqual(["text.mjs"]);
	}, 180_000);
});
