import { useCanvasStore } from '../store/canvasStore';
import {
  CANVAS_WIDTH,
  CANVAS_HEIGHT,
  DEFAULT_STROKE_WIDTH,
} from '../types';
import type { CanvasHandle } from '../canvas/Canvas';

type ParsedEvent = { event: string; data: unknown };

async function* readSseFromResponse(res: Response): AsyncGenerator<ParsedEvent> {
  if (!res.body) throw new Error('No response body for SSE');
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf('\n\n')) !== -1) {
      const raw = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const parsed = parseSseBlock(raw);
      if (parsed) yield parsed;
    }
  }
  if (buffer.trim()) {
    const parsed = parseSseBlock(buffer);
    if (parsed) yield parsed;
  }
}

function parseSseBlock(block: string): ParsedEvent | null {
  let event = 'message';
  const dataLines: string[] = [];
  for (const line of block.split('\n')) {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
  }
  if (dataLines.length === 0) return null;
  const text = dataLines.join('\n');
  try {
    return { event, data: JSON.parse(text) };
  } catch {
    return { event, data: text };
  }
}

async function postToolResult(turnId: string, toolUseId: string, result: unknown) {
  await fetch('/api/tool-result', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ turnId, toolUseId, result }),
  });
}

function computeBounds(points: [number, number][]) {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return {
    x: Math.round(minX),
    y: Math.round(minY),
    w: Math.round(maxX - minX),
    h: Math.round(maxY - minY),
  };
}

function isOutOfBounds(points: [number, number][]) {
  for (const [x, y] of points) {
    if (x < 0 || y < 0 || x > CANVAS_WIDTH || y > CANVAS_HEIGHT) return true;
  }
  return false;
}

function clampPoints(points: [number, number][]): [number, number][] {
  return points.map(([x, y]) => [
    Math.max(0, Math.min(CANVAS_WIDTH, x)),
    Math.max(0, Math.min(CANVAS_HEIGHT, y)),
  ]);
}

function snapToMonochrome(hex: string): '#000000' | '#ffffff' {
  const m = hex.trim().toLowerCase().match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/);
  if (!m) return '#000000';
  let h = m[1]!;
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  // Perceived luminance (Rec. 601)
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  return lum >= 200 ? '#ffffff' : '#000000';
}

export type SendChatParams = {
  userText: string;
  refImageDataUrl?: string;
  canvasHandle: CanvasHandle | null;
};

export async function sendChat({ userText, refImageDataUrl, canvasHandle }: SendChatParams): Promise<void> {
  const store = useCanvasStore.getState();
  store.appendUserMessage(userText, refImageDataUrl);
  store.setStatus('streaming', null);

  let turnId: string | null = null;

  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        conversationId: store.conversationId,
        userText,
        refImageDataUrl,
      }),
    });

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`server ${res.status}: ${txt}`);
    }

    for await (const { event, data } of readSseFromResponse(res)) {
      switch (event) {
        case 'turn_started': {
          const d = data as { turnId: string };
          turnId = d.turnId;
          useCanvasStore.getState().setTurnId(turnId);
          break;
        }
        case 'assistant_text_delta': {
          const d = data as { delta: string };
          useCanvasStore.getState().appendAssistantTextDelta(d.delta);
          break;
        }
        case 'tool_use': {
          const d = data as { toolUseId: string; name: string; input: any };
          if (!turnId) break;
          useCanvasStore.getState().appendToolCall(d.toolUseId, d.name, d.input);
          handleToolUse(turnId, d.toolUseId, d.name, d.input, canvasHandle).catch((err) => {
            console.error('tool dispatch failed:', err);
            const message = err instanceof Error ? err.message : String(err);
            if (turnId) {
              postToolResult(turnId, d.toolUseId, { kind: 'error', message }).catch(() => {});
            }
            useCanvasStore.getState().updateToolCall(d.toolUseId, {
              status: 'done',
              result: { error: message },
            });
          });
          break;
        }
        case 'assistant_done':
          // no-op for now; could mark message boundaries
          break;
        case 'turn_done':
          useCanvasStore.getState().setStatus('idle');
          useCanvasStore.getState().setTurnId(null);
          break;
        case 'error': {
          const d = data as { message: string };
          useCanvasStore.getState().setStatus('error', d.message);
          break;
        }
      }
    }

    // Stream ended cleanly; make sure status is idle.
    if (useCanvasStore.getState().status === 'streaming') {
      useCanvasStore.getState().setStatus('idle');
      useCanvasStore.getState().setTurnId(null);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    useCanvasStore.getState().setStatus('error', message);
    useCanvasStore.getState().setTurnId(null);
  }
}

async function handleToolUse(
  turnId: string,
  toolUseId: string,
  name: string,
  input: any,
  canvasHandle: CanvasHandle | null,
) {
  const store = useCanvasStore.getState();

  if (name === 'draw_stroke') {
    const rawPoints: [number, number][] = Array.isArray(input?.points)
      ? input.points.filter(
          (p: unknown) => Array.isArray(p) && p.length === 2 && typeof p[0] === 'number' && typeof p[1] === 'number',
        )
      : [];
    // Monochrome canvas: snap any color to black or white based on brightness.
    const rawColor: string = typeof input?.color === 'string' ? input.color : '#000000';
    const color = snapToMonochrome(rawColor);
    const widthRaw = typeof input?.width === 'number' ? input.width : DEFAULT_STROKE_WIDTH;
    const width = Math.max(1, Math.min(12, widthRaw));

    if (rawPoints.length < 2) {
      const errMsg = 'draw_stroke requires at least 2 points';
      store.updateToolCall(toolUseId, { status: 'done', result: { error: errMsg } });
      await postToolResult(turnId, toolUseId, { kind: 'error', message: errMsg });
      return;
    }

    const clipped = isOutOfBounds(rawPoints);
    const safePoints = clampPoints(rawPoints);
    const stroke = store.appendStroke({
      author: 'claude',
      points: safePoints,
      color,
      width,
    } as any);

    const result = {
      strokeId: stroke.id,
      bounds: computeBounds(safePoints),
      clipped,
    };
    store.updateToolCall(toolUseId, { status: 'done', result });
    await postToolResult(turnId, toolUseId, { kind: 'json', data: result });
    return;
  }

  if (name === 'view_canvas') {
    if (!canvasHandle) {
      const msg = 'canvas not available';
      store.updateToolCall(toolUseId, { status: 'done', result: { error: msg } });
      await postToolResult(turnId, toolUseId, { kind: 'error', message: msg });
      return;
    }
    const dataUrl = canvasHandle.exportPng();
    store.updateToolCall(toolUseId, { status: 'done', result: { snapshot: dataUrl } });
    await postToolResult(turnId, toolUseId, { kind: 'image', dataUrl });
    return;
  }

  if (name === 'clear_canvas') {
    store.appendClear('claude');
    store.updateToolCall(toolUseId, { status: 'done', result: { ok: true } });
    await postToolResult(turnId, toolUseId, { kind: 'json', data: { ok: true } });
    return;
  }

  const msg = `unknown tool: ${name}`;
  store.updateToolCall(toolUseId, { status: 'done', result: { error: msg } });
  await postToolResult(turnId, toolUseId, { kind: 'error', message: msg });
}
