/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: src/cli/merge-command.mjs
 *	@Date: 2026-12-13T12:00:00-08:00 (1797192000)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-22T21:59:19-08:00 (1798005559)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *	@License: Apache-2.0 (see LICENSE)
 *
 */

/**
 * @fileoverview `vitest-runner merge <dir…>` and `vitest-runner check <dir…>`: the CLI for `merge()` and `check()`.
 * @module vitest-runner/src/cli/merge-command
 */

import chalk from "chalk";
import { check, merge } from "../index.mjs";

/**
 * @typedef {Object} ParsedMergeArgs
 * @property {string[]} blobs - Shard blob directories (positional).
 * @property {string[]} extra - `--extra <file>` (repeatable, one file each).
 * @property {string[]} conditions - `--conditions <name>` (repeatable).
 * @property {boolean} thresholds - `false` with `--no-thresholds`.
 * @property {number|undefined} worst - `--worst <n>`.
 * @property {boolean} index - `false` with `--no-index`.
 * @property {string|undefined} granularity - `--index-granularity <function|file>`.
 * @property {string|undefined} paths - `--index-paths <table|full>`.
 * @property {number|undefined} batch - `--batch <n>`.
 * @property {number|undefined} heap - `--heap <mb>`.
 * @property {number|undefined} split - `--split <characters>`; serialized characters (UTF-16 code units) a merged coverage blob may weigh.
 * @property {string|undefined} config - `--config <path>`.
 * @property {boolean} json - `--json`.
 * @property {boolean} help - `--help` / `-h`.
 * @property {string[]} args - Every other flag, passed to vitest (e.g. `--coverage.reportsDirectory=…`).
 */

/**
 * Read an integer option value.
 * @param {string} flag
 * @param {string|undefined} value
 * @returns {number}
 */
function integer(flag, value) {
	const n = Number(value);
	if (value === undefined || !Number.isInteger(n) || n < 0)
		throw new TypeError(`vitest-runner merge: ${flag} needs a whole number, got ${value}`);
	return n;
}

/**
 * Read `--split`'s value: a whole number of characters ≥ 0. An empty value
 * (`--split=`) would read as `Number("") === 0` — splitting off, #228 back —
 * and a negative one is ignored by the resolver with a warning on stderr, so
 * both are rejected here. `--worst`, `--batch` and `--heap` keep the shared
 * {@link integer} reading, under which an empty value reads as `0`.
 * @param {string} flag
 * @param {string|undefined} value
 * @returns {number}
 */
function splitCharacters(flag, value) {
	const n = Number(value);
	if (value === undefined || !/^\d+$/.test(String(value).trim()) || !Number.isInteger(n) || n < 0)
		throw new TypeError(`vitest-runner merge: ${flag} needs a whole number of characters ≥ 0, got ${value}`);
	return n;
}

/**
 * Read a string option value.
 * @param {string} flag
 * @param {string|undefined} value
 * @returns {string}
 */
function required(flag, value) {
	if (value === undefined || value === "" || value.startsWith("-")) throw new TypeError(`vitest-runner merge: ${flag} needs a value`);
	return value;
}

/**
 * Parse `vitest-runner merge` arguments.
 * @param {string[]} argv - Arguments after `merge`.
 * @returns {ParsedMergeArgs}
 * @throws {TypeError} On a malformed value.
 * @example
 * parseMergeArguments(["shards/1", "shards/2", "--extra", "browser/coverage-final.json"]);
 */
export function parseMergeArguments(argv) {
	/** @type {ParsedMergeArgs} */
	const out = {
		blobs: [],
		extra: [],
		conditions: [],
		thresholds: true,
		worst: undefined,
		index: true,
		granularity: undefined,
		paths: undefined,
		batch: undefined,
		heap: undefined,
		split: undefined,
		config: undefined,
		json: false,
		help: false,
		args: []
	};
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		const eq = arg.indexOf("=");
		const flag = arg.startsWith("--") && eq !== -1 ? arg.slice(0, eq) : arg;
		const inline = arg.startsWith("--") && eq !== -1 ? arg.slice(eq + 1) : undefined;
		const value = () => (inline !== undefined ? inline : argv[++i]);

		if (flag === "--extra") out.extra.push(required(flag, value()));
		else if (flag === "--conditions") out.conditions.push(required(flag, value()));
		else if (arg === "--no-thresholds") out.thresholds = false;
		else if (flag === "--worst") out.worst = integer(flag, value());
		else if (arg === "--no-index") out.index = false;
		else if (flag === "--index-granularity") out.granularity = required(flag, value());
		else if (flag === "--index-paths") out.paths = required(flag, value());
		else if (flag === "--batch") out.batch = integer(flag, value());
		else if (flag === "--heap") out.heap = integer(flag, value());
		else if (flag === "--split") out.split = splitCharacters(flag, value());
		else if (flag === "--config") out.config = required(flag, value());
		else if (arg === "--json") out.json = true;
		else if (arg === "--help" || arg === "-h") out.help = true;
		// merge always runs with coverage.
		else if (arg === "--coverage") continue;
		else if (arg.startsWith("--") && inline !== undefined) out.args.push(arg);
		else if (/^-[^-]/.test(arg)) {
			throw new TypeError(`vitest-runner merge: unknown option ${arg}; use the long form of vitest options, as --<name>=<value>`);
		} else if (arg.startsWith("-")) {
			// A vitest flag's value written as a separate word would be read as a shard directory.
			throw new TypeError(`vitest-runner merge: unknown option ${arg}; pass vitest options as ${arg}=<value>`);
		} else out.blobs.push(arg);
	}
	return out;
}

