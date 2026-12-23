/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: src/core/blob-trim.mjs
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
 * @fileoverview Shrinks each per-file coverage blob as soon as its test file finishes.
 * @module vitest-runner/src/core/blob-trim
 *
 * Every per-file run is a full `vitest run <file>`, so `@vitest/coverage-v8`
 * adds an all-zero entry for every `coverage.include` file the test didn't load.
 * Each blob therefore carries a coverage map of the whole include set, and the
 * merge reads that same map once per test file.
 *
 * A trimmed blob drops the file entries whose counts are all zero. One blob per
 * run is kept whole (`keepFull`), so every include file still reaches the merged
 * report, at 0% when no test loaded it; merging zeros changes no count, so the
 * merged coverage is the same as without trimming.
 *
 * The console output a passing test file captured is dropped too: the per-file
 * run already printed it, and `vitest --mergeReports` would replay every line of
 * it again. Files that didn't pass keep theirs.
 *
 * Trimming runs in its own process (blob-trim-helper.mjs), so the runner never
 * parses a blob itself. A blob that can't be read or doesn't have the vitest 5
 * layout is left exactly as it was.
 */

import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { buildEnv } from "../utils/env.mjs";

/**
 * Whether every count in an istanbul file coverage record is zero.
 * @param {{ s?: Record<string, number>, f?: Record<string, number>, b?: Record<string, number[]>, bT?: Record<string, number[]> }} fc
 * @returns {boolean}
 */
export function isUntouched(fc) {
	for (const counts of [fc.s, fc.f]) {
		if (counts) for (const n of Object.values(counts)) if (n) return false;
	}
	for (const branches of [fc.b, fc.bT]) {
		if (branches) for (const arms of Object.values(branches)) if (Array.isArray(arms) && arms.some((n) => n)) return false;
	}
	return true;
}

/**
 * Remove the all-zero file entries from a blob's coverage field, in place.
 *
 * Accepts the serialized istanbul `CoverageMap` (`{ data: { [path]: { data: FileCoverage } } }`)
 * and plain maps (`{ [path]: FileCoverage }`). Entries without counts are kept.
 *
 * @param {unknown} coverage - The coverage field of a parsed blob.
 * @returns {{ kept: number, dropped: number }}
 */
export function trimCoverage(coverage) {
	let kept = 0;
	let dropped = 0;
	if (!coverage || typeof coverage !== "object") return { kept, dropped };
	/** @type {any} */
	const cov = coverage;
	const map = cov.data && typeof cov.data === "object" ? cov.data : cov;
	for (const [key, value] of Object.entries(map)) {
		const fc = value?.data && typeof value.data === "object" && value.data.s ? value.data : value;
		if (fc && typeof fc === "object" && fc.s && typeof fc.s === "object" && isUntouched(fc)) {
			delete map[key];
			dropped++;
		} else {
			kept++;
		}
	}
	return { kept, dropped };
}

/**
 * Drop the captured console output (`logs`) of every task in the test files
 * that passed, in place. Files in any other state keep their output.
 *
 * @param {unknown} files - The `files` field of a parsed blob (vitest file tasks).
 * @returns {number} How many log entries were dropped.
 */
export function stripPassingLogs(files) {
	let dropped = 0;
	if (!Array.isArray(files)) return dropped;
	for (const file of files) {
		if (file?.result?.state !== "pass") continue;
		const stack = [file];
		while (stack.length > 0) {
			const task = stack.pop();
			if (Array.isArray(task.logs)) {
				dropped += task.logs.length;
				delete task.logs;
			}
			if (Array.isArray(task.tasks)) stack.push(...task.tasks);
		}
	}
	return dropped;
}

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
export async function trimBlobFile({ file, expectedVersion, keepFull, flatted }) {
	let blob;
	try {
		blob = flatted.parse(await fs.readFile(file, "utf-8"));
	} catch {
		return { trimmed: false };
	}
	if (!Array.isArray(blob) || blob.length !== 6 || blob[0] !== expectedVersion) return { trimmed: false };
	const logs = stripPassingLogs(blob[1]);
	const { kept, dropped } = keepFull ? { kept: 0, dropped: 0 } : trimCoverage(blob[3]);
	if (logs === 0 && dropped === 0) return { trimmed: true, kept, dropped, logs };
	await fs.writeFile(file, flatted.stringify(blob), "utf-8");
	return { trimmed: true, kept, dropped, logs };
}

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
export function trimBlobInHelper({ file, vitestBin, keepFull, cwd, maxOldSpaceMb, nodeEnv = "development", helperPath }) {
	const helper = helperPath ?? fileURLToPath(new URL("./blob-trim-helper.mjs", import.meta.url));
	const job = JSON.stringify({ file, vitestBin, keepFull });
	return new Promise((resolve) => {
		const child = spawn(process.execPath, [helper, job], {
			cwd,
			stdio: ["ignore", "pipe", "pipe"],
			env: buildEnv({ maxOldSpaceMb, nodeEnv })
		});
		let stdout = "";
		let stderr = "";
		child.stdout?.on("data", (d) => (stdout += d.toString()));
		child.stderr?.on("data", (d) => (stderr = (stderr + d.toString()).slice(-2000)));
		child.on("close", (code) => {
			// split() always returns at least one element, so pop() is never undefined.
			const last = /** @type {string} */ (stdout.trim().split("\n").pop());
			let result;
			try {
				result = JSON.parse(last);
			} catch {
				result = { message: stderr.trim().split("\n").slice(-3).join("\n") || `trim helper exited with code ${code}` };
			}
			resolve({ ...result, ok: code === 0 && result.trimmed !== undefined });
		});
		child.on("error", (err) => resolve({ ok: false, message: err.message }));
	});
}
