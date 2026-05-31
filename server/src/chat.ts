import type { Request, Response } from 'express';
import Anthropic from '@anthropic-ai/sdk';
import type {
  MessageParam,
  ContentBlockParam,
  ToolResultBlockParam,
  ImageBlockParam,
  TextBlockParam,
} from '@anthropic-ai/sdk/resources/messages.js';
import { nanoid } from 'nanoid';

import { tools, SYSTEM_PROMPT } from './tools.js';
import {
  getOrCreateConversation,
  registerTurn,
  disposeTurn,
  getTurn,
} from './turnStore.js';
import {
  makeDeferred,
  type ToolResultPayload,
  type TurnState,
} from './types.js';

const MODEL = process.env.CLAUDE_MODEL ?? 'claude-opus-4-7';

const client = new Anthropic();

type SseSend = (event: string, data: unknown) => void;

function makeSseSender(res: Response): SseSend {
  return (event, data) => {
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };
}

function stripDataUrl(maybeDataUrl: string): { media_type: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'; data: string } {
  const match = maybeDataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,(.*)$/);
  if (match) {
    let mt = match[1]!.toLowerCase();
    if (mt === 'image/jpg') mt = 'image/jpeg';
    return { media_type: mt as 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif', data: match[2]! };
  }
  // assume raw base64 PNG
  return { media_type: 'image/png', data: maybeDataUrl };
}

function buildUserContent(
  text: string,
  refImageDataUrl: string | undefined,
  attachRef: boolean,
  isReplacement: boolean,
): ContentBlockParam[] {
  const blocks: ContentBlockParam[] = [];
  if (attachRef && refImageDataUrl) {
    const img = stripDataUrl(refImageDataUrl);
    const block: ImageBlockParam = {
      type: 'image',
      source: { type: 'base64', media_type: img.media_type, data: img.data },
      cache_control: { type: 'ephemeral' },
    };
    blocks.push(block);
    const label: TextBlockParam = {
      type: 'text',
      text: isReplacement
        ? 'The user has REPLACED the reference image. The new reference is attached above; ignore any earlier reference.'
        : 'Reference image attached above.',
    };
    blocks.push(label);
  }
  blocks.push({ type: 'text', text });
  return blocks;
}