/** Print `vitest-runner merge --help`. */
export function showMergeHelp() {
	console.log(`
${chalk.bold("vitest-runner merge")}
Merges the coverage blobs of several --shard runs into one report.

${chalk.bold("USAGE:")}
  vitest-runner merge <dir...> [OPTIONS]

  <dir...>                 Shard blob directories (each with its shard-<k>-of-<n>.json),
                           or one directory the collected shard artifacts were copied into

${chalk.bold("OPTIONS:")}
  --extra <file>           Istanbul coverage map to add (e.g. browser coverage-final.json); repeatable.
                           A path in it that isn't a file in this checkout fails the merge
  --no-thresholds          Report without vitest's coverage threshold check
  --worst <n>              Rows in the worst-coverage table (default: 10; 0 = none)
  --no-index               Don't write coverage-index.json
  --index-granularity <function|file>
  --index-paths <table|full>
  --batch <n>              Merge batch size (default: 50 or VITEST_MERGE_BATCH_SIZE; 0 = one merge)
  --heap <mb>              Heap limit for the merge processes (default: VITEST_MERGE_HEAP_MB, else VITEST_HEAP_MB)
  --split <characters>     Serialized characters (UTF-16 code units of the JSON, roughly bytes for
                           ASCII paths) a merged coverage blob may weigh (default: 268435456 or
                           VITEST_MERGE_SPLIT; 0 = never split; below 4096 raised to it;
                           above 419430400 lowered to it)
  --config <path>          Vitest config (default: the one the shards ran with, else auto-detected)
  --conditions <name>      Extra Node --conditions for the merge processes; repeatable
  --json                   Print a JSON report instead
  --<vitest option>=...    Passed to vitest, always in the = form. Pass the same --coverage.*
                           options the shards ran with (e.g. --coverage.reportsDirectory=coverage)

Run it from the directory the shards ran in. The merge refuses to run when a shard is missing or repeated, when the shards ran
on different commits or discovered different file lists, or when a file ran in no
shard or in two. It exits non-zero when a shard recorded a failed test file or a
coverage threshold isn't met (unless --no-thresholds). --extra and --no-thresholds
need vitest 5.
`);
}

/**
 * Run `vitest-runner merge` and return the exit code.
 * @param {string[]} argv - Arguments after `merge`.
 * @returns {Promise<number>}
 */
export async function runMergeCommand(argv) {
	let parsed;
	try {
		parsed = parseMergeArguments(argv);
	} catch (err) {
		console.error(/** @type {Error} */ (err).message);
		return 1;
	}
	if (parsed.help) {
		showMergeHelp();
		return 0;
	}
	try {
		const result = await merge({
			cwd: process.cwd(),
			blobs: parsed.blobs,
			extra: parsed.extra,
			thresholds: parsed.thresholds,
			...(parsed.worst !== undefined && { worst: parsed.worst }),
			index: parsed.index
				? /** @type {{ granularity?: "function" | "file", paths?: "table" | "full" }} */ ({
						...(parsed.granularity && { granularity: parsed.granularity }),
						...(parsed.paths && { paths: parsed.paths })
					})
				: false,
			...(parsed.batch !== undefined && { batch: parsed.batch }),
			...(parsed.heap !== undefined && parsed.heap > 0 && { heap: parsed.heap }),
			...(parsed.split !== undefined && { split: parsed.split }),
			...(parsed.config !== undefined && { config: parsed.config }),
			args: parsed.args,
			conditions: parsed.conditions,
			json: parsed.json
		});
		if (parsed.json) {
			process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
			return typeof result === "object" && result !== null && "exitCode" in result ? /** @type {any} */ (result).exitCode : 1;
		}
		return typeof result === "number" ? result : 1;
	} catch (err) {
		console.error(`vitest-runner merge: ${/** @type {Error} */ (err)?.message ?? err}`);
		return 1;
	}
}

/**
 * Run `vitest-runner check` and return the exit code.
 * @param {string[]} argv - Arguments after `check`: shard directories, `--json`, `--help`.
 * @returns {Promise<number>}
 */
export async function runCheckCommand(argv) {
	if (argv.includes("--help") || argv.includes("-h")) {
		console.log(`
${chalk.bold("vitest-runner check")}
Checks the manifests of a plain (no coverage) --shard run: every shard is there once,
all of them split the same file list, every file ran exactly once, and none failed.

${chalk.bold("USAGE:")}
  vitest-runner check <dir...> [--json]
`);
		return 0;
	}
	const json = argv.includes("--json");
	const unknown = argv.filter((a) => a.startsWith("-") && a !== "--json");
	if (unknown.length > 0) {
		console.error(`vitest-runner check: unknown option ${unknown[0]}`);
		return 1;
	}
	try {
		const result = await check({ cwd: process.cwd(), dirs: argv.filter((a) => !a.startsWith("-")), json });
		if (json) {
			process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
			return /** @type {any} */ (result).exitCode;
		}
		return /** @type {number} */ (result);
	} catch (err) {
		console.error(`vitest-runner check: ${/** @type {Error} */ (err)?.message ?? err}`);
		return 1;
	}
}
