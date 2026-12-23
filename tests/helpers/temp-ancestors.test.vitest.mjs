/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/helpers/temp-ancestors.test.vitest.mjs
 *	@Date: 2026-12-14T09:10:20-08:00 (1797268220)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-22T21:59:30-08:00 (1798005570)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *	@License: Apache-2.0 (see LICENSE)
 *
 */

/**
 * @fileoverview packagesAboveTemp reports packages an ancestor of the temp folder installs.
 */
import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { aboveTempMessage, packagesAboveTemp } from "./temp-ancestors.mjs";

const saved = process.env.TMPDIR;
let project;

afterEach(() => {
	if (saved === undefined) delete process.env.TMPDIR;
	else process.env.TMPDIR = saved;
	if (project) fs.rmSync(project, { recursive: true, force: true });
	project = undefined;
});

describe("packagesAboveTemp", () => {
	it("finds nothing for packages no ancestor installs", () => {
		expect(packagesAboveTemp(["vr-no-such-package-a", "vr-no-such-package-b"])).toEqual([]);
	});

	it("lists every package a project above TMPDIR installs", () => {
		project = fs.mkdtempSync(path.join(os.tmpdir(), "vr-ancestor-project-"));
		for (const name of ["vr-fake-a", "vr-fake-b"]) {
			const dir = path.join(project, "node_modules", name);
			fs.mkdirSync(dir, { recursive: true });
			fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name, main: "index.js" }));
			fs.writeFileSync(path.join(dir, "index.js"), "");
		}
		fs.mkdirSync(path.join(project, "tmp"));
		process.env.TMPDIR = path.join(project, "tmp");

		const found = packagesAboveTemp(["vr-fake-a", "vr-missing", "vr-fake-b"]);

		expect(found).toEqual(["vr-fake-a", "vr-fake-b"]);
		expect(aboveTempMessage(found)).toBe(
			`${path.join(project, "tmp")} sees installed vr-fake-a, vr-fake-b; point TMPDIR outside any project`
		);
	});
});
