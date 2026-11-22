import type { ReactNode } from "react";
import type { CodeBlockProps, LensMessage, MessagePiece } from "./flatten";
import type { Severity } from "./highlighted";

export type { CodeBlockProps } from "./flatten";

export const severityRank: Record<Severity, number> = {
  info: 0,
  warning: 1,
  error: 2,
};

export function spanSeverities(messages: LensMessage[]) {
  const severities = new Map<number, Severity>();
  for (const message of messages) {
    if (message.spanId === null) continue;
    const previous = severities.get(message.spanId);
    if (previous === undefined || severityRank[message.severity] > severityRank[previous]) {
      severities.set(message.spanId, message.severity);
    }
  }
  return severities;
}

function renderCode({ segments, grammarSpans, focusBindings, messages }: CodeBlockProps) {
  const focus = new Set(focusBindings);
  const severities = spanSeverities(messages);
  const nodes: ReactNode[] = [];
  let offset = 0;
  let spanIndex = 0;
  let span = grammarSpans[spanIndex];
  for (const segment of segments) {
    const from = offset;
    const to = from + segment.content.length;
    const severity = segment.spanId === null ? undefined : severities.get(segment.spanId);
    const classes = [
      segment.className,
      segment.binding !== null && focus.has(segment.binding) && "tok-focus",
      severity && `msg-underline-${severity}`,
    ].filter(Boolean);
    while (offset < to) {
      while (span !== undefined && span.to <= offset) span = grammarSpans[++spanIndex];
      const activeSpan = span && span.from <= offset ? span : undefined;
      const end = Math.min(to, activeSpan?.to ?? span?.from ?? to);
      const className = (activeSpan ? [...classes, activeSpan.className] : classes).join(" ");
      const content = segment.content.slice(offset - from, end - from);
      nodes.push(
        className || segment.binding !== null ? (
          <span
            key={offset}
            className={className || undefined}
            data-binding={segment.binding ?? undefined}
          >
            {content}
          </span>
        ) : (
          content
        ),
      );
      offset = end;
    }
  }
  return nodes;
}

function renderMessagePieces(pieces: MessagePiece[]) {
  let offset = 0;
  return pieces.map(({ content, className }) => {
    const from = offset;
    offset += content.length;
    return className === null || content === "" ? (
      content
    ) : (
      <span key={from} className={className}>
        {content}
      </span>
    );
  });
}

export function StaticCodeBlock(props: CodeBlockProps) {
  const messageCounts = new Map<string, number>();
  return (
    <div className="lean-code">
      <pre>
        <code>{renderCode(props)}</code>
      </pre>
      {props.messages.length > 0 && (
        <div className="lean-lenses">
          {props.messages.map((message) => {
            const source = `${message.at}-${message.spanId}-${message.severity}`;
            const count = messageCounts.get(source) ?? 0;
            messageCounts.set(source, count + 1);
            return (
              <div key={`${source}-${count}`} className={`lean-lens lean-lens-${message.severity}`}>
                {renderMessagePieces(message.pieces)}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