export async function handleChat(req: Request, res: Response): Promise<void> {
  const { conversationId, userText, refImageDataUrl } = req.body as {
    conversationId?: string;
    userText?: string;
    refImageDataUrl?: string;
  };

  if (!conversationId || typeof userText !== 'string') {
    res.status(400).json({ error: 'conversationId and userText required' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const send = makeSseSender(res);

  const turnId = nanoid();
  const turnState: TurnState = {
    turnId,
    conversationId,
    pending: new Map(),
    resolvedIds: new Set(),
    abort: new AbortController(),
  };
  registerTurn(turnState);

  const conv = getOrCreateConversation(conversationId);

  const incomingRef = refImageDataUrl ?? null;
  const attachRef = incomingRef !== null && incomingRef !== conv.lastAttachedRefImage;
  const isReplacement = attachRef && conv.lastAttachedRefImage !== null;
  conv.messages.push({
    role: 'user',
    content: buildUserContent(userText, refImageDataUrl, attachRef, isReplacement),
  });
  if (attachRef) conv.lastAttachedRefImage = incomingRef;

  send('turn_started', { turnId });
  console.log(`[turn ${turnId}] start`);

  res.on('close', () => {
    if (!res.writableEnded) {
      console.log(`[turn ${turnId}] client disconnected — aborting`);
      turnState.abort.abort();
    }
  });

  try {
    // Turn loop: keep calling the model until stop_reason !== 'tool_use'.
    // Hard cap to avoid runaway loops.
    for (let i = 0; i < 40; i++) {
      const stream = client.messages.stream(
        {
          model: MODEL,
          max_tokens: 4096,
          system: [{ type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
          tools,
          messages: conv.messages,
        },
        { signal: turnState.abort.signal },
      );

      const perTurnDeferreds: { id: string; name: string }[] = [];

      stream.on('text', (delta) => {
        send('assistant_text_delta', { delta });
      });

      stream.on('contentBlock', (block) => {
        if (block.type === 'tool_use') {
          const d = makeDeferred<ToolResultPayload>();
          turnState.pending.set(block.id, d);
          perTurnDeferreds.push({ id: block.id, name: block.name });
          send('tool_use', { toolUseId: block.id, name: block.name, input: block.input });
        }
      });

      const finalMsg = await stream.finalMessage();
      send('assistant_done', { stopReason: finalMsg.stop_reason });

      conv.messages.push({ role: 'assistant', content: finalMsg.content });

      if (finalMsg.stop_reason !== 'tool_use' || perTurnDeferreds.length === 0) {
        break;
      }

      // Wait for all pending tool results for THIS assistant message.
      const settled = await Promise.all(
        perTurnDeferreds.map(async ({ id }) => {
          const d = turnState.pending.get(id)!;
          const result = await d.promise;
          turnState.pending.delete(id);
          return { id, result };
        }),
      );

      const toolResultBlocks: ToolResultBlockParam[] = settled.map(({ id, result }) => {
        return toToolResultBlock(id, result);
      });

      conv.messages.push({ role: 'user', content: toolResultBlocks });
    }

    send('turn_done', { turnId });
    console.log(`[turn ${turnId}] done`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[turn ${turnId}] error: ${message}`);
    send('error', { message });
  } finally {
    disposeTurn(turnId);
    res.end();
  }
}

function toToolResultBlock(toolUseId: string, result: ToolResultPayload): ToolResultBlockParam {
  // The frontend posts back either:
  //  - { kind: 'json', data: <any> }  → text content of JSON.stringify(data)
  //  - { kind: 'image', dataUrl: 'data:image/png;base64,...' } → image content block
  //  - { kind: 'error', message: string } → text content + is_error true
  if (result && typeof result === 'object' && 'kind' in (result as Record<string, unknown>)) {
    const r = result as { kind: string; data?: unknown; dataUrl?: string; message?: string };
    if (r.kind === 'image' && typeof r.dataUrl === 'string') {
      const img = stripDataUrl(r.dataUrl);
      return {
        type: 'tool_result',
        tool_use_id: toolUseId,
        content: [
          {
            type: 'image',
            source: { type: 'base64', media_type: img.media_type, data: img.data },
          },
        ],
      };
    }
    if (r.kind === 'error' && typeof r.message === 'string') {
      return {
        type: 'tool_result',
        tool_use_id: toolUseId,
        is_error: true,
        content: r.message,
      };
    }
    if (r.kind === 'json') {
      return {
        type: 'tool_result',
        tool_use_id: toolUseId,
        content: JSON.stringify(r.data ?? null),
      };
    }
  }
  return {
    type: 'tool_result',
    tool_use_id: toolUseId,
    content: JSON.stringify(result ?? null),
  };
}

export function handleToolResult(req: Request, res: Response): void {
  const { turnId, toolUseId, result } = req.body as {
    turnId?: string;
    toolUseId?: string;
    result?: unknown;
  };
  if (!turnId || !toolUseId) {
    res.status(400).json({ error: 'turnId and toolUseId required' });
    return;
  }
  const turn = getTurn(turnId);
  if (!turn) {
    // Turn may already have ended (abort/error). Silently accept to keep idempotency.
    res.json({ ok: true, stale: true });
    return;
  }
  if (turn.resolvedIds.has(toolUseId)) {
    res.json({ ok: true, duplicate: true });
    return;
  }
  const pending = turn.pending.get(toolUseId);
  if (!pending) {
    res.json({ ok: true, unknown: true });
    return;
  }
  turn.resolvedIds.add(toolUseId);
  pending.resolve(result);
  res.json({ ok: true });
}
