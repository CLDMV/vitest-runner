/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/build/build-subpackages.test.vitest.mjs
 *	@Date: 2027-01-01T15:19:46-08:00 (1798845586)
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
 * @fileoverview Stages @cldmv/vitest-runner-types into a scratch folder under tmp/ and checks what
 * it holds, its manifest, and what the runner's own package.json says about it.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assertPeerRange } from "../../scripts/build-subpackages.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const NAME = "@cldmv/vitest-runner-types";
const rootPackage = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));

let work;
let stage;

/** @param {string} dir */
const files = (dir) =>
	fs
		.readdirSync(dir, { recursive: true })
		.map((file) => String(file).split(path.sep).join("/"))
		.filter((file) => fs.statSync(path.join(dir, file)).isFile())
		.sort();

const read = (file) => fs.readFileSync(file, "utf8");

beforeAll(() => {
	fs.mkdirSync(path.join(ROOT, "tmp"), { recursive: true });
	work = fs.mkdtempSync(path.join(ROOT, "tmp", "subpackages-test-"));
	stage = path.join(work, "vitest-runner-types");
	const result = spawnSync(process.execPath, [path.join(ROOT, "scripts", "build-subpackages.mjs")], {
		encoding: "utf8",
		env: { ...process.env, SUBPACKAGES_OUT: work }
	});
	expect(result.status, result.stdout + result.stderr).toBe(0);
});

afterAll(() => {
	if (work) fs.rmSync(work, { recursive: true, force: true });
});

describe("staged @cldmv/vitest-runner-types", () => {
	it("holds the declarations, the README, the license and the manifest, and nothing else", () => {
		const declarations = ["index.d.mts", ...files(path.join(ROOT, "types", "src")).map((file) => `src/${file}`)];
		expect(files(stage)).toEqual(["LICENSE", "README.md", "package.json", ...declarations.map((file) => `types/${file}`)].sort());
		expect(read(path.join(stage, "LICENSE"))).toBe(read(path.join(ROOT, "LICENSE")));
		for (const file of declarations) {
			const committed = read(path.join(ROOT, "types", file));
			const staged = read(path.join(stage, "types", file));
			expect(staged, file).toBe(committed.replace("@Project: @cldmv/vitest-runner\n", `@Project: ${NAME}\n`));
			expect(staged, file).toContain(`@Project: ${NAME}\n`);
			expect(staged, file).not.toContain("sourceMappingURL");
		}
	});

	it("has a manifest built from the root, authored and computed fields", () => {
		const manifest = JSON.parse(read(path.join(stage, "package.json")));
		expect(manifest.name).toBe(NAME);
		expect(manifest.version).toBe(rootPackage.version);
		for (const field of ["license", "bugs", "homepage", "publishConfig", "type", "engines"]) {
			expect(manifest[field], field).toEqual(rootPackage[field]);
		}
		expect(manifest.repository).toEqual({ ...rootPackage.repository, directory: "packaging/vitest-runner-types" });
		expect(manifest.description).toBeTruthy();
		expect(manifest.keywords.length).toBeGreaterThan(0);
		// node10 module resolution reads this field, not `exports`.
		expect(manifest.types).toBe("./types/index.d.mts");
		expect(manifest.exports).toEqual({ ".": { types: "./types/index.d.mts" }, "./package.json": "./package.json" });
		expect(manifest.files).toEqual(["types/"]);
		// The declarations use chalk's and Node's types, so the package has to be able to resolve both.
		expect(manifest.dependencies).toEqual({ "@types/node": "*", chalk: rootPackage.dependencies.chalk });
		// A caret range, so that upgrading the runner alone doesn't leave a tree npm refuses to change.
		expect(manifest.peerDependencies).toEqual({ "@cldmv/vitest-runner": `^${rootPackage.version}` });
		expect(manifest.peerDependenciesMeta).toEqual({ "@cldmv/vitest-runner": { optional: true } });
	});

	it("is an optional peer of the runner, whose own types point at it", () => {
		expect(rootPackage.peerDependenciesMeta[NAME]).toEqual({ optional: true });
		expect(rootPackage.types).toBe("./types/stub/index.d.mts");
		expect(rootPackage.exports["."].types).toBe("./types/stub/index.d.mts");
		expect(rootPackage.exports["."]["vitest-runner-dev"].types).toBe("./types/index.d.mts");
		expect(rootPackage.files).toContain("types/stub/");
		expect(rootPackage.files).not.toContain("types/");
		expect(read(path.join(ROOT, "types", "stub", "index.d.mts"))).toContain(`export * from "${NAME}";`);
		expect(() => assertPeerRange(rootPackage, NAME)).not.toThrow();
	});

	it.each(["2.9.0", "3.0.0"])("accepts a range with an alternative for the major of %s", (version) => {
		expect(() => assertPeerRange({ version, peerDependencies: { [NAME]: "^2.0.0 || ^3.0.0" } }, NAME)).not.toThrow();
	});

	it.each(["1.4.0", "4.0.0"])("fails a range with no alternative for the major of %s", (version) => {
		expect(() => assertPeerRange({ version, peerDependencies: { [NAME]: "^2.0.0 || ^3.0.0" } }, NAME)).toThrow(/peer range/);
	});

	it("fails the build on a missing or wrong-major peer range", () => {
		expect(() => assertPeerRange({ version: "2.2.5" }, NAME)).toThrow(/no peerDependencies entry/);
		expect(() => assertPeerRange({ version: "3.0.0", peerDependencies: { [NAME]: "^2.0.0" } }, NAME)).toThrow(/use "\^3\.0\.0"/);
		expect(() => assertPeerRange({ version: "3.1.0", peerDependencies: { [NAME]: "^3.0.0" } }, NAME)).not.toThrow();
	});
});
