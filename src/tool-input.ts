/**
 * Tool input streaming contract (v1).
 *
 * Streams the raw argument JSON of a tool call while the model is still
 * generating it, so clients can preview tool input before execution. A stream
 * covers ONE tool call's argument generation; the tool's execution result is
 * unrelated and continues to travel through the normal ACP tool messages.
 *
 * Preconditions:
 * - Both the client (`InitializeRequest.clientCapabilities._meta.lody`) and the
 *   agent (`InitializeResponse.agentCapabilities._meta.lody`) advertise
 *   `toolInputStream: {version: 1}`. Without both sides, no events are sent.
 *
 * Sequencing: `seq` starts at 0 on `start` and increases by exactly 1 per
 * event. Consumers reject duplicate, stale, or post-`end` events.
 *
 * Fidelity: `initialArguments` and `delta` carry the provider's own raw JSON
 * fragments verbatim. A producer must never substitute a re-serialized
 * partial object for the raw fragment text. Parsed provider state belongs in
 * an independent `initialInput` snapshot, copied synchronously at start.
 *
 * Termination: every stream ends exactly once with `end`. `completed` means
 * argument generation finished (NOT that the tool executed); `cancelled` and
 * `failed` report interrupted or errored generation; `incomplete` reports the
 * stream being cut short (for example by the capacity limits below) while the
 * tool call itself continues normally.
 */

/** Maximum total input bytes delivered per stream before it must end `incomplete`. */
export const LODY_TOOL_INPUT_MAX_STREAM_BYTES = 1024 * 1024;
/** Maximum bytes carried by a single delta event. Larger chunks must be split. */
export const LODY_TOOL_INPUT_MAX_DELTA_BYTES = 64 * 1024;
/** Maximum streams that may be open at the same time per session. */
export const LODY_TOOL_INPUT_MAX_CONCURRENT_STREAMS = 32;

export type LodyToolInputEndStatus = 'completed' | 'cancelled' | 'failed' | 'incomplete';

export type LodyToolInputStreamEvent =
  | {
      readonly type: 'start';
      /** Real tool name as the agent sees it (for example an MCP-qualified name). */
      readonly toolName?: string;
      /** Provider-side start snapshot: arguments already known when streaming began. */
      readonly initialArguments?: string;
      /** Independent parsed provider snapshot at start; never treated as raw JSON text. */
      readonly initialInput?: Readonly<Record<string, unknown>>;
    }
  | {
      readonly type: 'delta';
      /** Raw JSON fragment, forwarded verbatim. Not a serialization of a parsed object. */
      readonly delta: string;
    }
  | {
      readonly type: 'end';
      readonly status: LodyToolInputEndStatus;
      /** Human-readable detail; safe to log, never parsed. */
      readonly reason?: string;
    };

export type LodySessionToolInputNotification = {
  readonly version: 1;
  /** ACP session id the stream belongs to. */
  readonly sessionId: string;
  /** Tool call id shared with the session's tool_call/tool_call_update messages. */
  readonly toolCallId: string;
  /** Independent stream id; unique across the session, never reused. */
  readonly streamId: string;
  readonly seq: number;
  readonly event: LodyToolInputStreamEvent;
};

function record(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function text(v: unknown): v is string {
  return typeof v === 'string';
}
function seq(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= Number.MAX_SAFE_INTEGER;
}

/** Whether `_meta.lody.toolInputStream: {version: 1}` was advertised. */
export function supportsLodyToolInputStream(capabilities: unknown): boolean {
  return (
    record(capabilities) &&
    record(capabilities['_meta']) &&
    record(capabilities['_meta']['lody']) &&
    record(capabilities['_meta']['lody']['toolInputStream']) &&
    capabilities['_meta']['lody']['toolInputStream']['version'] === 1
  );
}

export function isLodySessionToolInputNotification(v: unknown): v is LodySessionToolInputNotification {
  if (!record(v) || v['version'] !== 1) return false;
  if (!text(v['sessionId']) || !v['sessionId']) return false;
  if (!text(v['toolCallId']) || !v['toolCallId']) return false;
  if (!text(v['streamId']) || !v['streamId']) return false;
  if (!seq(v['seq'])) return false;
  const event = v['event'];
  if (!record(event)) return false;
  switch (event['type']) {
    case 'start':
      return (
        (event['toolName'] === undefined || text(event['toolName'])) &&
        (event['initialArguments'] === undefined || text(event['initialArguments'])) &&
        (event['initialInput'] === undefined || record(event['initialInput']))
      );
    case 'delta':
      return text(event['delta']);
    case 'end':
      return (
        (['completed', 'cancelled', 'failed', 'incomplete'] as const).includes(
          event['status'] as never
        ) &&
        (event['reason'] === undefined || text(event['reason']))
      );
    default:
      return false;
  }
}
