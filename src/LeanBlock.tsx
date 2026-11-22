import type { ComponentType } from "react";
import { CodeBlock } from "./CodeBlock";
import { leanAnchor } from "./data";
import type { CodeBlockProps } from "./flatten";
import { type PrepareOptions, prepareLeanBlock } from "./prepare";

export type LeanBlockProps = PrepareOptions & {
  module: string;
  anchor: string;
  dataDir?: string;
  className?: string;
  renderer?: ComponentType<CodeBlockProps>;
};

export async function LeanBlock({
  module: moduleName,
  anchor,
  dataDir,
  className,
  renderer: Renderer = CodeBlock,
  ...options
}: LeanBlockProps) {
  const data = prepareLeanBlock(leanAnchor(moduleName, anchor, dataDir), options);
  return (
    <figure className={className ? `lean-block ${className}` : "lean-block"}>
      <Renderer {...data} />
    </figure>
  );
}
