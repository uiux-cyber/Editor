/**
 * Live playback of timed media for the preview. Every video / audio clip near the playhead gets
 * its own media element, kept in sync with the timeline clock; element audio is routed through
 * Web Audio so clip volume, fades and the master level apply.
 */

import { mediaInstances, pictureRefsAt, soundsAt } from '@/core/nested';
import { sourceRange, sourceTimeAt, speedAt } from '@/core/timemap';
import type { AudioClip, ID, MediaAsset, Project, VideoClip } from '@/core/types';
import { buildChain, chainKey, type BuiltChain } from '../audio/chain';
import type { FrameImage } from '../compositor';
import { onInputsClosed, previewUrl } from '../media/assets';
import { ReverseAudio, ReverseFrames } from './reverse';

type MediaClip = VideoClip | AudioClip;

interface Slot {
  clipId: ID;
  url: string;
  el: HTMLVideoElement | HTMLAudioElement;
  isVideo: boolean;
  gain: GainNode | null;
  node: MediaElementAudioSourceNode | null;
  /** Bumped whenever a new picture becomes available while paused. */
  frameVersion: number;
  pendingSeek: number | null;
  /**
   * A seek finished while the playhead had already moved on (dragging a trim edge, scrubbing):
   * the next seek waits until this frame has been drawn (or until this time, ms), so the preview
   * shows each decoded frame instead of an element that is always seeking and never has one.
   */
  presentBy: number;
  lastUsed: number;
  cleanup: () => void;
  /** Per-clip processing chain between the element source and its gain (engine/audio). */
  chain: BuiltChain | null;
  /** Sum point of the clip's sources (element / reversed buffer) feeding the chain. */
  bus: GainNode | null;
  /** Reverse playback (decoded frames + rendered sound) for reversed clips. */
  rev: ReverseState | null;
  /** colour-audio: track bus the clip's gain currently feeds. */
  busTrack: ID | null;
}

/** Reverse playback state of a slot (see ./reverse.ts). */
interface ReverseState {
  frames: ReverseFrames | null;
  audio: ReverseAudio | null;
  node: AudioBufferSourceNode | null;
  /** Audio-clock time and clip-local time at which `node` started. */
  startedAt: number;
  startedLocal: number;
}

/** colour-audio: per-track mix bus (track mute + stereo peak metering). */
interface TrackBus {
  input: GainNode;
  splitter: ChannelSplitterNode;
  left: AnalyserNode;
  right: AnalyserNode;
  buf: Float32Array<ArrayBuffer>;
}

/**
 * Top-level track a clip instance plays on. Clips inside compound clips have instance ids
 * `compound/…/clip` and nested track ids: they play through the bus of the outermost compound's track.
 */
function topTrackOf(project: Project, instanceId: ID, trackId: ID): ID {
  const sep = instanceId.indexOf('/');
  return sep < 0 ? trackId : (project.clips[instanceId.slice(0, sep)]?.trackId ?? trackId);
}

const PRELOAD_AHEAD = 2.0;
const MAX_IDLE_SLOTS = 4;
const HARD_RESYNC = 0.28;
/** Longest a seek waits for the previous frame to be drawn (see Slot.presentBy). */
const PRESENT_WAIT_MS = 150;

export class MediaPool {
  private slots = new Map<ID, Slot>();
  private host: HTMLDivElement;
  private audioCtx: AudioContext | null = null;
  private master: GainNode | null = null;
  private monitor: GainNode | null = null;
  /** Stereo taps of the master output for the timeline's level meter. */
  private masterTap: { left: AnalyserNode; right: AnalyserNode; buf: Float32Array<ArrayBuffer> } | null = null;
  private tick = 0;
  /** Clips whose picture is on screen at the last sync. */
  private onScreen = new Set<ID>();
  private masterVolume = 1;
  private buses = new Map<ID, TrackBus>();
  private offInputsClosed: () => void;
  /** Called when a paused element has decoded a new frame and the preview should repaint. */
  onFrame: () => void = () => undefined;

