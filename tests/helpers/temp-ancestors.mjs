/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/helpers/temp-ancestors.mjs
 *	@Date: 2026-12-14T09:09:55-08:00 (1797268195)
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
 * @fileoverview A check that the OS temp folder has no ancestor installing the given
 * packages. Tests that build bare projects under it expect those packages to be
 * missing, and Node's resolver also walks every ancestor `node_modules` (a TMPDIR set
 * inside a project would provide them).
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * List which of `names` resolve from a fresh folder under the OS temp folder. The
 * lookup runs in a child process, so a failed resolve can't leave this process's
 * package.json cache saying "missing" for paths a test creates later.
 *
 * @param {string[]} names - Package names to look for.
 * @returns {string[]} The names that resolve.
 * @throws {Error} When the child process can't run or fails.
 */
export function packagesAboveTemp(names) {
	const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vr-ancestors-")));
	try {
		const script = `for (const n of ${JSON.stringify(names)}) { try { require.resolve(n); console.log(n); } catch {} }`;
		const result = spawnSync(process.execPath, ["-e", script], {
			cwd: dir,
			encoding: "utf8",
			env: { ...process.env, NODE_OPTIONS: "" }
		});
		if (result.error) throw result.error;
		if (result.status !== 0) throw new Error(`ancestor check exited ${result.status ?? result.signal}: ${result.stderr}`);
		return result.stdout.split("\n").filter(Boolean);
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
}

/**
 * The failure message for {@link packagesAboveTemp} finding something.
 *
 * @param {string[]} found
 * @returns {string}
 */
export const aboveTempMessage = (found) => `${os.tmpdir()} sees installed ${found.join(", ")}; point TMPDIR outside any project`;
