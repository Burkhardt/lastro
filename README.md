<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Burkhardt/lastro/main/assets/lastro-badge-dark.svg">
  <img alt="lastro" width="128" src="https://raw.githubusercontent.com/Burkhardt/lastro/main/assets/lastro-badge-red.svg">
</picture>
</p>

# Lastro · `@raikeep/lastro`

[![npm](https://img.shields.io/npm/v/@raikeep/lastro)](https://www.npmjs.com/package/@raikeep/lastro) [![license](https://img.shields.io/npm/l/@raikeep/lastro)](https://github.com/Burkhardt/lastro/blob/main/LICENSE)

Parse media filenames, derive ItemTree paths and resolve RAIkeep cloud roles in TypeScript.

## Install

The public preview is available with `npm install @raikeep/lastro@bootstrap`.
Use Node.js 22.14 or newer. Once the coordinated release is available, install it with

```sh
npm install @raikeep/lastro@5.2.3
```

Deno can import `npm:@raikeep/lastro@5.2.3`. For the preview use
`npm:@raikeep/lastro@0.0.0-bootstrap.0`.

## Browser naming

Import the naming helpers directly in client components. This entry uses
standard JavaScript and Intl.Segmenter. It requires no Node polyfills.

```ts
import { composeName, deriveTree, itemId } from "@raikeep/lastro/naming";

const id = itemId("RBVista26_201");
const folder = deriveTree(id).relativeDir;
const file = composeName(id, -1, "Short", "mp4");
// RBVista2/RBVista26_/RBVista26_201_Short.mp4
const relativePath = [folder, file].join("/");
```

Use the storage ID for placement. Use parseFile for a filename including
its extension. The root entry continues to expose the same naming functions
alongside filesystem, configuration and CLI features.

## One filename, two storage choices

A file called `Show_201.mp4` can mean image 201 of item `Show`. An existing
collection may instead use the entire stem as its storage ID. Keep the
confirmed storage ID separate from the fields parsed out of a filename.

```ts
import { auditIdentity, composeName, deriveTree, parseFile } from "@raikeep/lastro";

const fields = parseFile("Show_201.mp4");
console.log(fields.itemId, fields.imageNumber);        // Show 201
console.log(auditIdentity("Show_201.mp4").ambiguous);  // true
console.log(deriveTree("Show_201").relativeDir);       // Show_201/Show_201
console.log(deriveTree("Westvi2602").relativeDir);     // Westvi26/Westvi2602
console.log(composeName("PointL26", -1, "album", "json")); // PointL26_album.json
```

These operations run in memory. If the audit reports ambiguity, confirm the
storage ID before moving files. Lastro normalizes text to NFC and counts
grapheme clusters when deriving the eight- and ten-character prefixes.

## Known storage IDs and track numbers

With a confirmed home, pass the rendering separately. This keeps underscores
and numeric suffixes inside the storage ID. The helpers below perform no I/O.

```ts
import {
  compactShowToAlbum8, extractTrailingVnr, formatVnr, resolveNextVnr,
  ImageTreeFile, ItemTreePath, RaiPath,
} from "@raikeep/lastro";

const home = new ItemTreePath(new RaiPath("/media"), "RBVista26_201");
const concert = ImageTreeFile.rendition(home, "Concert", "mp4");
console.log(concert.itemId, concert.nameExt); // RBVista26_201 Concert
console.log(compactShowToAlbum8("RBVista26")); // RBVist26
console.log(formatVnr(7), extractTrailingVnr("RBVist2607")); // 07 07
console.log(resolveNextVnr(["01", "03"], 3)); // 02
```

Scan the album directory in the caller. Pass the used two-digit suffixes to
`resolveNextVnr`. It chooses a free preference or the lowest available slot
from 01 through 99 and throws `RangeError` on exhaustion. A result describes
the supplied snapshot and does not reserve a slot.

## Choose a path or file type

| Task | API |
| --- | --- |
| Compose a path from validated segments | `RaiPath`, `RaiRelPath` |
| Locate a media file under a known ID | `ItemTreePath`, `ImageTreeFile` |
| Place a text sidecar beside media | `ItemTreeTextFile` |
| Create a file without overwriting an existing one | `RaiFile.writeNewDurable()` |

## Cloud roles

Use `Os.LiveDataCloud` for data and `Os.LiveMediaCloud` for media.
Tests must explicitly resolve `Os.TestDataCloud` or `Os.TestMediaCloud`.
Skip the operation when its test role is absent. Never substitute a live drive.

---

[RAIkeep](https://github.com/Burkhardt/RAIkeep) · [Cava](https://github.com/Burkhardt/cava-json) · [Bitola](https://github.com/Burkhardt/bitola) · [Report an issue](https://github.com/Burkhardt/lastro/issues) · [Apache 2.0](https://github.com/Burkhardt/lastro/blob/main/LICENSE)

### Resolve a media tree

Use `Os.mediaTreeRoot(provider, tree, domain)` from `@raikeep/lastro` for the same RaiPath as iorg. For a configured media role, the tree sits directly below the cloud root and the domain can be omitted. Data providers require a domain and resolve to `<cloudRoot>/<domain>/Image/<tree>`. This helper only computes a path.

## Shared terminal output

Cava and Bitola both use the same renderer. It measures labels before
applying color and keeps redirected output plain.

```ts
import { CliHelpStyle } from "@raikeep/lastro";

const style = new CliHelpStyle();
console.log(style.heading("example", "1.0.0"));
console.log(style.rows([["-h, --help", "\uf059", "print command usage"]]).join("\n"));
```

### Item identity

`itemId(text)` checks for nonblank text and returns an opaque `ItemId`
assignable to string. It preserves the supplied identity. Path operations
separately validate and normalize their segments. Existing constructors
still accept strings. Use `deriveTree(text).storageItemId` for storage
identity and `parseFile(name).itemId` for the parsed identity.
