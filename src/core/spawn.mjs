/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: src/core/spawn.mjs
 *	@Date: 2026-02-24T22:33:55-08:00 (1772001235)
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
 * @fileoverview Child-process spawning helpers for running vitest.
 * @module vitest-runner/src/core/spawn
 */

import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HEARTBEAT_FD_ENV } from "./heartbeat-reporter.mjs";
import { parseVitestOutput } from "./parse.mjs";
import { buildEnv } from "../utils/env.mjs";
import {
	formatLimit,
	isBusyDelta,
	KILL_GRACE_MS,
	killProcessGroup,
	readProcessGroupCpuMs,
	tailLines,
	trackChild,
	usesProcessGroups
} from "./watchdog.mjs";
import {
	findVitestPackage,
	isSupportedVitestVersion,
	reduceBlobsInBatches,
	resolveMergeBatchSize,
	resolveMergeSplit,
	SUPPORTED_VITEST_MAJORS
} from "./merge-batches.mjs";

/**
 * @typedef {Object} SpawnBaseOptions
 * @property {string} cwd - Working directory for the child process.
 * @property {string} vitestBin - Absolute path to the vitest binary.
 * @property {string|undefined} vitestConfig - Vitest config path (omit to let vitest auto-detect).
 * @property {number|undefined} maxOldSpaceMb - Optional `--max-old-space-size` ceiling.
 * @property {string[]} [conditions=[]] - Additional `--conditions` flags.
 * @property {string} [nodeEnv='development'] - Value for `NODE_ENV`.
 */

/**
 * Build the base argument list `[vitestBin, ...configArgs, 'run']`.
 * @param {string} vitestBin
 * @param {string|undefined} vitestConfig
 * @returns {string[]}
 */
function buildBaseArgs(vitestBin, vitestConfig) {
	const configArgs = vitestConfig ? ["--config", vitestConfig] : [];
	return [vitestBin, ...configArgs, "run"];
}

/**
 * @typedef {Object} SingleFileResult
 * @property {string} file - Test file path.
 * @property {number} code - Process exit code.
 * @property {number} duration - Run duration in milliseconds.
 * @property {number} testFilesPass
 * @property {number} testFilesFail
 * @property {number} testsPass
 * @property {number} testsFail
 * @property {number} testsSkip
 * @property {number|null} heapMb
 * @property {string[]} errors
 * @property {string} rawOutput
 * @property {string} [timedOut] - Why the watchdog killed the file, when it did.
 */

/** The heartbeat reporter, next to this module in src/core/ and dist/core/. */
export const HEARTBEAT_REPORTER_PATH = fileURLToPath(new URL("./heartbeat-reporter.mjs", import.meta.url));

/**
 * Run a single Vitest test file in a child process and return parsed results.
 *
 * @param {string} filePath - Test file path (relative to `cwd` or absolute).
 * The child runs in its own process group (POSIX). With `timeoutMs` or `idleTimeoutMs` set,
 * a file that runs longer than `timeoutMs`, or prints nothing for `idleTimeoutMs` while its
 * processes use (almost) no CPU, has its whole group killed (SIGTERM, then SIGKILL after `killGraceMs`) and is reported as failed
 * with the reason and its last output lines. `0` or unset means no limit. When the idle limit
 * passes, the CPU the group used since the timer was armed decides: enough (see
 * `isBusyDelta`) and the limit starts over, so a long file that prints only at the end isn't
 * killed; a file that spins the CPU forever is caught by `timeoutMs`. The baseline can predate the
 * last output by up to a tenth of the idle limit, so a file that hangs right after a burst of work
 * can take up to about twice the idle limit to be killed.
 *
 * With `heartbeat`, the child also loads core/heartbeat-reporter.mjs, which writes to an
 * extra pipe while tests make progress. That counts as output for the idle limit, so a
 * file whose reporters print nothing until the end (coverage runs) isn't taken for idle.
 *
 * @param {SpawnBaseOptions & { vitestArgs?: string[], streamOutput?: boolean, excludePaths?: string[], extraEnv?: NodeJS.ProcessEnv, timeoutMs?: number, idleTimeoutMs?: number, killGraceMs?: number, heartbeat?: boolean, cpuSampler?: (pgid: number) => number|undefined }} opts
 * @returns {Promise<SingleFileResult>}
 * @example
 * const result = await runSingleFile('src/tests/foo.test.vitest.mjs', {
 *   cwd: '/project',
 *   vitestBin: '/project/node_modules/.bin/vitest',
 *   vitestConfig: '/project/vitest.config.ts',
 * });
 */
