/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: src/core/coverage-info-reporter.mjs
 *	@Date: 2026-12-11T17:45:27-08:00 (1797039927)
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
 * @fileoverview A vitest reporter that records the run's coverage provider and
 * the vitest version, for untested-coverage.mjs.
 *
 * Loaded by vitest itself (`--reporter=<this file>`). On `onInit` it writes
 * `{ provider, version }` as JSON to the file named by `VITEST_RUNNER_COVERAGE_INFO`.
 */

import { writeFileSync } from "node:fs";

/** Env var naming the file the reporter writes. */
export const COVERAGE_INFO_ENV = "VITEST_RUNNER_COVERAGE_INFO";

export default class CoverageInfoReporter {
	/**
	 * @param {{ version?: string, config?: { coverage?: { provider?: string } } }} ctx - The Vitest instance.
	 * @returns {void}
	 */
	onInit(ctx) {
		const file = process.env[COVERAGE_INFO_ENV];
		if (!file) return;
		writeFileSync(file, JSON.stringify({ provider: ctx?.config?.coverage?.provider, version: ctx?.version }));
	}
}
