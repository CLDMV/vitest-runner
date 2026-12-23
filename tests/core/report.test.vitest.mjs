/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/core/report.test.vitest.mjs
 *	@Date: 2026-02-24T23:27:21-08:00 (1772004441)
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
 * @fileoverview Unit tests for src/core/report.mjs
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { stripAnsi } from "@cldmv/vitest-runner";
import {
	computeSummaryFromFinal,
	printMergeOutput,
	printQuietCoverageFailureDetails,
	printCoverageSummary
} from "../../src/core/report.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, "../..");
const TMP_ROOT = path.join(PKG_ROOT, "tmp", "report-tests");

// ─── helpers ─────────────────────────────────────────────────────────────────

/**
 * Capture all console.log / console.error calls within a callback.
 * @param {() => void | Promise<void>} fn
 * @returns {Promise<{logs: string[], errors: string[]}>}
 */
async function captureConsole(fn) {
	const logs = [];
	const errors = [];
	const spyLog = vi.spyOn(console, "log").mockImplementation((...args) => {
		logs.push(args.join(" "));
	});
	const spyErr = vi.spyOn(console, "error").mockImplementation((...args) => {
		errors.push(args.join(" "));
	});
	try {
		await fn();
	} finally {
		spyLog.mockRestore();
		spyErr.mockRestore();
	}
	return { logs, errors };
}

/**
 * Build a minimal coverage-final.json payload for one file.
 * @param {string} filePath
 * @param {{ s: number[], f: number[], b: number[][] }} opts - counts
 * @returns {Record<string, object>}
 */
function makeFinalData(filePath, { s = [1, 1], f = [1], b = [[1, 0]] } = {}) {
	const sObj = Object.fromEntries(s.map((v, i) => [i, v]));
	const fObj = Object.fromEntries(f.map((v, i) => [i, v]));
	const bObj = Object.fromEntries(b.map((v, i) => [i, v]));
	const statementMap = Object.fromEntries(s.map((_, i) => [i, { start: { line: i + 1 }, end: { line: i + 1 } }]));
	return { [filePath]: { s: sObj, f: fObj, b: bObj, statementMap } };
}

// ─── computeSummaryFromFinal ──────────────────────────────────────────────────

