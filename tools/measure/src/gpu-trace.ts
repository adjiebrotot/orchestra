export interface TraceCell {
  readonly fmt: string;
  readonly raw: string;
}

export interface TraceTable {
  readonly columns: readonly string[];
  readonly rows: readonly (readonly TraceCell[])[];
}

const EMPTY_CELL: TraceCell = { fmt: '', raw: '' };

function unescapeXml(text: string): string {
  return text
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&');
}

function attribute(attributes: string, name: string): string | undefined {
  const match = new RegExp(`\\s${name}="([^"]*)"`).exec(attributes);
  return match?.[1] === undefined ? undefined : unescapeXml(match[1]);
}

/**
 * The export writes each value one time with an `id`, and each repeat as an element with a `ref` to
 * that id, also inside other elements. The parser keeps each id, so that each cell holds its value.
 */
export function parseTraceTable(xml: string): TraceTable {
  const schema = /<schema[\s\S]*?<\/schema>/.exec(xml)?.[0];
  if (!schema) {
    throw new Error('The xctrace export has no table schema.');
  }
  const columns = [...schema.matchAll(/<mnemonic>([^<]*)<\/mnemonic>/g)].map((m) => m[1] ?? '');

  const known = new Map<string, TraceCell>();
  const rows: TraceCell[][] = [];
  const token = /<(\/?)([\w-]+)([^>]*?)(\/?)>|([^<]+)/g;
  for (const rowMatch of xml.matchAll(/<row>([\s\S]*?)<\/row>/g)) {
    const cells: TraceCell[] = [];
    const open: { id: string | undefined; fmt: string; raw: string; cell: number }[] = [];
    for (const t of (rowMatch[1] ?? '').matchAll(token)) {
      const [, closing, , attributes = '', selfClosing, text] = t;
      if (text !== undefined) {
        const top = open.at(-1);
        if (top) {
          top.raw += unescapeXml(text);
        }
        continue;
      }
      if (closing) {
        const element = open.pop();
        if (!element) {
          continue;
        }
        const cell = { fmt: element.fmt, raw: element.raw.trim() };
        if (element.id !== undefined) {
          known.set(element.id, cell);
        }
        if (open.length === 0) {
          cells[element.cell] = cell;
        }
        continue;
      }
      const ref = attribute(attributes, 'ref');
      const id = attribute(attributes, 'id');
      const fmt = attribute(attributes, 'fmt') ?? '';
      if (selfClosing) {
        const cell = ref === undefined ? { fmt, raw: '' } : (known.get(ref) ?? EMPTY_CELL);
        if (id !== undefined) {
          known.set(id, cell);
        }
        if (open.length === 0) {
          cells.push(cell);
        }
        continue;
      }
      if (open.length === 0) {
        cells.push(EMPTY_CELL);
      }
      open.push({ id, fmt, raw: '', cell: open.length === 0 ? cells.length - 1 : -1 });
    }
    while (cells.length < columns.length) {
      cells.push(EMPTY_CELL);
    }
    rows.push(cells);
  }
  return { columns, rows };
}

export interface GpuInterval {
  readonly startNs: number;
  readonly durationNs: number;
  readonly channel: string;
  readonly process: string;
  readonly commandBuffer: string;
  readonly label: string;
  readonly surfaces: string;
}

export function gpuIntervals(table: TraceTable): GpuInterval[] {
  const index = (name: string): number => {
    const i = table.columns.indexOf(name);
    if (i < 0) {
      throw new Error(`The GPU table has no column "${name}".`);
    }
    return i;
  };
  const columns = {
    start: index('start'),
    duration: index('duration'),
    channel: index('channel-name'),
    process: index('process'),
    commandBuffer: index('cmdbuffer-id'),
    label: index('event-label'),
    surfaces: index('iosurface-accesses'),
  };
  return table.rows.map((row) => {
    const cell = (i: number): TraceCell => row[i] ?? EMPTY_CELL;
    return {
      startNs: Number(cell(columns.start).raw),
      durationNs: Number(cell(columns.duration).raw),
      channel: cell(columns.channel).fmt,
      process: cell(columns.process).fmt,
      commandBuffer: cell(columns.commandBuffer).raw,
      label: cell(columns.label).fmt,
      surfaces: cell(columns.surfaces).fmt,
    };
  });
}

/**
 * The vertex work of a pass can run at the same time as the fragment work of the pass before it, so
 * a sum of the durations counts that time twice.
 */
