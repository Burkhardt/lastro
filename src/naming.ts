/** Browser-safe public surface. Keep filesystem and CLI dependencies out. */
export {
	auditIdentity, composeName, deriveTree, itemId, parseFile, segment,
	type INamingConvention, type ItemId, type Naming,
} from "./naming-core.js";
export * from "./album.js";
