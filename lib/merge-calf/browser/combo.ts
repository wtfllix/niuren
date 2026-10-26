/** Presentation-only combo state, shared by the badge and voice callouts. */
export const COMBO_WINDOW_FRAMES = 60;
export type ComboState = { count: number; lastFrame: number; shownFrame: number; chainId: number };

export class ComboCounter {
  private state: ComboState | null = null;
  private chain = 0;
  merge(frame: number): ComboState {
    const previous = this.state;
    this.state = {
      count: previous && frame - previous.lastFrame <= COMBO_WINDOW_FRAMES ? previous.count + 1 : 1,
      lastFrame: frame, shownFrame: frame,
      chainId: previous && frame - previous.lastFrame <= COMBO_WINDOW_FRAMES ? previous.chainId : ++this.chain,
    };
    return { ...this.state };
  }
  clear() { this.state = null; this.chain = 0; }
}
