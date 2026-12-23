/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: src/cli/help.mjs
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
 * @fileoverview CLI help text for the vitest-runner binary.
 * @module vitest-runner/src/cli/help
 */

import chalk from "chalk";

/**
 * Print the full CLI help message to stdout.
 * @returns {void}
 * @example
 * showHelp();
 */
export function showHelp() {
	console.log(`
${chalk.bold("Vitest Sequential Runner")}
Runs each test file in its own Vitest process to avoid OOM issues.

${chalk.bold("USAGE:")}
  vitest-runner [OPTIONS] [PATTERNS]
  vitest-runner merge <dir...> [OPTIONS]   Merge --shard coverage runs (see merge --help)
  vitest-runner check <dir...>             Check a plain --shard run's manifests (see check --help)
  (To run test files matching "merge" or "check", put any runner flag first: vitest-runner --workers 4 merge)

${chalk.bold("SPECIAL FLAGS:")}
  --test-list <file>      Run only the files listed in a JSON array file
  --file-pattern <regex>  Override the file discovery regex (default: \\.test\\.vitest\\.(?:js|mjs|cjs)$)
  --workers <n>           Number of parallel workers (default: 4 or VITEST_WORKERS)
  --solo-pattern <pat>    Run files matching this path substring solo first (repeatable)
  --exclude <glob>        Directory / file glob discovery never enters, relative to cwd (repeatable)
  --no-error-details      Hide detailed error output (show only counts)
  --coverage-quiet        Implies --coverage; show progress bar + final summaries only
  --log-file <path>       Path for mirrored runner output (default: coverage/coverage-run.log with --coverage-quiet)
  --suppress-file-output  Suppress per-file runner output blocks
  --suppress-passing-files  Hide the PASSED TEST FILES section in the final summary
  --no-top-summary        Hide TOP MEMORY USERS and TOP DURATION sections
  --json                  Emit JSON summary output instead of text logs
  --blobs-dir <path>      Directory for per-file coverage blobs (default: .vitest-coverage-blobs)
  --no-merge-reports      Leave coverage blobs in --blobs-dir without merging (for an external merge)
  --shard <k/n>           Run shard k of n: every shard sorts the full list the same way and takes
                         every n-th file. Each shard clears --blobs-dir and writes a manifest
                         there (a coverage shard its blobs too), so shards sharing a checkout
                         need their own --blobs-dir. Merge coverage shards with
                         vitest-runner merge <dir...>; check plain ones with vitest-runner check
  --no-coverage-index     Don't write coverage-index.json (which tests reach which source functions)
  --coverage-index-granularity <function|file>
                         coverage-index.json per source function (default) or one list per source file
  --coverage-index-paths <full|table>
                         Test paths in coverage-index.json: table (default; each path once, lists hold
                         indexes) or full (every path inline; the original, much larger layout)
  --merge-batch-size <n>  Merge coverage blobs in batches of n when there are more than n,
                         keeping the merge's memory bounded (default: 50; 0 = one merge)
  --merge-split <n>       Serialized characters (UTF-16 code units of the JSON, roughly bytes for
                         ASCII paths) a merged coverage blob may weigh; a batch too big for one
                         string is spread over several blobs (default: 268435456; 0 = never
                         split; below 4096 raised to it; above 419430400 lowered to it)
  --merge-heap-mb <mb>    Heap limit for the coverage merge only (default: VITEST_MERGE_HEAP_MB,
                         else VITEST_HEAP_MB)
  --file-timeout <s>      Kill a test file's processes and fail it after s seconds
                         (default: 1800 or VITEST_FILE_TIMEOUT; 0 = no limit)
  --file-idle-timeout <s> Kill and fail a file that prints nothing for s seconds
                         while its processes use almost no CPU
                         (default: 600 or VITEST_FILE_IDLE_TIMEOUT; 0 = no limit)
  --keep-tmp              Keep this run's scratch directory instead of removing it on completion
  --scratch-dir <path>    Per-run scratch root, relative to cwd (default: tmp/vitest-runner)
  --isolate               Run the suite in its own PID namespace (Linux; also CLDMV_TEST_ISOLATE=1)
  --isolate=force         Isolate even when already in a PID namespace (also CLDMV_TEST_ISOLATE=force)
  --help, -h              Show this help message

${chalk.bold("TEST PATTERNS:")}
  [file]                  Run a specific test file (supports partial paths)
  [folder]                Run all tests in a folder

  Examples:
    src/tests/config/background.test.vitest.mjs
    src/tests/metadata
    background.test.vitest.mjs

${chalk.bold("VITEST FLAGS:")}
  All standard Vitest CLI flags are supported and passed through:
  -t, --testNamePattern   Filter tests by name pattern (regex)
  --reporter              Change reporter (verbose, dot, json, etc.)
  --coverage              Run full-suite coverage (blob-per-file + mergeReports)
  --bail                  Stop on first failure

  See the Vitest documentation for the full list.

${chalk.bold("ENVIRONMENT VARIABLES:")}
  VITEST_HEAP_MB         Set max heap size per test (default: Node.js default)
  VITEST_WORKERS         Number of parallel workers (default: 4, overridden by --workers)
  VITEST_MERGE_HEAP_MB   Max heap size for the coverage merge (default: VITEST_HEAP_MB,
                         overridden by --merge-heap-mb)
  VITEST_MERGE_BATCH_SIZE  Coverage merge batch size (default: 50, overridden by --merge-batch-size)
  VITEST_MERGE_SPLIT      Serialized characters (UTF-16 code units of the JSON, roughly bytes for
                         ASCII paths) a merged coverage blob may weigh (default: 268435456,
                         overridden by --merge-split; below 4096 raised to it; above 419430400
                         lowered to it)
  VITEST_FILE_TIMEOUT    Per-file time limit in seconds (default: 1800, overridden by --file-timeout)
  VITEST_FILE_IDLE_TIMEOUT  Per-file idle limit in seconds (default: 600, overridden by --file-idle-timeout)
  VITEST_RUNNER_TMP      Set by the runner in each child — this run's per-file scratch
                         directory. Use makeRunTmpDir(label) from a test file instead
                         of reading it directly when you want a fresh subdirectory.
  # Run all tests
  vitest-runner

  # Run a specific file (partial path ok)
  vitest-runner src/tests/config/background.test.vitest.mjs

  # Run only the files listed in a JSON file
  vitest-runner --test-list my-tests.json

  # Filter by test name
  vitest-runner src/tests/metadata -t "lazy materialization"

  # Run with 2 workers
  vitest-runner --workers 2

  # Run files matching a pattern solo first, then the rest in parallel
  vitest-runner --solo-pattern listener-cleanup/ --solo-pattern heavy/

  # Skip scratch worktrees when discovery walks the repo root
  vitest-runner --exclude 'tmp/**' --exclude 'dist/**'

  # Hide detailed errors
  vitest-runner --no-error-details

  # Coverage with quiet output + progress bar
  vitest-runner --coverage --coverage-quiet

  # Coverage split across 3 CI jobs, then merged in a fourth
  vitest-runner --coverage --shard 2/3 --blobs-dir blobs/2
  vitest-runner merge blobs/1 blobs/2 blobs/3

  # Custom heap and workers
  VITEST_HEAP_MB=8192 vitest-runner --workers 2 src/tests/heavy
`);
}
