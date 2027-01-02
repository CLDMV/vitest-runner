# @cldmv/vitest-runner

**@cldmv/vitest-runner** is a sequential [Vitest](https://vitest.dev/) runner that spawns each test file in its own child process, so a large test suite never has to fit in one Vitest process's memory. It runs files one at a time or in a parallel worker pool, gives heavy files their own heap ceiling or a solo slot, and prints one combined summary of results, memory use and duration at the end.

Coverage stays out-of-memory-safe too: each file writes a coverage blob, and a single `vitest --mergeReports` step combines them into one report, with a worst-coverage table after it. The runner auto-detects your Vitest config, forwards every standard Vitest flag unchanged, and works as a `vitest-runner` CLI or as a programmatic `run()` API from ESM and CommonJS.

> _Big suites, small processes: every test file gets its own Vitest, and the results come back as one run._

[![npm version]][npm_version_url] [![npm downloads]][npm_downloads_url] <!-- [![GitHub release]][github_release_url] -->[![GitHub downloads]][github_downloads_url] [![Last commit]][last_commit_url] <!-- [![Release date]][release_date_url] -->[![npm last update]][npm_last_update_url] [![Coverage]][coverage_url]

[![Contributors]][contributors_url] [![Sponsor shinrai]][sponsor_url]

---

## ✨ What's New

### Latest: v2.3.0 (January 2027)

- **TypeScript users need one more package** — the type declarations moved to `@cldmv/vitest-runner-types` ([#243](https://github.com/CLDMV/vitest-runner/pull/243)). Add it with `npm install -D @cldmv/vitest-runner-types`; your imports stay the same. JavaScript projects and the command line tool don't need it, and the runner's download is about a third smaller.
- **No more dangling source map comments** — the files in `dist/` no longer point at source maps that aren't published ([#243](https://github.com/CLDMV/vitest-runner/pull/243)).
- [View full v2.3.0 Changelog](https://github.com/CLDMV/vitest-runner/blob/master/docs/changelog/v2/v2.3.0.md)

### Recent Releases

- **v2.2.5** (December 2026) — dev tooling only: `@cldmv/fix-headers` 2.9.1 and `@cldmv/configs` 1.9.0, with an `@License` line in the file headers ([Changelog](https://github.com/CLDMV/vitest-runner/blob/master/docs/changelog/v2/v2.2.5.md))
- **v2.2.4** (December 2026) — dev tooling only: `@cldmv/fix-headers` 2.8.0 ([Changelog](https://github.com/CLDMV/vitest-runner/blob/master/docs/changelog/v2/v2.2.4.md))
- **v2.2.3** (December 2026) — merged coverage blobs stay under V8's string limit (`merge.split`), and `mergeBatchSize` becomes `merge: { batch }` ([Changelog](https://github.com/CLDMV/vitest-runner/blob/master/docs/changelog/v2/v2.2.3.md))
- **v2.2.2** (December 2026) — a passed-through `--config` reaches the coverage merge, and child processes without the heartbeat pipe no longer inherit its variable ([Changelog](https://github.com/CLDMV/vitest-runner/blob/master/docs/changelog/v2/v2.2.2.md))

## 🚀 Key Features

- Runs every test file in its own child process, one at a time or in a configurable parallel worker pool
- Solo slots for heavy files (`--solo-pattern`) and per-file heap ceilings (`perFileHeapOverrides`)
- A per-file watchdog: a file that hangs is killed with its whole process group and reported as failed, and the run carries on
- Full coverage mode via blob-per-file + `--mergeReports` (no OOM), with a worst-coverage table
- Auto-detects your vitest config; accepts an explicit path if needed
- All standard Vitest CLI flags are forwarded unchanged
- Usable as a **CLI binary** or as a **programmatic Node.js API**, with an optional JSON run report
- A per-run scratch directory for every test file (`VITEST_RUNNER_TMP` / `makeRunTmpDir`), cleaned up on exit
- ES module build with a thin CommonJS entry for `require()`

---

## 📦 Installation

### Requirements

- **Node.js 22.0.0 or later** (`engines.node` is `>=22.0.0`, set by the `chalk` 6 dependency). The package is an ES module and loads with `import`. The Vitest version you install has its own Node.js floor. Node.js 20 is not supported from v1.5.3; stay on v1.5.1 there.
- `require("@cldmv/vitest-runner")` loads the ES module build synchronously, which needs Node.js >=22.13.0; on older Node.js, use `import()` instead.
- Developing this package needs Node.js 22.22.0 or later (`devEngines`).
- `vitest` ≥ 1.0 (peer dependency, installed in your project)
- `chalk` (a dependency, installed with the package)

### Install

```sh
npm install --save-dev @cldmv/vitest-runner
```

Or to use the CLI globally:

```sh
npm install -g @cldmv/vitest-runner
```

### TypeScript

The type declarations are a separate package. TypeScript users add it beside the runner:

```sh
npm install -D @cldmv/vitest-runner-types
```

Upgrade both packages together. If your runner version is pinned, npm refuses types that are newer than it.

JavaScript users don't need it. Without it, TypeScript stops on the runner's own declaration file:

```text
error TS2307: Cannot find module '@cldmv/vitest-runner-types' or its corresponding type declarations.
```

With `skipLibCheck` on, that error is hidden and each import is reported instead, for example `error TS2305: Module '"@cldmv/vitest-runner"' has no exported member 'run'.`

---

## 🚀 Quick Start

Run every discovered `*.test.vitest.{js,mjs,cjs}` file, each in its own process:

```sh
npx vitest-runner
```

Run with OOM-safe coverage and a live progress bar:

```sh
npx vitest-runner --coverage-quiet
```

From code:

```js
import { run } from "@cldmv/vitest-runner";

const code = await run({ testDir: "src/tests" });
process.exit(code);
```

The full flag list is under [CLI usage](#-cli-usage) and every option under [Programmatic API](#-programmatic-api).

---

## 💻 CLI usage

```sh
vitest-runner [OPTIONS] [PATTERNS...]
```

### Runner flags

| Flag                                            | Description                                                                                                                                                                                                                                                                                                      |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--test-list <file>`                            | Run only the files listed in a JSON array file instead of scanning                                                                                                                                                                                                                                               |
| `--file-pattern <regex>`                        | Override the file discovery regex (default: `\.test\.vitest\.(?:js\|mjs\|cjs)$`)                                                                                                                                                                                                                                 |
| `--workers <n>`                                 | Number of parallel workers (default: `4` or `VITEST_WORKERS`)                                                                                                                                                                                                                                                    |
| `--solo-pattern <pat>`                          | Run files matching this path substring solo (one at a time) before the worker pool; repeatable                                                                                                                                                                                                                   |
| `--exclude <glob>`                              | Directory / file glob, relative to `cwd`, that discovery never enters (e.g. `tmp/**`); repeatable                                                                                                                                                                                                                |
| `--no-error-details`                            | Hide inline error blocks — show only counts in the summary                                                                                                                                                                                                                                                       |
| `--coverage-quiet`                              | Implies `--coverage`; suppress per-file output and show only a live progress bar and final summaries                                                                                                                                                                                                             |
| `--log-file <path>`                             | Write a clean (ANSI-stripped) copy of all output to this file. Defaults to `coverage/coverage-run.log` when `--coverage-quiet` is active                                                                                                                                                                         |
| `--suppress-file-output`                        | Suppress per-file runner output blocks in any mode                                                                                                                                                                                                                                                               |
| `--suppress-passing-files`                      | Hide the `PASSED TEST FILES` section in the final summary                                                                                                                                                                                                                                                        |
| `--no-top-summary`                              | Hide `TOP MEMORY USERS` and `TOP DURATION` summary sections                                                                                                                                                                                                                                                      |
| `--json`                                        | Print a JSON run report (no runner text output)                                                                                                                                                                                                                                                                  |
| `--blobs-dir <path>`                            | Directory for per-file coverage blobs (default: `.vitest-coverage-blobs`, relative to `cwd`)                                                                                                                                                                                                                     |
| `--shard <k/n>`                                 | Run shard `k` of `n`, writing a manifest to `--blobs-dir`; see [Sharding across CI jobs](#sharding-across-ci-jobs)                                                                                                                                                                                               |
| `--no-merge-reports`                            | Produce the coverage blobs but skip the merge and summary, leaving them in `--blobs-dir` for an external merge step                                                                                                                                                                                              |
| `--no-coverage-index`                           | Don't write `coverage-index.json` after a coverage run; see [Coverage index](#coverage-index)                                                                                                                                                                                                                    |
| `--coverage-index-granularity <function\|file>` | Per-function (default) or per-source-file lists in `coverage-index.json`; see [Coverage index](#coverage-index)                                                                                                                                                                                                  |
| `--coverage-index-paths <full\|table>`          | `table` (default) stores each test path once and lists indexes; `full` writes every path inline (the old version 1 layout)                                                                                                                                                                                       |
| `--merge-batch-size <n>`                        | Merge coverage blobs in batches of `n` when there are more than `n` (default: `50` or `VITEST_MERGE_BATCH_SIZE`; `0` = one merge)                                                                                                                                                                                |
| `--merge-split <n>`                             | Serialized characters (UTF-16 code units of the JSON, roughly bytes for ASCII paths) a merged coverage blob may weigh; a batch too big for one string is spread over several blobs (default: `268435456` or `VITEST_MERGE_SPLIT`; `0` = never split; below `4096` raised to it, above `419430400` lowered to it) |
| `--merge-heap-mb <mb>`                          | Heap ceiling for the coverage merge only (default: `VITEST_MERGE_HEAP_MB`, else `VITEST_HEAP_MB`)                                                                                                                                                                                                                |
| `--file-timeout <s>`                            | Kill a test file's processes and fail it after `s` seconds (default: `1800` or `VITEST_FILE_TIMEOUT`; `0` = no limit); see [Watchdog](#watchdog)                                                                                                                                                                 |
| `--file-idle-timeout <s>`                       | Kill and fail a file that prints nothing for `s` seconds and whose processes use almost no CPU (default: `600` or `VITEST_FILE_IDLE_TIMEOUT`; `0` = no limit)                                                                                                                                                    |
| `--keep-tmp`                                    | Keep this run's scratch directory instead of removing it on completion                                                                                                                                                                                                                                           |
| `--isolate`                                     | Run the suite in its own PID namespace (Linux; see [Isolation](#isolation-pid-namespace))                                                                                                                                                                                                                        |
| `--isolate=force`                               | The same, even when already in a PID namespace                                                                                                                                                                                                                                                                   |
| `--scratch-dir <path>`                          | Per-run scratch root, relative to `cwd` (default: `tmp/vitest-runner`)                                                                                                                                                                                                                                           |
| `--help`, `-h`                                  | Print this help and exit                                                                                                                                                                                                                                                                                         |

### Test patterns

Patterns are resolved against `cwd`. Any of the following forms work:

```sh
# Absolute or relative file path
vitest-runner src/tests/config/background.test.vitest.mjs

# Partial path or filename — matched against all discovered test files
vitest-runner background.test.vitest.mjs
vitest-runner config/background.test.vitest.mjs

# Directory — all test files inside it are run
vitest-runner src/tests/metadata
```

Multiple patterns can be combined:

```sh
vitest-runner src/tests/config src/tests/metadata
```

### Vitest passthrough flags

All unrecognised flags are forwarded verbatim to every vitest child process:

```sh
vitest-runner --reporter=verbose
vitest-runner -t "lazy materialization"
vitest-runner --coverage
vitest-runner --bail
```

### Environment variables

| Variable                   | Default     | Description                                                                                                                                                                                                                                                                      |
| -------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VITEST_HEAP_MB`           | _(none)_    | `--max-old-space-size` ceiling passed to every child process                                                                                                                                                                                                                     |
| `VITEST_WORKERS`           | `4`         | Maximum parallel worker slots in the non-solo phase (overridden by `--workers`)                                                                                                                                                                                                  |
| `VITEST_MERGE_HEAP_MB`     | _(none)_    | `--max-old-space-size` for the coverage merge only (overridden by `--merge-heap-mb` / `mergeMaxOldSpaceMb`; falls back to `VITEST_HEAP_MB`)                                                                                                                                      |
| `VITEST_MERGE_BATCH_SIZE`  | `50`        | Coverage merge batch size (overridden by `--merge-batch-size` / `merge.batch`); see [Merging many blobs](#merging-many-blobs)                                                                                                                                                    |
| `VITEST_MERGE_SPLIT`       | `268435456` | Serialized characters (UTF-16 code units of the JSON, roughly bytes for ASCII paths) a merged coverage blob may weigh (overridden by `--merge-split` / `merge.split`; below `4096` raised to it, above `419430400` lowered to it); see [Merging many blobs](#merging-many-blobs) |
| `VITEST_FILE_TIMEOUT`      | `1800`      | Per-file time limit in seconds, `0` = no limit (overridden by `--file-timeout` / `fileTimeoutMs`); see [Watchdog](#watchdog)                                                                                                                                                     |
| `VITEST_FILE_IDLE_TIMEOUT` | `600`       | Per-file idle limit in seconds, `0` = no limit (overridden by `--file-idle-timeout` / `fileIdleTimeoutMs`)                                                                                                                                                                       |
| `CLDMV_TEST_ISOLATE`       | _(none)_    | `1` runs the suite in its own PID namespace, `force` does it even when already in one (Linux; the `isolate` option or `--isolate` take precedence)                                                                                                                               |

### Examples

```sh
# Run all test files discovered under the default testDir
vitest-runner

# Run all tests, filter by name
vitest-runner -t "should handle null input"

# Run a specific folder
vitest-runner src/tests/auth

# Run with coverage (blob + merge — OOM-safe)
vitest-runner --coverage

# Coverage with quiet output and live progress bar (ideal for CI)
vitest-runner --coverage --coverage-quiet

# Run only files listed in a JSON file
vitest-runner --test-list my-tests.json

# Use a custom file discovery pattern
vitest-runner --file-pattern '\.spec\.ts$'

# Run 2 workers, with certain files running solo first
vitest-runner --workers 2 --solo-pattern heavy/ --solo-pattern listener-cleanup/

# Skip scratch worktrees / build output when discovery walks the repo root
vitest-runner --exclude 'tmp/**' --exclude 'dist/**'

# Custom heap and worker count
VITEST_HEAP_MB=8192 vitest-runner --workers 2 src/tests/heavy

# Suppress error details in the summary
vitest-runner --no-error-details

# JSON output for automation
vitest-runner --json

# JSON output without top summary arrays
vitest-runner --json --no-top-summary
```

---

## 🔧 Programmatic API

```js
import { run } from "@cldmv/vitest-runner";

// CommonJS
const { run } = require("@cldmv/vitest-runner");
```

`require()` loads the ES module build synchronously through Node's `require(esm)`, which needs Node.js >=22.13.0; on older Node.js it throws a clear `ERR_REQUIRE_ESM` error, and `import()` is the way to load the package there.

When developing against a local checkout or workspace copy instead of the published package, run Node with `--conditions=vitest-runner-dev` so that `import` of the package resolves to its `src/` entry (`src/index.mjs`) and `require` to `src/index.cjs`, instead of the built `dist/`. In this repository `npm test` runs the suite against `src/` through that condition, and `npm run test:dist` builds the package and runs the suite against `dist/`.

### `run(options)` → `Promise<number | object>`

Runs the test suite and resolves with an exit code (`0` = all passed, `1` = any failure) by default. When `json: true` is passed, it returns a structured JSON report object (including `exitCode`) instead of printing runner text output.

```js
import { run } from "@cldmv/vitest-runner";

const code = await run({
	testDir: "src/tests"
});

process.exit(code);
```

#### Options

| Option                     | Type                          | Default                            | Description                                                                                                                                                                                                                                                                                                                                                                                                                        |
| -------------------------- | ----------------------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cwd`                      | `string`                      | `process.cwd()`                    | Absolute project root directory                                                                                                                                                                                                                                                                                                                                                                                                    |
| `testDir`                  | `string`                      | `cwd`                              | Directory (absolute or relative to `cwd`) to scan for `*.test.vitest.{js,mjs,cjs}` files                                                                                                                                                                                                                                                                                                                                           |
| `vitestConfig`             | `string`                      | auto-detect                        | Explicit vitest config path; when omitted the runner walks standard config names (`vitest.config.ts`, `vite.config.ts`, etc.) relative to `cwd`. A `--config` / `-c` in `vitestArgs` takes its place and is used for every vitest process, the coverage merge included                                                                                                                                                             |
| `testPatterns`             | `string[]`                    | `[]`                               | File / folder patterns to filter — empty means all files in `testDir`                                                                                                                                                                                                                                                                                                                                                              |
| `testListFile`             | `string`                      | `undefined`                        | Path to a JSON array of test file paths; when set, scanning is skipped entirely                                                                                                                                                                                                                                                                                                                                                    |
| `testFilePattern`          | `RegExp`                      | `DEFAULT_TEST_FILE_PATTERN`        | Regex matched against file names during discovery (`*.test.vitest.{js,mjs,cjs}` by default)                                                                                                                                                                                                                                                                                                                                        |
| `exclude`                  | `string[]`                    | `[]`                               | Directory / file globs, relative to `cwd`, that discovery never enters (e.g. `['tmp/**']`). Applies to both the default scan and partial-path pattern resolution                                                                                                                                                                                                                                                                   |
| `vitestArgs`               | `string[]`                    | `[]`                               | Extra CLI args forwarded verbatim to every vitest invocation, except `--config` / `-c`, which is taken out and used as `vitestConfig`. A `--help` / `-h` here prints the runner help and returns `0` without running anything (with `json`, `{ exitCode: 0, help: true }`)                                                                                                                                                         |
| `showErrorDetails`         | `boolean`                     | `true`                             | Print inline error blocks under each failed file in the summary                                                                                                                                                                                                                                                                                                                                                                    |
| `coverageQuiet`            | `boolean`                     | `false`                            | Suppress per-file output; show only the progress bar and final summaries                                                                                                                                                                                                                                                                                                                                                           |
| `suppressFileOutput`       | `boolean`                     | `false`                            | Suppress per-file runner output blocks in all modes                                                                                                                                                                                                                                                                                                                                                                                |
| `suppressPassingFiles`     | `boolean`                     | `false`                            | Hide passed-file rows in the final summary                                                                                                                                                                                                                                                                                                                                                                                         |
| `topSummary`               | `boolean`                     | `true`                             | Show or hide top memory/duration summary sections (and JSON arrays)                                                                                                                                                                                                                                                                                                                                                                |
| `json`                     | `boolean`                     | `false`                            | Return a JSON report object instead of printing text output                                                                                                                                                                                                                                                                                                                                                                        |
| `workers`                  | `number`                      | `4`                                | Maximum parallel worker slots (overrides `VITEST_WORKERS`)                                                                                                                                                                                                                                                                                                                                                                         |
| `worstCoverageCount`       | `number`                      | `10`                               | Rows in the worst-coverage table after a coverage run (`0` disables it)                                                                                                                                                                                                                                                                                                                                                            |
| `blobsDir`                 | `string`                      | `<cwd>/.vitest-coverage-blobs`     | Directory for per-file coverage blobs. Relative paths resolve against `cwd`. Always cleared at the start of a coverage run                                                                                                                                                                                                                                                                                                         |
| `shard`                    | `{ index, total }` or `"k/n"` | none                               | Run one shard of the suite and write its manifest into `blobsDir`, which it clears first; implies `mergeReports: false` (`true` throws). A `--shard=k/n` or `--blobs-dir=<dir>` in `vitestArgs` is taken out and used the same way. See [Sharding across CI jobs](#sharding-across-ci-jobs)                                                                                                                                        |
| `mergeReports`             | `boolean`                     | `true`                             | When `true`, blobs are merged via `vitest --mergeReports`, the coverage summary is printed, and `blobsDir` is deleted. When `false`, the run stops after producing blobs — no merge, no summary — and `blobsDir` is left populated for an external merge                                                                                                                                                                           |
| `coverageIndex`            | `boolean`                     | `true`                             | With `mergeReports`, write `<reportsDirectory>/coverage-index.json`: which test files executed which source functions. See [Coverage index](#coverage-index)                                                                                                                                                                                                                                                                       |
| `coverageIndexGranularity` | `"function" \| "file"`        | `"function"`                       | Per-function lists, or one list per source file. See [Coverage index](#coverage-index)                                                                                                                                                                                                                                                                                                                                             |
| `coverageIndexPaths`       | `"full" \| "table"`           | `"table"`                          | `"table"` stores each test path once in `tests` and lists indexes; `"full"` writes every path inline (the old version 1 layout). See [Coverage index](#coverage-index)                                                                                                                                                                                                                                                             |
| `merge.batch`              | `number`                      | `50`                               | Blob count above which blobs are merged in batches before the final `vitest --mergeReports` (overrides `VITEST_MERGE_BATCH_SIZE`). `0` always merges in one process; values below `2` are raised to `2`. See [Merging many blobs](#merging-many-blobs)                                                                                                                                                                             |
| `merge.split`              | `number`                      | `268435456`                        | Serialized characters (UTF-16 code units of the JSON, roughly bytes for ASCII paths) a merged coverage blob may weigh (overrides `VITEST_MERGE_SPLIT`). A batch whose union of coverage doesn't fit under the cap is spread over several blobs instead of written as one. `0` never splits; values below `4096` are raised to `4096` and values above `419430400` are lowered to it. See [Merging many blobs](#merging-many-blobs) |
| `mergeBatchSize`           | `number`                      | _(deprecated)_                     | The flat form of `merge.batch`, kept as an alias until the next major. `merge.batch` wins when both are given, and passing the alias warns once per process with a `DeprecationWarning` (code `CLDMV_VITEST_RUNNER_MERGE_BATCH_SIZE`). Use `merge: { batch }` instead                                                                                                                                                              |
| `maxOldSpaceMb`            | `number`                      | `undefined`                        | Global `--max-old-space-size` ceiling in MB (overrides `VITEST_HEAP_MB`)                                                                                                                                                                                                                                                                                                                                                           |
| `mergeMaxOldSpaceMb`       | `number`                      | `undefined`                        | `--max-old-space-size` in MB for the coverage merge only: the final `vitest --mergeReports` and each batch process (overrides `VITEST_MERGE_HEAP_MB`; falls back to `maxOldSpaceMb`). Gives the merge more heap than each test file gets                                                                                                                                                                                           |
| `earlyRunPatterns`         | `string[]`                    | `[]`                               | Path substrings — matching files run solo (one at a time) before the parallel worker pool starts                                                                                                                                                                                                                                                                                                                                   |
| `perFileHeapOverrides`     | `PerFileHeapOverride[]`       | `[]`                               | Per-file minimum heap ceilings; the maximum of this and `maxOldSpaceMb` wins                                                                                                                                                                                                                                                                                                                                                       |
| `fileTimeoutMs`            | `number`                      | `1800000`                          | Longest one file may run before its process group is killed and the file reported as failed (overrides `VITEST_FILE_TIMEOUT`). `0` = no limit. See [Watchdog](#watchdog)                                                                                                                                                                                                                                                           |
| `fileIdleTimeoutMs`        | `number`                      | `600000`                           | Longest one file may go without printing anything and without its processes using CPU before it is killed the same way (overrides `VITEST_FILE_IDLE_TIMEOUT`). `0` = no limit                                                                                                                                                                                                                                                      |
| `perFileTimeoutOverrides`  | `PerFileTimeoutOverride[]`    | `[]`                               | Limits for known slow files, `{ pattern, timeoutMs?, idleTimeoutMs? }`; the first matching path substring wins and replaces the limits it sets                                                                                                                                                                                                                                                                                     |
| `conditions`               | `string[]`                    | `[]`                               | Additional `--conditions` Node flags forwarded to children                                                                                                                                                                                                                                                                                                                                                                         |
| `nodeEnv`                  | `string`                      | `'development'`                    | Value written to `NODE_ENV` in child processes                                                                                                                                                                                                                                                                                                                                                                                     |
| `scratchDir`               | `string`                      | `'tmp/vitest-runner'`              | Per-run scratch root, relative to `cwd` (or absolute). A subdirectory is created per file invocation and exposed to it via `VITEST_RUNNER_TMP`                                                                                                                                                                                                                                                                                     |
| `keepTmp`                  | `boolean`                     | `false`                            | Keep the run's scratch root instead of removing it on completion (normal exit, failure, or SIGINT/SIGTERM)                                                                                                                                                                                                                                                                                                                         |
| `isolate`                  | `boolean \| "force"`          | `CLDMV_TEST_ISOLATE`               | Linux: run the whole suite in its own PID namespace; `"force"` does it even when already in one (see [Isolation](#isolation-pid-namespace)). Can't be combined with `json`                                                                                                                                                                                                                                                         |
| `fsModuleCachePath`        | `string \| false`             | `<cwd>/node_modules/.vitest-cache` | Vitest 5+ `fsModuleCache` directory for every child, relative to `cwd` (or absolute). Overrides a path in the vitest config; a `--fsModuleCachePath` passthrough arg overrides this. When unset, the default applies only if the resolved config (root or any project) sets no path. `false` adds nothing. See [Vitest's module cache](#vitests-module-cache)                                                                      |

#### `PerFileHeapOverride`

```ts
{
	pattern: string;
	heapMb: number;
}
```

`pattern` is a substring matched against the normalised (forward-slash) file path. The first match wins and is compared against the global `maxOldSpaceMb`; the larger value is used.

#### Examples

```js
// Run all tests under src/tests/ (cwd defaults to process.cwd())
await run({ testDir: "src/tests" });

// Run only the config and metadata suites
await run({
	testDir: "src/tests",
	testPatterns: ["src/tests/config", "src/tests/metadata"]
});

// Coverage run (OOM-safe blob + merge mode)
await run({
	testDir: "src/tests",
	vitestArgs: ["--coverage"]
});

// Quiet coverage with live progress bar
await run({
	testDir: "src/tests",
	coverageQuiet: true
});

// Machine-readable output (no text logs)
const report = await run({
	testDir: "src/tests",
	json: true
});

console.log(report.exitCode);

// Give heap-heavy files a larger ceiling while keeping the global limit lower
await run({
	testDir: "src/tests",
	maxOldSpaceMb: 2048,
	earlyRunPatterns: ["listener-cleanup/"],
	perFileHeapOverrides: [{ pattern: "listener-cleanup/", heapMb: 6144 }]
});
```

---

### Scratch directories (`VITEST_RUNNER_TMP` / `makeRunTmpDir`)

Every run gets its own scratch root (`<scratchDir>/<16 random hex>/`), created before any file runs and removed once the run completes — on success, on failure, and on SIGINT/SIGTERM — unless `keepTmp` is set. Each file invocation gets its own subdirectory under that root, exposed to the child as `process.env.VITEST_RUNNER_TMP`.

Stale roots left by a crashed prior run are swept at the start of the next run. A live run holds a liveness socket in its root ([`@cldmv/lib-process`](https://github.com/CLDMV/lib-process) `alive`), so the sweep never trusts a pid: a root whose socket refuses connections is removed straight away, even inside a PID namespace where other runs' pids look dead. A root with no socket (a run still starting, or a path too long for a Unix socket) is only removed once it has gone 10 minutes without an update; live runs touch their root every minute. Roots named the old way (`<pid>-<timestamp>`, before 1.7) are removed after a day.

From a test file, use `makeRunTmpDir(label)` to get a fresh, uniquely-named subdirectory instead of managing your own `mkdtemp` base:

```js
import { makeRunTmpDir } from "@cldmv/vitest-runner";

const dir = makeRunTmpDir("my-fixture"); // a fresh directory under VITEST_RUNNER_TMP
```

CLI flags: `--scratch-dir <path>` and `--keep-tmp` (see [Runner flags](#runner-flags) above).

### Watchdog

A test that never settles used to hold the whole run forever. Now every file has two limits: how long it may run (`fileTimeoutMs`, default 30 minutes) and how long it may go without printing anything while its processes sit idle (`fileIdleTimeoutMs`, default 10 minutes). When either is hit, the runner kills the file's whole process group (SIGTERM, then SIGKILL 5 seconds later), reports the file as failed with the reason and its last 20 lines of output, and carries on with the rest of the run. In the JSON report the file's result has a `timedOut` field with the reason.

```js
await run({
	fileTimeoutMs: 15 * 60 * 1000,
	perFileTimeoutOverrides: [{ pattern: "browser/", timeoutMs: 45 * 60 * 1000, idleTimeoutMs: 0 }]
});
```

- `0` turns a limit off. The CLI takes seconds: `--file-timeout 900 --file-idle-timeout 0`, or `VITEST_FILE_TIMEOUT` / `VITEST_FILE_IDLE_TIMEOUT`.
- Vitest's default reporter can print little while a long test runs. In coverage runs, where it prints nothing until the file ends, the runner adds a small reporter that reports test progress on a side pipe, and that progress counts as output. A single test that legitimately runs for more than 10 minutes still needs a higher idle limit or an override, unless it is working: vitest prints a file's results only when the file completes, so a file counts as idle only when it prints nothing and its process group (the file's process and every worker it started) used almost no CPU over the idle limit. "Almost none" is under 2% of the idle limit, at least 0.5 s (12 s of CPU per 10 minutes by default). A file that is busy keeps running; a hung one, waiting on a promise that never resolves or a deadlocked socket, is killed as before. A file that spins the CPU forever, or hangs while still using a little CPU (a polling loop, a `setInterval` that never stops), runs to the time limit rather than the idle limit, and with the time limit set to `0` nothing stops it. CPU used by processes that start their own process group, such as a browser launched by Puppeteer or Playwright, is not counted. The CPU baseline can predate a file's last output by up to a tenth of the idle limit, so a file that hangs right after a burst of work can take up to about twice the idle limit to be killed. CPU use is read from `/proc`, so on platforms without it (macOS, Windows) the idle limit works as plain "printed nothing".
- Each file runs in its own process group so the kill also reaches vitest's workers and anything a test started, such as a browser. A process that moves itself out of the group (a new session) isn't reached. The runner reports the file anyway once its output pipes stay open past the grace period.
- Because the files no longer share the terminal's process group, the runner kills their groups itself on SIGINT, SIGTERM and exit, with or without `keepTmp`. `killChildProcessGroups()` does the same from your own code.
- On Windows there are no process groups, so a timeout kills the file's own process only.

### Isolation (PID namespace)

A test that kills by a computed pid can reach every process you own. With `isolate: true` (or `--isolate`, or `CLDMV_TEST_ISOLATE=1`) the runner re-runs its own command line under `unshare -U --map-current-user -p -f --mount-proc` and returns that run's exit code. Inside the namespace a kill only reaches the run's own processes, and when the run ends the kernel kills anything it left behind.

- Linux only. When unprivileged user and PID namespaces aren't available, the run fails before it starts. It never falls back to running unsandboxed.
- Already in a PID namespace (a container, a k3s pod, an earlier `unshare -p`)? Then it runs as is: the runner compares `/proc/self/ns/pid` with the kernel's initial namespace. To isolate anyway, for example to test the isolated path in a container that allows unprivileged `unshare`, use `isolate: "force"`, `--isolate=force` or `CLDMV_TEST_ISOLATE=force`. The same rule applies: if `unshare` isn't permitted, the run fails before it starts.
- The re-run process gets `VITEST_RUNNER_ISOLATED=1`, which the runner removes from its environment straight away, so it doesn't re-run itself again and the tests it starts don't see it.
- Your user id stays the same inside (`--map-current-user`, not `-r`, which breaks `cp -a`), so files keep their owner. The network isn't separated.
- Code in your script before `run()` runs twice, once outside and once inside, because the whole command line is re-run.
- Can't be combined with `json`.

### Vitest's module cache

Vitest 5 caches transformed modules on disk (`fsModuleCache`, on by default from 5.0.5). Its default location is `node_modules/.vitest-cache` at the **workspace root**, shared by every package in the workspace, and each vitest process deletes the whole directory on startup when the lockfile differs from the one the cache was written for. Several processes starting at once after a lockfile change all try to delete it, and some fail with `ENOTEMPTY`. Packages in one workspace that have their own lockfile also keep clearing each other's cache.

Before any file runs, the runner starts one short helper process that loads the project's Vitest config (the root and every project) the way the workers will, and:

- **picks a cache per package**: when the cache is on and nothing sets a path, every child gets `--fsModuleCachePath=<cwd>/node_modules/.vitest-cache`, so one package's run never clears another's cache;
- **checks the lockfile once**: it starts Vitest once with the workers' args, which clears a stale cache, and exits. The workers then start on a cache that matches the lockfile. This step is skipped when solo files run first (the first solo file does the same job), when files never run in parallel, or when the cache is off.

The cache path is chosen in this order:

1. a `--fsModuleCachePath` passthrough arg;
2. the `fsModuleCachePath` option (`false` adds nothing and leaves Vitest's own setting in place);
3. `fsModuleCachePath` set anywhere in the resolved config, including a project's own config;
4. `<cwd>/node_modules/.vitest-cache`.

None of this applies to Vitest before 5, and if the helper fails or takes longer than a minute, the run goes ahead without it. To turn the cache off, pass `--fsModuleCache=false` or set `fsModuleCache: false` in the vitest config.

## 📊 Coverage mode

When `--coverage` (or `coverageQuiet: true`) is passed, the runner uses a blob-per-file strategy:

1. Each file receives `--coverage --reporter=blob` with its own temp output directory.
2. After all files complete, `vitest --mergeReports` combines the blobs into a single report.
3. Temporary blob and per-file coverage directories are cleaned up automatically. The per-file coverage directories live under the run's own scratch root (see `scratchDir`), so two runs in the same project never remove each other's.

This avoids the OOM crash that occurs when a single vitest process holds coverage data for thousands of files simultaneously.

### Smaller blobs

Each per-file run is a full `vitest run <file>`, so Vitest's coverage provider adds an all-zero entry for every `coverage.include` file the test didn't load: every per-file run transforms all of those files, and every blob carries a coverage map of the whole include set. On a large include set that pass is most of a light test file's run, and the map is tens of megabytes per blob, read again by every merge step.

The runner adds the untested files once instead. Before the per-file runs it starts one `vitest run` that matches no test file (`--passWithNoTests`); its coverage is every include file at 0%, written to `untested.json` in `blobsDir` (next to the per-file `run-<n>.blob` files; `vitest --mergeReports` reads every file there). With Vitest 5.x and the `v8` provider, the per-file runs then use a thin wrapper around `@vitest/coverage-v8` (`--coverage.provider=custom`, `src/core/coverage-v8-tested-only.mjs`) that skips the untested-file pass, so each one reports only the files its test loaded. With any other provider or Vitest major, or when the no-test run fails, the per-file runs work exactly as before.

Each blob is also trimmed as soon as its test file finishes, in its own short-lived process:

- File entries whose statement, function and branch counts are all zero are dropped, except in the one blob that carries the full set (`untested.json`, or the first per-file blob when there is none). Every include file still reaches the merged report (at 0% when no test loaded it), and the merged coverage is the same as without trimming.
- The console output captured by a test file that passed is dropped too. The per-file run already printed it, and `vitest --mergeReports` would replay all of it again. Files that failed keep theirs.
- A blob that can't be read, or wasn't written by the installed Vitest 5.x, is left as it is. With any other Vitest major the blobs aren't trimmed.

Each per-file run also writes only a `json-summary` coverage report (to a scratch directory that is thrown away), instead of the configured reporters: an html or text report of the whole include set per test file is time spent on output nobody reads. The merge uses the configured reporters as before.

This applies with `mergeReports: false` too, so an external merge reads the trimmed blobs and `untested.json`; keep all of a run's files in `blobsDir` together, since only one of them carries the untested files.

### Merging many blobs

`vitest --mergeReports` reads every blob into memory at once, so a suite with hundreds of test files can run the merge itself out of heap after every test has passed.

When there are more blobs than `merge.batch` (default `50`, CLI `--merge-batch-size`, env `VITEST_MERGE_BATCH_SIZE`), the runner reduces them in rounds first. Each round merges batches of up to `merge.batch` blobs, each batch in its own Node process (with `mergeMaxOldSpaceMb` / `VITEST_MERGE_HEAP_MB`, else `maxOldSpaceMb` / `VITEST_HEAP_MB`, as its heap ceiling when set), and reads the batch one blob at a time. Rounds repeat until the count fits one batch, then that last round packs everything that's left into blobs aimed at about three quarters of `merge.split`, so a union near the cap can end in more than one blob, and the usual `vitest --mergeReports` runs over that set, so the final round's merge holds each source file's coverage once however many test files there were. (A non-final round that makes no progress — it ends with at least as many blobs as it started with — returns that round's own set, where a source file's coverage can appear in several blobs; the final merge unions them again, so the report is the same.) Reporters, `coverage.thresholds`, test failures and the exit code therefore behave exactly as with a single merge; only Vitest's "Per blob" timing line lists the reduced blobs.

A merged blob is one `flatted` string, and V8 refuses strings longer than ~512M characters whatever the heap — a suite whose union of coverage doesn't fit in one string cannot end in one blob at all ([#228](https://github.com/CLDMV/vitest-runner/issues/228)). Every blob the reduction merges is therefore kept under `merge.split`, counted in characters (UTF-16 code units of the serialized JSON — what V8's limit counts, roughly bytes for ASCII paths; default 268435456, CLI `--merge-split`, env `VITEST_MERGE_SPLIT`; `0` restores one-blob-per-batch; a value below `4096` is raised to it and a value above `419430400` characters is lowered to it, so a cap can't bring the string-length failure back). A batch whose union doesn't fit under the cap is spread over several blobs: the coverage partitioned by source file (istanbul merges per source file, so the union over the outputs is the same map), and the test files, errors and module graphs (several when one would be too big, each the union of whole blobs' graphs, since vitest can only restore a graph that lists every module it refers to) packed onto the blobs with room for them; execution time stays on the first blob. The one exception: a blob that carries only one part and weighs more than the cap with it — a source file's coverage can't be split below the file, and the same goes for one huge test-file record or one input blob's module graph, and the blob's own wrapper counts toward the cap too, so a part measuring just under the cap (4,090 characters under a 4,096 cap) can still write a blob just over it (4,136 characters).

- At or below the batch size nothing changes: one `vitest --mergeReports` over `blobsDir`.
- The reduced blobs are written under the run's scratch directory (see `scratchDir`) and removed on every exit path. `blobsDir` itself is never modified by the reduction.
- A reduced blob is written with `flatted` (a dependency of the runner; Vitest bundles its own copy) and the `@vitest/istanbul-lib-coverage` installed with Vitest or its coverage provider, in the same layout the blob reporter writes. The layout is verified for Vitest 5.x. With any other Vitest major, a blob that doesn't have that layout, or no `@vitest/istanbul-lib-coverage` to be found, the runner prints a warning and falls back to the single merge.
- If a batch fails for any other reason (a batch process running out of heap, say), the merge fails with that batch's error and a hint to raise `mergeMaxOldSpaceMb`, lower `merge.batch`, or lower `merge.split`. It doesn't fall back to one merge of every blob, which would only run out of memory too.
- **Bad values:** the split-cap flags (`--merge-split`, and `merge --split`) reject a value that isn't a whole decimal number ≥ 0 with a hard error before anything runs. `--merge-batch-size` is read with `parseInt`, so only a value with no leading whole number (`abc`, which reads as NaN) or a negative one falls through to the next source; otherwise the leading whole number is used — `10abc` is 10, `1.5` and `1e3` are 1 and are raised to the 2 floor, and `0x10` is 0, which turns batching off. Through the environment or the API a value is read with `Number()`, so hex and exponent forms count (`VITEST_MERGE_SPLIT=0x1000` is 4096; `1e9` is lowered to the 419430400 ceiling). An invalid value is ignored and the next source — the option over the env var, else the default — is used; the split cap reports every ignored value on stderr, naming its source, so a typo can't quietly un-cap the merge.
- Each finished batch prints a progress line (`🧩 Merge round 1: batch 7/28 done (350/1354 blobs)`), and a line marks the start of the final merge, so a long merge keeps producing output for stall watchdogs. With `--coverage-quiet` or `json` these lines go to stderr.
- `runMergeReports(blobsDir, opts)` takes the same `batchSize` and `split` (and an optional `scratchDir`, defaulting to a directory next to `blobsDir`) when called directly.

### Coverage index

After the merge, and before the blobs are deleted, the runner writes `coverage-index.json` into the coverage reports directory (`coverage/` by default, or `--coverage.reportsDirectory=<dir>`), next to `coverage-summary.json`. For each source file it lists the file's functions and the test files that executed each one. By default each test path is stored once, in a sorted `tests` array, and the lists hold indexes into it:

```json
{
	"version": 2,
	"commit": "4f9c1e0…",
	"granularity": "function",
	"paths": "table",
	"tests": ["tests/add.test.vitest.mjs", "tests/initials.test.vitest.mjs"],
	"files": {
		"src/calc.mjs": {
			"add": [0, 1],
			"clamp": []
		}
	}
}
```

**Breaking change in 2.0.0:** the default used to be the layout shown under `function` + `full` below (version 1, test paths inline under every function). It is now `function` + `table` (version 2). `--coverage-index-paths full` / `coverageIndexPaths: "full"` keeps the old version 1 layout.

Two options pick the shape. `granularity` is `function` (the default: per source file, per function) or `file` (per source file, one list of tests: the union over its functions, `[]` when none reached it). `paths` is `table` (the default: the `tests` array plus ascending indexes into it) or `full` (every test path written inline). The index records both as `granularity` and `paths` after `commit`. Only `function` + `full` is `version: 1`; every other combination is `version: 2`, so a reader that checks `version === 1` refuses it instead of misreading the indexes as paths. `function` + `full` is written pretty-printed with tabs; the other three are written as compact JSON, because their size is the point.

| granularity | paths   | `version` | `files[source]`                  | slothlet (about) |
| ----------- | ------- | --------- | -------------------------------- | ---------------- |
| `function`  | `table` | 2         | `{ "<fn>": [<indexes>] }`        | 7 MB             |
| `function`  | `full`  | 1         | `{ "<fn>": ["<test path>", …] }` | 147 MB           |
| `file`      | `table` | 2         | `[<indexes>]`                    | well under 1 MB  |
| `file`      | `full`  | 2         | `["<test path>", …]`             | 8 MB             |

`function` + `full`, version 1:

```json
{
	"version": 1,
	"commit": "4f9c1e0…",
	"granularity": "function",
	"paths": "full",
	"files": {
		"src/calc.mjs": {
			"add": ["tests/add.test.vitest.mjs", "tests/initials.test.vitest.mjs"],
			"clamp": []
		}
	}
}
```

`file` + `table`, version 2:

```json
{
	"version": 2,
	"commit": "4f9c1e0…",
	"granularity": "file",
	"paths": "table",
	"tests": ["tests/add.test.vitest.mjs", "tests/initials.test.vitest.mjs"],
	"files": {
		"src/calc.mjs": [0, 1],
		"src/unused.mjs": []
	}
}
```

`file` + `full` is the same with `"paths": "full"`, no `tests` array and the paths inline: `"src/calc.mjs": ["tests/add.test.vitest.mjs", …]`.

- A function lists a test file when its call count in that file's blob is above zero. Only real functions are indexed, never module top-level code: loading a package runs every module's top level, which would list every test against every file. `tests` holds only the test files that reached something.
- Every function in the coverage map appears, with `[]` when no test reached it. A name used more than once in one file is keyed `name@<line>` for each occurrence.
- Paths are relative to `cwd` with forward slashes, so the index is the same in CI and a local checkout. `commit` is `git rev-parse HEAD` in `cwd`, else `GITHUB_SHA`, else `null`.
- With the index, a repo can re-measure one source file by running only the test files that reach it, instead of the whole suite.
- The blobs are read one at a time. If the index can't be written, the runner prints a warning and the run's result is unchanged. The JSON report carries `coverageIndex: { path, files, testFiles, granularity, paths }` (or `null`). The log line names `granularity/paths` whenever they differ from the default.
- `coverageIndex: false` / `--no-coverage-index` turns it off. `coverageIndexGranularity` / `--coverage-index-granularity <function|file>` and `coverageIndexPaths` / `--coverage-index-paths <full|table>` pick the shape; an unknown value throws a `TypeError` before anything runs. With `mergeReports: false` the run writes no index; a caller that merges the blobs itself writes it with `writeCoverageIndexFromBlobs({ …, granularity, paths })`, which takes the same two options (see [Producing blobs for an external merge](#producing-blobs-for-an-external-merge)).

Read an index in any combination with `readCoverageIndex()` and `coverageIndexTests()`, so a consumer doesn't depend on the shape. An index written before these options existed, with no `granularity` / `paths` fields, reads as `function` + `full`:

```js
import { readCoverageIndex, coverageIndexTests } from "@cldmv/vitest-runner";

const index = await readCoverageIndex("coverage/coverage-index.json");
coverageIndexTests(index, "src/calc.mjs"); // every test that reached the file, sorted; null if it isn't indexed
coverageIndexTests(index, "src/calc.mjs", "add"); // tests that reached one function; null if it isn't listed
```

A per-function lookup on a `file` granularity index throws, since that index has no per-function data. The constants `COVERAGE_INDEX_GRANULARITIES` and `COVERAGE_INDEX_PATHS` list the valid option values.

### Coverage quiet mode

`--coverage-quiet` / `coverageQuiet: true` suppresses all per-file output and renders a live progress bar instead. On completion it prints the coverage table and any failures verbosely. When running in this mode, output is also mirrored to `coverage/coverage-run.log` (CLI only) with ANSI colour codes stripped so the file is human-readable in any editor.

The log file path can be overridden with `--log-file <path>`. Passing `--log-file` by itself only enables log mirroring (it does not enable coverage mode).

### When no files are measured

If the coverage `include` matches no files (for example, a scaffold repo with a test but no source yet), istanbul reports every percentage as `Unknown` rather than a number. The runner prints those metrics as `Unknown` — `Coverage  Unknown% lines | Unknown% statements | …` — adds a note that no files were measured, and exits `0` if the tests passed. The same applies to any individual non-numeric percentage in the worst-coverage table.

Coverage thresholds are skipped in this case, because there is nothing to measure: vitest's own threshold check does not fail on an `Unknown` percentage, and the runner does not add a check of its own. Thresholds apply again as soon as at least one file is measured. The JSON report's `coverageSummary.noFilesMeasured` is `true` for such a run.

### Producing blobs for an external merge

Set `mergeReports: false` (CLI: `--no-merge-reports`) to stop the run after the per-file blobs are written. The internal `vitest --mergeReports` call and the coverage summary are skipped, and `blobsDir` is left intact instead of being deleted. The blobs directory is still cleared at the **start** of each run, so it only ever contains the current run's output.

This is useful when a second coverage blob set (for example, a browser-mode run with a different coverage transform) needs to be merged together with the node-mode blobs. Point both runs at known directories with `blobsDir`, then merge them in one external `vitest --mergeReports` step:

```js
// Node-mode blobs, no internal merge
await run({
	testDir: "src/tests",
	vitestArgs: ["--coverage"],
	blobsDir: ".coverage-blobs/node",
	mergeReports: false
});

// (separately produce browser-mode blobs into .coverage-blobs/browser)
// then merge both blob sets in a single external step:
//   vitest --mergeReports .coverage-blobs --coverage
```

The exit code still reflects test pass/fail; there is just no coverage-merge result to fold in.

The run doesn't write the [coverage index](#coverage-index) in this mode. Write it after your own merge, before deleting the blobs. It takes one blobs directory or several, and reads each blob's test files from the blob itself:

```js
import { runMergeReports, writeCoverageIndexFromBlobs } from "@cldmv/vitest-runner";

await runMergeReports(".coverage-blobs/node", { cwd, vitestBin, extraCoverageArgs });
await writeCoverageIndexFromBlobs({ blobsDir: [".coverage-blobs/node", ".coverage-blobs/browser"], cwd, outputDir: "coverage" });
```

If the only reason for the external merge is to give it more heap, `mergeMaxOldSpaceMb` (CLI `--merge-heap-mb`, env `VITEST_MERGE_HEAP_MB`) sets the merge's heap on its own, and the runner's merge writes the index itself.

### Sharding across CI jobs

A long suite can be split across several CI jobs. Each job runs the same command with `--shard k/n` (API: `shard: { index, total }`).

- **Same list in every shard:** every shard discovers the files itself and sorts the full list by its normalized relative path, comparing code units, so no locale or filesystem order is involved.
- **Round-robin split:** the file at position `i` in that list goes to shard `(i mod n) + 1`.
- **Solo files:** files matching `earlyRunPatterns` still run solo first inside their shard.
- **Manifest:** every shard clears `--blobs-dir` and writes `shard-<k>-of-<n>.json` there. It holds the full list and its digest, the commit, the files the shard ran and which of them failed. Shards that share a checkout (or run one after another in it) each need their own `--blobs-dir`. In CI, pass a visible directory such as `--blobs-dir=blobs/<k>`: `actions/upload-artifact` skips hidden paths like the default `.vitest-coverage-blobs` unless `include-hidden-files: true` is set. Upload it with `if: always()` so a failed shard's manifest still reaches the check or merge job.
- **Coverage shards** also leave their blobs in that directory, and never merge or check thresholds themselves. Only shard 1 keeps the untested-files blob, so those files reach the merge once.

Through a repo's own harness that forwards flags to `run()` as `vitestArgs`, use the `=` forms, `--shard=k/n` and `--blobs-dir=<dir>`, so the values aren't read as test patterns. The runner takes both out of `vitestArgs` and never hands them to vitest (which has a `--shard` of its own and rejects `--blobs-dir`).

Combine coverage shards in one job, with the same checkout and install, from the directory the shards ran in. Run it even when a shard job failed (`if: always()` in GitHub Actions), so a failed or missing shard fails the merge instead of skipping it:

```bash
vitest-runner merge blobs/1 blobs/2 blobs/3   # or one directory the shard artifacts were collected into
```

`merge` uses the vitest config the shards ran with (their manifests record it), so the same thresholds and reporters apply; `--config` overrides it. Pass `merge` the same `--coverage.*` options the shards ran with (for example `--coverage.reportsDirectory=…`), always in the `--option=value` form; a shard's manifest doesn't record them. A bare first argument `merge` or `check` starts the subcommand, so to run test files whose path contains `merge` or `check`, put any runner flag first (`vitest-runner --workers 4 merge`).

`merge` refuses to merge unless:

- every shard from 1 to `n` is there exactly once;
- all of them ran on the same commit and split the same list (same digest);
- the files they ran add up to that list, with no gaps and no file run twice.

When a check fails, it names the files and shards involved. Otherwise it runs the same batched merge as an unsharded run, prints the summary and the worst-coverage table, writes `coverage-index.json`, and exits non-zero on a threshold failure or a failed test file in any shard. The result is the same `coverage-summary.json` and coverage index an unsharded run gives.

- **Different paths:** shards that ran in a different directory (another runner's workspace) have their paths moved onto this checkout.
- **`--extra <file…>`** adds istanbul `coverage-final.json` maps, such as browser coverage, before the summary and thresholds. Their paths can be relative, under this checkout, or under another checkout of the same repo (one foreign root per map). A path that doesn't name a file in this checkout fails the merge. `--extra` takes one file and can be repeated.
- **`--no-thresholds`** reports without the threshold check (needs `@vitest/coverage-v8`). `--extra` needs `@vitest/istanbul-lib-coverage`, which `@vitest/coverage-v8` or `@vitest/coverage-istanbul` installs; without it the merge fails with a problem naming the package. It and `--extra` need vitest 5, and `merge` refuses them on another major.
- **Other options:** `--worst`, `--no-index`, `--index-granularity`, `--index-paths`, `--batch`, `--heap`, `--split`, `--config` and `--conditions` work as their `run()` counterparts do (`--split` is `run()`'s `--merge-split` / `merge.split`).

API: `merge({ blobs, extra, thresholds, worst, index: { granularity, paths } | false, batch, heap, split, config, args, conditions, json })`.

Plain (no coverage) shards are checked without merging. Run the check job even when a shard job failed, so a missing or failed shard can't pass:

```bash
vitest-runner check blobs/1 blobs/2 blobs/3   # API: check({ dirs })
```

---

## 📋 Test list files

A test list file is a plain JSON array of test file paths (relative to `cwd`):

```json
["src/tests/auth/login.test.vitest.mjs", "src/tests/auth/register.test.vitest.mjs", "src/tests/config/defaults.test.vitest.mjs"]
```

Pass `--test-list <file>` (CLI) or `testListFile: 'path/to/list.json'` (API) to run exactly those files instead of scanning `testDir`.

---

## 🔍 Test file naming

By default, the runner discovers files matching:

```text
*.test.vitest.js
*.test.vitest.mjs
*.test.vitest.cjs
```

Files in `node_modules` or hidden directories (names starting with `.`) are always skipped.

The pattern can be overridden with `--file-pattern <regex>` (CLI) or the `testFilePattern` option (API):

```sh
# Match .spec.ts files instead
vitest-runner --file-pattern '\.spec\.ts$'
```

```js
await run({ cwd, testDir: "src", testFilePattern: /\.spec\.ts$/i });
```

---

## 📁 Source layout

```text
dist/                  ← npm run build (scripts/build.mjs): src/ minified file by file, same layout,
                         nothing bundled — generated, not committed
  index.mjs            ← ESM entry
  index.cjs            ← thin CJS entry, copied verbatim from src/index.cjs; require()s index.mjs
  bin/vitest-runner.mjs ← the CLI (package.json "bin"); imports ../index.mjs
types/
  stub/index.d.mts     ← the published types: re-exports @cldmv/vitest-runner-types
  index.d.mts          ← hand-written root declaration, used by the vitest-runner-dev condition
  src/                 ← generated declarations (npm run types:build)
packaging/
  vitest-runner-types/ ← package.json fields and README of the types package
dist-packages/         ← npm run build:subpackages: the staged @cldmv/vitest-runner-types — not committed
src/
  index.mjs            ← main run() API + re-exports
  index.cjs            ← CommonJS entry source (copied to dist/index.cjs by the build)
  bin/
    vitest-runner.mjs  ← CLI entry SOURCE — run this directly for source-level dev/testing
  utils/
    ansi.mjs           ← stripAnsi, colourPct
    duration.mjs       ← formatDuration
    env.mjs            ← buildNodeOptions, buildEnv
    resolve.mjs        ← resolveBin, resolveVitestConfig
  core/
    discover.mjs       ← discoverVitestFiles, sortWithPriority, computeFilterConflicts
    parse.mjs          ← parseVitestOutput, deduplicateErrors
    spawn.mjs          ← runSingleFile, runVitestDirect, runMergeReports
    report.mjs         ← printCoverageSummary, printMergeOutput
    progress.mjs       ← createCoverageProgressTracker
    scratch.mjs        ← makeRunTmpDir + the scratch-directory lifecycle
    watchdog.mjs       ← per-file time and idle limits, process-group kills
    heartbeat-reporter.mjs ← reports coverage-run test progress to the idle watchdog
    fs-cache.mjs       ← prepareFsModuleCache: Vitest module cache path + one-time lockfile check
    fs-cache-helper.mjs ← helper process started by fs-cache.mjs (ships in dist/core/ only)
    merge-batches.mjs  ← batched coverage-blob merge used by runMergeReports
    merge-batches-helper.mjs ← helper process that merges one batch (ships in dist/core/ only)
    blob-trim.mjs      ← trims each per-file coverage blob as its file finishes
    blob-trim-helper.mjs ← helper process that trims one blob (ships in dist/core/ only)
    untested-coverage.mjs ← the once-per-run untested-files blob
    coverage-info-reporter.mjs ← reporter that records the coverage provider and Vitest version
    coverage-v8-tested-only.mjs ← coverage-v8 without its untested-file pass, for the per-file runs
    shard.mjs          ← --shard: the shared sort, the round-robin split, manifests and check()
    merge-shards.mjs   ← merge(): one coverage report from several shards' blobs
  cli/
    args.mjs           ← parseArguments
    help.mjs           ← showHelp
    merge-command.mjs  ← the merge and check subcommands
```

This package ships `dist/` (the CLI included, at `dist/bin/`) and `types/stub/`. The declarations ship in `@cldmv/vitest-runner-types`, and `src/` is not published (see [Programmatic API](#-programmatic-api) for the `vitest-runner-dev` export condition, used when developing against a workspace/local checkout instead of the published package). All sub-module utilities are re-exported from the root entry point, so deep imports are optional.

---

## 📚 Documentation

- **[Changelog](https://github.com/CLDMV/vitest-runner/tree/master/docs/changelog/)** — release notes for every version
- **[Release notes on GitHub](https://github.com/CLDMV/vitest-runner/releases)** — the same notes attached to each release tag

[![CodeFactor]][codefactor_url] [![OpenSSF Scorecard]][ossf_scorecard_url] [![npms.io score]][npms_url] [![npm unpacked size]][npm_size_url] [![Repo size]][repo_size_url]

---

## 🤝 Contributing

Bug reports and pull requests are welcome on [GitHub](https://github.com/CLDMV/vitest-runner/issues). Pull requests target the `next` branch; releases ship from `next` to `master`.

[![Contributors]][contributors_url] [![Sponsor shinrai]][sponsor_url]

---

## 🔗 Links

- **npm**: [@cldmv/vitest-runner](https://www.npmjs.com/package/@cldmv/vitest-runner)
- **GitHub**: [CLDMV/vitest-runner](https://github.com/CLDMV/vitest-runner)
- **Issues**: [GitHub Issues](https://github.com/CLDMV/vitest-runner/issues)
- **Changelog**: [docs/changelog/](https://github.com/CLDMV/vitest-runner/tree/master/docs/changelog/)
- **Releases**: [GitHub Releases](https://github.com/CLDMV/vitest-runner/releases)

---

## 📄 License

[![npm license]][npm_license_url]

Apache-2.0 © Shinrai / CLDMV. See [LICENSE](https://github.com/CLDMV/vitest-runner/blob/master/LICENSE) for the full text.

<!-- Badge definitions -->
<!-- [github release]: https://img.shields.io/github/v/release/CLDMV/vitest-runner?style=for-the-badge&logo=github&logoColor=white&labelColor=181717 -->
<!-- [github_release_url]: https://github.com/CLDMV/vitest-runner/releases -->
<!-- [release date]: https://img.shields.io/github/release-date/CLDMV/vitest-runner?style=for-the-badge&logo=github&logoColor=white&labelColor=181717 -->
<!-- [release_date_url]: https://github.com/CLDMV/vitest-runner/releases -->

[npm version]: https://img.shields.io/npm/v/%40cldmv%2Fvitest-runner.svg?style=for-the-badge&logo=npm&logoColor=white&labelColor=CB3837
[npm_version_url]: https://www.npmjs.com/package/@cldmv/vitest-runner
[npm downloads]: https://img.shields.io/npm/dm/%40cldmv%2Fvitest-runner.svg?style=for-the-badge&logo=npm&logoColor=white&labelColor=CB3837
[npm_downloads_url]: https://www.npmjs.com/package/@cldmv/vitest-runner
[github downloads]: https://img.shields.io/github/downloads/CLDMV/vitest-runner/total?style=for-the-badge&logo=github&logoColor=white&labelColor=181717
[github_downloads_url]: https://github.com/CLDMV/vitest-runner/releases
[last commit]: https://img.shields.io/github/last-commit/CLDMV/vitest-runner?style=for-the-badge&logo=github&logoColor=white&labelColor=181717
[last_commit_url]: https://github.com/CLDMV/vitest-runner/commits
[npm last update]: https://img.shields.io/npm/last-update/%40cldmv%2Fvitest-runner?style=for-the-badge&logo=npm&logoColor=white&labelColor=CB3837
[npm_last_update_url]: https://www.npmjs.com/package/@cldmv/vitest-runner
[coverage]: https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FCLDMV%2Fvitest-runner%2Fbadges%2Fcoverage.json&style=for-the-badge&logo=vitest&logoColor=white
[coverage_url]: https://github.com/CLDMV/vitest-runner/blob/badges/coverage.json
[contributors]: https://img.shields.io/github/contributors/CLDMV/vitest-runner.svg?style=for-the-badge&logo=github&logoColor=white&labelColor=181717
[contributors_url]: https://github.com/CLDMV/vitest-runner/graphs/contributors
[sponsor shinrai]: https://img.shields.io/github/sponsors/shinrai?style=for-the-badge&logo=githubsponsors&logoColor=white&labelColor=EA4AAA&label=Sponsor
[sponsor_url]: https://github.com/sponsors/shinrai
[codefactor]: https://img.shields.io/codefactor/grade/github/CLDMV/vitest-runner?style=for-the-badge&logo=codefactor&logoColor=white&labelColor=F44A6A
[codefactor_url]: https://www.codefactor.io/repository/github/cldmv/vitest-runner
[openssf scorecard]: https://img.shields.io/ossf-scorecard/github.com/CLDMV/vitest-runner?style=for-the-badge&label=OpenSSF%20Scorecard
[ossf_scorecard_url]: https://scorecard.dev/viewer/?uri=github.com/CLDMV/vitest-runner
[npms.io score]: https://img.shields.io/npms-io/final-score/%40cldmv%2Fvitest-runner?style=for-the-badge&logo=npms&logoColor=white&labelColor=0B5D57
[npms_url]: https://npms.io/search?q=%40cldmv%2Fvitest-runner
[npm unpacked size]: https://img.shields.io/npm/unpacked-size/%40cldmv%2Fvitest-runner.svg?style=for-the-badge&logo=npm&logoColor=white&labelColor=CB3837
[npm_size_url]: https://www.npmjs.com/package/@cldmv/vitest-runner
[repo size]: https://img.shields.io/github/repo-size/CLDMV/vitest-runner?style=for-the-badge&logo=github&logoColor=white&labelColor=181717
[repo_size_url]: https://github.com/CLDMV/vitest-runner
[npm license]: https://img.shields.io/npm/l/%40cldmv%2Fvitest-runner.svg?style=for-the-badge&logo=npm&logoColor=white&labelColor=CB3837
[npm_license_url]: https://www.npmjs.com/package/@cldmv/vitest-runner
