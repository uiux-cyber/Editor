import { create } from 'zustand';
import type { EaseCurve, EaseId, KeyframeProp } from '@/core/types';

interface GraphState {
  /** The curve editor covers the tracks. */
  open: boolean;
  /** Property shown (id of a channel, see channels.ts). */
  channel: string;
  /** Draw how fast the value changes under the curve. */
  speed: boolean;
  /** Easing copied with "Copy easing". */
  clipboard: { ease: EaseId; curve?: EaseCurve } | null;
}

export const useGraph = create<GraphState>()(() => ({ open: false, channel: 'x', speed: false, clipboard: null }));

export const toggleGraph = (): void => useGraph.setState((s) => ({ open: !s.open }));

/** Open the editor on a property, e.g. from its keyframe button in the inspector. */
export const openGraph = (prop?: KeyframeProp): void => useGraph.setState(prop ? { open: true, channel: prop } : { open: true });
