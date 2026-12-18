import { test } from "node:test";
import assert from "node:assert/strict";
import { compactShowToAlbum8, extractTrailingVnr, formatVnr, resolveNextVnr } from "../dist/index.js";

test("Album8 keeps the year when shortening a show", () => {
	for (const [show, id] of [["RBVista26", "RBVist26"], ["West view-26", "Westvi26"],
		["ABCDEFGHI", "ABCDEFGH"], ["Live", "Live"], ["!?", "Album000"]]) {
		assert.equal(compactShowToAlbum8(show), id);
	}
});

test("Vnr extraction preserves legacy tails and formatting never produces 00", () => {
	assert.equal(extractTrailingVnr("RBVista26_201"), "01");
	assert.equal(extractTrailingVnr("Show00"), "00");
	assert.equal(extractTrailingVnr("Show1"), undefined);
	assert.equal(extractTrailingVnr("Show01x"), undefined);
	assert.deepEqual([0, 1, 9, 99, 100, 201, -3, 3.9].map(formatVnr),
		["01", "01", "09", "99", "01", "01", "03", "03"]);
});

test("Vnr allocation consumes one iterable and reports exhaustion", () => {
	const used = new Set(["01", "03"]);
	assert.equal(resolveNextVnr(used, 9), "09");
	assert.equal(resolveNextVnr(used.values(), 3), "02");
	assert.equal(resolveNextVnr(used, NaN), "02");
	assert.equal(resolveNextVnr([]), "01");
	const all = Array.from({ length: 99 }, (_, i) => formatVnr(i + 1));
	assert.equal(resolveNextVnr(all.slice(0, -1)), "99");
	assert.throws(() => resolveNextVnr(all, 99), RangeError);
});