describe("computeSummaryFromFinal", () => {
	it("reports every total pct as 'Unknown' for an empty dataset, like istanbul", () => {
		const summary = computeSummaryFromFinal({});
		expect(summary.total.statements.pct).toBe("Unknown");
		expect(summary.total.branches.pct).toBe("Unknown");
		expect(summary.total.functions.pct).toBe("Unknown");
		expect(summary.total.lines.pct).toBe("Unknown");
	});

	it("computes correct statement percentages", () => {
		// s[0]=1 (covered), s[1]=0 (not covered) → 50%
		const data = makeFinalData("/src/foo.mjs", { s: [1, 0], f: [], b: [] });
		const summary = computeSummaryFromFinal(data);
		expect(summary["/src/foo.mjs"].statements.pct).toBe(50);
	});

	it("computes correct function percentages", () => {
		// f[0]=1 (covered), f[1]=0 (not covered) → 50%
		const data = makeFinalData("/src/foo.mjs", { s: [], f: [1, 0], b: [] });
		const summary = computeSummaryFromFinal(data);
		expect(summary["/src/foo.mjs"].functions.pct).toBe(50);
	});

	it("computes correct branch percentages", () => {
		// b[0] = [1, 0] → 1 covered, 1 not → 50%
		const data = makeFinalData("/src/foo.mjs", { s: [], f: [], b: [[1, 0]] });
		const summary = computeSummaryFromFinal(data);
		expect(summary["/src/foo.mjs"].branches.pct).toBe(50);
	});

	it("aggregates totals across multiple files", () => {
		const data = {
			...makeFinalData("/src/a.mjs", { s: [1, 1], f: [], b: [] }),
			...makeFinalData("/src/b.mjs", { s: [1, 0], f: [], b: [] })
		};
		const summary = computeSummaryFromFinal(data);
		// 3 covered out of 4 total → 75%
		expect(summary.total.statements.pct).toBe(75);
	});

	it("handles files with no statements (100% vacuously)", () => {
		const data = makeFinalData("/src/empty.mjs", { s: [], f: [], b: [] });
		const summary = computeSummaryFromFinal(data);
		expect(summary["/src/empty.mjs"].statements.pct).toBe(100);
	});

	it("handles a file entry with missing s/f/b/statementMap fields (nullish coalescing branches)", () => {
		// file entry is almost empty — exercises the `?? {}` and optional-chaining fallbacks
		const data = {
			"/src/barebones.mjs": {
				// s, f, b, statementMap all absent
				statementMap: { 0: { start: { line: null }, end: {} } } // line == null → continue
			}
		};
		const summary = computeSummaryFromFinal(data);
		expect(summary["/src/barebones.mjs"].statements.pct).toBe(100);
		expect(summary["/src/barebones.mjs"].functions.pct).toBe(100);
		expect(summary["/src/barebones.mjs"].branches.pct).toBe(100);
		expect(summary["/src/barebones.mjs"].lines.pct).toBe(100);
	});

	it("handles statementMap entry with null loc (line 114 optional-chain null branch)", () => {
		// loc is null → loc?.start?.line short-circuits to undefined, line == null → continue
		const data = {
			"/src/nullloc.mjs": {
				s: { 0: 1 },
				f: {},
				b: {},
				statementMap: { 0: null }
			}
		};
		const summary = computeSummaryFromFinal(data);
		expect(summary["/src/nullloc.mjs"].lines.pct).toBe(100);
	});

	it("handles statementMap entry where loc.start is null (line 114 second ?. branch)", () => {
		// loc is non-null but loc.start is null → loc?.start?.line short-circuits at .start
		const data = {
			"/src/nullstart.mjs": {
				s: { 0: 1 },
				f: {},
				b: {},
				statementMap: { 0: { start: null } }
			}
		};
		const summary = computeSummaryFromFinal(data);
		expect(summary["/src/nullstart.mjs"].lines.pct).toBe(100);
	});

	it("handles a file entry with no statementMap field (line 114 ?? {} fallback branch)", () => {
		// statementMap is absent → data.statementMap ?? {} uses the {} fallback → empty loop
		const data = {
			"/src/nostatmap.mjs": {
				s: { 0: 1 },
				f: { 0: 1 },
				b: {}
				// statementMap intentionally absent
			}
		};
		const summary = computeSummaryFromFinal(data);
		// No statementMap entries → lines.total = 0 → vacuous 100%
		expect(summary["/src/nostatmap.mjs"].lines.pct).toBe(100);
	});

	it("handles statementMap with valid line but absent s field (line 118 data.s ?? {} branch)", () => {
		// s is absent → data.s ?? {} activates the {} fallback; line is valid so we reach line 118
		const data = {
			"/src/nos.mjs": {
				// s intentionally absent
				f: {},
				b: {},
				statementMap: { 0: { start: { line: 1 }, end: { line: 1 } } }
			}
		};
		const summary = computeSummaryFromFinal(data);
		// statementMap has 1 line entry; no s data → coveredLines=0, totalLines=1 → 0%
		expect(summary["/src/nos.mjs"].lines.pct).toBe(0);
	});
});

// ─── printMergeOutput ─────────────────────────────────────────────────────────

describe("printMergeOutput", () => {
	it("prints the coverage block when exitCode is 0 and marker is present", async () => {
		const output = ["some preamble", "% Coverage report from v8", " File  | Lines |", " foo   |  80%  |"].join("\n");

		const { logs } = await captureConsole(() => printMergeOutput(0, output));
		const all = logs.join("\n");
		expect(all).toContain("% Coverage report from v8");
		expect(all).toContain("foo");
		expect(all).not.toContain("some preamble");
	});

	it("prints nothing to console when marker is absent and exitCode is 0", async () => {
		const { logs } = await captureConsole(() => printMergeOutput(0, "no marker here"));
		expect(logs.join("").trim()).toBe("");
	});

	it("prints an empty coverage block silently (no log) when block is empty", async () => {
		const output = "% Coverage report from v8\nstderr | something";
		const { logs } = await captureConsole(() => printMergeOutput(0, output));
		// block between marker and stderr line is empty
		expect(logs.join("").trim()).toBe("");
	});

	it("writes to console.error when exitCode is non-zero", async () => {
		const { errors } = await captureConsole(() => printMergeOutput(1, "fatal merge error"));
		expect(errors.join("")).toContain("fatal merge error");
	});

	it("does not print empty output to error when exitCode is non-zero", async () => {
		const { errors } = await captureConsole(() => printMergeOutput(1, ""));
		expect(errors.length).toBe(0);
	});
});

// ─── printQuietCoverageFailureDetails ─────────────────────────────────────────

