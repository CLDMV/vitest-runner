/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/types/consumer.test.vitest.mjs
 *	@Date: 2027-01-01T15:22:05-08:00 (1798845725)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2027-01-01T15:33:34-08:00 (1798846414)
 *	-----
 *	@Copyright: Copyright (c) 2013-2027 Catalyzed Motivation Inc. All rights reserved.
 *	@License: Apache-2.0 (see LICENSE)
 *
 */

/**
 * @fileoverview Type-checks a small TypeScript consumer against the packed packages.
 *
 * Runs only under `npm run test:types`, after `npm run build:subpackages`. The consumer lives under
 * the OS temp folder and has its own package.json, so that "@cldmv/vitest-runner" can't resolve to
 * this repository.
 *
 * The types package's own dependencies are linked inside its folder only, as a strict layout such as
 * pnpm's does, and the consumer neither lists nor uses Node's types itself.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const STAGE = path.join(ROOT, "dist-packages", "vitest-runner-types");

const CONSUMER = `import { run, formatDuration } from "@cldmv/vitest-runner";

const text: string = formatDuration(65000);
const result: Promise<number | object> = run({ cwd: ".", testPatterns: [text] });

// @ts-expect-error formatDuration takes a number, which \`any\` would not enforce
formatDuration("65000");
// @ts-expect-error run needs its options object, which \`any\` would not enforce
run(42);

export { result };
`;

let work;
let consumer;

/** @param {string} name */
const installed = (name) => path.join(consumer, "node_modules", "@cldmv", name);

/**
 * Pack a package folder and unpack the tarball where npm would install it.
 *
 * @param {string} from
 * @param {string} name
 */
const install = (from, name) => {
	// The file is read from the folder: the shape of `npm pack --json` differs between npm versions.
	const packed = fs.mkdtempSync(path.join(work, "pack-"));
	execFileSync("npm", ["pack", "--ignore-scripts", "--pack-destination", packed], { cwd: from, stdio: "pipe" });
	const tarball = path.join(packed, fs.readdirSync(packed)[0]);
	const target = installed(name);
	fs.rmSync(target, { recursive: true, force: true });
	fs.mkdirSync(target, { recursive: true });
	execFileSync("tar", ["-xzf", tarball, "-C", target, "--strip-components=1"]);
};

/** Install the staged types package with its dependencies nested inside it. */
const installTypes = () => {
	install(STAGE, "vitest-runner-types");
	const { dependencies } = JSON.parse(fs.readFileSync(path.join(STAGE, "package.json"), "utf8"));
	for (const name of Object.keys(dependencies)) {
		const link = path.join(installed("vitest-runner-types"), "node_modules", name);
		fs.mkdirSync(path.dirname(link), { recursive: true });
		fs.symlinkSync(path.join(ROOT, "node_modules", name), link, "junction");
	}
};

/**
 * @param {boolean} skipLibCheck
 * @param {{ module: string, moduleResolution?: string, file: string }} [mode]
 */
const typeCheck = (skipLibCheck, { module, moduleResolution, file } = { module: "NodeNext", file: "consumer.mts" }) => {
	fs.writeFileSync(path.join(consumer, file), CONSUMER);
	fs.writeFileSync(
		path.join(consumer, "tsconfig.json"),
		JSON.stringify({
			compilerOptions: { module, moduleResolution, target: "ES2022", strict: true, noEmit: true, skipLibCheck },
			files: [file]
		})
	);
	const tsc = createRequire(path.join(ROOT, "package.json")).resolve("typescript/bin/tsc");
	const result = spawnSync(process.execPath, [tsc, "-p", "tsconfig.json", "--pretty", "false"], { cwd: consumer, encoding: "utf8" });
	return { status: result.status, output: result.stdout + result.stderr };
};

describe.runIf(import.meta.env.MODE === "types")("a TypeScript consumer of the packed packages", () => {
	beforeAll(() => {
		expect(fs.existsSync(STAGE), "run `npm run build:subpackages` first").toBe(true);
		work = fs.mkdtempSync(path.join(os.tmpdir(), "vr-types-"));
		consumer = path.join(work, "consumer");
		fs.mkdirSync(consumer, { recursive: true });
		fs.writeFileSync(path.join(consumer, "package.json"), JSON.stringify({ name: "types-consumer", private: true, type: "module" }));
		install(ROOT, "vitest-runner");
	}, 120_000);

	afterAll(() => {
		if (work) fs.rmSync(work, { recursive: true, force: true });
	});

	it("is told which package is missing without the types package", () => {
		const { status, output } = typeCheck(false);
		expect(status, output).not.toBe(0);
		expect(output).toContain("error TS2307: Cannot find module '@cldmv/vitest-runner-types'");
	}, 120_000);

	it("with skipLibCheck, sees the imports as not exported instead", () => {
		const { status, output } = typeCheck(true);
		expect(status, output).not.toBe(0);
		expect(output).toContain(`error TS2305: Module '"@cldmv/vitest-runner"' has no exported member 'run'`);
		expect(output).not.toContain("TS2307");
	}, 120_000);

	it.each([false, true])("compiles against real types with the types package (skipLibCheck %s)", (skipLibCheck) => {
		installTypes();
		const { status, output } = typeCheck(skipLibCheck);
		expect(output).toBe("");
		expect(status).toBe(0);
	}, 120_000);

	it("compiles under node10 module resolution", () => {
		installTypes();
		const { status, output } = typeCheck(true, { module: "commonjs", moduleResolution: "node10", file: "consumer.ts" });
		expect(output).toBe("");
		expect(status).toBe(0);
	}, 120_000);

	it("needs the reference to Node's types in the root declaration", () => {
		installTypes();
		const root = path.join(installed("vitest-runner-types"), "types", "index.d.mts");
		const text = fs.readFileSync(root, "utf8");
		expect(text).toContain('/// <reference types="node" />\n');
		fs.writeFileSync(root, text.replace('/// <reference types="node" />\n', ""));
		const { status, output } = typeCheck(false);
		expect(status, output).not.toBe(0);
		expect(output).toContain("Cannot find namespace 'NodeJS'");
	}, 120_000);

	it("needs the dependency on Node's types", () => {
		installTypes();
		fs.rmSync(path.join(installed("vitest-runner-types"), "node_modules", "@types", "node"), { recursive: true });
		const { status, output } = typeCheck(false);
		expect(status, output).not.toBe(0);
		expect(output).toContain("Cannot find type definition file for 'node'");
	}, 120_000);
});
