import { CLOSE_BRACKETS, createRainbowCounter, OPEN_BRACKETS } from "./brackets";
import type { Highlighted, MessageContents, Severity, TokenKind } from "./highlighted";
import type { GrammarSpan } from "./shiki";
import { tokenBinding, tokenClass, tokenSelfRanged } from "./tokens";

export type HoverInfo = {
  code: string | null;
  docs: string | null;
};

export type Segment = {
  content: string;
  className: string | null;
  binding: string | null;
  hover: HoverInfo | null;
  spanId: number | null;
  selfRanged: boolean;
};

export type TermRange = { from: number; to: number };

export type CollectedMessage = {
  severity: Severity;
  contents: MessageContents;
  spanId: number | null;
  at: number;
};

export type SignaturePart = { t: string; className: string | null };

export type ClientSegment = {
  content: string;
  className: string | null;
  binding: string | null;
  spanId: number | null;
  hoverId: number | null;
  selfRanged: boolean;
};

export type HoverEntry = {
  code: string | null;
  docs: string | null;
  parts: SignaturePart[] | null;
};

export type MessagePiece = { content: string; className: string | null };

export type LensMessage = {
  severity: Severity;
  spanId: number | null;
  at: number;
  pieces: MessagePiece[];
};

export type CodeBlockProps = {
  segments: ClientSegment[];
  hovers: HoverEntry[];
  messages: LensMessage[];
  grammarSpans: GrammarSpan[];
  termRanges: TermRange[];
  focusBindings?: string[];
};

function tokenHover(kind: TokenKind, content: string): HoverInfo | null {
  if (typeof kind === "string") return null;
  if ("const" in kind) return { code: kind.const.signature, docs: kind.const.docs };
  if ("anonCtor" in kind) return { code: kind.anonCtor.signature, docs: kind.anonCtor.docs };
  if ("var" in kind) return { code: `${content} : ${kind.var.type}`, docs: null };
  if ("wildcard" in kind) return { code: `_ : ${kind.wildcard.type}`, docs: null };
  if ("option" in kind) return { code: null, docs: kind.option.docs };
  if ("sort" in kind) return { code: null, docs: kind.sort["doc?"] };
  if ("num" in kind) return kind.num.type === null ? null : { code: kind.num.type, docs: null };
  if ("withType" in kind) return { code: kind.withType.type, docs: null };
  if (
    "keyword" in kind ||
    "delim" in kind ||
    "operator" in kind ||
    "bracket" in kind ||
    "separator" in kind
  ) {
    const occ = Object.values(kind)[0] as { docs: string | null };
    return occ.docs === null ? null : { code: null, docs: occ.docs };
  }
  return null;
}

export function flattenHighlighted(h: Highlighted): {
  segments: Segment[];
  messages: CollectedMessage[];
  termRanges: TermRange[];
} {
  const segments: Segment[] = [];
  const messages: CollectedMessage[] = [];
  const termRanges: TermRange[] = [];
  let nextSpanId = 0;
  const rainbow = createRainbowCounter();

  const walk = (node: Highlighted, spanId: number | null): void => {
    if ("token" in node) {
      const { content, kind } = node.token.tok;
      let className = tokenClass(kind);
      const tag = typeof kind === "string" ? kind : Object.keys(kind)[0];
      if (tag === "bracket" || tag === "delim" || tag === "anonCtor") {
        if (OPEN_BRACKETS.has(content)) {
          className = [className, rainbow.open()].filter(Boolean).join(" ");
        } else if (CLOSE_BRACKETS.has(content)) {
          className = [className, rainbow.close()].filter(Boolean).join(" ");
        }
      }
      segments.push({
        content,
        className,
        binding: tokenBinding(kind),
        hover: tokenHover(kind, content),
        spanId,
        selfRanged: tokenSelfRanged(kind),
      });
    } else if ("text" in node) {
      segments.push({
        content: node.text.str,
        className: null,
        binding: null,
        hover: null,
        spanId,
        selfRanged: false,
      });
    } else if ("unparsed" in node) {
      segments.push({
        content: node.unparsed.str,
        className: null,
        binding: null,
        hover: null,
        spanId,
        selfRanged: false,
      });
    } else if ("seq" in node) {
      for (const child of node.seq.highlights) walk(child, spanId);
    } else if ("span" in node) {
      let inner = spanId;
      if (node.span.info.length > 0) {
        inner = nextSpanId++;
        for (const [severity, contents] of node.span.info)
          messages.push({
            severity,
            contents,
            spanId: inner,
            at: segments.length,
          });
      }
      walk(node.span.content, inner);
    } else if ("tactics" in node) {
      walk(node.tactics.content, spanId);
    } else if ("termRange" in node) {
      const from = segments.length;
      walk(node.termRange.content, spanId);
      if (segments.length > from) termRanges.push({ from, to: segments.length });
    } else if ("point" in node) {
      messages.push({
        severity: node.point.kind,
        contents: node.point.info,
        spanId: null,
        at: segments.length,
      });
    }
  };

  walk(h, null);
  return { segments, messages, termRanges };
}

export function trimSegments(segments: Segment[]): {
  segments: Segment[];
  dropped: number;
} {
  let dropped = 0;
  while (segments[dropped]?.content.trim() === "") dropped++;
  const out = segments.slice(dropped);
  while (out.at(-1)?.content.trim() === "") out.pop();
  const first = out[0];
  if (first) out[0] = { ...first, content: first.content.replace(/^\s*\n/, "") };
  const last = out.at(-1);
  if (last) out[out.length - 1] = { ...last, content: last.content.replace(/\s+$/, "") };
  return { segments: out, dropped };
}

export function messageToPieces(m: MessageContents): MessagePiece[] {
  const out: MessagePiece[] = [];
  const push = (content: string, className: string | null = null): void => {
    if (content !== "") out.push({ content, className });
  };
  const pushCode = (code: Highlighted): void => {
    for (const s of flattenHighlighted(code).segments) push(s.content, s.className);
  };
  const go = (contents: MessageContents, indent: string): void => {
    if ("text" in contents) {
      push(contents.text);
    } else if ("append" in contents) {
      for (const child of contents.append) go(child, indent);
    } else if ("term" in contents) {
      pushCode(contents.term);
    } else if ("goal" in contents) {
      const g = contents.goal;
      for (const h of g.hypotheses) {
        push(`${h.names.map((n) => n.content).join(" ")} : `);
        pushCode(h.typeAndVal);
        push("\n");
      }
      push(g.goalPrefix);
      pushCode(g.conclusion);
    } else if ("trace" in contents) {
      go(contents.trace.msg, indent);
      for (const child of contents.trace.children) {
        push(`\n${indent}  `);
        go(child, `${indent}  `);
      }
    }
  };
  go(m, "");
  return out;
}
