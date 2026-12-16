import { hostname } from "node:os";

export type HelpRow = [
	label: string,
	icon: string,
	description: string,
	providers?: readonly string[],
	defaultProvider?: string,
];
const width = (s: string) => [...s].length;
const pad = (s: string, n: number) => s + " ".repeat(Math.max(0, n - width(s)));
const palette: Record<string, string> = {};
for (
	const [glyphs, color] of Object.entries({
		"\uea83": "33",
		"\uf059": "32",
		"\ueb1e\ueb24": "95",
		"\uea74": "36",
		"\uea7b": "35",
		"\ueac2\ueac3": "34",
		"\ueab2\uf00c": "92",
		"\ueabd": "91",
		"\uf071\uf0e7": "93",
		"\uea87\uf188": "31",
		"\uf04b": "38;5;114",
		"\uf3ed": "38;5;75",
		"\uf0ad": "38;5;208",
		"\uea92": "38;5;117",
	})
) for (const glyph of glyphs) palette[glyph] = color;
const badges: Record<string, number> = {
	onedrive: 0xf0c15,
	dropbox: 0xf0bf4,
	googledrive: 0xf0bfd,
	iclouddrive: 0xf0c03,
};
const numbers = [0xf03a6, 0xf03a9, 0xf03ac, 0xf03ae, 0xf03b0, 0xf03b5, 0xf03b8, 0xf03bb, 0xf03be];

/** Matches OsLib.CliHelpStyle. No configuration or storage access. */
export class CliHelpStyle {
	constructor(
		readonly color = !!process.stdout.isTTY && !process.env.NO_COLOR && process.env.TERM !== "dumb",
		readonly columns = process.stdout.columns || 120,
	) {}
	paint(text: string, color: string) {
		return this.color ? "\x1b[" + color + "m" + text + "\x1b[0m" : text;
	}
	banner(title: string) {
		const rule = this.paint("\ueb1e " + "─".repeat(Math.max(0, width(title) - 2)), "36");
		return [rule, this.paint(title, "1;36"), rule];
	}
	heading(tool: string, version: string) {
		return this.banner("\uea74 " + tool + " CLI (v" + version + ") on " + hostname()).join("\n");
	}
	cloudOptions(names: readonly string[], preferred?: string) {
		if (!names.length) return this.paint("no DefaultCloudOrder providers are configured", "33");
		return names.map((name, i) => {
			const point = badges[name.toLowerCase()] ?? numbers[i];
			return this.paint(
				point ? String.fromCodePoint(point) : "(" + (i + 1) + ")",
				["96", "92", "94", "91", "35", "95", "36", "34"][i % 8],
			) +
				this.paint(" " + name + (name.toLowerCase() === preferred?.toLowerCase() ? " (default)" : ""), "33");
		}).join(this.paint(", ", "33"));
	}
	rows(items: HelpRow[]) {
		const n = Math.max(0, ...items.map(([label, icon]) => icon ? width(label) : 0));
		return items.flatMap(([label, icon, description, providers, preferred]) => {
			if (!icon) return [this.syntax(label)];
			const color = palette[icon] ?? (/[\u{f03a4}-\u{f03be}]/u.test(icon) ? "38;5;180" : "36");
			const body = this.paint(pad(icon, 2), color) + "  " +
				(providers ? this.cloudOptions(providers, preferred) : this.syntax(description, color));
			const line = this.syntax(pad(label, n), color) + "  " + body;
			return this.columns < 72 && width(line.replace(/\x1b\[[;0-9]*m/g, "")) > this.columns
				? [this.syntax(label, color), "  " + body]
				: [line];
		});
	}
	syntax(text: string, base = "36") {
		if (!this.color || !text) return text;
		const colors = Array<string>(text.length).fill(base);
		const stack: { start: number; choice: boolean }[] = [];
		const spans: { start: number; end: number; choice: boolean }[] = [];
		for (const m of text.matchAll(/'([^']*)'/g)) colors.fill("33", m.index + 1, m.index + m[0].length - 1);
		for (let i = 0; i < text.length; i++) {
			const c = text[i], top = stack.at(-1);
			if ("<([".includes(c)) stack.push({ start: i, choice: false });
			else if (top && c === "|" && text[top.start] === "(") top.choice = true;
			else if (top && ">)]".indexOf(c) === "<([".indexOf(text[top.start])) {
				stack.pop();
				spans.push({ ...top, end: i });
			}
		}
		for (const { start, end, choice } of spans.reverse()) {
			if (text[start] === "<") colors.fill(colors[start] === "35" ? "35;3" : "96;3", start + 1, end);
			else if (choice || text[start] === "[") colors.fill(choice ? "35" : "94", start, end + 1);
		}
		for (const m of text.matchAll(/[<>|]/g)) colors[m.index] = base;
		for (const m of text.matchAll(/(?<![\w/-])--?[A-Za-z][A-Za-z0-9-]*/g)) {
			colors.fill("32", m.index, m.index + m[0].length);
		}
		let result = "";
		for (let i = 0, j; i < text.length; i = j) {
			j = i + 1;
			while (colors[j] === colors[i]) j++;
			result += this.paint(text.slice(i, j), colors[i]);
		}
		return result;
	}
}