export function runSingleFile(filePath, opts) {
	const {
		cwd,
		vitestBin,
		vitestConfig,
		maxOldSpaceMb,
		conditions = [],
		nodeEnv = "development",
		vitestArgs = [],
		streamOutput = true,
		// Other discovered files whose path would spuriously also match Vitest's
		// own substring filter on `filePath` (see discover.mjs computeFilterConflicts).
		// Excluded explicitly so this invocation runs exactly `filePath`.
		excludePaths = [],
		// Extra env vars for the child (e.g. VITEST_RUNNER_TMP — see core/scratch.mjs).
		extraEnv = {},
		// Watchdog limits (see core/watchdog.mjs); 0 or unset = no limit.
		timeoutMs = 0,
		idleTimeoutMs = 0,
		killGraceMs = KILL_GRACE_MS,
		heartbeat = false,
		// Reads the CPU time used by a process group (ms); injectable for tests.
		cpuSampler = readProcessGroupCpuMs
	} = opts;

	return new Promise((resolve) => {
		const startTime = Date.now();
		const excludeArgs = excludePaths.flatMap((p) => ["--exclude", p]);
		const heartbeatArgs = heartbeat ? [`--reporter=${HEARTBEAT_REPORTER_PATH}`] : [];
		const args = [...buildBaseArgs(vitestBin, vitestConfig), ...vitestArgs, ...heartbeatArgs, ...excludeArgs, filePath];
		const env = buildEnv({ maxOldSpaceMb, conditions, nodeEnv, extraEnv: heartbeat ? { ...extraEnv, [HEARTBEAT_FD_ENV]: "3" } : extraEnv });
		/** @type {import("node:child_process").StdioOptions} */
		const stdio = heartbeat ? ["ignore", "pipe", "pipe", "pipe"] : ["ignore", "pipe", "pipe"];

		// Its own process group, so a kill reaches vitest's workers and anything a test started.
		const child = spawn(process.execPath, args, { cwd, stdio, env, detached: usesProcessGroups() });
		const untrack = trackChild(child);

		let stdout = "";
		let stderr = "";
		/** @type {string|undefined} */
		let timedOut;
		let settled = false;
		/** @type {NodeJS.Timeout[]} */
		const timers = [];
		let idleTimer;

		const settle = (result) => {
			if (settled) return;
			settled = true;
			for (const timer of timers) clearTimeout(timer);
			clearTimeout(idleTimer);
			untrack();
			resolve(result);
		};

		const buildResult = (code) => {
			const spawnDuration = Date.now() - startTime;
			const output = `${stdout}\n${stderr}`;
			const parsed = parseVitestOutput(output, stdout);
			const result = {
				file: filePath,
				code: code ?? 1,
				// c8 ignore next -- false branch verified manually; V8 ternary probe mismatch inside object literal
				duration: parsed.duration > 0 ? parsed.duration : spawnDuration,
				testFilesPass: parsed.testFilesPass,
				testFilesFail: parsed.testFilesFail,
				testsPass: parsed.testsPass,
				testsFail: parsed.testsFail,
				testsSkip: parsed.testsSkip,
				heapMb: parsed.heapMb,
				errors: parsed.errors,
				rawOutput: output
			};
			if (timedOut === undefined) return result;
			const tail = tailLines(output);
			return {
				...result,
				code: 1,
				duration: spawnDuration,
				testFilesPass: 0,
				testFilesFail: 1,
				errors: [`${timedOut}; killed its process group.${tail ? ` Last output:\n${tail}` : " It printed nothing."}`, ...parsed.errors],
				timedOut
			};
		};

		const fire = (reason) => {
			if (timedOut !== undefined) return;
			timedOut = reason;
			if (streamOutput) process.stderr.write(`\n⏱️  ${filePath}: ${reason}; killing its process group\n`);
			killProcessGroup(child, "SIGTERM");
			timers.push(
				setTimeout(() => {
					killProcessGroup(child, "SIGKILL");
					// A process that left the group can still hold the output pipes open, and then
					// "close" never comes. Give it one more grace period, then report without it.
					timers.push(
						setTimeout(() => {
							child.stdout?.destroy();
							child.stderr?.destroy();
							child.stdio[3]?.destroy();
							settle(buildResult(null));
						}, killGraceMs).unref()
					);
				}, killGraceMs).unref()
			);
		};

		if (timeoutMs > 0) {
			timers.push(setTimeout(() => fire(`ran longer than ${formatLimit(timeoutMs)}`), timeoutMs).unref());
		}
		// CPU used by the file's process group when the idle timer was armed; undefined = no sample.
		// A fresh group has used about no CPU, so the first baseline is 0 rather than a /proc scan at spawn.
		let cpuBaseline = 0;
		// performance.now() of the last sample, set even when the sample was undefined so a missing
		// /proc doesn't get rescanned on every chunk of output.
		let lastSampleAt = performance.now();
		const sampleCpu = () => {
			try {
				return cpuSampler(child.pid);
			} catch {
				return undefined; // a failed sample means "not busy": the file is killed as idle
			}
		};
		const armIdle = () => {
			clearTimeout(idleTimer);
			idleTimer = setTimeout(onIdle, idleTimeoutMs).unref();
		};
		// The idle limit passed without output. A file whose processes used CPU meanwhile is working
		// (vitest prints a file's results only when it completes), so the limit starts over.
		const onIdle = () => {
			if (timedOut !== undefined) return; // the time limit already fired
			const now = sampleCpu();
			lastSampleAt = performance.now();
			// A negative delta (a group member reaped outside the group) is below the threshold: not busy.
			if (isBusyDelta(cpuBaseline, now, idleTimeoutMs)) {
				cpuBaseline = now;
				armIdle();
				return;
			}
			fire(`printed nothing for ${formatLimit(idleTimeoutMs)}`);
		};
		const resetIdle = () => {
			if (idleTimeoutMs <= 0 || timedOut !== undefined) return;
			// Chatty output must not rescan /proc each time: keep a baseline sampled within the last tenth
			// of the idle limit, so the CPU window is never more than 10% longer than the limit.
			if (performance.now() - lastSampleAt >= idleTimeoutMs / 10) {
				cpuBaseline = sampleCpu();
				lastSampleAt = performance.now();
			}
			armIdle();
		};
		resetIdle();

		child.stdout?.on("data", (data) => {
			stdout += data.toString();
			resetIdle();
			if (streamOutput) process.stdout.write(data);
		});

		child.stderr?.on("data", (data) => {
			stderr += data.toString();
			resetIdle();
			if (streamOutput) process.stderr.write(data);
		});

		// The heartbeat pipe carries no output, only progress.
		child.stdio[3]?.on("data", resetIdle);

		child.on("close", (code) => settle(buildResult(code)));

		child.on("error", (err) => {
			settle({
				file: filePath,
				code: 1,
				duration: Date.now() - startTime,
				testFilesPass: 0,
				testFilesFail: 1,
				testsPass: 0,
				testsFail: 0,
				testsSkip: 0,
				heapMb: null,
				errors: [err.message],
				rawOutput: err.toString()
			});
		});
	});
}

