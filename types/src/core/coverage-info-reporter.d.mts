/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: types/src/core/coverage-info-reporter.d.mts
 *	@Date: 2026-12-11T17:45:27-08:00 (1797039927)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-19T18:01:13-08:00 (1797732073)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *
 */

/** Env var naming the file the reporter writes. */
export const COVERAGE_INFO_ENV: "VITEST_RUNNER_COVERAGE_INFO";
export default class CoverageInfoReporter {
    /**
     * @param {{ version?: string, config?: { coverage?: { provider?: string } } }} ctx - The Vitest instance.
     * @returns {void}
     */
    onInit(ctx: {
        version?: string;
        config?: {
            coverage?: {
                provider?: string;
            };
        };
    }): void;
}
