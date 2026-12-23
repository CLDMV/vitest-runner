/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: src/cli/args.mjs
 *	@Date: 2026-02-24T22:33:55-08:00 (1772001235)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-22T21:59:18-08:00 (1798005558)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *	@License: Apache-2.0 (see LICENSE)
 *
 */

/**
 * @fileoverview CLI argument parsing for the vitest-runner binary.
 * @module vitest-runner/src/cli/args
 */

/**
 * @typedef {Object} ParsedArgs
 * @property {string|undefined} testListFile - Path to a JSON file of test paths to run (`--test-list`).
 * @property {boolean} showErrorDetails - `false` when `--no-error-details` was passed.
 * @property {boolean} coverageQuiet - Whether `--coverage-quiet` was passed.
 * @property {string|undefined} logFile - Path for the coverage run log (`--log-file`); defaults to `coverage/coverage-run.log`.
 * @property {boolean} suppressFileOutput - Suppress per-file runner output blocks (`--suppress-file-output`).
 * @property {boolean} suppressPassingFiles - Suppress the passed-files section in the final summary (`--suppress-passing-files`).
 * @property {boolean} topSummary - Show top-summary sections for memory and duration (`true` by default, disabled by `--no-top-summary`).
 * @property {boolean} json - Emit a JSON run report instead of text output (`--json`).
 * @property {string|undefined} blobsDir - Directory for per-file coverage blobs (`--blobs-dir`); defaults to `<cwd>/.vitest-coverage-blobs`.
 * @property {boolean} mergeReports - `false` when `--no-merge-reports` was passed; leaves blobs in `blobsDir` without merging.
 * @property {boolean} coverageIndex - `false` when `--no-coverage-index` was passed; skips writing `coverage-index.json`.
 * @property {string|undefined} coverageIndexGranularity - Granularity of `coverage-index.json` (`--coverage-index-granularity <function|file>`), or undefined.
 * @property {string|undefined} coverageIndexPaths - How `coverage-index.json` stores test paths (`--coverage-index-paths <full|table>`), or undefined.
 * @property {number|undefined} mergeHeapMb - Heap ceiling in MB for the coverage merge only (`--merge-heap-mb <mb>`), or undefined.
 * @property {number|undefined} mergeBatchSize - Blob count above which coverage blobs are merged in batches (`--merge-batch-size <n>`; `0` = never batch), or undefined. The bin forwards it as `run()`'s `merge.batch`.
 * @property {number|undefined} mergeSplit - Serialized characters (UTF-16 code units) a merged coverage blob may weigh (`--merge-split <n>`; `0` = never split), or undefined. The bin forwards it as `run()`'s `merge.split`.
 * @property {number|undefined} fileTimeout - Per-file time limit in seconds (`--file-timeout <s>`; `0` = no limit), or undefined.
 * @property {number|undefined} fileIdleTimeout - Per-file idle limit in seconds (`--file-idle-timeout <s>`; `0` = no limit), or undefined.
 * @property {boolean} help - Whether `--help` / `-h` was passed.
 * @property {number|undefined} workers - Worker count from `--workers <n>`, or undefined.
 * @property {string[]} soloPatterns - Path substrings from `--solo-pattern <pattern>` (repeatable).
 * @property {string[]} exclude - Directory / file globs from `--exclude <glob>` (repeatable), relative to `cwd`, that discovery never enters.
 * @property {RegExp|undefined} testFilePattern - Compiled regex from `--file-pattern <regex>`, or undefined.
 * @property {string[]} vitestPassthroughArgs - Flags forwarded verbatim to vitest.
 * @property {string[]} testPatterns - Non-flag positional arguments (file / folder patterns).
 * @property {boolean} keepTmp - Keep the run's scratch directory instead of removing it on completion (`--keep-tmp`).
 * @property {boolean|"force"|undefined} isolate - Run the suite in its own PID namespace (`--isolate`, or `--isolate=force` to do it even when already in one); undefined leaves it to `CLDMV_TEST_ISOLATE`.
 * @property {string|undefined} scratchDir - Per-run scratch root, relative to `cwd` (`--scratch-dir`); defaults to `tmp/vitest-runner`.
 * @property {{ index: number, total: number }|undefined} shard - The slice to run (`--shard k/n`), or undefined.
 */

import { parseShard } from "../core/shard.mjs";

