/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: /src/core/blob-trim-helper.mjs
 *	@Date: 2026-12-10T10:38:24-08:00 (1796927904)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-10T10:38:24-08:00 (1796927904)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *
 */

/**
 * @fileoverview Helper process started by trimBlobInHelper() (see blob-trim.mjs).
 *
 * Finds the vitest package that owns `vitestBin`, and when it is a supported
 * major, trims one blob in place with that vitest's own `flatted`, then exits.
 * With no vitest found, or another major, the blob is left alone.
 *
 * Argument: a JSON job `{ file, vitestBin, keepFull }`.
 * Prints the trimBlobFile() result (`{ trimmed: false }` when left alone), or
 * `{ message }`, as JSON on its last stdout line.
 */

import { findVitestPackage, isSupportedVitestVersion, loadBlobLibraries } from "./merge-batches.mjs";
import { trimBlobFile } from "./blob-trim.mjs";

try {
	const { file, vitestBin, keepFull } = JSON.parse(process.argv[2]);
	const vitest = findVitestPackage(vitestBin);
	let result = { trimmed: false };
	if (vitest && isSupportedVitestVersion(vitest.version)) {
		const { flatted } = await loadBlobLibraries(vitest.dir);
		result = await trimBlobFile({ file, expectedVersion: vitest.version, keepFull, flatted });
	}
	process.stdout.write(`\n${JSON.stringify(result)}\n`);
	process.exit(0);
} catch (error) {
	process.stdout.write(`\n${JSON.stringify({ message: String(error?.message ?? error) })}\n`);
	process.exit(1);
}
