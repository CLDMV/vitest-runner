/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: types/src/utils/json-stream.d.mts
 *	@Date: 2027-01-02T03:54:04-08:00 (1798890844)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2027-01-02T04:16:16-08:00 (1798892176)
 *	-----
 *	@Copyright: Copyright (c) 2013-2027 Catalyzed Motivation Inc. All rights reserved.
 *	@License: Apache-2.0 (see LICENSE)
 *
 */

/**
 * The text `JSON.stringify(value, null, indent)` gives, piece by piece. A
 * piece holds one key, one scalar or up to SLICE items of a list, so none grows
 * with the document. For plain data only: objects, arrays, strings, numbers, booleans and
 * `null`, with `undefined` properties left out.
 * @param {any} value
 * @param {string} [indent=""]
 * @param {string} [margin="\n"] - Line break plus the indentation of the line `value` starts on.
 * @returns {Generator<string, void, void>}
 */
export function jsonPieces(value: any, indent?: string, margin?: string): Generator<string, void, void>;
/**
 * Write a JSON file, with a line break at the end.
 * @param {string} file
 * @param {any} value - Plain data (see {@link jsonPieces}).
 * @param {string} [indent=""]
 * @returns {Promise<void>}
 */
export function writeJsonFile(file: string, value: any, indent?: string): Promise<void>;
/**
 * Read a JSON file. One that could be too long for a string is parsed while it's read.
 * @param {string} file
 * @returns {Promise<any>}
 */
export function readJsonFile(file: string): Promise<any>;
