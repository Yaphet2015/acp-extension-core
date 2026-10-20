import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LODY_EXTENSION_METHODS,
  LODY_TOOL_INPUT_MAX_CONCURRENT_STREAMS,
  LODY_TOOL_INPUT_MAX_DELTA_BYTES,
  LODY_TOOL_INPUT_MAX_STREAM_BYTES,
  isLodySessionToolInputNotification,
  supportsLodyToolInputStream,
} from '../dist/index.js';

const base = {version: 1, sessionId: 'session', toolCallId: 'call', streamId: 'stream', seq: 0};

test('tool input stream negotiation is an explicit v1 capability on both sides', () => {
  assert.equal(supportsLodyToolInputStream({_meta: {lody: {toolInputStream: {version: 1}}}}), true);
  assert.equal(supportsLodyToolInputStream({_meta: {lody: {toolInputStream: {version: 2}}}}), false);
  assert.equal(supportsLodyToolInputStream({_meta: {lody: {subagentEvents: {version: 1}}}}), false);
  assert.equal(supportsLodyToolInputStream(null), false);
  assert.equal(LODY_EXTENSION_METHODS.sessionToolInput, '_lody/session/tool_input');
});

test('tool input stream capacity limits are fixed by the shared contract', () => {
  assert.equal(LODY_TOOL_INPUT_MAX_STREAM_BYTES, 1024 * 1024);
  assert.equal(LODY_TOOL_INPUT_MAX_DELTA_BYTES, 64 * 1024);
  assert.equal(LODY_TOOL_INPUT_MAX_CONCURRENT_STREAMS, 32);
});

test('tool input notifications validate start, delta and end phases with raw payloads', () => {
  assert.equal(isLodySessionToolInputNotification({...base, event: {type: 'start', toolName: 'write', initialArguments: ''}}), true);
  assert.equal(isLodySessionToolInputNotification({...base, seq: 2, event: {type: 'start'}}), true);
  assert.equal(isLodySessionToolInputNotification({...base, event: {type: 'delta', delta: '{"pa'}}), true);
  assert.equal(isLodySessionToolInputNotification({...base, event: {type: 'delta', delta: ''}}), true);
  assert.equal(isLodySessionToolInputNotification({...base, seq: 9, event: {type: 'end', status: 'completed'}}), true);
  assert.equal(isLodySessionToolInputNotification({...base, event: {type: 'end', status: 'incomplete', reason: 'stream exceeded 1 MiB'}}), true);
  assert.equal(isLodySessionToolInputNotification({...base, event: {type: 'end', status: 'cancelled'}}), true);
  assert.equal(isLodySessionToolInputNotification({...base, event: {type: 'end', status: 'failed', reason: 'provider error'}}), true);
});

test('tool input notifications reject malformed envelopes and unknown phases', () => {
  for (const malformed of [
    {...base, version: 2, event: {type: 'delta', delta: 'x'}},
    {...base, sessionId: '', event: {type: 'delta', delta: 'x'}},
    {...base, toolCallId: '', event: {type: 'delta', delta: 'x'}},
    {...base, streamId: '', event: {type: 'delta', delta: 'x'}},
    {...base, seq: -1, event: {type: 'delta', delta: 'x'}},
    {...base, seq: 1.5, event: {type: 'delta', delta: 'x'}},
    {...base, seq: Number.MAX_SAFE_INTEGER + 1, event: {type: 'delta', delta: 'x'}},
    {...base, event: {type: 'progress'}},
    {...base, event: {type: 'start', toolName: 7}},
    {...base, event: {type: 'start', initialArguments: {partial: true}}},
    {...base, event: {type: 'delta'}},
    {...base, event: {type: 'delta', delta: ['chunk']}},
    {...base, event: {type: 'end'}},
    {...base, event: {type: 'end', status: 'executed'}},
    {...base, event: {type: 'end', status: 'completed', reason: 5}},
    {...base, event: null},
  ]) assert.equal(isLodySessionToolInputNotification(malformed), false, JSON.stringify(malformed));
});
