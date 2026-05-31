import { useEffect, useRef } from 'react';
import { useCanvasStore } from '../store/canvasStore';
import type { ChatMessage } from '../types';

export function ChatPanel() {
  const messages = useCanvasStore((s) => s.messages);
  const status = useCanvasStore((s) => s.status);
  const errorMessage = useCanvasStore((s) => s.errorMessage);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, status]);

  return (
    <div className="chat-panel">
      <div className="chat-header">Chat</div>
      <div className="chat-list" ref={listRef}>
        {messages.map((m) => (
          <MessageView key={m.id} m={m} />
        ))}
        {status === 'streaming' && <div className="chat-status">Claude is working…</div>}
        {status === 'error' && (
          <div className="chat-status chat-error">Error: {errorMessage ?? 'unknown'}</div>
        )}
      </div>
    </div>
  );
}

function MessageView({ m }: { m: ChatMessage }) {
  if (m.role === 'user') {
    return (
      <div className="msg msg-user">
        <div className="msg-label">You</div>
        {m.refImage && (
          <img className="msg-ref" src={m.refImage} alt="reference" />
        )}
        <div className="msg-text">{m.text}</div>
      </div>
    );
  }
  if (m.role === 'assistant') {
    return (
      <div className="msg msg-assistant">
        <div className="msg-label">Claude</div>
        <div className="msg-text">{m.text}</div>
      </div>
    );
  }
  // tool_call
  return <ToolCallView m={m} />;
}

function ToolCallView({
  m,
}: {
  m: Extract<ChatMessage, { role: 'tool_call' }>;
}) {
  const pending = m.state.status === 'pending';
  const result = m.state.status === 'done' ? m.state.result : undefined;

  let body: React.ReactNode = null;
  if (m.name === 'draw_stroke') {
    const input = m.input as { points?: [number, number][]; color?: string; width?: number };
    const ptCount = Array.isArray(input?.points) ? input.points.length : 0;
    body = (
      <div className="tool-body">
        <span className="tool-stat">{ptCount} points</span>
        {input?.color && (
          <span className="tool-swatch" style={{ background: input.color }} title={input.color}></span>
        )}
        {result && (result as any).clipped && (
          <span className="tool-warn">clipped</span>
        )}
      </div>
    );
  } else if (m.name === 'view_canvas') {
    const snap = (result as { snapshot?: string } | undefined)?.snapshot;
    body = (
      <div className="tool-body">
        {snap ? <img className="tool-snapshot" src={snap} alt="canvas snapshot" /> : <em>capturing…</em>}
      </div>
    );
  } else if (m.name === 'clear_canvas') {
    body = <div className="tool-body"><em>cleared canvas</em></div>;
  } else {
    body = <pre className="tool-input">{JSON.stringify(m.input, null, 2)}</pre>;
  }

  return (
    <div className={`msg msg-tool ${pending ? 'pending' : 'done'}`}>
      <div className="msg-label">tool · {m.name}</div>
      {body}
    </div>
  );
}
