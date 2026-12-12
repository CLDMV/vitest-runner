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
