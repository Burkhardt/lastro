import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";
import * as root from "@raikeep/lastro";
import * as naming from "@raikeep/lastro/naming";

test("browser naming has only local ESM dependencies, including re-exports", () => {
	const seen = new Set();
	function visit(url) {
		if (seen.has(url.href)) return;
		seen.add(url.href);
		const source = readFileSync(url, "utf8");
		const { importedFiles } = ts.preProcessFile(source, true, true);
		for (const { fileName } of importedFiles) {
			assert.match(fileName, /^\.\/.+\.js$/, url.pathname + " imports " + fileName);
			visit(new URL(fileName, url));
		}
	}
	visit(new URL(import.meta.resolve("@raikeep/lastro/naming")));
});

test("browser and root share storage IDs, filename logic and album helpers", () => {
	const expected = ["auditIdentity", "composeName", "deriveTree", "itemId", "parseFile", "segment",
		"compactShowToAlbum8", "extractTrailingVnr", "formatVnr", "resolveNextVnr"];
	assert.deepEqual(Object.keys(naming).sort(), expected.sort());
	for (const key of expected) assert.equal(naming[key], root[key]);
	const id = naming.itemId("RBVista26_201");
	assert.equal(naming.deriveTree(id).relativeDir + "/" + naming.composeName(id, -1, "Short", "mp4"),
		"RBVista2/RBVista26_/RBVista26_201_Short.mp4");
	assert.equal(naming.deriveTree("Westvi2602").relativeDir, "Westvi26/Westvi2602");
});