export function busyMs(intervals: readonly GpuInterval[]): number {
  const sorted = intervals.toSorted((a, b) => a.startNs - b.startNs);
  let busy = 0;
  let end = -Infinity;
  for (const { startNs, durationNs } of sorted) {
    const stop = startNs + durationNs;
    if (stop > end) {
      busy += stop - Math.max(startNs, end);
      end = stop;
    }
  }
  return busy / 1e6;
}

/**
 * The compositor of Chrome reads the tiles of the page and writes the surface of the window, which
 * have other sizes. WebGL draws into the canvas surfaces.
 */
function onlyCanvasSurfaces(
  intervals: readonly GpuInterval[],
  canvas: readonly [number, number],
): boolean {
  const size = `${canvas[0]}×${canvas[1]}`;
  return intervals.every((interval) =>
    [...interval.surfaces.matchAll(/\((\d+×\d+)/g)].every((m) => m[1] === size),
  );
}

function writtenSurfaces(surfaces: string): { readonly id: string; readonly size: string }[] {
  const writes = surfaces.split('Write Surface:')[1] ?? '';
  return [...writes.matchAll(/(\d+)\((\d+×\d+)/g)].map((m) => ({
    id: m[1] ?? '',
    size: m[2] ?? '',
  }));
}

function holdsClear(intervals: readonly GpuInterval[]): boolean {
  return intervals.some((interval) => interval.label.includes('(Clear)'));
}

/**
 * The process also runs the compositor of Chrome. A command buffer writes the canvas when one of
 * its encoders writes a canvas surface and touches no other surface. The function counts a
 * command buffer that holds the clear or writes the canvas, also when the trace puts a surface of
 * the display into another encoder of it. It also counts a command buffer whose surfaces all have
 * the size of the drawing buffer. It drops each other command buffer as work of the compositor.
 *
 * A WebGL frame starts at the command buffer with the clear. It holds each counted command buffer
 * until the next start. Each frame writes a canvas surface in two command buffers: the clear, then
 * the final pass. Sometimes the trace gives no label to the clear. Thus a frame also starts at a
 * command buffer that writes the canvas when the frame already holds its final pass.
 *
 * The Metal System Trace of Xcode has these known faults. `gpu-trace.fixture.json` holds a real
 * case of each one, and {@link checkFrames} finds a filter that they break.
 *
 * - The read and the write lists of an encoder mix. The trace lists the canvas among the writes of
 *   some encoders of the compositor that read the tiles of the page, so only an encoder with no
 *   other surface writes the canvas.
 * - Some clears have no label: 0.5% to 2% of the first command buffers have no encoder with the
 *   label `(Clear)`.
 * - A WebGL command buffer can hold surfaces of the display, such as a blit that writes a surface
 *   of 3456 × 2168 beside a read of the canvas.
 * - Some encoders have only the label `GPU Execution`, with no command buffer label.
 * - A canvas surface counts only when a clear with a label writes it. Chrome turns through about
 *   five canvas surfaces, so a short cut of a trace needs a clear with a label for each one.
 */
export function webglFrames(
  intervals: readonly GpuInterval[],
  process: string,
  canvas: readonly [number, number],
): GpuInterval[][] {
  const byBuffer = new Map<string, GpuInterval[]>();
  for (const interval of intervals) {
    if (!interval.process.includes(process)) {
      continue;
    }
    const list = byBuffer.get(interval.commandBuffer) ?? [];
    list.push(interval);
    byBuffer.set(interval.commandBuffer, list);
  }

  const size = `${canvas[0]}×${canvas[1]}`;
  const canvasIds = new Set(
    [...byBuffer.values()]
      .filter((list) => holdsClear(list))
      .flatMap((list) => list.flatMap((interval) => writtenSurfaces(interval.surfaces)))
      .filter((surface) => surface.size === size)
      .map((surface) => surface.id),
  );
  // Only an encoder with no other surface writes the canvas (the first fault above).
  const writesCanvas = (list: readonly GpuInterval[]): boolean =>
    list.some(
      (interval) =>
        writtenSurfaces(interval.surfaces).some((surface) => canvasIds.has(surface.id)) &&
        [...interval.surfaces.matchAll(/(\d+)\(/g)].every((m) => canvasIds.has(m[1] ?? '')),
    );
  const start = (list: readonly GpuInterval[]): number =>
    Math.min(...list.map((interval) => interval.startNs));
  const webgl = [...byBuffer.values()]
    .filter((list) => holdsClear(list) || writesCanvas(list) || onlyCanvasSurfaces(list, canvas))
    .toSorted((a, b) => start(a) - start(b));

  const frames: GpuInterval[][] = [];
  let frame: GpuInterval[] | null = null;
  let finalPass = false;
  for (const list of webgl) {
    const writes = writesCanvas(list);
    if (holdsClear(list) || (finalPass && writes)) {
      if (frame) {
        frames.push(frame);
      }
      frame = [];
      finalPass = false;
    } else if (frame && writes) {
      finalPass = true;
    }
    frame?.push(...list);
  }
  return frames;
}

export interface DroppedBuffers {
  readonly buffers: number;
  readonly ms: number;
}

/**
 * It uses only the sizes of the surfaces, so it does not depend on the labels of the encoders, as
 * the filter does.
 *
 * The check finds the command buffers that a filter drops and the frames that it merges. It
 * cannot find a command buffer that a filter adds to a frame by mistake, such as a buffer of the
 * compositor of Chrome: the frame count and the canvas writes of each frame stay the same. On one
 * trace, a filter that adds each compositor buffer to the frame of its start passes the check with
 * 640 / 640 frames, and it raises the p50 from 4.447 ms to 4.503 ms.
 */
export interface FrameCheck {
  readonly frames: number;
  readonly spanSec: number;
  /**
   * The command buffers of the process that no frame holds, with a start in the span of the
   * frames, and with only surfaces of the size of the drawing buffer or no surface. Such a buffer
   * is WebGL work, such as the first command buffer of a frame, which the filter of `e584e16f`
   * dropped.
   */
  readonly droppedCanvas: DroppedBuffers;
  /** Each one touches a surface of another size, as the compositor of Chrome does. */
  readonly droppedOther: DroppedBuffers;
  /**
   * Each frame writes the canvas in two command buffers, so such a frame holds two frames, as the
   * filter of `332d09ba` gave at a clear with no label.
   */
  readonly merged: number;
  /** Each frame writes the canvas in two of them, so this count does not depend on the filter. */
  readonly canvasWrites: number;
  /**
   * From 0 to 3. The clear and the final pass of a frame write the same canvas surface, and two
   * frames in a row write different surfaces. Thus a first write with no surface of the second
   * write is the final pass of a frame that started before the trace. The last frame has no next
   * start, so the filter does not count it.
   */
  readonly endWrites: number;
}

function canvasWriteIds(intervals: readonly GpuInterval[], size: string): Set<string> {
  const ids = new Set<string>();
  for (const interval of intervals) {
    if ([...interval.surfaces.matchAll(/\((\d+×\d+)/g)].every((m) => m[1] === size)) {
      for (const surface of writtenSurfaces(interval.surfaces)) {
        if (surface.size === size) {
          ids.add(surface.id);
        }
      }
    }
  }
  return ids;
}

function writesCanvasSize(intervals: readonly GpuInterval[], size: string): boolean {
  return canvasWriteIds(intervals, size).size > 0;
}

function endWriteCount(writes: readonly ReadonlySet<string>[]): number {
  const shared = (a: ReadonlySet<string> | undefined, b: ReadonlySet<string> | undefined) =>
    a !== undefined && b !== undefined && [...a].some((id) => b.has(id));
  const head = writes.length > 1 && !shared(writes[0], writes[1]) ? 1 : 0;
  if (writes.length <= head) {
    return head;
  }
  const pair = writes.length - head >= 2 && shared(writes.at(-2), writes.at(-1));
  return head + (pair ? 2 : 1);
}

export function checkFrames(
  intervals: readonly GpuInterval[],
  process: string,
  canvas: readonly [number, number],
  frames: readonly (readonly GpuInterval[])[],
): FrameCheck {
  const size = `${canvas[0]}×${canvas[1]}`;
  const byBuffer = new Map<string, GpuInterval[]>();
  for (const interval of intervals) {
    if (interval.process.includes(process)) {
      const list = byBuffer.get(interval.commandBuffer) ?? [];
      list.push(interval);
      byBuffer.set(interval.commandBuffer, list);
    }
  }

  let start = Infinity;
  let end = -Infinity;
  const counted = new Set<string>();
  for (const frame of frames) {
    for (const interval of frame) {
      counted.add(interval.commandBuffer);
      start = Math.min(start, interval.startNs);
    }
  }
  // The first buffer of the next frame can start before the last pass of the last frame.
  let lastStart = Infinity;
  for (const interval of frames.at(-1) ?? []) {
    end = Math.max(end, interval.startNs + interval.durationNs);
    lastStart = Math.min(lastStart, interval.startNs);
  }

  const canvasDropped: GpuInterval[][] = [];
  const otherDropped: GpuInterval[][] = [];
  // The whole trace of the process, so that a filter that loses frames cannot lower the count.
  const writes: { readonly start: number; readonly ids: Set<string> }[] = [];
  for (const [buffer, list] of byBuffer) {
    const first = Math.min(...list.map((interval) => interval.startNs));
    const ids = canvasWriteIds(list, size);
    if (ids.size > 0) {
      writes.push({ start: first, ids });
    }
    if (first < start || first >= lastStart) {
      continue;
    }
    if (counted.has(buffer)) {
      continue;
    }
    (onlyCanvasSurfaces(list, canvas) ? canvasDropped : otherDropped).push(list);
  }
  const dropped = (lists: readonly GpuInterval[][]): DroppedBuffers => ({
    buffers: lists.length,
    ms: lists.reduce((sum, list) => sum + busyMs(list), 0),
  });

  const merged = frames.filter((frame) => {
    const buffers = new Map<string, GpuInterval[]>();
    for (const interval of frame) {
      const list = buffers.get(interval.commandBuffer) ?? [];
      list.push(interval);
      buffers.set(interval.commandBuffer, list);
    }
    return [...buffers.values()].filter((list) => writesCanvasSize(list, size)).length > 2;
  }).length;

  return {
    frames: frames.length,
    spanSec: end > start ? (end - start) / 1e9 : 0,
    droppedCanvas: dropped(canvasDropped),
    droppedOther: dropped(otherDropped),
    merged,
    canvasWrites: writes.length,
    endWrites: endWriteCount(
      writes.toSorted((a, b) => a.start - b.start).map((write) => write.ids),
    ),
  };
}

/**
 * The check counts the dropped buffers in each frame but the last. The result is 0 with fewer than
 * two frames.
 */
export function droppedPerFrame(check: FrameCheck, dropped: DroppedBuffers): number {
  return check.frames > 1 ? dropped.ms / (check.frames - 1) : 0;
}

/**
 * Two writes in each frame, after the writes of the partial frames at the ends. It does not use the
 * frames of the filter.
 */
export function canvasWriteFrames(check: FrameCheck): number {
  return Math.max(0, (check.canvasWrites - check.endWrites) / 2);
}

const DROPPED_CANVAS_LIMIT_MS = 0.1;

const FRAME_COUNT_TOLERANCE = 0.02;

/**
 * A fault makes the GPU row of `pnpm frame` fail (design 9.7). `null` for `expected` skips the
 * count.
 */
export function frameCheckFaults(check: FrameCheck, expected: number | null): string[] {
  const faults: string[] = [];
  if (check.frames === 0) {
    faults.push('The filter gave no WebGL frames.');
  }
  const perFrame = droppedPerFrame(check, check.droppedCanvas);
  if (perFrame > DROPPED_CANVAS_LIMIT_MS) {
    faults.push(
      `The filter dropped ${perFrame.toFixed(2)} ms of canvas buffers in each frame, ` +
        `above ${DROPPED_CANVAS_LIMIT_MS} ms.`,
    );
  }
  if (expected !== null && Math.abs(check.frames - expected) > FRAME_COUNT_TOLERANCE * expected) {
    const off = expected > 0 ? `${((check.frames / expected - 1) * 100).toFixed(1)}%` : 'no count';
    faults.push(
      `The filter gave ${check.frames} frames against ${Math.round(expected)} expected (${off}), ` +
        `more than ${FRAME_COUNT_TOLERANCE * 100}% off.`,
    );
  }
  if (check.merged > 0) {
    faults.push(`${check.merged} frames hold more than two writes of the canvas.`);
  }
  return faults;
}

export function gpuSpanMs(intervals: readonly GpuInterval[]): number {
  let start = Infinity;
  let end = -Infinity;
  for (const interval of intervals) {
    start = Math.min(start, interval.startNs);
    end = Math.max(end, interval.startNs + interval.durationNs);
  }
  return end > start ? (end - start) / 1e6 : 0;
}

/**
 * The work of another process, such as a page of another browser, shares the GPU with the measured
 * frames and makes them slower.
 */
export function otherGpuShare(intervals: readonly GpuInterval[], process: string): number {
  const span = gpuSpanMs(intervals);
  const others = intervals.filter((interval) => !interval.process.includes(process));
  return span > 0 ? busyMs(others) / span : 0;
}
