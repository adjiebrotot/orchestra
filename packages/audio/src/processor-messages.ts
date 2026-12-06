import type { SeatCommand, TransportCommand } from './block-scheduler.ts';
import type { ClockAnchor } from './clock.ts';
import type { EngineBank } from './engine.ts';
import type { SynthEventTable } from './synth-events.ts';

export const PROCESSOR_NAME = 'pawchestra-synth';

export type ProcessorCommand =
  | {
      readonly type: 'score';
      readonly table: SynthEventTable;
      readonly durationSec: number;
      /** In dB, from `channelGainsDb()` (design 6.1). */
      readonly channelGainsDb: readonly number[];
    }
  | { readonly type: 'banks'; readonly banks: readonly EngineBank[] }
  | TransportCommand
  | SeatCommand;

export type ProcessorReply =
  | {
      readonly type: 'ready';
      /** The number of banks that the processor added. */
      readonly banks: number;
    }
  | { readonly type: 'anchor'; readonly anchor: ClockAnchor }
  | { readonly type: 'error'; readonly message: string };
