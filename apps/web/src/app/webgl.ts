import type { TargetFormat } from '@pawchestra/render/post.ts';

interface ProbeContext {
  getExtension(name: 'WEBGL_lose_context'): { loseContext(): void } | null;
  getExtension(name: 'EXT_color_buffer_float' | 'EXT_color_buffer_half_float'): object | null;
}

export interface ProbeCanvas {
  getContext(kind: 'webgl2'): ProbeContext | null;
}

/**
 * Probes WebGL2 and float render-target support in one throwaway context, or returns `null` with
 * no WebGL2 (design 2.6, 7.2). Uses a separate canvas so the stage canvas keeps its renderer
 * attributes, and combines both checks because each context costs about 4 ms.
 */
export function probeWebgl2(canvas: ProbeCanvas): TargetFormat | null {
  let context: ProbeContext | null;
  try {
    context = canvas.getContext('webgl2');
  } catch {
    return null;
  }
  if (!context) {
    return null;
  }
  let format: TargetFormat = 'none';
  if (context.getExtension('EXT_color_buffer_float')) {
    format = 'packed';
  } else if (context.getExtension('EXT_color_buffer_half_float')) {
    format = 'half';
  }
  context.getExtension('WEBGL_lose_context')?.loseContext();
  return format;
}