describe("printQuietCoverageFailureDetails", () => {
	it("prints nothing for an empty array", async () => {
		const { logs } = await captureConsole(() => printQuietCoverageFailureDetails([]));
		expect(logs.length).toBe(0);
	});

	it("prints file name and raw output for each failure", async () => {
		const failed = [{ file: "src/foo.test.mjs", code: 1, rawOutput: "AssertionError: x" }];
		const { logs } = await captureConsole(() => printQuietCoverageFailureDetails(failed));
		const all = logs.join("\n");
		expect(all).toContain("src/foo.test.mjs");
		expect(all).toContain("AssertionError: x");
	});

	it("shows a fallback message when rawOutput is empty", async () => {
		const failed = [{ file: "src/bar.test.mjs", code: 1, rawOutput: "" }];
		const { logs } = await captureConsole(() => printQuietCoverageFailureDetails(failed));
		expect(logs.join("")).toContain("no child output captured");
	});
});

// ─── printCoverageSummary ─────────────────────────────────────────────────────

describe("printCoverageSummary", () => {
	let tmpDir;

	beforeEach(async () => {
		tmpDir = path.join(TMP_ROOT, `run-${Date.now()}-${Math.random().toString(36).slice(2)}`);
		await fs.mkdir(tmpDir, { recursive: true });
	});

	afterEach(async () => {
		await fs.rm(tmpDir, { recursive: true, force: true });
	});

	it("prints coverage totals from coverage-summary.json", async () => {
		const summary = {
			total: {
				lines: { pct: 90 },
				statements: { pct: 88 },
				functions: { pct: 85 },
				branches: { pct: 70 }
			},
			"/src/foo.mjs": {
				lines: { pct: 90 },
				statements: { pct: 88 },
				functions: { pct: 85 },
				branches: { pct: 70 }
			}
		};
		await fs.writeFile(path.join(tmpDir, "coverage-summary.json"), JSON.stringify(summary));

		const { logs } = await captureConsole(() => printCoverageSummary(PKG_ROOT, [`--coverage.reportsDirectory=${tmpDir}`], 10));
		const all = logs.join("\n");
		expect(all).toContain("Coverage");
		expect(all).toContain("90");
	});

	it("falls back to coverage-final.json when summary is absent", async () => {
		const finalData = makeFinalData(path.join(PKG_ROOT, "src/foo.mjs"), {
			s: [1, 1],
			f: [1],
			b: []
		});
		await fs.writeFile(path.join(tmpDir, "coverage-final.json"), JSON.stringify(finalData));

		const { logs } = await captureConsole(() => printCoverageSummary(PKG_ROOT, [`--coverage.reportsDirectory=${tmpDir}`], 0));
		expect(logs.join("")).toContain("Coverage");
	});

	it("prints a dim 'no coverage JSON found' notice when neither file exists", async () => {
		const { logs } = await captureConsole(() => printCoverageSummary(PKG_ROOT, [`--coverage.reportsDirectory=${tmpDir}`], 10));
		expect(logs.join("")).toContain("no coverage JSON found");
	});

	it("skips the worst-files table when worstCount is 0", async () => {
		const summary = {
			total: {
				lines: { pct: 100 },
				statements: { pct: 100 },
				functions: { pct: 100 },
				branches: { pct: 100 }
			}
		};
		await fs.writeFile(path.join(tmpDir, "coverage-summary.json"), JSON.stringify(summary));

		const { logs } = await captureConsole(() => printCoverageSummary(PKG_ROOT, [`--coverage.reportsDirectory=${tmpDir}`], 0));
		expect(logs.join("")).not.toContain("WORST COVERAGE");
	});

	it("uses <cwd>/coverage as the default reports directory", async () => {
		// Just verify it doesn't throw with no args — actual reading will fail gracefully
		const { logs } = await captureConsole(() => printCoverageSummary(tmpDir, [], 10));
		expect(logs.join("")).toContain("no coverage JSON found");
	});

	it("resolves a relative reportsDirectory against cwd (line 160 false branch)", async () => {
		// Write coverage-summary.json inside tmpDir, then point at it via a relative path
		const relDir = path.relative(PKG_ROOT, tmpDir);
		const summary = {
			total: { lines: { pct: 100 }, statements: { pct: 100 }, functions: { pct: 100 }, branches: { pct: 100 } }
		};
		await fs.writeFile(path.join(tmpDir, "coverage-summary.json"), JSON.stringify(summary));

		const { logs } = await captureConsole(() => printCoverageSummary(PKG_ROOT, [`--coverage.reportsDirectory=${relDir}`], 0));
		expect(logs.join("")).toContain("Coverage");
	});

	it("shows 'and N more files' line when files exceed worstCount", async () => {
		const files = Array.from({ length: 15 }, (_, i) => [
			`/src/file${i}.mjs`,
			{
				lines: { pct: i * 5 },
				statements: { pct: i * 5 },
				functions: { pct: i * 5 },
				branches: { pct: i * 5 }
			}
		]);
		const summary = {
			total: { lines: { pct: 50 }, statements: { pct: 50 }, functions: { pct: 50 }, branches: { pct: 50 } },
			...Object.fromEntries(files)
		};
		await fs.writeFile(path.join(tmpDir, "coverage-summary.json"), JSON.stringify(summary));

		const { logs } = await captureConsole(() => printCoverageSummary(PKG_ROOT, [`--coverage.reportsDirectory=${tmpDir}`], 10));
		expect(logs.join("")).toContain("and 5 more files");
	});

	it("falls back to 0 when pct fields are absent in the summary (nullish coalescing branches)", async () => {
		// Exercises the `?.pct ?? 0` fallback paths in both fileRows.map and the totals line
		const summary = {
			total: {}, // no lines/statements/functions/branches properties
			"/src/uncoveredFile.mjs": {} // same — no pct fields
		};
		await fs.writeFile(path.join(tmpDir, "coverage-summary.json"), JSON.stringify(summary));

		const { logs } = await captureConsole(() => printCoverageSummary(PKG_ROOT, [`--coverage.reportsDirectory=${tmpDir}`], 10));
		const all = logs.join("\n");
		// Coverage line should render with 0% for all metrics
		expect(all).toContain("Coverage");
		expect(all).toContain("0");
	});

	it("returns null without logging when silent is true and coverage json is missing", async () => {
		const { logs } = await captureConsole(async () => {
			const result = await printCoverageSummary(PKG_ROOT, [`--coverage.reportsDirectory=${tmpDir}`], 10, { silent: true });
			expect(result).toBeNull();
		});
		expect(logs.join("\n")).not.toContain("no coverage JSON found");
	});

	it("returns worst-files payload without console output when silent is true", async () => {
		const summary = {
			total: { lines: { pct: 75 }, statements: { pct: 70 }, functions: { pct: 80 }, branches: { pct: 65 } },
			"/src/file-a.mjs": {
				lines: { pct: 75 },
				statements: { pct: 70 },
				functions: { pct: 80 },
				branches: { pct: 65 }
			}
		};
		await fs.writeFile(path.join(tmpDir, "coverage-summary.json"), JSON.stringify(summary));

		const { logs } = await captureConsole(async () => {
			const result = await printCoverageSummary(PKG_ROOT, [`--coverage.reportsDirectory=${tmpDir}`], 10, { silent: true });
			expect(result.worstFilesShown).toBe(1);
			expect(result.worstFilesTotal).toBe(1);
		});
		expect(logs.join("\n").trim()).toBe("");
	});

	it("returns zero worst-files payload without console output when worstCount=0 and silent=true", async () => {
		const summary = {
			total: { lines: { pct: 100 }, statements: { pct: 100 }, functions: { pct: 100 }, branches: { pct: 100 } }
		};
		await fs.writeFile(path.join(tmpDir, "coverage-summary.json"), JSON.stringify(summary));

		const { logs } = await captureConsole(async () => {
			const result = await printCoverageSummary(PKG_ROOT, [`--coverage.reportsDirectory=${tmpDir}`], 0, { silent: true });
			expect(result.worstFiles).toEqual([]);
			expect(result.worstFilesShown).toBe(0);
			expect(result.worstFilesTotal).toBe(0);
		});
		expect(logs.join("\n").trim()).toBe("");
	});

	it("uses 0 fallbacks for totals when worstCount=0 and total metrics are missing", async () => {
		const summary = { total: {} };
		await fs.writeFile(path.join(tmpDir, "coverage-summary.json"), JSON.stringify(summary));

		const { logs } = await captureConsole(async () => {
			const result = await printCoverageSummary(PKG_ROOT, [`--coverage.reportsDirectory=${tmpDir}`], 0, { silent: true });
			expect(result.total).toEqual({});
			// No explicit percentages in summary total; function should still return successfully.
		});
		expect(logs.join("\n").trim()).toBe("");
	});
});

