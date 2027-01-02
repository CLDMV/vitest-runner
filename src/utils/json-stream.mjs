/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: src/utils/json-stream.mjs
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
 * @fileoverview JSON files of any size: V8 refuses strings longer than about 512M
 * characters, so a bigger document can't go through one `JSON.stringify` or one
 * `JSON.parse`.
 * @module vitest-runner/src/utils/json-stream
 */

import { Buffer, constants } from "node:buffer";
import fs from "node:fs/promises";
import { StringDecoder } from "node:string_decoder";

/** Characters collected before they are written, and bytes read at a time. */
const CHUNK = 1 << 20;

/** Items of a list that go into one piece. */
const SLICE = 4096;

/** The longest string the piecewise reader takes, in characters. */
const MAX_TOKEN = 1 << 26;

/** Different strings remembered while reading; a `Map` can't hold more than 2^24. */
const MAX_KNOWN_STRINGS = 1 << 23;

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
export function* jsonPieces(value, indent = "", margin = "\n") {
	if (value === null || typeof value !== "object") {
		yield JSON.stringify(value);
		return;
	}
	const list = Array.isArray(value);
	const inner = margin + indent;
	if (list && value.length && value.every((item) => item === null || typeof item !== "object")) {
		const lead = indent && inner;
		for (let i = 0; i < value.length; i += SLICE) {
			const items = value.slice(i, i + SLICE).map((item) => lead + JSON.stringify(item));
			yield (i ? "," : "[") + items.join(",");
		}
		yield (indent && margin) + "]";
		return;
	}
	let first = true;
	for (const key of list ? value.keys() : Object.keys(value)) {
		const item = value[key];
		if (!list && item === undefined) continue;
		const lead = (first ? (list ? "[" : "{") : ",") + (indent && inner) + (list ? "" : JSON.stringify(key) + (indent ? ": " : ":"));
		first = false;
		if (item === null || typeof item !== "object") yield lead + JSON.stringify(item);
		else {
			yield lead;
			yield* jsonPieces(item, indent, inner);
		}
	}
	if (first) yield list ? "[]" : "{}";
	else yield (indent && margin) + (list ? "]" : "}");
}

/**
 * Write a JSON file, with a line break at the end.
 * @param {string} file
 * @param {any} value - Plain data (see {@link jsonPieces}).
 * @param {string} [indent=""]
 * @returns {Promise<void>}
 */
export async function writeJsonFile(file, value, indent = "") {
	const handle = await fs.open(file, "w");
	try {
		let text = "";
		for (const piece of jsonPieces(value, indent)) {
			text += piece;
			if (text.length < CHUNK) continue;
			await handle.writeFile(text, "utf-8");
			text = "";
		}
		await handle.writeFile(`${text}\n`, "utf-8");
	} finally {
		await handle.close();
	}
}

/**
 * Parses a JSON document fed to it in chunks. Gives the values `JSON.parse`
 * gives and refuses what it refuses, and also a string longer than MAX_TOKEN.
 * Equal strings are kept once, which keeps an index with inline paths small in
 * memory. That can't be seen from outside, so no test covers it.
 */
class JsonChunkParser {
	/** @type {Array<{ value: any, list: boolean, key?: string }>} The containers that are still open. */
	#open = [];
	/** What may come next: a value, a key, a colon, a comma (or the closing bracket), or nothing more. */
	#expect = "value";
	/** Whether the container that was just opened may close right away. */
	#empty = false;
	/** @type {any} */
	#result;
	/** The start of a string, number or literal that goes on in the next chunk. */
	#rest = "";
	/** How much of `#rest` was already searched for the end of its string. */
	#searched = 0;
	/** @type {Map<string, string>} */
	#strings = new Map();

