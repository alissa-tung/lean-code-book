"use client";

import {
  EditorState,
  type Extension,
  type Range,
  RangeSet,
  StateEffect,
  StateField,
  Text,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  GutterMarker,
  gutterLineClass,
  hoverTooltip,
  lineNumbers,
  WidgetType,
} from "@codemirror/view";
import MarkdownIt from "markdown-it";
import { useLayoutEffect, useRef, useState } from "react";
import type { ClientSegment, LensMessage, MessagePiece } from "./flatten";
import type { Severity } from "./highlighted";
import {
  type CodeBlockProps,
  StaticCodeBlock,
  severityRank,
  spanSeverities,
} from "./StaticCodeBlock";

const defaultExtensions = lineNumbers();
const markdown = new MarkdownIt({ html: false, linkify: false });

const piecesToDom = (pieces: MessagePiece[], parent: HTMLElement): void => {
  for (const piece of pieces) {
    if (piece.className === null) {
      parent.appendChild(document.createTextNode(piece.content));
    } else {
      const span = document.createElement("span");
      span.className = piece.className;
      span.textContent = piece.content;
      parent.appendChild(span);
    }
  }
};

class MessageLensWidget extends WidgetType {
  readonly messages: LensMessage[];

  constructor(messages: LensMessage[]) {
    super();
    this.messages = messages;
  }

  override toDOM(): HTMLElement {
    const dom = document.createElement("div");
    dom.className = "lean-lenses";
    for (const m of this.messages) {
      const lens = document.createElement("div");
      lens.className = `lean-lens lean-lens-${m.severity}`;
      piecesToDom(m.pieces, lens);
      dom.appendChild(lens);
    }
    return dom;
  }

  override eq(other: MessageLensWidget): boolean {
    return other.messages === this.messages;
  }
}

class SeverityMarker extends GutterMarker {
  override elementClass: string;

  constructor(severity: Severity) {
    super();
    this.elementClass = `gutter-sev-${severity}`;
  }
}

