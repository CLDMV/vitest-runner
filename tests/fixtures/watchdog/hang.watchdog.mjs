/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/fixtures/watchdog/hang.watchdog.mjs
 *	@Date: 2026-11-22T21:41:25-08:00 (1795412485)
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

import { it } from "vitest";

// Never settles. The test's own timeout is far above anything the watchdog tests use, so only
// the runner's watchdog ends it. Named *.watchdog.mjs so runs over all of tests/fixtures skip it.
it("never finishes", () => new Promise(() => {}), 600_000);