/**
 * Read a whole number of characters, written in decimal, for `--merge-split`. An empty value
 * (`--merge-split=` or a bare `""`) would read as `Number("") === 0` — splitting
 * off — and a negative one is ignored by the resolver with a warning on stderr,
 * so both are rejected here, like any value that isn't a whole decimal number: hex,
 * binary and exponent forms (`0x1000`, `0b1000`, `1e9`) are rejected rather
 * than silently read as something else.
 * @param {string} flag
 * @param {string|undefined} value
 * @returns {number}
 */
function wholeSplit(flag, value) {
	const n = Number(value);
	if (value === undefined || !/^\d+$/.test(String(value).trim()) || !Number.isInteger(n) || n < 0)
		throw new TypeError(`vitest-runner: ${flag} needs a whole number of characters ≥ 0, got ${value}`);
	return n;
}

/** Runner-owned flags that must not be forwarded to vitest. */
const RUNNER_FLAGS = new Set([
	"--test-list",
	"--no-error-details",
	"--coverage-quiet",
	"--log-file",
	"--suppress-file-output",
	"--suppress-passing-files",
	"--no-top-summary",
	"--json",
	"--blobs-dir",
	"--no-merge-reports",
	"--merge-batch-size",
	"--merge-heap-mb",
	"--merge-split",
	"--no-coverage-index",
	"--coverage-index-granularity",
	"--coverage-index-paths",
	"--file-timeout",
	"--file-idle-timeout",
	"--workers",
	"--solo-pattern",
	"--exclude",
	"--file-pattern",
	"--keep-tmp",
	"--isolate",
	"--scratch-dir",
	"--shard",
	"--help",
	"-h"
]);

/**
 * Parse raw CLI arguments into structured runner options.
 *
 * Runner-specific flags are extracted; everything else (flags and their
 * optional values) is forwarded to vitest as passthrough args.
 * A flag that takes a value (where the next token does not start with `-`)
 * consumes that token too.
 *
 * @param {string[]} args - Raw argument array (typically `process.argv.slice(2)`).
 * @returns {ParsedArgs}
 * @example
 * parseArguments(['--test-list', 'tests.json', '--workers', '2', '--reporter=verbose']);
 */
