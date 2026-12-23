/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/cli/bin.test.vitest.mjs
 *	@Date: 2026-03-19T23:08:28-07:00 (1773986908)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-22T21:59:23-08:00 (1798005563)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *	@License: Apache-2.0 (see LICENSE)
 *
 */

/**
 * @fileoverview Integration tests for the CLI binary behavior.
 */
import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
// The source, except under `npm run test:dist` (--mode=dist), which builds first and runs
// these against the published CLI, dist/bin/vitest-runner.mjs.
const BIN = path.join(ROOT, import.meta.env.MODE === "dist" ? "dist" : "src", "bin", "vitest-runner.mjs");

describe("vitest-runner CLI", () => {
	it("does not force coverage when --log-file is set", () => {
		const result = spawnSync(
			process.execPath,
			[
				BIN,
				"--json",
				"--log-file",
				"tmp/cli-no-force-coverage.log",
				"--config",
				"tests/fixtures/vitest.config.mjs",
				"--test-list",
				"tests/fixtures/test-list.json"
			],
			{
				cwd: ROOT,
				encoding: "utf8",
				env: { ...process.env }
			}
		);

		expect(result.status).toBe(0);
		expect(result.stderr).toBe("");
		const jsonStart = result.stdout.indexOf("{");
		expect(jsonStart).toBeGreaterThan(-1);
		const json = JSON.parse(result.stdout.slice(jsonStart));
		expect(json.mode).toBe("standard");
		expect(json.exitCode).toBe(0);
		expect(json.coverageSummary).toBeUndefined();
		expect(json.options?.vitestArgs ?? []).not.toContain("--coverage");
		expect(result.stdout).not.toContain("% Coverage report from v8");
	});

	it("runs one --shard slice, writes its manifest and passes vitest-runner check", async () => {
		const fs = await import("node:fs/promises");
		const work = path.join(ROOT, "tmp", `cli-shard-${process.pid}`);
		const dirs = [path.join(work, "s1"), path.join(work, "s2")];
		try {
			for (const [i, dir] of dirs.entries()) {
				const result = spawnSync(
					process.execPath,
					[
						BIN,
						"--json",
						"--config",
						"tests/fixtures/vitest.config.mjs",
						`--shard=${i + 1}/2`,
						"--blobs-dir",
						dir,
						"tests/fixtures/passing"
					],
					{ cwd: ROOT, encoding: "utf8", env: { ...process.env } }
				);
				expect(result.status).toBe(0);
				const json = JSON.parse(result.stdout.slice(result.stdout.indexOf("{")));
				expect(json.shard).toMatchObject({ index: i + 1, total: 2, files: 1, of: 2 });
				expect(json.options?.vitestArgs ?? []).not.toContain("--shard");
			}
			const check = spawnSync(process.execPath, [BIN, "check", "--json", ...dirs], { cwd: ROOT, encoding: "utf8" });
			expect(check.status).toBe(0);
			expect(JSON.parse(check.stdout)).toMatchObject({ exitCode: 0, shards: 2, testFiles: 2, failed: [] });
			const partial = spawnSync(process.execPath, [BIN, "check", dirs[0]], { cwd: ROOT, encoding: "utf8" });
			expect(partial.status).toBe(1);
			expect(partial.stderr).toContain("shard 2/2 is missing");
		} finally {
			await fs.rm(work, { recursive: true, force: true });
		}
	}, 120_000);

	it("prints the merge and check help", () => {
		const merge = spawnSync(process.execPath, [BIN, "merge", "--help"], { cwd: ROOT, encoding: "utf8" });
		expect(merge.status).toBe(0);
		expect(merge.stdout).toContain("vitest-runner merge <dir...>");
		const check = spawnSync(process.execPath, [BIN, "check", "--help"], { cwd: ROOT, encoding: "utf8" });
		expect(check.status).toBe(0);
		expect(check.stdout).toContain("vitest-runner check <dir...>");
		const bad = spawnSync(process.execPath, [BIN, "merge", "--worst", "x"], { cwd: ROOT, encoding: "utf8" });
		expect(bad.status).toBe(1);
		const noShard = spawnSync(process.execPath, [BIN, "--shard"], { cwd: ROOT, encoding: "utf8" });
		expect(noShard.status).toBe(1);
		expect(noShard.stderr).toContain("--shard needs a value");
		expect(noShard.stderr).not.toMatch(/\n\s+at /);
	});
});
