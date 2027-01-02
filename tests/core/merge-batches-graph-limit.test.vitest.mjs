/**
 *
 *	@Project: @cldmv/vitest-runner
 *	@Filename: tests/core/merge-batches-graph-limit.test.vitest.mjs
 *	@Date: 2027-01-02T01:23:50-08:00 (1798881830)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2027-01-02T01:50:37-08:00 (1798883437)
 *	-----
 *	@Copyright: Copyright (c) 2013-2027 Catalyzed Motivation Inc. All rights reserved.
 *	@License: Apache-2.0 (see LICENSE)
 *
 */

/**
 * @fileoverview The batched merge must not build one string from the module graphs of every
 * test file, and must recover when a bin of parts turns out too long for a string.
 *
 * A suite whose test files load modules under ids of their own (`x.mjs?instance=…`) has a
 * module graph that grows with every test file, so the union over all of them passes V8's max
 * string length however small each blob is. These tests run the reducer with a `flatted` whose
 * `stringify` refuses strings over a small limit, the way V8 refuses them over ~512M characters.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { resolveBin } from "@cldmv/vitest-runner";
import { EnvironmentModulesAccumulator, findVitestPackage, loadBlobLibraries, reduceBlobFiles } from "../../src/core/merge-batches.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, "../..");
const WORK = path.join(PKG_ROOT, "tmp", `merge-batches-graph-limit-tests-${process.pid}`);
const vitestPkg = findVitestPackage(resolveBin(PKG_ROOT, "vitest", "vitest"));
const flatted = createRequire(path.join(PKG_ROOT, "package.json"))("flatted");
const SPLIT = 64 * 1024;
/** @type {{ createCoverageMap: Function } | null} */
let libCoverage;

/** `flatted` with V8's string limit moved down to `limit` characters. */
const limitedFlatted = (limit) => ({
	parse: flatted.parse,
	stringify: (value) => {
		const text = flatted.stringify(value);
		if (text.length > limit) throw new RangeError("Invalid string length");
		return text;
	}
});

/** One test file's module graph: itself, a module every test file loads, and `own` modules only it loads. */
function testFileGraph(index, own) {
	const ids = [`/test/t${index}.mjs`, "/src/shared.mjs", ...Array.from({ length: own }, (_, i) => `/src/leaf-${i}.mjs?instance=${index}`)];
	const files = ids.map((id) => id.split("?")[0]);
	const idTable = [...new Set([...ids, ...files])];
	const at = (id) => idTable.indexOf(id);
	const modules = ids.map((id, i) => [at(id), at(files[i]), at(id), i === 0 ? ids.slice(1).map(at) : []]);
	return { p: { environments: { ssr: { idTable, modules } }, external: [[`/ext/${index}.mjs`, `file:///ext/${index}.mjs`]] } };
}

/** A graph as plain data that doesn't depend on id-table order: module id → file, url and sorted imports. */
function edgesOf(environmentModules) {
	const out = {};
	for (const [project, { environments }] of Object.entries(environmentModules)) {
		for (const [env, { idTable, modules }] of Object.entries(environments)) {
			for (const [id, file, url, imports] of modules) {
				out[`${project} ${env} ${idTable[id]}`] = {
					file: idTable[file],
					url: idTable[url],
					imports: imports.map((i) => idTable[i]).sort()
				};
			}
		}
	}
	return out;
}

/** The union of several blobs' graphs. */
function unionOf(graphs) {
	const acc = new EnvironmentModulesAccumulator();
	for (const graph of graphs) acc.add(graph);
	return acc.toJSON();
}

async function writeBlobs(name, blobs) {
	const dir = path.join(WORK, name);
	await fs.mkdir(dir, { recursive: true });
	const inputs = [];
	for (const [i, { files = [], errors = [], coverage, modules = {} }] of blobs.entries()) {
		const file = path.join(dir, `${String(i).padStart(3, "0")}.blob`);
		await fs.writeFile(file, flatted.stringify([vitestPkg.version, files, errors, coverage, 1, modules]));
		inputs.push(file);
	}
	return inputs;
}

const reduce = (name, inputs, opts) =>
	reduceBlobFiles({
		inputs,
		output: path.join(WORK, `${name}-merged.blob`),
		expectedVersion: vitestPkg.version,
		flatted,
		libCoverage,
		split: SPLIT,
		...opts
	});

const readBlobs = (files) => Promise.all(files.map(async (file) => flatted.parse(await fs.readFile(file, "utf-8"))));

beforeAll(async () => {
	await fs.mkdir(WORK, { recursive: true });
	libCoverage = (await loadBlobLibraries(vitestPkg.dir)).libCoverage;
});

afterAll(async () => {
	await fs.rm(WORK, { recursive: true, force: true });
});

