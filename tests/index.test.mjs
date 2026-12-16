import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { auditIdentity, composeName, deriveTree, Os, parseFile, RaiFile, RaiPath } from "../dist/index.js";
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