  constructor() {
    // Elements live in a hidden host so Chromium keeps decoding them normally.
    this.host = document.createElement('div');
    this.host.setAttribute('aria-hidden', 'true');
    this.host.style.cssText = 'position:fixed;left:-10px;top:-10px;width:2px;height:2px;overflow:hidden;opacity:0;pointer-events:none;';
    document.body.appendChild(this.host);
    // Reversed clips decode from the shared inputs: once those are closed they start afresh.
    this.offInputsClosed = onInputsClosed(() => {
      for (const slot of this.slots.values()) this.dropReverse(slot);
    });
  }

  private ensureAudio(): AudioContext {
    if (!this.audioCtx) {
      this.audioCtx = new AudioContext({ latencyHint: 'interactive' });
      this.master = this.audioCtx.createGain();
      // The preview volume only changes what is heard: the meter reads the mix before it, which
      // is the level an export has.
      this.monitor = this.audioCtx.createGain();
      this.monitor.gain.value = this.masterVolume;
      this.master.connect(this.monitor);
      this.monitor.connect(this.audioCtx.destination);
      const stereo = this.audioCtx.createGain();
      stereo.channelCount = 2;
      stereo.channelCountMode = 'explicit';
      const splitter = this.audioCtx.createChannelSplitter(2);
      const left = this.audioCtx.createAnalyser();
      const right = this.audioCtx.createAnalyser();
      left.fftSize = right.fftSize = 2048;
      this.master.connect(stereo);
      stereo.connect(splitter);
      splitter.connect(left, 0);
      splitter.connect(right, 1);
      this.masterTap = { left, right, buf: new Float32Array(left.fftSize) };
    }
    return this.audioCtx;
  }

  setMasterVolume(v: number): void {
    this.masterVolume = Math.min(2, Math.max(0, v));
    if (this.monitor) this.monitor.gain.value = this.masterVolume;
  }

  private createSlot(clip: MediaClip, url: string): Slot {
    const isVideo = clip.type === 'video';
    const el = document.createElement(isVideo ? 'video' : 'audio') as HTMLVideoElement | HTMLAudioElement;
    el.crossOrigin = 'anonymous';
    el.preload = 'auto';
    if (isVideo) (el as HTMLVideoElement).playsInline = true;
    el.preservesPitch = false;
    el.src = url;
    this.host.appendChild(el);

    const slot: Slot = { clipId: clip.id, url, el, isVideo, gain: null, node: null, frameVersion: 1, pendingSeek: null, presentBy: 0, lastUsed: this.tick, cleanup: () => undefined, chain: null, bus: null, rev: null, busTrack: null };

    try {
      const ctx = this.ensureAudio();
      slot.node = ctx.createMediaElementSource(el);
      slot.bus = ctx.createGain();
      slot.node.connect(slot.bus);
      slot.gain = ctx.createGain();
      slot.gain.gain.value = 0;
      this.routeToBus(slot, clip.trackId);
      this.wireChain(slot, clip);
    } catch (err) {
      console.warn('[preview] audio routing unavailable', err);
      el.muted = true;
    }

    const bump = (): void => {
      slot.frameVersion++;
      this.onFrame();
    };
    const onSeeked = (): void => {
      if (slot.pendingSeek !== null && Math.abs(el.currentTime - slot.pendingSeek) > 0.001) {
        if (!this.onScreen.has(slot.clipId)) {
          // Not on screen: go straight on to where it is wanted now.
          const target = slot.pendingSeek;
          slot.pendingSeek = null;
          el.currentTime = target;
          return;
        }
        // Show this frame first, then go on (see presentBy).
        slot.presentBy = performance.now() + PRESENT_WAIT_MS;
      } else {
        slot.pendingSeek = null;
      }
      bump();
    };
    el.addEventListener('seeked', onSeeked);
    el.addEventListener('loadeddata', bump);
    el.addEventListener('canplay', bump);
    slot.cleanup = () => {
      el.removeEventListener('seeked', onSeeked);
      el.removeEventListener('loadeddata', bump);
      el.removeEventListener('canplay', bump);
    };
    return slot;
  }