describe("reduceBlobFiles — module graphs that grow with the number of test files", () => {
	it("spreads the graphs over several blobs, each restorable and under the cap", async () => {
		const graphs = Array.from({ length: 60 }, (_, i) => testFileGraph(i, 50));
		// A file every input covers, and one only this input does.
		const record = (file) => ({
			path: file,
			statementMap: Object.fromEntries(
				Array.from({ length: 20 }, (_, n) => [n, { start: { line: n + 1, column: 0 }, end: { line: n + 1, column: 9 } }])
			),
			fnMap: {},
			branchMap: {},
			s: Object.fromEntries(Array.from({ length: 20 }, (_, n) => [n, n % 3])),
			f: {},
			b: {}
		});
		const coverage = (i) => ({ "/src/shared.mjs": record("/src/shared.mjs"), [`/src/own-${i}.mjs`]: record(`/src/own-${i}.mjs`) });
		const inputs = await writeBlobs(
			"graphs",
			graphs.map((modules, i) => ({
				files: [{ filepath: `/test/t${i}.mjs` }],
				errors: [{ message: `error ${i}` }],
				coverage: coverage(i),
				modules
			}))
		);
		expect(flatted.stringify(unionOf(graphs)).length).toBeGreaterThan(2 * SPLIT);

		const { outputs } = await reduce("graphs", inputs, { flatted: limitedFlatted(2 * SPLIT) });

		const blobs = await readBlobs(outputs);
		for (const file of outputs) expect((await fs.readFile(file, "utf-8")).length).toBeLessThanOrEqual(SPLIT);
		// Far fewer blobs than inputs: the graphs are still merged, up to the cap.
		expect(outputs.length).toBeLessThan(graphs.length / 3);

		// vitest looks every imported id up in the same blob's module list.
		for (const blob of blobs) {
			for (const { environments } of Object.values(blob[5])) {
				for (const { modules } of Object.values(environments)) {
					const listed = new Set(modules.map(([id]) => id));
					expect(modules.flatMap(([, , , imports]) => imports).filter((id) => !listed.has(id))).toEqual([]);
				}
			}
		}

		// Nothing is lost: graphs, externals, test files, time and coverage match a merge with no cap.
		const [whole] = await readBlobs((await reduce("graphs-whole", inputs, { split: 0 })).outputs);
		const union = unionOf(blobs.map((blob) => blob[5]));
		expect(edgesOf(union)).toEqual(edgesOf(whole[5]));
		expect(union.p.external.sort()).toEqual(whole[5].p.external.sort());
		expect(blobs.flatMap((blob) => blob[1].map((file) => file.filepath)).sort()).toEqual(whole[1].map((file) => file.filepath).sort());
		expect(blobs.reduce((sum, blob) => sum + blob[4], 0)).toBe(whole[4]);
		expect(blobs.flatMap((blob) => blob[2].map((error) => error.message)).sort()).toEqual(whole[2].map((error) => error.message).sort());
		const maps = blobs.map((blob) => blob[3]).filter(Boolean);
		expect(maps.length).toBeGreaterThan(1);
		const sources = maps.flatMap((map) => Object.keys(map));
		expect(new Set(sources).size).toBe(sources.length);
		expect(Object.assign({}, ...maps)).toEqual(whole[3]);
	});

	it("keeps one graph while the union fits, and repeated modules don't count twice", async () => {
		// Together the inputs are far over the cap, but they all carry the same graph.
		const modules = testFileGraph(0, 50);
		const inputs = await writeBlobs(
			"same-graph",
			Array.from({ length: 40 }, () => ({ modules }))
		);
		const { outputs } = await reduce("same-graph", inputs);
		expect(outputs).toHaveLength(1);
		const [blob] = await readBlobs(outputs);
		expect(blob[5]).toEqual(unionOf([modules]));
	});

	it("unions the graphs that end up on the same blob", async () => {
		// The size a graph is given while merging is an upper bound, so graphs kept apart can still fit together.
		const graphs = Array.from({ length: 2 }, (_, i) => testFileGraph(i, 50));
		const measured = graphs.reduce((sum, graph) => sum + flatted.stringify(graph).length, 0);
		const inputs = await writeBlobs(
			"shared-bin",
			graphs.map((modules) => ({ modules }))
		);
		let calls = 0;
		const counting = {
			parse: flatted.parse,
			stringify: (value) => {
				calls++;
				return flatted.stringify(value);
			}
		};
		const { outputs } = await reduce("shared-bin", inputs, { split: Math.ceil((measured * 1.02) / 0.75), flatted: counting });
		expect(outputs).toHaveLength(1);
		// Both graphs measured apart, then the one blob.
		expect(calls).toBe(3);
		const [blob] = await readBlobs(outputs);
		expect(edgesOf(blob[5])).toEqual(edgesOf(unionOf(graphs)));
	});
});