export function parseArguments(args) {
	const vitestPassthroughArgs = [];
	const testPatterns = [];
	const soloPatterns = [];
	const exclude = [];
	let testListFile;
	let showErrorDetails = true;
	let coverageQuiet = false;
	let logFile;
	let suppressFileOutput = false;
	let suppressPassingFiles = false;
	let topSummary = true;
	let json = false;
	let blobsDir;
	let mergeReports = true;
	let mergeBatchSize;
	let mergeHeapMb;
	let mergeSplit;
	let coverageIndex = true;
	let coverageIndexGranularity;
	let coverageIndexPaths;
	let fileTimeout;
	let fileIdleTimeout;
	let workers;
	let help = false;
	let testFilePattern;
	let keepTmp = false;
	/** @type {boolean | "force" | undefined} */
	let isolate;
	let scratchDir;
	/** @type {{ index: number, total: number } | undefined} */
	let shard;
	for (let i = 0; i < args.length; i++) {
		const arg = args[i];

		if (arg === "--test-list") {
			testListFile = args[++i];
		} else if (arg.startsWith("--test-list=")) {
			testListFile = arg.slice("--test-list=".length);
		} else if (arg === "--no-error-details") {
			showErrorDetails = false;
		} else if (arg === "--coverage-quiet") {
			coverageQuiet = true;
		} else if (arg === "--log-file") {
			logFile = args[++i];
		} else if (arg.startsWith("--log-file=")) {
			logFile = arg.slice("--log-file=".length);
		} else if (arg === "--suppress-file-output") {
			suppressFileOutput = true;
		} else if (arg === "--suppress-passing-files") {
			suppressPassingFiles = true;
		} else if (arg === "--no-top-summary") {
			topSummary = false;
		} else if (arg === "--json") {
			json = true;
		} else if (arg === "--blobs-dir") {
			blobsDir = args[++i];
		} else if (arg.startsWith("--blobs-dir=")) {
			blobsDir = arg.slice("--blobs-dir=".length);
		} else if (arg === "--no-merge-reports") {
			mergeReports = false;
		} else if (arg === "--no-coverage-index") {
			coverageIndex = false;
		} else if (arg === "--coverage-index-granularity") {
			coverageIndexGranularity = args[++i];
		} else if (arg.startsWith("--coverage-index-granularity=")) {
			coverageIndexGranularity = arg.slice("--coverage-index-granularity=".length);
		} else if (arg === "--coverage-index-paths") {
			coverageIndexPaths = args[++i];
		} else if (arg.startsWith("--coverage-index-paths=")) {
			coverageIndexPaths = arg.slice("--coverage-index-paths=".length);
		} else if (arg === "--merge-heap-mb") {
			mergeHeapMb = parseInt(args[++i], 10);
		} else if (arg.startsWith("--merge-heap-mb=")) {
			mergeHeapMb = parseInt(arg.slice("--merge-heap-mb=".length), 10);
		} else if (arg === "--merge-batch-size") {
			mergeBatchSize = parseInt(args[++i], 10);
		} else if (arg.startsWith("--merge-batch-size=")) {
			mergeBatchSize = parseInt(arg.slice("--merge-batch-size=".length), 10);
		} else if (arg === "--merge-split") {
			mergeSplit = wholeSplit(arg, args[++i]);
		} else if (arg.startsWith("--merge-split=")) {
			mergeSplit = wholeSplit("--merge-split", arg.slice("--merge-split=".length));
		} else if (arg === "--file-timeout") {
			fileTimeout = Number(args[++i]);
		} else if (arg.startsWith("--file-timeout=")) {
			fileTimeout = Number(arg.slice("--file-timeout=".length));
		} else if (arg === "--file-idle-timeout") {
			fileIdleTimeout = Number(args[++i]);
		} else if (arg.startsWith("--file-idle-timeout=")) {
			fileIdleTimeout = Number(arg.slice("--file-idle-timeout=".length));
		} else if (arg === "--workers") {
			workers = parseInt(args[++i], 10);
		} else if (arg.startsWith("--workers=")) {
			workers = parseInt(arg.slice("--workers=".length), 10);
		} else if (arg === "--solo-pattern") {
			soloPatterns.push(args[++i]);
		} else if (arg.startsWith("--solo-pattern=")) {
			soloPatterns.push(arg.slice("--solo-pattern=".length));
		} else if (arg === "--exclude") {
			exclude.push(args[++i]);
		} else if (arg.startsWith("--exclude=")) {
			exclude.push(arg.slice("--exclude=".length));
		} else if (arg === "--file-pattern") {
			testFilePattern = new RegExp(args[++i], "i");
		} else if (arg.startsWith("--file-pattern=")) {
			testFilePattern = new RegExp(arg.slice("--file-pattern=".length), "i");
		} else if (arg === "--keep-tmp") {
			keepTmp = true;
		} else if (arg === "--isolate") {
			isolate = true;
		} else if (arg === "--isolate=force") {
			isolate = "force";
		} else if (arg === "--scratch-dir") {
			scratchDir = args[++i];
		} else if (arg.startsWith("--scratch-dir=")) {
			scratchDir = arg.slice("--scratch-dir=".length);
		} else if (arg === "--shard") {
			const value = args[++i];
			if (value === undefined || value.startsWith("-")) throw new TypeError("vitest-runner: --shard needs a value like 2/4");
			shard = parseShard(value);
		} else if (arg.startsWith("--shard=")) {
			shard = parseShard(arg.slice("--shard=".length));
		} else if (arg === "--help" || arg === "-h") {
			help = true;
		} else if ((arg.startsWith("--") || arg.startsWith("-")) && !RUNNER_FLAGS.has(arg)) {
			vitestPassthroughArgs.push(arg);
			// Consume the next token if it looks like a value (not another flag)
			if (i + 1 < args.length && !args[i + 1].startsWith("-")) {
				vitestPassthroughArgs.push(args[++i]);
			}
		} else {
			// Any remaining token (cannot start with '-'; those are caught above)
			testPatterns.push(arg);
		}
	}

	return {
		testListFile,
		showErrorDetails,
		coverageQuiet,
		logFile,
		suppressFileOutput,
		suppressPassingFiles,
		topSummary,
		json,
		blobsDir,
		mergeReports,
		mergeBatchSize,
		mergeHeapMb,
		mergeSplit,
		coverageIndex,
		coverageIndexGranularity,
		coverageIndexPaths,
		fileTimeout,
		fileIdleTimeout,
		help,
		workers,
		soloPatterns,
		exclude,
		testFilePattern,
		vitestPassthroughArgs,
		testPatterns,
		keepTmp,
		isolate,
		scratchDir,
		shard
	};
}