  /** (Re)connect sources → processing chain → gain for a clip's current settings. */
  private wireChain(slot: Slot, clip: MediaClip): void {
    const src = slot.bus ?? slot.node;
    if (!src || !slot.gain || !this.audioCtx) return;
    try {
      src.disconnect();
    } catch {
      /* not connected yet */
    }
    slot.chain?.dispose();
    const chain = buildChain(this.audioCtx, clip, 'preview');
    slot.chain = chain;
    if (chain.input && chain.output) {
      src.connect(chain.input);
      chain.output.connect(slot.gain);
    } else {
      src.connect(slot.gain);
    }
  }

  // --- colour-audio: per-track buses ---------------------------------------------------------

  private busFor(trackId: ID): TrackBus | null {
    let bus = this.buses.get(trackId);
    if (bus) return bus;
    if (!this.audioCtx || !this.master) return null;
    const ctx = this.audioCtx;
    // Explicit stereo so mono sources are up-mixed to both meter channels.
    const input = ctx.createGain();
    input.channelCount = 2;
    input.channelCountMode = 'explicit';
    input.channelInterpretation = 'speakers';
    const splitter = ctx.createChannelSplitter(2);
    const left = ctx.createAnalyser();
    const right = ctx.createAnalyser();
    left.fftSize = right.fftSize = 2048;
    input.connect(this.master);
    input.connect(splitter);
    splitter.connect(left, 0);
    splitter.connect(right, 1);
    bus = { input, splitter, left, right, buf: new Float32Array(left.fftSize) };
    this.buses.set(trackId, bus);
    return bus;
  }

  /** Connect a slot's gain to the bus of its track (clips can move between tracks). */
  private routeToBus(slot: Slot, trackId: ID): void {
    if (!slot.gain || slot.busTrack === trackId) return;
    const bus = this.busFor(trackId);
    try {
      slot.gain.disconnect();
    } catch {
      /* not connected yet */
    }
    slot.gain.connect(bus ? bus.input : this.master!);
    slot.busTrack = trackId;
  }

  /** Apply track mutes to the buses and drop buses of deleted tracks. */
  private syncBuses(project: Project): void {
    if (!this.audioCtx) return;
    const tracks = new Map(project.tracks.map((t) => [t.id, t]));
    for (const [id, bus] of this.buses) {
      const track = tracks.get(id);
      if (!track) {
        try {
          bus.input.disconnect();
          bus.splitter.disconnect();
        } catch {
          /* already gone */
        }
        this.buses.delete(id);
        continue;
      }
      bus.input.gain.setTargetAtTime(track.muted ? 0 : 1, this.audioCtx.currentTime, 0.01);
    }
  }

  private static peak(an: AnalyserNode, buf: Float32Array<ArrayBuffer>): number {
    an.getFloatTimeDomainData(buf);
    let p = 0;
    for (let i = 0; i < buf.length; i++) {
      const v = Math.abs(buf[i]);
      if (v > p) p = v;
    }
    return p;
  }

  /** Stereo peak levels (linear) of the master output. */
  masterLevels(): [number, number] {
    const tap = this.masterTap;
    return tap ? [MediaPool.peak(tap.left, tap.buf), MediaPool.peak(tap.right, tap.buf)] : [0, 0];
  }

  /** Stereo peak levels (linear) of a track's bus. */
  trackLevels(trackId: ID): [number, number] {
    const bus = this.buses.get(trackId);
    if (!bus) return [0, 0];
    return [MediaPool.peak(bus.left, bus.buf), MediaPool.peak(bus.right, bus.buf)];
  }

