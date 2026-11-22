export const OPEN_BRACKETS = new Set(["(", "[", "{", "⟨", "⟦", "⦃", "⌜"]);
export const CLOSE_BRACKETS = new Set([")", "]", "}", "⟩", "⟧", "⦄", "⌝"]);
export const RAINBOW_CYCLE = 3;

export function rainbowClass(depth: number): string {
  return `rb-${(depth % RAINBOW_CYCLE) + 1}`;
}

export function createRainbowCounter(): {
  open: () => string;
  close: () => string;
} {
  let depth = 0;
  return {
    open: () => {
      const cls = rainbowClass(depth);
      depth += 1;
      return cls;
    },
    close: () => {
      depth = Math.max(0, depth - 1);
      return rainbowClass(depth);
    },
  };
}
