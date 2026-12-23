/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: src/core/merge-batches-helper.mjs
 *	@Date: 2026-11-21T11:52:30-08:00 (1795290750)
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
 * @fileoverview Helper process started by reduceBlobsInBatches() (see merge-batches.mjs).
 *
 * Merges one batch of blob files into one or more blob files with `flatted` and
 * the `@vitest/istanbul-lib-coverage` installed with vitest (see loadBlobLibraries), then exits. Running
 * each batch in its own process gives every reduction a fresh, bounded heap.
 *
 * Argument: path to a JSON job file `{ vitestDir, expectedVersion, inputs, output, split }`.
 * Prints `{ ok, outputs }` or `{ message }` as JSON on its last stdout line. Exit codes:
 * 0 = merged, 3 = a blob doesn't have the supported layout, 4 = no @vitest/istanbul-lib-coverage
 * to merge coverage with, 1 = any other error.
 */

import fs from "node:fs/promises";
import {
	loadBlobLibraries,
	reduceBlobFiles,
	MissingLibCoverageError,
	MISSING_LIB_COVERAGE_EXIT_CODE,
	UnsupportedBlobError,
	UNSUPPORTED_EXIT_CODE
} from "./merge-batches.mjs";

/**
 * Print the result as the last stdout line, wait for the pipe to take it, then
 * exit. `process.exit` right after a bare write can truncate the line — the
 * caller would then see no result and fail the batch, since a zero exit
 * without a result is reported as a failure (see `runReduceHelper`).
 * @param {Record<string, unknown>} payload
 * @param {number} code
 * @returns {Promise<never>}
 */
const emit = (payload, code) =>
	/** @type {Promise<never>} */ (
		new Promise((resolve) => {
			process.stdout.write(`\n${JSON.stringify(payload)}\n`, () => {
				resolve(/** @type {never} */ (undefined));
				process.exit(code);
			});
		})
	);

try {
	const { vitestDir, expectedVersion, inputs, output, split } = JSON.parse(await fs.readFile(process.argv[2], "utf-8"));
	const { flatted, libCoverage } = await loadBlobLibraries(vitestDir);
	const { outputs } = await reduceBlobFiles({ inputs, output, expectedVersion, flatted, libCoverage, split });
	await emit({ ok: true, outputs }, 0);
} catch (error) {
	await emit(
		{ message: String(error?.message ?? error) },
		error instanceof UnsupportedBlobError
			? UNSUPPORTED_EXIT_CODE
			: error instanceof MissingLibCoverageError
				? MISSING_LIB_COVERAGE_EXIT_CODE
				: 1
	);
}
