import { createShikiPrimitive, type LanguageRegistration, splitLines } from "@shikijs/core";
import { INITIAL } from "@shikijs/core/textmate";
import { createJavaScriptRegexEngine } from "@shikijs/engine-javascript";
import lean from "@shikijs/langs/lean";
import { CLOSE_BRACKETS, createRainbowCounter, OPEN_BRACKETS } from "./brackets";
import type { SignaturePart } from "./flatten";

export type GrammarSpan = { from: number; to: number; className: string };

export type LeanGrammar = {
  spans: (code: string) => GrammarSpan[];
  signatureParts: (code: string) => SignaturePart[];
};

function grammarClass(scopes: string[]): string | null {
  let name: string | undefined;
  for (const scope of scopes) {
    if (!scope.startsWith("source.") && !scope.startsWith("meta.")) name = scope;
  }
  return name === undefined ? null : `grammar-${name.replace(/\.lean4$/, "").replaceAll(".", "-")}`;
}

function rainbowify(parts: SignaturePart[]): SignaturePart[] {
  const out: SignaturePart[] = [];
  const rainbow = createRainbowCounter();
  let inString = false;
  let inEscape = false;
  let quoted = false;
  for (const part of parts) {
    let plain = "";
    const flush = (): void => {
      if (plain !== "") {
        out.push({ t: plain, className: part.className });
        plain = "";
      }
    };
    for (const ch of part.t) {
      if (quoted) {
        quoted = false;
        plain += ch;
        continue;
      }
      if (inString) {
        if (ch === "\\") quoted = true;
        else if (ch === '"') inString = false;
        plain += ch;
        continue;
      }
      if (inEscape) {
        if (ch === "»") inEscape = false;
        plain += ch;
        continue;
      }
      if (ch === '"') {
        inString = true;
        plain += ch;
      } else if (ch === "«") {
        inEscape = true;
        plain += ch;
      } else if (OPEN_BRACKETS.has(ch)) {
        flush();
        out.push({ t: ch, className: rainbow.open() });
      } else if (CLOSE_BRACKETS.has(ch)) {
        flush();
        out.push({ t: ch, className: rainbow.close() });
      } else {
        plain += ch;
      }
    }
    flush();
  }
  return out;
}

export function createLeanGrammar(patterns: LanguageRegistration["patterns"] = []): LeanGrammar {
  const base = lean.find((language) => language.name === "lean");
  if (!base) throw new Error("Missing Lean grammar in @shikijs/langs/lean");
  const grammar = createShikiPrimitive({
    langs: [
      {
        ...base,
        patterns: [
          ...base.patterns,
          ...patterns,
          {
            name: "entity.name.type.lean4",
            match: "\\b[A-Z][A-Za-z0-9_'!?₀-₉]*",
          },
        ],
      },
    ],
    engine: createJavaScriptRegexEngine({ forgiving: true }),
  }).getLanguage(base.name);

  const spanCache = new Map<string, GrammarSpan[]>();
  const partsCache = new Map<string, SignaturePart[]>();

  function spans(code: string): GrammarSpan[] {
    const cached = spanCache.get(code);
    if (cached !== undefined) return cached;
    const result: GrammarSpan[] = [];
    let state = INITIAL;
    for (const [line, offset] of splitLines(code)) {
      const { tokens, ruleStack } = grammar.tokenizeLine(line, state);
      state = ruleStack;
      for (const token of tokens) {
        const className = grammarClass(token.scopes);
        const end = Math.min(line.length, token.endIndex);
        if (className !== null && token.startIndex < end) {
          result.push({
            from: offset + token.startIndex,
            to: offset + end,
            className,
          });
        }
      }
    }
    spanCache.set(code, result);
    return result;
  }

  function signatureParts(code: string): SignaturePart[] {
    const cached = partsCache.get(code);
    if (cached !== undefined) return cached;
    const parts: SignaturePart[] = [];
    let cursor = 0;
    for (const span of spans(code)) {
      if (span.from > cursor) parts.push({ t: code.slice(cursor, span.from), className: null });
      parts.push({
        t: code.slice(span.from, span.to),
        className: span.className,
      });
      cursor = span.to;
    }
    if (cursor < code.length) parts.push({ t: code.slice(cursor), className: null });
    const result = rainbowify(parts);
    partsCache.set(code, result);
    return result;
  }

  return {
    spans: (code) => spans(code).map((span) => ({ ...span })),
    signatureParts: (code) => signatureParts(code).map((part) => ({ ...part })),
  };
}

export const leanGrammar = createLeanGrammar();

export function subtractRanges(
  spans: GrammarSpan[],
  covered: { from: number; to: number }[],
): GrammarSpan[] {
  const out: GrammarSpan[] = [];
  for (const span of spans) {
    let cursor = span.from;
    for (const c of covered) {
      if (c.to <= cursor) continue;
      if (c.from >= span.to) break;
      if (c.from > cursor) out.push({ from: cursor, to: c.from, className: span.className });
      cursor = Math.max(cursor, c.to);
      if (cursor >= span.to) break;
    }
    if (cursor < span.to) out.push({ from: cursor, to: span.to, className: span.className });
  }
  return out.sort((left, right) => left.from - right.from);
}