	/** @param {string} what */
	#fail(what) {
		return new SyntaxError(`Unexpected ${what} in JSON`);
	}

	/** @param {any} value */
	#add(value) {
		const top = this.#open.at(-1);
		if (!top) this.#result = value;
		else if (top.list) top.value.push(value);
		// As JSON.parse does it: "__proto__" is an ordinary property.
		else if (top.key === "__proto__")
			Object.defineProperty(top.value, top.key, { value, writable: true, enumerable: true, configurable: true });
		else top.value[/** @type {string} */ (top.key)] = value;
	}

	/** After a complete value. */
	#next() {
		this.#empty = false;
		this.#expect = this.#open.length ? "comma" : "end";
	}

	/** @param {string} text - A string, number or literal. */
	#scalar(text) {
		let value = JSON.parse(text);
		if (typeof value === "string") {
			const known = this.#strings.get(value);
			if (known !== undefined) value = known;
			else if (this.#strings.size < MAX_KNOWN_STRINGS) this.#strings.set(value, value);
		}
		if (this.#expect === "key" && typeof value === "string") {
			/** @type {any} */ (this.#open.at(-1)).key = value;
			this.#empty = false;
			this.#expect = "colon";
		} else if (this.#expect === "value") {
			this.#add(value);
			this.#next();
		} else throw this.#fail(text.length > 40 ? `${text.slice(0, 40)}…` : text);
	}

	/** @param {string} char */
	#punctuation(char) {
		const top = this.#open.at(-1);
		if (char === "{" || char === "[") {
			if (this.#expect !== "value") throw this.#fail(char);
			const list = char === "[";
			const value = list ? [] : {};
			this.#add(value);
			this.#open.push({ value, list });
			this.#expect = list ? "value" : "key";
			this.#empty = true;
		} else if (char === "}" || char === "]") {
			if (!top || top.list !== (char === "]") || !(this.#expect === "comma" || this.#empty)) throw this.#fail(char);
			this.#open.pop();
			this.#next();
		} else if (char === ":" && this.#expect === "colon") {
			this.#expect = "value";
		} else if (char === "," && this.#expect === "comma") {
			this.#expect = top?.list ? "value" : "key";
		} else throw this.#fail(char);
	}

	/**
	 * Where the string that starts at `at` ends, or -1 when it goes on in the next chunk.
	 * @param {string} text
	 * @param {number} at
	 * @param {number} from - Where to start looking.
	 * @returns {number}
	 */
	#stringEnd(text, at, from) {
		for (let quote = text.indexOf('"', from); quote !== -1; quote = text.indexOf('"', quote + 1)) {
			let before = quote;
			while (before - 1 > at && text[before - 1] === "\\") before--;
			// An even number of backslashes escape each other, not the quote.
			if ((quote - before) % 2 === 0) return quote + 1;
		}
		return -1;
	}

	/**
	 * @param {string} chunk
	 * @param {boolean} [last=false] - Whether this is the end of the document.
	 */
	write(chunk, last = false) {
		const text = this.#rest + chunk;
		const token = /[ \t\r\n]+|([{}[\]:,])|[^ \t\r\n{}[\]:,"]+/gy;
		let searched = this.#searched;
		this.#searched = 0;
		let at = 0;
		while (at < text.length) {
			let end;
			if (text[at] === '"') {
				end = this.#stringEnd(text, at, at + Math.max(searched, 1));
				searched = 0;
				if (end === -1) {
					this.#searched = text.length - at;
					break;
				}
				this.#scalar(text.slice(at, end));
			} else {
				token.lastIndex = at;
				const match = /** @type {RegExpExecArray} */ (token.exec(text));
				end = token.lastIndex;
				if (match[1]) this.#punctuation(match[1]);
				else if (!" \t\r\n".includes(match[0][0])) {
					// A number or literal at the very end may go on in the next chunk.
					if (end === text.length && !last) break;
					this.#scalar(match[0]);
				}
			}
			at = end;
		}
		this.#rest = text.slice(at);
		if (this.#rest.length > MAX_TOKEN) throw new SyntaxError("Unterminated or too long string in JSON");
		if (last && (this.#rest || this.#expect !== "end")) throw new SyntaxError("Unexpected end of JSON input");
	}

	/** The parsed document, once it was written to the end. */
	get result() {
		return this.#result;
	}
}

/**
 * Read a JSON file. One that could be too long for a string is parsed while it's read.
 * @param {string} file
 * @returns {Promise<any>}
 */
export async function readJsonFile(file) {
	const handle = await fs.open(file);
	try {
		// A UTF-8 file never has more characters than bytes.
		if ((await handle.stat()).size <= constants.MAX_STRING_LENGTH) return JSON.parse(await handle.readFile("utf-8"));
		const parser = new JsonChunkParser();
		const decoder = new StringDecoder("utf-8");
		const buffer = Buffer.allocUnsafe(CHUNK);
		let read;
		while ((read = (await handle.read(buffer, 0, CHUNK)).bytesRead)) parser.write(decoder.write(buffer.subarray(0, read)));
		parser.write(decoder.end(), true);
		return parser.result;
	} finally {
		await handle.close();
	}
}
