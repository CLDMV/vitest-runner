/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: types/src/core/merge-shards.d.mts
 *	@Date: 2026-12-13T12:00:00-08:00 (1797192000)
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
 * Replace one project root with another in a blob's text.
 *
 * Paths in a blob are absolute (coverage keys, module ids, `file://` URLs) and
 * appear as JSON strings. A root is replaced only at the start of a string, or
 * right after `file://` / vite's `/@fs`, and only when a path separator or the
 * end of the string follows. So `/app` never matches inside `/app-other` or in
 * the middle of `/app/src/app/x.mjs`. A Windows root is also matched in its
 * forward-slash form (vite ids, `file:///C:/…`). Both roots must be from the
 * same kind of OS.
 *
 * @param {string} text
 * @param {string} from
 * @param {string} to
 * @returns {string}
 */
export function rebaseBlobText(text: string, from: string, to: string): string;
/**
 * For an absolute path from another checkout, the prefix to strip: the one that
 * leaves the longest tail existing under `cwd`.
 * @param {string} file
 * @param {string} cwd
 * @returns {string | null}
 */
export function foreignPrefix(file: string, cwd: string): string | null;
/**
 * Map a path from an extra coverage map onto `cwd`. The result must exist.
 *
 * Relative paths resolve against `cwd`, and absolute paths under `cwd` are kept.
 * Any other absolute path must start with `prefix` (the map's foreign checkout
 * root, see {@link readExtraMap}), which is swapped for `cwd`.
 *
 * @param {string} file
 * @param {string} cwd
 * @param {string | null} prefix
 * @returns {string | null} The path under `cwd`, or `null` when it doesn't map onto an existing file.
 */
export function mapExtraPath(file: string, cwd: string, prefix: string | null): string | null;
/**
 * Read one istanbul coverage map file and move its paths onto `cwd`.
 *
 * All the foreign paths in one map are taken to come from one checkout: the
 * prefix most of them agree on (the shortest on a tie) is the one stripped.
 * A path that doesn't then name an existing file is reported in `dropped`.
 *
 * @param {string} file
 * @param {string} cwd
 * @returns {Promise<{ map: Record<string, any>, kept: number, dropped: string[], prefix: string | null }>}
 */
export function readExtraMap(file: string, cwd: string): Promise<{
    map: Record<string, any>;
    kept: number;
    dropped: string[];
    prefix: string | null;
}>;
/**
 * A shard root that is this checkout's parent or a folder inside it means
 * merge runs from the wrong directory of the same checkout, not from another
 * checkout: rebasing would point every path at files that don't exist.
 * @param {Array<{ index: number, root?: string }>} manifests
 * @param {string} cwd - Resolved merge directory.
 * @returns {string[]}
 */
export function nestedRootProblems(manifests: Array<{
    index: number;
    root?: string;
}>, cwd: string): string[];
/**
 * The merge heap from the environment, the way `run()` reads it.
 * @returns {number | undefined}
 */
export function envHeap(): number | undefined;
/**
 * What `merge()` can't do on the installed vitest: `extra` writes blobs in
 * vitest 5's layout, and `thresholds: false` loads coverage-v8-tested-only.mjs,
 * verified on the same majors.
 * @param {string | null} version - Installed vitest version, or `null` when unknown.
 * @param {{ extra: boolean, thresholds: boolean }} features
 * @returns {string[]} Problems; empty when everything asked for is supported.
 */
export function versionProblems(version: string | null, { extra, thresholds }: {
    extra: boolean;
    thresholds: boolean;
}): string[];
/**
 * Merge several shards' coverage blobs into one report.
 *
 * Resolves to the exit code (`0` when the merge and its threshold check pass),
 * or with `json` to a report object carrying `exitCode`.
 *
 * @param {MergeOptions} opts
 * @returns {Promise<number | object>}
 * @throws {TypeError} On invalid options.
 * @example
 * const code = await merge({ blobs: ["shards/1", "shards/2", "shards/3"] });
 */
export function merge(opts: MergeOptions): Promise<number | object>;
export type MergeOptions = {
    /**
     * - Shard blob directories (one per shard, or one directory holding several shards' files). Relative paths resolve against `cwd`.
     */
    blobs: string[];
    /**
     * - Istanbul coverage maps (`coverage-final.json`) to add, e.g. from browser runs. Paths inside them may be relative to `cwd`, absolute under `cwd`, or absolute under another checkout of the same repo (the foreign prefix is replaced). A path that matches nothing in this checkout fails the merge, so the coverage can't shrink silently. They don't feed the coverage index.
     */
    extra?: string[];
    /**
     * - `false` merges and reports without vitest's coverage threshold check (needs `@vitest/coverage-v8`), so a later step can check them.
     */
    thresholds?: boolean;
    /**
     * - Rows in the worst-coverage table (`0` = none).
     */
    worst?: number;
    /**
     * - The coverage index's layout (see `run()`'s `coverageIndexGranularity` / `coverageIndexPaths`); `false` skips it.
     */
    index?: {
        granularity?: "function" | "file";
        paths?: "table" | "full";
    } | false;
    /**
     * - Merge batch size (see `run()`'s `merge.batch`).
     */
    batch?: number;
    /**
     * - `--max-old-space-size` in MB for the merge processes. Defaults to `VITEST_MERGE_HEAP_MB`, else `VITEST_HEAP_MB`, as in `run()`.
     */
    heap?: number;
    /**
     * - Serialized characters (UTF-16 code units) a merged coverage blob may weigh (see `run()`'s `merge.split`).
     */
    split?: number;
    /**
     * - Return a JSON report instead of printing.
     */
    json?: boolean;
    /**
     * - Project root.
     */
    cwd?: string;
    /**
     * - Vitest config path. Defaults to the one the shards ran with (recorded in their manifests), else auto-detected from `cwd`.
     */
    config?: string;
    /**
     * - Extra vitest args for the merge, e.g. `--coverage.reportsDirectory=…`.
     */
    args?: string[];
    /**
     * - Extra `--conditions` for the merge processes.
     */
    conditions?: string[];
};
