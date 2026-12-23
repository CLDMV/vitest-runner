/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: src/core/coverage-v8-tested-only.mjs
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
 * @fileoverview A `coverage.customProviderModule` that is `@vitest/coverage-v8`
 * without its untested-file pass.
 * @module vitest-runner/src/core/coverage-v8-tested-only
 *
 * Every per-file coverage run is a full `vitest run <file>`, so coverage-v8
 * transforms every `coverage.include` file the test didn't load, to add it at
 * 0%. On a large include set that pass is most of a light test file's run, and
 * the runner repeats it for every test file. With this module, a per-file run
 * reports only the files its test loaded; the runner adds the untested files
 * once, from one run with no test files (see index.mjs).
 *
 * Everything else is coverage-v8 itself: the worker-side `startCoverage` /
 * `takeCoverage` / `stopCoverage`, and the provider, whose `generateCoverage`
 * is only called with `allTestsRun: false` (coverage-v8 then skips the
 * untested files unless `coverage.cleanOnRerun` is `false`).
 *
 * The coverage-v8 to load comes from `VITEST_RUNNER_COVERAGE_V8` (set by the
 * runner to the project's own copy), else it is resolved from the working
 * directory.
 *
 * `merge()` with `thresholds: false` loads it for the final merge too, with
 * `VITEST_RUNNER_COVERAGE_THRESHOLDS=off`: the merge never generates coverage,
 * so only the threshold check changes.
 */

import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { COVERAGE_THRESHOLDS_ENV, COVERAGE_V8_ENV } from "./untested-coverage.mjs";

const target = process.env[COVERAGE_V8_ENV] || createRequire(path.join(process.cwd(), "package.json")).resolve("@vitest/coverage-v8");
const { default: v8 } = await import(pathToFileURL(target).href);

/**
 * coverage-v8's module object (as the prototype, so its worker-side methods and
 * state work unchanged), with `getProvider()` returning a provider that reports
 * only the files the run loaded.
 */
export default Object.assign(Object.create(v8), {
	/** @returns {Promise<any>} */
	async getProvider() {
		const provider = await v8.getProvider.call(this);
		const generateCoverage = provider.generateCoverage.bind(provider);
		provider.generateCoverage = () => generateCoverage({ allTestsRun: false });
		if (process.env[COVERAGE_THRESHOLDS_ENV] === "off") provider.reportThresholds = async () => {};
		return provider;
	}
});
