import type { TokenKind } from "./highlighted";

const classByTag: Record<string, string | undefined> = {
  keyword: "tok-keyword",
  delim: "tok-keyword",
  const: "tok-const",
  anonCtor: "tok-const",
  option: "tok-const",
  moduleName: "tok-const",
  var: "tok-var",
  wildcard: "tok-var",
  str: "tok-literal",
  num: "tok-literal",
  char: "tok-literal",
  sort: "tok-sort",
  levelVar: "tok-sort",
  levelOp: "tok-sort",
  levelConst: "tok-sort",
  operator: "tok-operator",
  bracket: "tok-punct",
  separator: "tok-punct",
  docComment: "tok-comment",
  lineComment: "tok-comment",
  blockComment: "tok-comment",
  commentDelim: "tok-comment",
};

function tag(kind: TokenKind): string {
  return typeof kind === "string" ? kind : (Object.keys(kind)[0] ?? "unknown");
}

export function tokenClass(kind: TokenKind): string | null {
  return classByTag[tag(kind)] ?? null;
}

const selfRangedTags = new Set([
  "const",
  "anonCtor",
  "option",
  "moduleName",
  "var",
  "wildcard",
  "str",
  "num",
  "char",
  "sort",
  "levelVar",
  "levelOp",
  "levelConst",
  "withType",
]);

export function tokenSelfRanged(kind: TokenKind): boolean {
  return selfRangedTags.has(tag(kind));
}

export function tokenBinding(kind: TokenKind): string | null {
  if (typeof kind === "string") return null;
  if ("const" in kind) return `const-${kind.const.name.join(".")}`;
  if ("anonCtor" in kind) return `const-${kind.anonCtor.name.join(".")}`;
  if ("var" in kind) return `var-${kind.var.name}`;
  return null;
}
