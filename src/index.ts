import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { homedir, tmpdir } from "node:os";
import JSON5 from "json5";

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
export abstract class RaiBasePath {
	protected constructor(readonly fullPath: string) {}
	toString() {
		return this.fullPath;
	}
	get FullPath() {
		return this.fullPath;
	}
	get name() {
		return path.basename(this.fullPath);
	}
}
export class RaiRelPath extends RaiBasePath {
	constructor(value = "") {
		if (path.isAbsolute(value) || path.win32.isAbsolute(value)) throw new Error("Expected a relative path");
		super(value.split(/[\/\\]/).filter(Boolean).map(segment).join(path.sep));
	}
}
export class RaiPath extends RaiBasePath {
	constructor(value: string) {
		if (!path.isAbsolute(value)) throw new Error("Expected an absolute directory");
		super(path.normalize(value));
	}
	join(child: RaiRelPath | string) {
		return new RaiPath(path.join(this.fullPath, typeof child === "string" ? segment(child) : child.fullPath));
	}
	mkdir() {
		fs.mkdirSync(this.fullPath, { recursive: true });
		return this;
	}
}
function expand(value: string) {
	return path.resolve(value.replace(/^~(?=[/\\]|$)/, () => homedir()));
}
function physical(value: string): string {
	try {
		return fs.realpathSync(value);
	} catch (e) {
		if ((e as NodeJS.ErrnoException).code !== "ENOENT" || path.dirname(value) === value) throw e;
		return path.join(physical(path.dirname(value)), path.basename(value));
	}
}
type Config = {
	Cloud?: Record<string, string>;
	LiveCloud?: string;
	LiveDataCloud?: string;
	TestDataCloud?: string;
	LiveMediaCloud?: string;
	TestMediaCloud?: string;
	TempDir?: string;
	DefaultCloudOrder?: string[];
};
export class Os {
	static get ConfigFileFullName() {
		const home = homedir();
		return [
			process.env.JSONPIT_CONFIG,
			process.env.RAIKEEP_CONFIG,
			path.join(home, ".config/RAIkeep.json5"),
			path.join(home, ".config/umgodi.json5"),
			process.env.XDG_CONFIG_HOME && path.join(process.env.XDG_CONFIG_HOME, "umgodi/config.json5"),
		].filter((p): p is string => !!p).map(expand).find((p) => {
			try {
				return fs.statSync(p).isFile();
			} catch (e) {
				if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
				return false;
			}
		});
	}
	static #config?: Config;
	static get Config(): Readonly<Config> {
		if (this.#config) return this.#config;
		const file = this.ConfigFileFullName;
		const c: Config = file ? JSON5.parse(fs.readFileSync(file, "utf8")) : {};
		if (!Object.hasOwn(c, "LiveDataCloud") && Object.hasOwn(c, "LiveCloud")) c.LiveDataCloud = c.LiveCloud;
		for (const key of ["LiveDataCloud", "TestDataCloud", "LiveMediaCloud", "TestMediaCloud"] as const) {
			if (!Object.hasOwn(c, key)) continue;
			const provider = c[key];
			if (
				typeof provider !== "string" || !provider.trim() || typeof c.Cloud?.[provider] !== "string" ||
				!c.Cloud[provider].trim()
			) throw new Error(key + " must name a configured Cloud entry");
		}
		Object.freeze(c.Cloud);
		Object.freeze(c.DefaultCloudOrder);
		return this.#config = Object.freeze(c);
	}
	static get LiveDataCloud() {
		const c = this.Config;
		const role = c.LiveDataCloud ?? c.DefaultCloudOrder?.[0];
		if (!role) throw new Error("No live data provider");
		return role;
	}
	static get TestDataCloud() {
		return this.Config.TestDataCloud ?? null;
	}
	static get TestMediaCloud() {
		return this.Config.TestMediaCloud ?? null;
	}
	static get LiveMediaCloud() {
		return this.Config.LiveMediaCloud ?? null;
	}
	static get TempDir() {
		return new RaiPath(expand(this.Config.TempDir ?? tmpdir()));
	}
	static CloudRoot(provider: string) {
		const name = Object.keys(this.Config.Cloud ?? {}).find((k) => k.toLowerCase() === provider.toLowerCase());
		if (!name) throw new Error("Missing Cloud." + provider);
		return new RaiPath(expand(this.Config.Cloud![name]));
	}
	static cloudFor(directory: RaiPath) {
		const target = physical(directory.fullPath);
		return Object.keys(this.Config.Cloud ?? {}).map((provider) => ({
			provider,
			root: this.CloudRoot(provider),
		})).sort((a, b) => b.root.fullPath.length - a.root.fullPath.length).find(({ root }) => {
			const rel = path.relative(physical(root.fullPath), target);
			return !path.isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + path.sep);
		});
	}
}
export class RaiFile {
	readonly fullName: string;
	constructor(readonly directory: RaiPath, readonly filename: string) {
		this.fullName = path.join(directory.fullPath, segment(filename));
	}
	get FullName() {
		return this.fullName;
	}
	writeNewDurable(bytes: string | Uint8Array) {
		const fd = fs.openSync(this.fullName, "wx", 0o600);
		try {
			fs.writeFileSync(fd, bytes);
			fs.fsyncSync(fd);
		} finally {
			fs.closeSync(fd);
		}
	}
}
export class TextFile extends RaiFile {
	readAllText() {
		return fs.readFileSync(this.fullName, "utf8");
	}
	/** Preserve the identity of a replicated file. Serialize before opening it. */
	writeInPlace(text: string) {
		const bytes = Buffer.from(text, "utf8");
		const fd = fs.openSync(this.fullName, "w", 0o600);
		try {
			fs.writeFileSync(fd, bytes);
			fs.fsyncSync(fd);
		} finally {
			fs.closeSync(fd);
		}
	}
	writeAllText(text: string) {
		// Publish a complete snapshot even when serialization or flushing fails midway.
		const temp = path.join(this.directory.fullPath, ".raikeep-" + randomUUID() + ".tmp");
		const fd = fs.openSync(temp, "wx", 0o600);
		try {
			try {
				fs.writeFileSync(fd, text);
				fs.fsyncSync(fd);
			} finally {
				fs.closeSync(fd);
			}
			fs.renameSync(temp, this.fullName);
		} catch (error) {
			fs.rmSync(temp, { force: true });
			throw error;
		}
	}
}
const graphemes = new Intl.Segmenter("und", { granularity: "grapheme" });
export interface IPathConvention {
	readonly storageItemId: string;
	readonly topdir: string;
	readonly subdir: string;
}
export function deriveTree(value: string) {
	const storageItemId = itemId(segment(value));
	const parts = Array.from(graphemes.segment(storageItemId), (g) => g.segment);
	const prefix = (n: number) => parts.slice(0, n).join("").replace(/^con$/i, "C0N");
	const topdir = prefix(8), subdir = prefix(10);
	return { storageItemId, topdir, subdir, relativeDir: topdir + "/" + subdir };
}
export class ItemTreePath extends RaiPath implements IPathConvention {
	readonly storageItemId: ItemId;
	readonly topdir: string;
	readonly subdir: string;
	constructor(readonly root: RaiPath, id: string) {
		const tree = deriveTree(id);
		super(root.join(tree.topdir).join(tree.subdir).fullPath);
		this.storageItemId = tree.storageItemId;
		this.topdir = tree.topdir;
		this.subdir = tree.subdir;
	}
	get Topdir() {
		return new RaiRelPath(this.topdir);
	}
	get Subdir() {
		return new RaiRelPath(this.subdir);
	}
	get SubdirRoot() {
		return this;
	}
}
export class ItemTreeTextFile extends TextFile {
	constructor(tree: ItemTreePath, name = tree.storageItemId + "_album.json") {
		super(tree, name);
	}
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

function parseName(file: string, convention: Naming, storageId?: string): INamingConvention & { itemId: ItemId } {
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
export class ImageFile extends RaiFile implements INamingConvention {
	readonly itemId: ItemId;
	readonly imageNumber: number;
	readonly nameExt: string;
	readonly ext: string;
	constructor(dir: RaiPath, file: string, readonly convention: Naming = "Structured",
		fields: INamingConvention = parseFile(file, convention)) {
		super(dir, file);
		this.itemId = itemId(fields.itemId);
		this.imageNumber = fields.imageNumber;
		this.nameExt = fields.nameExt;
		this.ext = fields.ext;
	}
}
export class ImageTreeFile extends ImageFile implements IPathConvention {
	constructor(readonly tree: ItemTreePath, file: string | { rendering: string; ext: string; imageNumber: number },
		convention: Naming = "Structured") {
		const itemId = tree.storageItemId;
		const filename = typeof file === "string" ? file
			: composeName(itemId, file.imageNumber, file.rendering, file.ext);
		const fields = typeof file === "string"
			? { ...parseName(file, convention, itemId), itemId }
			: { itemId, imageNumber: file.imageNumber, nameExt: file.rendering.normalize("NFC"), ext: file.ext, convention };
		super(tree, filename, convention, fields);
	}
	get storageItemId() {
		return this.tree.storageItemId;
	}
	get topdir() {
		return this.tree.topdir;
	}
	get subdir() {
		return this.tree.subdir;
	}
	static rendition(tree: ItemTreePath, rendering: string, ext: string, imageNumber = -1) {
		return new ImageTreeFile(tree, { rendering, ext, imageNumber });
	}
}
export * from "./cli.js";
export * from "./album.js";