/**
 * Run Vitest directly (all files in one process) with inherited stdio.
 *
 * @param {SpawnBaseOptions & { vitestArgs?: string[] }} opts
 * @returns {Promise<number>} Process exit code.
 * @example
 * const code = await runVitestDirect({
 *   cwd: '/project',
 *   vitestBin: '/project/node_modules/.bin/vitest',
 *   vitestArgs: ['--reporter=verbose'],
 * });
 */
export function runVitestDirect(opts) {
	const { cwd, vitestBin, vitestConfig, maxOldSpaceMb, conditions = [], nodeEnv = "development", vitestArgs = [] } = opts;

	return new Promise((resolve) => {
		const args = [...buildBaseArgs(vitestBin, vitestConfig), ...vitestArgs];
		const env = buildEnv({ maxOldSpaceMb, conditions, nodeEnv });

		const child = spawn(process.execPath, args, { cwd, stdio: "inherit", env });
		child.on("close", (code) => resolve(code ?? 1));
		child.on("error", () => resolve(1));
	});
}

/**
 * Merge blob reports from individual coverage runs into a single coverage report
 * using `vitest --mergeReports`.
 *
 * When `blobsDir` holds more blobs than `batchSize`, the blobs are first reduced
 * in rounds until every blob fits one batch (each batch merged in its own helper
 * process, see core/merge-batches.mjs), so the final `vitest --mergeReports`
 * parses each source file's coverage once (a non-final round that makes no
 * progress returns its own set, where a source file's coverage can appear in
 * several blobs; the final merge unions them again, so the report is the same).
 * Every blob the reduction merges is capped at
 * `split` (characters, UTF-16 code units of the serialized JSON): a batch
 * whose union doesn't fit one string is spread over several blobs, so the merge
 * can't die on V8's max string length (#228) — unless the one blob carrying
 * only that part (a source file's coverage, a test-file record or the whole
 * module graph) weighs more than the cap with it: that part can't be split
 * below itself, and the blob's wrapper counts toward the cap too, so a part
 * measuring just under the cap can still push its lone-part blob over it.
 * (A non-final round copies a leftover single input through unchanged, so a
 * blob vitest wrote over the cap can pass through it; the final merge unions
 * the set again.) At or below `batchSize` nothing changes. The reduction's
 * files live under `scratchDir` and are removed on every exit path. If the
 * installed vitest or the blobs don't have the supported layout, the run
 * falls back to merging all blobs in one process and says so. Any other batch
 * failure (a helper out of
 * memory, say) fails the merge with the helper's error: merging everything in
 * one process would only run out of memory too.
 *
 * Each merged batch prints a progress line as it finishes, so a long merge keeps
 * writing output for stall watchdogs: to stdout, or to stderr with `quietOutput`
 * (whose stdout is kept for the merge report).
 *
 * @param {string} blobsDir - Directory containing the `.blob` files to merge.
 * @param {SpawnBaseOptions & { extraCoverageArgs?: string[], extraArgs?: string[], quietOutput?: boolean, batchSize?: number, split?: number, scratchDir?: string, extraEnv?: Record<string, string> }} opts
 *   `batchSize` defaults to `VITEST_MERGE_BATCH_SIZE` or 50 (`0` = never batch).
 *   `split` defaults to `VITEST_MERGE_SPLIT` or 268435456 characters (`0` = never split); see core/merge-batches.mjs.
 *   `scratchDir` defaults to a directory next to `blobsDir`.
 * @returns {Promise<{ exitCode: number, output: string }>}
 * @example
 * const { exitCode } = await runMergeReports('/project/.vitest-blobs', {
 *   cwd: '/project',
 *   vitestBin: '/project/node_modules/.bin/vitest',
 * });
 */
