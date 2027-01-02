/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/build/dist-source-map-comment.test.vitest.mjs
 *	@Date: 2027-01-01T15:24:12-08:00 (1798845852)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2027-01-01T15:24:41-08:00 (1798845881)
 *	-----
 *	@Copyright: Copyright (c) 2013-2027 Catalyzed Motivation Inc. All rights reserved.
 *	@License: Apache-2.0 (see LICENSE)
 *
 */

/**
 * @fileoverview Source maps are not published, so the built modules must not point at one. Runs
 * under `npm run test:dist`, which builds first.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../dist");

describe.runIf(import.meta.env.MODE === "dist")("dist/ source map comments", () => {
	it("are in none of the built modules", () => {
		const modules = fs
			.readdirSync(DIST, { recursive: true })
			.map(String)
			.filter((file) => file.endsWith(".mjs"));
		expect(modules.length).toBeGreaterThan(0);
		expect(modules.filter((file) => fs.readFileSync(path.join(DIST, file), "utf8").includes("sourceMappingURL="))).toEqual([]);
	});
});
