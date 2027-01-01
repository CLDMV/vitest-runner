/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: scripts/build-subpackages.mjs
 *	@Date: 2027-01-01T15:20:25-08:00 (1798845625)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2027-01-01T15:33:33-08:00 (1798846413)
 *	-----
 *	@Copyright: Copyright (c) 2013-2027 Catalyzed Motivation Inc. All rights reserved.
 *	@License: Apache-2.0 (see LICENSE)
 *
 */

/**
 * @fileoverview Stages the optional @cldmv/vitest-runner-types package under
 * dist-packages/vitest-runner-types/. Nothing is published from here.
 *
 * The package is the repository's declarations, each header naming this package: the hand-written
 * types/index.d.mts and the generated types/src/ (run `npm run types:build` first when src/ has
 * changed).
 *
 * Its package.json has three layers, computed over authored over inherited:
 *   - inherited: the legal and project fields of the root package.json.
 *   - authored:  description and keywords from packaging/vitest-runner-types/package.json.
 *   - computed:  name, version, types, exports, files, dependencies, peers and repository.directory.
 *
 * SUBPACKAGES_OUT stages somewhere other than dist-packages/.
 */
import { cpSync, copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const FOLDER = "vitest-runner-types";
const INHERITED = ["license", "author", "repository", "bugs", "homepage", "publishConfig", "type", "engines"];

const root = fileURLToPath(new URL("..", import.meta.url));
const packaging = path.join(root, "packaging", FOLDER);

const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));

/**
 * The runner names the types package as an optional peer, and that package is published at the
 * runner's own version. Fail the build when the range is missing or none of its `||` alternatives
 * is for that major.
 *
 * @param {{ version: string, peerDependencies?: Record<string, string> }} core The root package.json.
 * @param {string} name The types package's name.
 */
export function assertPeerRange(core, name) {
	const range = core.peerDependencies?.[name];
	if (!range) throw new Error(`package.json has no peerDependencies entry for ${name}`);
	const major = core.version.split(".")[0];
	if (!range.split("||").some((alternative) => alternative.replace(/^\D*/, "").split(".")[0] === major)) {
		throw new Error(`package.json's peer range for ${name} is "${range}", but the version is ${core.version}: use "^${major}.0.0"`);
	}
}

/**
 * Copy the declarations, renaming the project in each file header.
 *
 * @param {string} stage Root of the staged package.
 * @param {{ name: string }} core The root package.json.
 * @param {string} name The types package's name.
 * @returns {string} The text of every staged declaration.
 */
function stageDeclarations(stage, core, name) {
	const types = path.join(stage, "types");
	mkdirSync(types, { recursive: true });
	copyFileSync(path.join(root, "types", "index.d.mts"), path.join(types, "index.d.mts"));
	cpSync(path.join(root, "types", "src"), path.join(types, "src"), { recursive: true });

	const project = `@Project: ${core.name}\n`;
	return readdirSync(types, { recursive: true })
		.map(String)
		.filter((file) => file.endsWith(".d.mts"))
		.map((file) => {
			const staged = path.join(types, file);
			const text = readFileSync(staged, "utf8");
			if (!text.includes(project)) throw new Error(`types/${file} has no file header naming ${core.name}`);
			const renamed = text.replace(project, `@Project: ${name}\n`);
			writeFileSync(staged, renamed);
			return renamed;
		})
		.join("\n");
}

function main() {
	const core = readJson(path.join(root, "package.json"));
	const name = `${core.name.split("/")[0]}/${FOLDER}`;
	assertPeerRange(core, name);

	const stage = path.join(path.resolve(process.env.SUBPACKAGES_OUT || path.join(root, "dist-packages")), FOLDER);
	rmSync(stage, { recursive: true, force: true });
	const declarations = stageDeclarations(stage, core, name);

	const { description, keywords } = readJson(path.join(packaging, "package.json"));
	const inherited = Object.fromEntries(INHERITED.filter((field) => field in core).map((field) => [field, core[field]]));
	// The declarations use Node's types, and import types from some of the runner's dependencies
	// (chalk). The types package has to name them itself, or a strict node_modules layout such as
	// pnpm's can't resolve them.
	const dependencies = {
		"@types/node": "*",
		...Object.fromEntries(
			Object.entries(core.dependencies).filter(
				([dependency]) => declarations.includes(`import("${dependency}")`) || declarations.includes(`from "${dependency}"`)
			)
		)
	};
	const manifest = {
		name,
		version: core.version,
		description,
		keywords,
		...inherited,
		repository: { ...core.repository, directory: `packaging/${FOLDER}` },
		// For node10 module resolution, which doesn't read `exports`.
		types: "./types/index.d.mts",
		exports: { ".": { types: "./types/index.d.mts" }, "./package.json": "./package.json" },
		files: ["types/"],
		dependencies,
		// A range, so that a runner upgraded on its own doesn't make npm refuse later installs.
		peerDependencies: { [core.name]: `^${core.version}` },
		peerDependenciesMeta: { [core.name]: { optional: true } }
	};
	writeFileSync(path.join(stage, "package.json"), `${JSON.stringify(manifest, null, "\t")}\n`);
	copyFileSync(path.join(packaging, "README.md"), path.join(stage, "README.md"));
	copyFileSync(path.join(root, "LICENSE"), path.join(stage, "LICENSE"));

	console.log(`staged ${name}@${core.version} in ${stage}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