export function CodeBlock({
  extensions = defaultExtensions,
  ...props
}: CodeBlockProps & { extensions?: Extension }) {
  const { segments, hovers, messages, grammarSpans, termRanges, focusBindings } = props;
  const host = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);

  useLayoutEffect(() => {
    if (host.current === null) return;
    const focus = new Set(focusBindings);
    const spanSeverity = spanSeverities(messages);
    let doc = "";
    const located: { from: number; to: number; seg: ClientSegment }[] = [];
    const spanRanges = new Map<number, { from: number; to: number }>();
    const marks: Range<Decoration>[] = [];
    for (const s of segments) {
      const from = doc.length;
      doc += s.content;
      located.push({ from, to: doc.length, seg: s });
      if (s.spanId !== null) {
        const range = spanRanges.get(s.spanId);
        spanRanges.set(s.spanId, {
          from: range === undefined ? from : range.from,
          to: doc.length,
        });
      }
      const focused = s.binding !== null && focus.has(s.binding);
      const className =
        [s.className, focused ? "tok-focus" : null].filter(Boolean).join(" ") || null;
      if (className !== null || s.binding !== null) {
        const attributes: Record<string, string> = {};
        if (className !== null) attributes["class"] = className;
        if (s.binding !== null) attributes["data-binding"] = s.binding;
        marks.push(Decoration.mark({ attributes }).range(from, doc.length));
      }
    }
    for (const g of grammarSpans) {
      marks.push(
        Decoration.mark({
          class: g.className,
        }).range(g.from, g.to),
      );
    }

    const offsetAt = (segmentIndex: number) => located[segmentIndex]?.from ?? doc.length;
    const docLines = Text.of(doc.split("\n"));

    const byPos = new Map<number, LensMessage[]>();
    const gutterBySeverity = new Map<number, Severity>();
    const markLines = (fromLine: number, toLine: number, sev: Severity) => {
      for (let n = fromLine; n <= toLine; n++) {
        const line = docLines.line(n);
        const prev = gutterBySeverity.get(line.from);
        if (prev === undefined || severityRank[sev] > severityRank[prev])
          gutterBySeverity.set(line.from, sev);
      }
    };
    for (const m of messages) {
      const range = m.spanId !== null ? spanRanges.get(m.spanId) : undefined;
      let pos: number;
      if (range !== undefined) {
        const lastLine = docLines.lineAt(range.to);
        pos = lastLine.to;
        markLines(docLines.lineAt(range.from).number, lastLine.number, m.severity);
      } else {
        const line = docLines.lineAt(offsetAt(m.at));
        pos = line.to;
        markLines(line.number, line.number, m.severity);
      }
      const list = byPos.get(pos) ?? [];
      list.push(m);
      byPos.set(pos, list);
    }
    const lenses: Range<Decoration>[] = [...byPos.entries()].map(([pos, list]) =>
      Decoration.widget({
        widget: new MessageLensWidget(list),
        block: true,
        side: 1,
      }).range(pos),
    );
    const gutterSet = RangeSet.of(
      [...gutterBySeverity.entries()].map(([p, severity]) => new SeverityMarker(severity).range(p)),
      true,
    );

    for (const [spanId, severity] of spanSeverity) {
      const range = spanRanges.get(spanId);
      if (range !== undefined)
        marks.push(
          Decoration.mark({ class: `msg-underline-${severity}` }).range(range.from, range.to),
        );
    }
    const spanMessages = new Map<number, LensMessage[]>();
    for (const m of messages) {
      if (m.spanId === null) continue;
      const list = spanMessages.get(m.spanId) ?? [];
      list.push(m);
      spanMessages.set(m.spanId, list);
    }

    const tooltips = hoverTooltip((_view, pos) => {
      const hit = located.find((l) => l.from <= pos && pos < l.to);
      if (hit === undefined) return null;
      const hover = hit.seg.hoverId === null ? undefined : hovers[hit.seg.hoverId];
      const spanMsgs = hit.seg.spanId === null ? undefined : spanMessages.get(hit.seg.spanId);
      if (hover === undefined && spanMsgs === undefined) return null;
      return {
        pos: hit.from,
        end: hit.to,
        create: () => {
          const dom = document.createElement("div");
          dom.className = "lean-tooltip";
          if (hover !== undefined && hover.code !== null) {
            const code = document.createElement("div");
            code.className = "lean-tooltip-code";
            if (hover.parts === null) {
              code.textContent = hover.code;
            } else {
              for (const part of hover.parts) {
                if (part.className === null) {
                  code.appendChild(document.createTextNode(part.t));
                } else {
                  const span = document.createElement("span");
                  span.className = part.className;
                  span.textContent = part.t;
                  code.appendChild(span);
                }
              }
            }
            dom.appendChild(code);
          }
          if (hover !== undefined && hover.docs !== null && hover.docs !== "") {
            const docs = document.createElement("div");
            docs.className = "lean-tooltip-docs";
            docs.innerHTML = markdown.render(hover.docs);
            dom.appendChild(docs);
          }
          for (const m of spanMsgs ?? []) {
            const msg = document.createElement("div");
            msg.className = `lean-tooltip-message lean-lens-${m.severity}`;
            piecesToDom(m.pieces, msg);
            dom.appendChild(msg);
          }
          return { dom };
        },
      };
    });

    const bindingRanges = new Map<string, { from: number; to: number }[]>();
    for (const l of located) {
      if (l.seg.binding === null) continue;
      const list = bindingRanges.get(l.seg.binding) ?? [];
      list.push({ from: l.from, to: l.to });
      bindingRanges.set(l.seg.binding, list);
    }
    const occurrenceMark = Decoration.mark({ class: "occ-highlight" });
    const setHoveredBinding = StateEffect.define<string | null>();
    const hoveredBinding = StateField.define<string | null>({
      create: () => null,
      update: (value, tr) => {
        let next = value;
        for (const e of tr.effects) if (e.is(setHoveredBinding)) next = e.value;
        return next;
      },
      provide: (field) =>
        EditorView.decorations.from(field, (binding) => {
          if (binding === null) return Decoration.none;
          const ranges = bindingRanges.get(binding);
          if (ranges === undefined || ranges.length < 2) return Decoration.none;
          return Decoration.set(ranges.map((r) => occurrenceMark.range(r.from, r.to)));
        }),
    });

    const regionRanges = termRanges.map((r) => ({
      from: offsetAt(r.from),
      to: offsetAt(r.to),
    }));
    const rangeAt = (pos: number): { from: number; to: number } | null => {
      const hit = located.find((l) => l.from <= pos && pos < l.to);
      if (hit === undefined || hit.seg.selfRanged) return null;
      let best: { from: number; to: number } | null = null;
      for (const r of regionRanges) {
        if (r.from <= pos && pos < r.to) {
          if (best === null || r.to - r.from < best.to - best.from) best = r;
        }
      }
      return best;
    };
    const hoverRangeMark = Decoration.mark({ class: "hover-range" });
    const setHoverRange = StateEffect.define<{
      from: number;
      to: number;
    } | null>();
    const hoverRange = StateField.define<{ from: number; to: number } | null>({
      create: () => null,
      update: (value, tr) => {
        let next = value;
        for (const e of tr.effects) if (e.is(setHoverRange)) next = e.value;
        return next;
      },
      provide: (field) =>
        EditorView.decorations.from(field, (range) =>
          range === null
            ? Decoration.none
            : Decoration.set([hoverRangeMark.range(range.from, range.to)]),
        ),
    });

    const hoverEffects = [
      hoveredBinding,
      hoverRange,
      EditorView.domEventHandlers({
        mousemove: (event, view) => {
          const effects: StateEffect<unknown>[] = [];
          const target =
            event.target instanceof HTMLElement ? event.target.closest("[data-binding]") : null;
          const binding =
            target !== null && view.contentDOM.contains(target)
              ? target.getAttribute("data-binding")
              : null;
          if (view.state.field(hoveredBinding) !== binding)
            effects.push(setHoveredBinding.of(binding));
          const pos = view.posAtCoords({
            x: event.clientX,
            y: event.clientY,
          });
          const range = pos === null ? null : rangeAt(pos);
          const prev = view.state.field(hoverRange);
          if (prev?.from !== range?.from || prev?.to !== range?.to)
            effects.push(setHoverRange.of(range));
          if (effects.length > 0) view.dispatch({ effects });
        },
        mouseleave: (event, view) => {
          if (event.relatedTarget instanceof Node && view.dom.contains(event.relatedTarget)) return;
          const effects: StateEffect<unknown>[] = [];
          if (view.state.field(hoveredBinding) !== null) effects.push(setHoveredBinding.of(null));
          if (view.state.field(hoverRange) !== null) effects.push(setHoverRange.of(null));
          if (effects.length > 0) view.dispatch({ effects });
        },
      }),
    ];

    const view = new EditorView({
      state: EditorState.create({
        doc: docLines,
        extensions: [
          EditorState.readOnly.of(true),
          EditorView.editable.of(false),
          extensions,
          EditorView.decorations.of(RangeSet.of(marks, true)),
          EditorView.decorations.of(RangeSet.of(lenses, true)),
          gutterLineClass.of(gutterSet),
          tooltips,
          hoverEffects,
        ],
      }),
      parent: host.current,
    });
    setMounted(true);
    return () => view.destroy();
  }, [segments, hovers, messages, grammarSpans, termRanges, focusBindings, extensions]);

  return (
    <>
      {!mounted && <StaticCodeBlock {...props} />}
      <div className={mounted ? "lean-code" : undefined} ref={host} />
    </>
  );
}
