/** Preserve the final two digits, including 00 on legacy IDs. */
export function extractTrailingVnr(itemId: string): string | undefined {
	const tail = itemId.slice(-2);
	return /^\d{2}$/.test(tail) ? tail : undefined;
}

/** CR093 Album8 keeps short names and reserves two positions for a trailing year. */
export function compactShowToAlbum8(show: string): string {
	const clean = show.replace(/[^A-Za-z0-9]/g, "");
	if (!clean) return "Album000";
	if (clean.length <= 8) return clean;
	const year = extractTrailingVnr(clean);
	return year ? clean.slice(0, 6) + year : clean.slice(0, 8);
}

/** Engenho sequence normalization wraps at 100 and never allocates 00. */
export function formatVnr(sequence: number): string {
	const n = Math.abs(Math.floor(sequence)) % 100 || 1;
	return String(n).padStart(2, "0");
}

/** Choose a preference or the lowest free slot. The caller owns directory discovery. */
export function resolveNextVnr(usedVnrs: Iterable<string>, preferredSeq?: number): string {
	const used = new Set(usedVnrs);
	if (preferredSeq !== undefined && Number.isFinite(preferredSeq) && preferredSeq > 0) {
		const candidate = formatVnr(preferredSeq);
		if (!used.has(candidate)) return candidate;
	}
	for (let i = 1; i <= 99; i++) {
		const candidate = formatVnr(i);
		if (!used.has(candidate)) return candidate;
	}
	throw new RangeError("Album has exhausted 99 vnr slots (01..99).");
}