export async function runMergeReports(blobsDir, opts) {
	const { cwd, vitestBin, maxOldSpaceMb, nodeEnv = "development", quietOutput = false } = opts;
	const batchSize = resolveMergeBatchSize(opts.batchSize);
	const split = resolveMergeSplit(opts.split);

	let notes = "";
	/** @param {string} msg */
	const log = (msg) => {
		if (quietOutput) notes += `${msg}\n`;
		else console.log(msg);
	};
	/** @param {string} msg */
	const progress = (msg) => {
		if (quietOutput) process.stderr.write(`${msg}\n`);
		else console.log(msg);
	};
	/** @param {{ exitCode: number, output: string }} result */
	const withNotes = (result) => (notes ? { ...result, output: `${notes}${result.output}` } : result);

	if (batchSize === 0) return spawnMergeReports(blobsDir, opts);

	let entries;
	try {
		entries = await fs.readdir(path.resolve(cwd, blobsDir), { withFileTypes: true });
	} catch {
		// Let vitest report the missing/unreadable directory exactly as before.
		return spawnMergeReports(blobsDir, opts);
	}
	if (entries.length <= batchSize) return spawnMergeReports(blobsDir, opts);

	// vitest --mergeReports rejects any non-file entry; leave that error to vitest.
	if (entries.some((e) => !e.isFile())) return spawnMergeReports(blobsDir, opts);

	const absBlobsDir = path.resolve(cwd, blobsDir);
	const blobFiles = entries
		.map((e) => e.name)
		.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
		.map((name) => path.join(absBlobsDir, name));

	let vitestPkg;
	try {
		vitestPkg = findVitestPackage(vitestBin);
	} catch {
		vitestPkg = null;
	}
	if (!vitestPkg || !isSupportedVitestVersion(vitestPkg.version)) {
		const found = vitestPkg ? `vitest ${vitestPkg.version}` : "an unknown vitest version";
		log(
			`⚠️  Batched coverage merge supports vitest ${SUPPORTED_VITEST_MAJORS.join(", ")}.x; found ${found}. Merging all ${blobFiles.length} blobs in one process.`
		);
		return withNotes(await spawnMergeReports(blobsDir, opts));
	}

	const scratchDir = path.resolve(
		opts.scratchDir ?? path.join(path.dirname(absBlobsDir), `.${path.basename(absBlobsDir)}-merge-${process.pid}-${Date.now()}`)
	);

	try {
		await fs.rm(scratchDir, { recursive: true, force: true });
		await fs.mkdir(scratchDir, { recursive: true });

		const reduced = await reduceBlobsInBatches({
			blobFiles,
			scratchDir,
			batchSize,
			split,
			vitestDir: vitestPkg.dir,
			vitestVersion: vitestPkg.version,
			cwd,
			maxOldSpaceMb,
			nodeEnv,
			log,
			progress
		});

		if (!reduced.ok && reduced.missingLib) {
			log(`⚠️  can't merge coverage in batches (${reduced.message}). Merging all ${blobFiles.length} blobs in one process.`);
			return withNotes(await spawnMergeReports(blobsDir, opts));
		}
		if (!reduced.ok && reduced.unsupported) {
			log(`⚠️  blob layout not supported (${reduced.message}). Merging all ${blobFiles.length} blobs in one process.`);
			return withNotes(await spawnMergeReports(blobsDir, opts));
		}
		if (!reduced.ok) {
			log(
				`❌ Coverage batch merge failed: ${reduced.message}\n` +
					"   Give the merge more heap (mergeMaxOldSpaceMb / VITEST_MERGE_HEAP_MB), use a smaller batch\n" +
					"   (merge.batch / VITEST_MERGE_BATCH_SIZE), or write smaller merged blobs (merge.split / VITEST_MERGE_SPLIT)."
			);
			return withNotes({ exitCode: 1, output: "" });
		}

		log(`🧩 Reduced ${blobFiles.length} blobs to ${reduced.count} in ${reduced.rounds} round(s); running the final merge.`);
		progress(`🧩 Running the final vitest --mergeReports over ${reduced.count} blob(s)…`);
		return withNotes(await spawnMergeReports(reduced.dir, opts));
	} finally {
		await fs.rm(scratchDir, { recursive: true, force: true }).catch(() => {});
	}
}

