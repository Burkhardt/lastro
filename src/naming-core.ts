declare const itemIdBrand: unique symbol;
export type ItemId = string & { readonly [itemIdBrand]: true };

/** Preserve identity bytes, including historical IDs. Path validation is separate. */
export function itemId(text: string): ItemId {
	if (typeof text !== "string" || !text.trim()) throw new TypeError("Expected a non-blank ItemId");
	return text as ItemId;
}

export function segment(value: string): string {
	if (
		typeof value !== "string" || !value.trim() || value === "." || value.includes("..") ||
		/[\/\\:\x00-\x1f]/u.test(value)
	) throw new TypeError("Invalid path segment");
	return value.normalize("NFC");
}
const graphemes = new Intl.Segmenter("und", { granularity: "grapheme" });
export function deriveTree(value: string) {
	const storageItemId = itemId(segment(value));
	const parts = Array.from(graphemes.segment(storageItemId), (g) => g.segment);
	const prefix = (n: number) => parts.slice(0, n).join("").replace(/^con$/i, "C0N");
	const topdir = prefix(8), subdir = prefix(10);
	return { storageItemId, topdir, subdir, relativeDir: topdir + "/" + subdir };
}
export type Naming = "Structured" | "Legacy" | "ItemTemplate";
export interface INamingConvention {
	itemId: string;
	imageNumber: number;
	nameExt: string;
	ext: string;
	convention: Naming;
}
function extension(ext: string) {
	if (!/^[a-zA-Z0-9]+$/.test(ext)) throw new Error("Invalid extension");
	return ext;
}
export function composeName(itemId: string, imageNumber = -1, nameExt = "", ext = "") {
	if (!Number.isInteger(imageNumber) || imageNumber < -1 || imageNumber > 2147483647) {
		throw new Error("Invalid image number");
	}
	return segment(itemId) + (imageNumber < 0 ? "" : "_" + String(imageNumber).padStart(3, "0")) +
		(nameExt ? "_" + segment(nameExt) : "") + (ext ? "." + extension(ext) : "");
}
export function parseFile(file: string, convention: Naming = "Structured"): INamingConvention & { itemId: ItemId } {
	return parseName(file, convention);
}

/** Internal: tree files pass their storage ID. */
export function parseName(file: string, convention: Naming, storageId?: string): INamingConvention & { itemId: ItemId } {
	const basename = segment(file);
	const dot = basename.lastIndexOf(".");
	const ext = dot > 0 ? extension(basename.slice(dot + 1)) : "";
	const stem = dot > 0 ? basename.slice(0, dot) : basename;
	const prefix = stem.split(",")[0];
	const id = storageId && (prefix === storageId || prefix.startsWith(storageId + "_"))
		? storageId
		: prefix.split("_", 1)[0];
	const fields = prefix.slice(id.length).split("_").slice(1);
	let imageNumber = -1;
	if (convention === "Legacy" && fields.length >= 2 && /^[a-f\d]{6}$/i.test(fields[0])) fields.shift();
	if (convention !== "ItemTemplate" && /^\d+$/.test(fields[0]) && Number(fields[0]) <= 2147483647) {
		imageNumber = Number(fields.shift());
	}
	return { itemId: itemId(segment(id)), imageNumber, nameExt: fields.join("_"), ext, convention };
}
export function auditIdentity(file: string, storageItemId?: string) {
	const fields = parseFile(file);
	const stem = fields.ext ? file.slice(0, -fields.ext.length - 1) : file;
	const ids = storageItemId === undefined
		? [...new Set([segment(stem), fields.itemId])]
		: [segment(storageItemId)];
	return { fields, ambiguous: ids.length > 1, candidates: ids.map(deriveTree) };
}