  // --- end colour-audio ----------------------------------------------------------------------

  private destroySlot(slot: Slot): void {
    slot.cleanup();
    this.dropReverse(slot);
    try {
      slot.el.pause();
      slot.node?.disconnect();
      slot.bus?.disconnect();
      slot.chain?.dispose();
      slot.gain?.disconnect();
      slot.el.removeAttribute('src');
      slot.el.load();
    } catch {
      /* element already gone */
    }
    slot.el.remove();
    this.slots.delete(slot.clipId);
  }

  private slotFor(clip: MediaClip): Slot | null {
    // The proxy when "Use proxies" is on and it is ready (a changed URL recreates the element).
    const url = previewUrl(clip.assetId);
    if (!url) return null;
    let slot = this.slots.get(clip.id);
    if (slot && slot.url !== url) {
      this.destroySlot(slot);
      slot = undefined;
    }
    if (!slot) {
      slot = this.createSlot(clip, url);
      this.slots.set(clip.id, slot);
    }
    slot.lastUsed = this.tick;
    return slot;
  }

  private seek(slot: Slot, target: number): void {
    const el = slot.el;
    if (el.seeking || (slot.presentBy && performance.now() < slot.presentBy)) {
      slot.pendingSeek = target;
      return;
    }
    slot.presentBy = 0;
    slot.pendingSeek = null;
    try {
      el.currentTime = target;
    } catch {
      /* not seekable yet; `loadeddata` will trigger another sync */
    }
  }

