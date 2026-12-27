// The story clock drives the video. Encoding speed and the screen refresh rate have
// no bearing on which frames are recorded.
import type { Story } from "@lonely-chart/contracts";
import { exportSvg, svgFile, type Theme } from "@lonely-chart/renderer-svg";
import { frameAt, type PlanIndex, type Position } from "@lonely-chart/visual-runtime";

const width = 1280;
const height = 720;
const fps = 25;
const interval = 1000 / fps;
const maxMs = 600_000;
const maxBytes = 192 * 1024 * 1024;

interface Sample {
  timestamp: number;
  position: Position;
}

/** Main path in playback order. Round only at frame boundaries, never once per scene. */
export function* movieSamples(story: Story): Generator<Sample> {
  const scenes = new Map(story.scenes.map(scene => [scene.id, scene]));
  const visited = new Set<string>();
  let path: string[] = [];
  let id = story.scenes[0]?.id;
  let start = 0;
  let clock = 0;
  while (id !== undefined) {
    if (visited.has(id)) throw new Error("This path contains a cycle. Give it an ending first.");
    const scene = scenes.get(id);
    if (!scene) throw new Error("A scene on this path is missing.");
    visited.add(id);
    path = [...path, id];
    const end = start + Math.max(1, scene.durationMs);
    if (!Number.isFinite(end) || end > maxMs || clock >= maxMs) throw new Error("Export a shorter story of at most 10 minutes.");
    id = scene.next[0];
    do {
      const final = id === undefined && clock + interval >= end;
      const timeMs = final ? scene.durationMs : Math.min(scene.durationMs, clock - start);
      yield { timestamp: clock * 1000, position: { story: story.id, path, timeMs } };
      clock += interval;
    } while (clock < end);
    start = end;
  }
}

interface Packet {
  time: number;
  key: boolean;
  bytes: Uint8Array<ArrayBuffer>;
}

// WebM uses big-endian integers, element identifiers and variable-width lengths.
// Blob parts keep the encoded payload out of JS arrays of numbers.
function uint(value: number, length = 1): Uint8Array<ArrayBuffer> {
  while (value >= 256 ** length) length++;
  const result = new Uint8Array(length);
  for (let i = length - 1; i >= 0; i--) {
    result[i] = value % 256;
    value = Math.floor(value / 256);
  }
  return result;
}

function element(id: number, ...parts: BlobPart[]): Blob {
  const body = new Blob(parts);
  let size = 1;
  while (body.size >= 2 ** (7 * size) - 1) size++;
  return new Blob([uint(id), uint(body.size + 2 ** (7 * size), size), body]);
}

/** A single video track of VP8 with millisecond timestamps and no audio. */
export function webm(packets: Packet[]): Blob {
  if (!packets[0]?.key) throw new Error("The encoder returned no frames starting at a keyframe.");
  const header = element(0x1a45dfa3,
    element(0x4286, uint(1)), element(0x42f7, uint(1)), element(0x42f2, uint(4)), element(0x42f3, uint(8)),
    element(0x4282, "webm"), element(0x4287, uint(2)), element(0x4285, uint(2)));
  const duration = new ArrayBuffer(8);
  new DataView(duration).setFloat64(0, packets.length * interval);
  const info = element(0x1549a966, element(0x2ad7b1, uint(1_000_000)), element(0x4489, duration),
    element(0x4d80, "lonely-chart"), element(0x5741, "lonely-chart"));
  const tracks = element(0x1654ae6b, element(0xae, element(0xd7, uint(1)), element(0x73c5, uint(1)),
    element(0x83, uint(1)), element(0x86, "V_VP8"), element(0x23e383, uint(interval * 1_000_000)),
    element(0xe0, element(0xb0, uint(width)), element(0xba, uint(height)))));
  const clusters: Blob[] = [];
  let blocks: Blob[] = [];
  let start = 0;
  for (const packet of packets) {
    if (packet.key) {
      if (blocks.length) clusters.push(element(0x1f43b675, ...blocks));
      start = packet.time;
      blocks = [element(0xe7, uint(start))];
    }
    blocks.push(element(0xa3, uint(0x81), uint(packet.time - start, 2), uint(packet.key ? 0x80 : 0), packet.bytes));
  }
  clusters.push(element(0x1f43b675, ...blocks));
  return new Blob([header, element(0x18538067, info, tracks, ...clusters)], { type: "video/webm" });
}

/** Encode offscreen at a fixed resolution, with at most a few frames queued. */
export async function movie(index: PlanIndex, story: Story, theme: Theme, reducedMotion: boolean,
  signal: AbortSignal, progress: (percent: number) => void): Promise<Blob> {
  const config: VideoEncoderConfig = { codec: "vp8", width, height, framerate: fps, bitrate: 3_000_000, latencyMode: "quality" };
  if (typeof VideoEncoder === "undefined" || !(await VideoEncoder.isConfigSupported(config)).supported) {
    throw new Error("This browser cannot encode VP8. Open the offline file in a browser with WebCodecs and VP8.");
  }
  // A dry run checks the whole path before allocating the encoder. Counting keeps
  // only one path in memory, even with thousands of very short scenes.
  let count = 0;
  for (const _ of movieSamples(story)) count++;
  signal.throwIfAborted();
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("The browser could not create a canvas.");
  const packets: Packet[] = [];
  let failure: Error | undefined;
  let total = 0;
  const encoder = new VideoEncoder({
    output(chunk) {
      total += chunk.byteLength;
      if (total > maxBytes) {
        failure = new Error("The video exceeded 192 MiB. Choose a shorter story.");
        return;
      }
      const bytes = new Uint8Array(chunk.byteLength);
      chunk.copyTo(bytes);
      packets.push({ time: Math.round(chunk.timestamp / 1000), key: chunk.type === "key", bytes });
    },
    error(error) { failure = error; },
  });
  try {
    encoder.configure(config);
    let i = 0;
    for (const sample of movieSamples(story)) {
      signal.throwIfAborted();
      if (failure) throw failure;
      const frame = frameAt(index, sample.position, { reducedMotion });
      const svg = exportSvg(frame, theme, { title: index.plan.document.title, description: "" });
      svg.setAttribute("width", String(width));
      svg.setAttribute("height", String(height));
      svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
      const url = URL.createObjectURL(new Blob([svgFile(svg)], { type: "image/svg+xml" }));
      try {
        const image = new Image();
        image.src = url;
        await image.decode();
        signal.throwIfAborted();
        ctx.fillStyle = theme.canvas;
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(image, 0, 0);
      } finally {
        URL.revokeObjectURL(url);
      }
      const source = new VideoFrame(canvas, { timestamp: sample.timestamp, duration: interval * 1000 });
      try { encoder.encode(source, { keyFrame: i % (fps * 2) === 0 }); }
      finally { source.close(); }
      if (encoder.encodeQueueSize >= 5) await encoder.flush();
      if (i % 5 === 0) progress(Math.floor((100 * i) / count));
      i++;
    }
    await encoder.flush();
    signal.throwIfAborted();
    if (failure) throw failure;
    if (packets.length !== count) throw new Error("The encoder dropped frames. Close other tabs and try again.");
    return webm(packets);
  } finally {
    if (encoder.state !== "closed") encoder.close();
  }
}
