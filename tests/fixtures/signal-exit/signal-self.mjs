/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/fixtures/signal-exit/signal-self.mjs
 *	@Date: 2026-02-26T06:30:55-08:00 (1772116255)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-22T21:59:29-08:00 (1798005569)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *	@License: Apache-2.0 (see LICENSE)
 *
 */

/**
 * Tiny stand-in "vitest binary" used by spawn tests to trigger a signal-based
 * (null exit-code) child-process termination.
 *
 * When Node runs this file it immediately sends SIGTERM to itself.  The OS
 * terminates the process with a signal, so the close event fires with
 * `code = null` — exercising the `code ?? 1` fallback branches in spawn.mjs.
 */
process.kill(process.pid, "SIGTERM");