  /**
   * Bring every element in line with the timeline. Call on each playback tick and after seeks
   * or project edits.
   */
  sync(project: Project, time: number, playing: boolean): void {
    this.tick++;
    const fps = project.settings.fps;
    const wanted = new Map<ID, { clip: MediaClip; localTime: number; gain: number; active: boolean }>();

    // Pictures on screen (including the handles used by transitions and clips inside compound
    // clips, which come as instance clips with their own ids).
    this.onScreen = new Set();
    for (const ref of pictureRefsAt(project, time)) {
      wanted.set(ref.clip.id, { clip: ref.clip, localTime: ref.localTime, gain: 0, active: true });
      this.onScreen.add(ref.clip.id);
    }
    // Sound.
    for (const a of soundsAt(project, time)) {
      const w = wanted.get(a.clip.id);
      if (w) w.gain = a.gain;
      else wanted.set(a.clip.id, { clip: a.clip, localTime: a.localTime, gain: a.gain, active: true });
    }
    // Clips about to start: create and pre-seek their elements so the cut is seamless.
    for (const inst of mediaInstances(project)) {
      if (inst.from > time + PRELOAD_AHEAD) break;
      const clip = inst.clip;
      if (inst.from > time && !wanted.has(clip.id)) wanted.set(clip.id, { clip, localTime: inst.from - inst.origin, gain: 0, active: false });
      // Keep the element of a clip we just left for a moment (scrubbing back and forth).
      else if (inst.to <= time && time - inst.to < 0.5 && !wanted.has(clip.id) && this.slots.has(clip.id)) {
        this.slots.get(clip.id)!.lastUsed = this.tick;
      }
    }

    if (playing && this.audioCtx && this.audioCtx.state === 'suspended') void this.audioCtx.resume();
    this.syncBuses(project);

    for (const w of wanted.values()) {
      const asset = project.assets[w.clip.assetId];
      if (!asset) continue;
      const slot = this.slotFor(w.clip);
      if (!slot) continue;
      this.routeToBus(slot, topTrackOf(project, w.clip.id, w.clip.trackId));
      if (slot.node && slot.gain && slot.chain && slot.chain.key !== chainKey(w.clip)) this.wireChain(slot, w.clip);
      const el = slot.el;
      const maxT = asset.duration > 0 ? Math.max(0, asset.duration - 0.02) : Infinity;
      const desired = Math.min(Math.max(sourceTimeAt(w.clip, w.localTime), 0), maxT);
      // Speed ramps drive the rate continuously; freeze frames hold a paused element.
      const rate = Math.min(16, Math.max(0.0625, speedAt(w.clip, w.localTime) || 1));
      if (slot.gain) {
        const g = playing && w.active ? w.gain : 0;
        // Short smoothing avoids zipper noise on fades.
        slot.gain.gain.setTargetAtTime(g, this.audioCtx!.currentTime, 0.012);
      }
      if (el.preservesPitch !== !!w.clip.preservePitch) el.preservesPitch = !!w.clip.preservePitch;

      if (w.clip.reverse && !w.clip.freeze) {
        // Media elements cannot play backwards: decoded frames + a rendered reversed sound.
        if (!el.paused) el.pause();
        this.syncReverse(slot, w.clip, asset, w.localTime, desired, playing && w.active);
        continue;
      }
      if (slot.rev) this.dropReverse(slot);

      if (playing && w.active && el.readyState >= 1 && !w.clip.freeze) {
        if (el.playbackRate !== rate) el.playbackRate = rate;
        const atEnd = desired >= maxT - 0.001;
        if (el.paused) {
          if (!atEnd) {
            if (Math.abs(el.currentTime - desired) > 0.04) this.seek(slot, desired);
            void el.play().catch(() => undefined);
          }
        } else if (!el.seeking) {
          const drift = el.currentTime - desired;
          if (Math.abs(drift) > HARD_RESYNC * Math.max(1, rate)) {
            this.seek(slot, desired);
          } else if (Math.abs(drift) > 0.045) {
            // Gently steer back instead of jumping (inaudible, avoids visible stutter).
            el.playbackRate = rate * (1 - Math.max(-0.08, Math.min(0.08, drift)));
          }
        }
      } else {
        if (!el.paused) el.pause();
        if (el.readyState >= 1) {
          const target = slot.pendingSeek ?? el.currentTime;
          // A seek still waiting (for its previous frame to be drawn) is started once it may.
          if (Math.abs(target - desired) > 0.5 / fps || (slot.pendingSeek !== null && !el.seeking)) this.seek(slot, desired);
        }
      }
    }

    // Silence and pause everything that is no longer needed; drop the oldest idle elements.
    const idle: Slot[] = [];
    for (const slot of this.slots.values()) {
      if (wanted.has(slot.clipId)) continue;
      if (!slot.el.paused) slot.el.pause();
      if (slot.rev) this.stopReverseSound(slot.rev);
      if (slot.gain && this.audioCtx) slot.gain.gain.setTargetAtTime(0, this.audioCtx.currentTime, 0.01);
      // Instance clips of compound clips are not in project.clips: they simply age out.
      if (!project.clips[slot.clipId] && !slot.clipId.includes('/')) this.destroySlot(slot);
      else idle.push(slot);
    }
    if (idle.length > MAX_IDLE_SLOTS) {
      idle.sort((a, b) => a.lastUsed - b.lastUsed);
      for (const slot of idle.slice(0, idle.length - MAX_IDLE_SLOTS)) this.destroySlot(slot);
    }
  }

  /** Start / steer / stop the reverse playback of a slot. */
  private syncReverse(slot: Slot, clip: MediaClip, asset: MediaAsset, localTime: number, sourceTime: number, playing: boolean): void {
    const rev = (slot.rev ??= { frames: null, audio: null, node: null, startedAt: 0, startedLocal: 0 });
    if (clip.type === 'video' && asset.hasVideo) {
      rev.frames ??= new ReverseFrames(asset, () => {
        slot.frameVersion++;
        this.onFrame();
      });
      rev.frames.want(sourceTime, sourceRange(clip).from, playing);
    }
    if (!this.audioCtx || !slot.bus) return;
    rev.audio ??= new ReverseAudio(this.audioCtx);
    rev.audio.prepare(clip, asset);
    const ctx = this.audioCtx;
    const buffer = rev.audio.buffer;
    if (playing && buffer && localTime >= 0 && localTime < clip.duration) {
      const at = rev.node ? rev.startedLocal + (ctx.currentTime - rev.startedAt) : -1;
      if (!rev.node || rev.node.buffer !== buffer || Math.abs(at - localTime) > 0.06) {
        this.stopReverseSound(rev);
        const node = ctx.createBufferSource();
        node.buffer = buffer;
        node.connect(slot.bus);
        node.start(0, Math.max(0, localTime));
        rev.node = node;
        rev.startedAt = ctx.currentTime;
        rev.startedLocal = localTime;
      }
    } else {
      this.stopReverseSound(rev);
    }
  }

