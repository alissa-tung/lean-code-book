import {
  type ClientSegment,
  type CodeBlockProps,
  flattenHighlighted,
  type HoverEntry,
  type LensMessage,
  messageToPieces,
  trimSegments,
} from "./flatten";
import type { Highlighted } from "./highlighted";
import { type LeanGrammar, leanGrammar, subtractRanges } from "./shiki";

export type { CodeBlockProps } from "./flatten";
export type { Highlighted } from "./highlighted";
export { createLeanGrammar, type GrammarSpan, type LeanGrammar } from "./shiki";

export type PrepareOptions = {
  focus?: string;
  messages?: boolean;
  grammar?: LeanGrammar;
};

export function prepareLeanBlock(
  highlighted: Highlighted,
  { focus, messages = true, grammar = leanGrammar }: PrepareOptions = {},
): CodeBlockProps {
  const flat = flattenHighlighted(highlighted);
  const { segments, dropped } = trimSegments(flat.segments);
  const focusBindings =
    focus === undefined
      ? undefined
      : [
          ...new Set(
            segments.flatMap((s) => (s.binding !== null && s.content === focus ? [s.binding] : [])),
          ),
        ];

  const docText = segments.map((s) => s.content).join("");
  const covered: { from: number; to: number }[] = [];
  let pos = 0;
  for (const s of segments) {
    const from = pos;
    pos += s.content.length;
    if (s.className !== null && s.className.split(" ")[0] !== "tok-const")
      covered.push({ from, to: pos });
  }
  const grammarSpans = subtractRanges(grammar.spans(docText), covered);

  const hoverIndex = new Map<string, number>();
  const hovers: HoverEntry[] = [];
  const clientSegments: ClientSegment[] = segments.map((s) => {
    let hoverId: number | null = null;
    if (s.hover !== null) {
      const key = `${s.hover.code ?? ""}\u0000${s.hover.docs ?? ""}`;
      let id = hoverIndex.get(key);
      if (id === undefined) {
        id = hovers.length;
        hoverIndex.set(key, id);
        hovers.push({ code: s.hover.code, docs: s.hover.docs, parts: null });
      }
      hoverId = id;
    }
    return {
      content: s.content,
      className: s.className,
      binding: s.binding,
      spanId: s.spanId,
      hoverId,
      selfRanged: s.selfRanged,
    };
  });
  for (const h of hovers) {
    if (h.code !== null) h.parts = grammar.signatureParts(h.code);
  }

  const lensMessages: LensMessage[] = flat.messages.map((m) => ({
    severity: m.severity,
    spanId: m.spanId,
    at: Math.min(Math.max(m.at - dropped, 0), clientSegments.length),
    pieces: messageToPieces(m.contents),
  }));

  const termRanges = flat.termRanges
    .map((r) => ({
      from: Math.max(r.from - dropped, 0),
      to: Math.min(r.to - dropped, clientSegments.length),
    }))
    .filter((r) => r.from < r.to);

  return {
    segments: clientSegments,
    hovers,
    ...(focusBindings === undefined ? {} : { focusBindings }),
    messages: messages ? lensMessages : [],
    grammarSpans,
    termRanges,
  };
}
