/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: types/src/core/blob-trim.d.mts
 *	@Date: 2026-12-10T10:38:24-08:00 (1796927904)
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
 * Whether every count in an istanbul file coverage record is zero.
 * @param {{ s?: Record<string, number>, f?: Record<string, number>, b?: Record<string, number[]>, bT?: Record<string, number[]> }} fc
 * @returns {boolean}
 */
export function isUntouched(fc: {
    s?: Record<string, number>;
    f?: Record<string, number>;
    b?: Record<string, number[]>;
    bT?: Record<string, number[]>;
}): boolean;
/**
 * Remove the all-zero file entries from a blob's coverage field, in place.
 *
 * Accepts the serialized istanbul `CoverageMap` (`{ data: { [path]: { data: FileCoverage } } }`)
 * and plain maps (`{ [path]: FileCoverage }`). Entries without counts are kept.
 *
 * @param {unknown} coverage - The coverage field of a parsed blob.
 * @returns {{ kept: number, dropped: number }}
 */
export function trimCoverage(coverage: unknown): {
    kept: number;
    dropped: number;
};
/**
 * Drop the captured console output (`logs`) of every task in the test files
 * that passed, in place. Files in any other state keep their output.
 *
 * @param {unknown} files - The `files` field of a parsed blob (vitest file tasks).
 * @returns {number} How many log entries were dropped.
 */
export function stripPassingLogs(files: unknown): number;
/**
 * Trim one blob file in place.
 *
 * @param {Object} opts
 * @param {string} opts.file - Blob path.
 * @param {string} opts.expectedVersion - Installed vitest version; a blob written by another version is left alone.
 * @param {boolean} opts.keepFull - Keep every coverage entry (still drops passing files' logs).
 * @param {{ parse: Function, stringify: Function }} opts.flatted - `flatted` (see loadFlatted).
 * @returns {Promise<{ trimmed: boolean, kept?: number, dropped?: number, logs?: number }>} `trimmed: false` when the blob was left alone.
 */
export function trimBlobFile({ file, expectedVersion, keepFull, flatted }: {
    file: string;
    expectedVersion: string;
    keepFull: boolean;
    flatted: {
        parse: Function;
        stringify: Function;
    };
}): Promise<{
    trimmed: boolean;
    kept?: number;
    dropped?: number;
    logs?: number;
}>;
/**
 * Trim one blob in a helper process.
 *
 * Never rejects: any failure leaves the blob as it was, which only costs the
 * merge time it would have saved.
 *
 * @param {Object} opts
 * @param {string} opts.file - Blob path.
 * @param {string} opts.vitestBin - The vitest binary; the helper finds its package and checks the major.
 * @param {boolean} opts.keepFull
 * @param {string} opts.cwd
 * @param {number|undefined} opts.maxOldSpaceMb - Heap ceiling for the helper.
 * @param {string} [opts.nodeEnv='development']
 * @param {string} [opts.helperPath] - Override the helper script (tests).
 * @returns {Promise<{ ok: boolean, trimmed?: boolean, kept?: number, dropped?: number, logs?: number, message?: string }>}
 */
export function trimBlobInHelper({ file, vitestBin, keepFull, cwd, maxOldSpaceMb, nodeEnv, helperPath }: {
    file: string;
    vitestBin: string;
    keepFull: boolean;
    cwd: string;
    maxOldSpaceMb: number | undefined;
    nodeEnv?: string;
    helperPath?: string;
}): Promise<{
    ok: boolean;
    trimmed?: boolean;
    kept?: number;
    dropped?: number;
    logs?: number;
    message?: string;
}>;
