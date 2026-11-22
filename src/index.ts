export type {
  Goal,
  Highlighted,
  Hypothesis,
  LeanModule,
  MessageContents,
  Name,
  Severity,
  Token,
  TokenKind,
} from "./highlighted";
export { LeanBlock, type LeanBlockProps } from "./LeanBlock";
export { type PrepareOptions, prepareLeanBlock } from "./prepare";
export { type CodeBlockProps, StaticCodeBlock } from "./StaticCodeBlock";
export { createLeanGrammar, type GrammarSpan, type LeanGrammar, leanGrammar } from "./shiki";