  private stopReverseSound(rev: ReverseState): void {
    if (!rev.node) return;
    try {
      rev.node.stop();
      rev.node.disconnect();
    } catch {
      /* already stopped */
    }
    rev.node = null;
  }

  private dropReverse(slot: Slot): void {
    if (!slot.rev) return;
    this.stopReverseSound(slot.rev);
    slot.rev.frames?.dispose();
    slot.rev.audio?.dispose();
    slot.rev = null;
  }

  /** Current picture of a video clip (its element, or decoded frames for reversed clips). */
  videoFrame(clip: VideoClip, sourceTime?: number): FrameImage | null {
    const slot = this.slots.get(clip.id);
    if (!slot || !slot.isVideo) return null;
    if (clip.reverse && !clip.freeze && slot.rev?.frames) {
      return slot.rev.frames.frame(sourceTime ?? sourceTimeAt(clip, 0));
    }
    const el = slot.el as HTMLVideoElement;
    if (el.readyState < 2 || el.videoWidth === 0) return null;
    if (slot.presentBy) {
      // This frame is being drawn now: the waiting seek can start once the render is done.
      slot.presentBy = 0;
      queueMicrotask(() => {
        if (this.slots.get(slot.clipId) === slot && slot.pendingSeek !== null && !slot.presentBy) this.seek(slot, slot.pendingSeek);
      });
    }
    return {
      source: el,
      width: el.videoWidth,
      height: el.videoHeight,
      version: slot.frameVersion * 100003 + (Math.round(el.currentTime * 600) % 100003),
    };
  }

  /**
   * True when a video on screen has no picture at all yet (its element was just created, or it
   * seeked somewhere it has not decoded): drawing now would show a hole where it belongs.
   */
  awaitingPicture(): boolean {
    for (const id of this.onScreen) {
      const slot = this.slots.get(id);
      if (!slot || !slot.isVideo || slot.rev) continue;
      const el = slot.el as HTMLVideoElement;
      if (el.error) continue;
      if (el.readyState < 2 || el.videoWidth === 0) return true;
    }
    return false;
  }

  /** True while any needed element is still seeking / buffering (the picture may be stale). */
  isSettling(): boolean {
    for (const slot of this.slots.values()) {
      if (slot.lastUsed !== this.tick) continue;
      if (slot.rev?.frames) {
        if (slot.rev.frames.settling(slot.rev.frames.lastTarget)) return true;
        continue;
      }
      if (slot.el.seeking || slot.pendingSeek !== null || slot.el.readyState < 2) return true;
    }
    return false;
  }

  pauseAll(): void {
    for (const slot of this.slots.values()) {
      if (slot.rev) this.stopReverseSound(slot.rev);
      if (!slot.el.paused) slot.el.pause();
      if (slot.gain && this.audioCtx) slot.gain.gain.setTargetAtTime(0, this.audioCtx.currentTime, 0.01);
    }
  }

  reset(): void {
    for (const slot of [...this.slots.values()]) this.destroySlot(slot);
  }

  dispose(): void {
    this.offInputsClosed();
    this.reset();
    this.host.remove();
    void this.audioCtx?.close();
    this.audioCtx = null;
  }
}