/**
 * Spawn one `vitest --mergeReports <dir> --run --coverage` process.
 *
 * @param {string} blobsDir
 * @param {SpawnBaseOptions & { extraCoverageArgs?: string[], extraArgs?: string[], quietOutput?: boolean, extraEnv?: Record<string, string> }} opts
 * @returns {Promise<{ exitCode: number, output: string }>}
 */
function spawnMergeReports(blobsDir, opts) {
	const {
		cwd,
		vitestBin,
		vitestConfig,
		maxOldSpaceMb,
		conditions = [],
		nodeEnv = "development",
		extraCoverageArgs = [],
		// Non-coverage args for the merge process (e.g. --fsModuleCachePath — see core/fs-cache.mjs).
		extraArgs = [],
		quietOutput = false,
		extraEnv = {}
	} = opts;

	return new Promise((resolve) => {
		const configArgs = vitestConfig ? ["--config", vitestConfig] : [];
		const mergeReporterArgs = quietOutput ? ["--color"] : [];

		const args = [
			vitestBin,
			...configArgs,
			"--mergeReports",
			blobsDir,
			"--run",
			"--coverage",
			...mergeReporterArgs,
			...extraCoverageArgs,
			...extraArgs
		];

		const env = buildEnv({ maxOldSpaceMb, conditions, nodeEnv, extraEnv });
		const child = spawn(process.execPath, args, {
			cwd,
			stdio: quietOutput ? ["ignore", "pipe", "pipe"] : "inherit",
			env
		});

		let stdout = "";
		let stderr = "";

		if (quietOutput) {
			child.stdout?.on("data", (data) => (stdout += data.toString()));
			child.stderr?.on("data", (data) => (stderr += data.toString()));
		}

		child.on("close", (code) => resolve({ exitCode: code ?? 1, output: `${stdout}\n${stderr}` }));
		child.on("error", () => resolve({ exitCode: 1, output: "" }));
	});
}