// ─── printCoverageSummary — non-numeric pct (issue #55) ──────────────────────

/**
 * The exact `coverage-summary.json` istanbul writes when the coverage `include`
 * matches no files: no per-file entries, and every total pct is "Unknown".
 */
const NO_FILES_SUMMARY = {
	total: {
		lines: { total: 0, covered: 0, skipped: 0, pct: "Unknown" },
		statements: { total: 0, covered: 0, skipped: 0, pct: "Unknown" },
		functions: { total: 0, covered: 0, skipped: 0, pct: "Unknown" },
		branches: { total: 0, covered: 0, skipped: 0, pct: "Unknown" },
		branchesTrue: { total: 0, covered: 0, skipped: 0, pct: "Unknown" }
	}
};

const NO_FILES_NOTE =
	"No files were measured (the coverage include matched nothing), so every percentage is Unknown and coverage thresholds are skipped.";

describe("printCoverageSummary — no files measured and non-numeric pct", () => {
	let tmpDir;

	beforeEach(async () => {
		tmpDir = path.join(TMP_ROOT, `run-${Date.now()}-${Math.random().toString(36).slice(2)}`);
		await fs.mkdir(tmpDir, { recursive: true });
	});

	afterEach(async () => {
		await fs.rm(tmpDir, { recursive: true, force: true });
	});

	it("prints Unknown and the no-files note instead of throwing when 0 files were measured", async () => {
		await fs.writeFile(path.join(tmpDir, "coverage-summary.json"), JSON.stringify(NO_FILES_SUMMARY));

		let result;
		const { logs } = await captureConsole(async () => {
			result = await printCoverageSummary(PKG_ROOT, [`--coverage.reportsDirectory=${tmpDir}`], 10);
		});
		const all = stripAnsi(logs.join("\n"));
		expect(all).toContain("Coverage  Unknown% lines | Unknown% statements | Unknown% functions | Unknown% branches");
		expect(all).toContain(NO_FILES_NOTE);
		expect(result.noFilesMeasured).toBe(true);
		expect(result.worstFiles).toEqual([]);
		expect(result.worstFilesTotal).toBe(0);
	});

	it("prints Unknown and the note when the worst-files table is disabled (worstCount=0)", async () => {
		await fs.writeFile(path.join(tmpDir, "coverage-summary.json"), JSON.stringify(NO_FILES_SUMMARY));

		let result;
		const { logs } = await captureConsole(async () => {
			result = await printCoverageSummary(PKG_ROOT, [`--coverage.reportsDirectory=${tmpDir}`], 0);
		});
		const all = stripAnsi(logs.join("\n"));
		expect(all).not.toContain("WORST COVERAGE");
		expect(all).toContain("Unknown% lines");
		expect(all).toContain(NO_FILES_NOTE);
		expect(result.noFilesMeasured).toBe(true);
	});

	it("stays silent but still flags noFilesMeasured when silent is true", async () => {
		await fs.writeFile(path.join(tmpDir, "coverage-summary.json"), JSON.stringify(NO_FILES_SUMMARY));

		let result;
		const { logs } = await captureConsole(async () => {
			result = await printCoverageSummary(PKG_ROOT, [`--coverage.reportsDirectory=${tmpDir}`], 10, { silent: true });
		});
		expect(logs.join("\n").trim()).toBe("");
		expect(result.noFilesMeasured).toBe(true);
		expect(result.total.lines.pct).toBe("Unknown");
	});

	it("prints Unknown for an empty coverage-final.json fallback", async () => {
		await fs.writeFile(path.join(tmpDir, "coverage-final.json"), JSON.stringify({}));

		let result;
		const { logs } = await captureConsole(async () => {
			result = await printCoverageSummary(PKG_ROOT, [`--coverage.reportsDirectory=${tmpDir}`], 10);
		});
		const all = stripAnsi(logs.join("\n"));
		expect(all).toContain("Unknown% lines");
		expect(all).toContain(NO_FILES_NOTE);
		expect(result.noFilesMeasured).toBe(true);
	});

	it("prints Unknown for non-numeric per-file metrics and sorts rows with no numeric metric last", async () => {
		const summary = {
			total: { lines: { pct: 50 }, statements: { pct: 50 }, functions: { pct: 50 }, branches: { pct: "Unknown" } },
			[path.join(PKG_ROOT, "src/all-unknown.mjs")]: {
				lines: { pct: "Unknown" },
				statements: { pct: "Unknown" },
				functions: { pct: "Unknown" },
				branches: { pct: "Unknown" }
			},
			[path.join(PKG_ROOT, "src/none.mjs")]: {
				lines: { pct: "Unknown" },
				statements: { pct: "Unknown" },
				functions: { pct: "Unknown" },
				branches: { pct: "Unknown" }
			},
			[path.join(PKG_ROOT, "src/partly.mjs")]: {
				lines: { pct: 100 },
				statements: { pct: 100 },
				functions: { pct: 100 },
				branches: { pct: "Unknown" }
			},
			[path.join(PKG_ROOT, "src/low.mjs")]: {
				lines: { pct: 40 },
				statements: { pct: 45 },
				functions: { pct: 50 },
				branches: { pct: "Unknown" }
			},
			[path.join(PKG_ROOT, "src/full.mjs")]: {
				lines: { pct: 100 },
				statements: { pct: 100 },
				functions: { pct: 100 },
				branches: { pct: 100 }
			}
		};
		await fs.writeFile(path.join(tmpDir, "coverage-summary.json"), JSON.stringify(summary));

		let result;
		const { logs } = await captureConsole(async () => {
			result = await printCoverageSummary(PKG_ROOT, [`--coverage.reportsDirectory=${tmpDir}`], 10);
		});
		const rows = logs.map(stripAnsi).filter((l) => l.includes("src/"));
		expect(rows).toEqual([
			"   40.00%  src/low.mjs  lines 40% | stmts 45% | fns 50% | branches Unknown%",
			"  100.00%  src/partly.mjs  lines 100% | stmts 100% | fns 100% | branches Unknown%",
			"  Unknown%  src/all-unknown.mjs  lines Unknown% | stmts Unknown% | fns Unknown% | branches Unknown%",
			"  Unknown%  src/none.mjs  lines Unknown% | stmts Unknown% | fns Unknown% | branches Unknown%"
		]);
		const all = stripAnsi(logs.join("\n"));
		expect(all).toContain("Coverage   50.00% lines |  50.00% statements |  50.00% functions | Unknown% branches");
		// Files were measured, so there is no no-files note.
		expect(all).not.toContain(NO_FILES_NOTE);
		expect(result.noFilesMeasured).toBe(false);
		expect(result.worstFilesTotal).toBe(4);
	});

	it("keeps the output of a normal, fully numeric run unchanged", async () => {
		const summary = {
			total: { lines: { pct: 76.5 }, statements: { pct: 80 }, functions: { pct: 70 }, branches: { pct: 60.25 } },
			[path.join(PKG_ROOT, "src/a.mjs")]: {
				lines: { pct: 90 },
				statements: { pct: 88.5 },
				functions: { pct: 85 },
				branches: { pct: 70 }
			},
			[path.join(PKG_ROOT, "src/b.mjs")]: {
				lines: { pct: 100 },
				statements: { pct: 100 },
				functions: { pct: 100 },
				branches: { pct: 100 }
			},
			[path.join(PKG_ROOT, "src/c.mjs")]: {
				lines: { pct: 40 },
				statements: { pct: 45 },
				functions: { pct: 50 },
				branches: { pct: 55 }
			}
		};
		await fs.writeFile(path.join(tmpDir, "coverage-summary.json"), JSON.stringify(summary));

		let result;
		const { logs } = await captureConsole(async () => {
			result = await printCoverageSummary(PKG_ROOT, [`--coverage.reportsDirectory=${tmpDir}`], 10);
		});
		expect(logs.map(stripAnsi)).toEqual([
			"\n📉 WORST COVERAGE FILES (lowest metric)",
			"-".repeat(80),
			"   40.00%  src/c.mjs  lines 40% | stmts 45% | fns 50% | branches 55%",
			"   70.00%  src/a.mjs  lines 90% | stmts 89% | fns 85% | branches 70%",
			"\n  Coverage   76.50% lines |  80.00% statements |  70.00% functions |  60.25% branches"
		]);
		expect(result.worstFiles).toEqual([
			{ file: "src/c.mjs", lines: 40, stmts: 45, fns: 50, branches: 55 },
			{ file: "src/a.mjs", lines: 90, stmts: 88.5, fns: 85, branches: 70 }
		]);
		expect(result.worstFilesShown).toBe(2);
		expect(result.worstFilesTotal).toBe(2);
	});
});
