import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { homedir, tmpdir } from "node:os";
import JSON5 from "json5";
import { composeName, deriveTree, type INamingConvention, type ItemId, itemId, type Naming, parseFile, segment } from "./naming.js";
import { parseName } from "./naming-core.js";

export * from "./naming.js";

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
	/** Media roles are flat. Data and unassigned providers require a domain. */
	static mediaTreeRoot(provider: string, tree: string, domain?: string): RaiPath {
		const root = this.CloudRoot(provider);
		const flat = [this.LiveMediaCloud, this.TestMediaCloud].some(
			(role) => role?.toLowerCase() === provider.toLowerCase(),
		);
		function name(value?: string) {
			if (!value || value.trim() !== value || /[*?"<>|]/.test(value)) {
				throw new Error("Expected a single safe media path segment");
			}
			return segment(value);
		}
		const parent = flat ? root : root.join(name(domain)).join("Image");
		return parent.join(name(tree));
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
export interface IPathConvention {
	readonly storageItemId: string;
	readonly topdir: string;
	readonly subdir: string;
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
		if (typeof file !== "string" && /[^\p{L}\p{Nd}_-]/u.test(file.rendering.normalize("NFC"))) {
			throw new TypeError("Invalid ItemTree rendering name");
		}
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