describe("EnvironmentModulesAccumulator — the size it keeps count of", () => {
	/** A graph of `ids`, each importing the next one. */
	const chain = (ids) => ({ idTable: ids, modules: ids.map((_, i) => [i, i, i, i + 1 < ids.length ? [i + 1] : []]) });
	/** A graph of `count` modules whose id, file and url all differ. */
	const apart = (count) => ({
		idTable: Array.from({ length: count }, (_, i) => [`m${i}?`, `m${i}`, `/m${i}`]).flat(),
		modules: Array.from({ length: count }, (_, i) => [3 * i, 3 * i + 1, 3 * i + 2, []])
	});
	const ids = (prefix, count) => Array.from({ length: count }, (_, i) => `${prefix}${i}.mjs`);
	const project = (environments, external = []) => ({ environments, external });

	/** Add every input, checking the count against the real size after each. */
	function check(inputs) {
		const acc = new EnvironmentModulesAccumulator();
		for (const input of inputs) {
			expect(acc.tryAdd(input, Infinity)).toBe(true);
			expect(flatted.stringify(acc.toJSON()).length).toBeLessThanOrEqual(acc.chars);
		}
		return { counted: acc.chars, real: flatted.stringify(acc.toJSON()).length };
	}

	it.each([
		["one environment", [{ p: project({ ssr: chain(ids("/src/long/path/to/", 2000)) }) }]],
		[
			"the same ids in another environment or project later on",
			Array.from({ length: 30 }, (_, n) => ({ [`p${n}`]: project({ ssr: chain(ids("/m", 500)) }) }))
		],
		[
			"the same ids again in a project that was empty at first",
			Array.from({ length: 30 }, (_, n) =>
				Object.fromEntries(Array.from({ length: 30 }, (_, p) => [`p${p}`, project({ ssr: apart(p === n ? 2000 : 0) })]))
			)
		],
		["quotes, backslashes, control characters and non-ASCII", [{ 'p"\\': project({ "é\n": chain(ids('\0virtual:"\\ü\t', 500)) }) }]],
		["an id that's mostly escapes", [{ p: project({ ssr: chain(['"\\\n\0'.repeat(200)]) }) }]],
		[
			"externals, and a known one with a new value",
			[
				{ p: project({}, [["a", "b"]]) },
				{ p: project({}, [["a", "x".repeat(5000)]]) },
				{
					p: project(
						{},
						ids("/ext/", 300).map((id) => [id, `file://${id}`])
					)
				}
			]
		]
	])("is never below the real size: %s", (_, inputs) => {
		check(inputs);
	});

	it("counts a string once when several environments of one input use it", () => {
		const graph = chain(ids(`/src/${"deep/".repeat(40)}`, 1000));
		const { counted, real } = check([{ p: project({ a: graph, b: graph, c: graph, d: graph }) }]);
		expect(counted).toBeLessThan(real * 1.6);
	});
});

describe("reduceBlobFiles — a bin too long for a string", () => {
	const records = (count) => Array.from({ length: count }, (_, i) => `t${i}`);

	it("is packed again into smaller bins instead of failing the merge", async () => {
		// Tiny records weigh several times more together than measured one by one.
		const files = records(20_000);
		const inputs = await writeBlobs("bin", [{ files }]);
		const { outputs } = await reduce("bin", inputs, { flatted: limitedFlatted(SPLIT) });
		const blobs = await readBlobs(outputs);
		expect(blobs.flatMap((blob) => blob[1]).sort()).toEqual([...files].sort());
	});

	it("is packed again when the inputs looked small enough for one blob", async () => {
		const files = records(3_000);
		const inputs = await writeBlobs("small-inputs", [{ files }]);
		const chars = (await fs.readFile(inputs[0], "utf-8")).length;
		const { outputs } = await reduce("small-inputs", inputs, { split: chars * 2, flatted: limitedFlatted(chars - 1) });
		expect(outputs.length).toBeGreaterThan(1);
		const blobs = await readBlobs(outputs);
		expect(blobs.flatMap((blob) => blob[1]).sort()).toEqual([...files].sort());
	});

	it("still fails when a single part doesn't fit in a string", async () => {
		const inputs = await writeBlobs("one-part", [{ files: [{ name: "x".repeat(1000) }] }]);
		const chars = flatted.stringify({ name: "x".repeat(1000) }).length;
		await expect(reduce("one-part", inputs, { split: 4096, flatted: limitedFlatted(chars) })).rejects.toThrow("Invalid string length");
	});

	it("passes on any other serialization error", async () => {
		const inputs = await writeBlobs("other-error", [{ files: [{ name: "a" }] }]);
		const broken = {
			parse: flatted.parse,
			stringify: () => {
				throw new RangeError("Maximum call stack size exceeded");
			}
		};
		await expect(reduce("other-error", inputs, { flatted: broken })).rejects.toThrow("Maximum call stack size exceeded");
	});
});
