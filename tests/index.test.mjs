import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ImageTreeFile, ItemTreePath, auditIdentity, composeName, deriveTree, Os, parseFile, RaiFile, RaiPath } from "../dist/index.js";
const cases = JSON.parse(readFileSync(new URL("./golden.json", import.meta.url)));
test("native ItemTree fixtures", () => {
	for (const [id, top, sub] of cases.trees) assert.equal(deriveTree(id).relativeDir, top + "/" + sub);
	for (const [file, itemId, imageNumber, nameExt, ext] of cases.files) {
		assert.deepEqual(parseFile(file), { itemId, imageNumber, nameExt, ext, convention: "Structured" });
		assert.equal(composeName(itemId, imageNumber, nameExt, ext), file);
	}
	for (const bad of cases.invalid) assert.throws(() => deriveTree(bad));
	assert.equal(auditIdentity("Show_201").ambiguous, true);
	assert.equal(auditIdentity("Show_201", "Show_201").candidates[0].subdir, "Show_201");
});
test("explicit image homes reject invalid rendering and extension tokens", () => {
	const home = new ItemTreePath(new RaiPath(tmpdir()), "RBVista26_201");
	for (const [rendering, ext] of cases.invalidRenditions) {
		assert.throws(() => ImageTreeFile.rendition(home, rendering, ext));
	}
	assert.equal(ImageTreeFile.rendition(home, "Cafe\u0301_1-A", "jpg").filename, "RBVista26_201_Café_1-A.jpg");
});

test("configured roles are read without changes", () => {
	const c = Os.Config;
	for (const role of ["TestDataCloud", "LiveMediaCloud", "TestMediaCloud"]) {
		assert.equal(Os[role], c[role] ?? null);
	}
	if (c.LiveDataCloud || c.DefaultCloudOrder?.length) {
		assert.equal(Os.LiveDataCloud, c.LiveDataCloud ?? c.DefaultCloudOrder[0]);
	}
});
test("durable creation refuses replacement", () => {
	const tmp = mkdtempSync(join(tmpdir(), "lastro-"));
	try {
		const f = new RaiFile(new RaiPath(tmp), "sample");
		f.writeNewDurable("original");
		assert.throws(() => f.writeNewDurable("other"));
		assert.equal(readFileSync(f.fullName, "utf8"), "original");
	} finally {
		rmSync(tmp, { recursive: true });
	}
});
test("failed replacement preserves the previous snapshot and removes staging files", async () => {
	const { TextFile } = await import("../dist/index.js");
	const { readdirSync } = await import("node:fs");
	const tmp = mkdtempSync(join(tmpdir(), "lastro-"));
	try {
		const file = new TextFile(new RaiPath(tmp), "snapshot.txt");
		file.writeAllText("first");
		assert.throws(() => file.writeAllText(null));
		assert.equal(file.readAllText(), "first");
		file.writeAllText("second");
		assert.equal(file.readAllText(), "second");
		assert.deepEqual(readdirSync(tmp), ["snapshot.txt"]);
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
});

test("CR103 keeps the chosen storage identity separate from filename parsing", () => {
	const root = new RaiPath(tmpdir());
	for (const [id, rendering, ext, relative] of cases.renditions) {
		const home = new ItemTreePath(root, id);
		for (const file of [ImageTreeFile.rendition(home, rendering, ext),
			new ImageTreeFile(home, composeName(id, -1, rendering, ext))]) {
			assert.equal(file.itemId, id);
			assert.equal(file.storageItemId, id);
			assert.equal(file.nameExt, rendering);
			assert.equal(file.imageNumber, -1);
			assert.equal(file.fullName, join(root.fullPath, relative));
		}
	}
});

test("opaque IDs and numeric renderings do not become image numbers", () => {
	const tree = new ItemTreePath(new RaiPath(tmpdir()), "Show_201");
	for (const number of [-1, 7]) {
		const file = ImageTreeFile.rendition(tree, "123_Poster", "jpg", number);
		assert.equal(file.itemId, "Show_201");
		assert.equal(file.imageNumber, number);
		assert.equal(file.nameExt, "123_Poster");
		assert.equal(file.filename, number < 0 ? "Show_201_123_Poster.jpg" : "Show_201_007_123_Poster.jpg");
	}
	assert.equal(new ImageTreeFile(tree, "Show_201_007_Poster.jpg").imageNumber, 7);
	assert.equal(parseFile("Show_201_Concert.mp4").itemId, "Show");
});

test("ItemId preserves opaque text and tree-specific normalization stays local", async () => {
	const {itemId} = await import("../dist/index.js");
	for (const bad of ["", "  ", null, 7]) assert.throws(() => itemId(bad), TypeError);
	assert.equal(itemId("Cafe\u0301"), "Cafe\u0301");
	assert.equal(deriveTree("Cafe\u0301").storageItemId, "Café");
	assert.equal(parseFile("RBVist2601_Poster.jpg").itemId, "RBVist2601");
});

for (const [role, domain, tree, relative] of cases.cloudTrees) {
	test("media tree layout for " + role, (t) => {
		const provider = Os.Config[role];
		if (!provider) return t.skip("No configured " + role);
		const expected = join(Os.CloudRoot(provider).fullPath, relative);
		assert.equal(Os.mediaTreeRoot(provider, tree, domain).fullPath, expected);
		if (role.includes("Media")) assert.equal(Os.mediaTreeRoot(provider, tree).fullPath, expected);
		else assert.throws(() => Os.mediaTreeRoot(provider, tree));
		assert.throws(() => Os.mediaTreeRoot(provider, "../escape", domain));
	});
}
