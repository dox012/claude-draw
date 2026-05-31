import { useRef, useState } from 'react';
import { useCanvasStore } from '../store/canvasStore';
import { sendChat } from '../net/sseClient';
import type { CanvasHandle } from '../canvas/Canvas';

type Props = {
  canvasRef: React.MutableRefObject<CanvasHandle | null>;
};

export function Composer({ canvasRef }: Props) {
  const [text, setText] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);
  const status = useCanvasStore((s) => s.status);
  const referenceImage = useCanvasStore((s) => s.referenceImage);
  const setReferenceImage = useCanvasStore((s) => s.setReferenceImage);

  const disabled = status === 'streaming';

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (disabled || !text.trim()) return;
    const userText = text.trim();
    setText('');
    await sendChat({
      userText,
      refImageDataUrl: referenceImage ?? undefined,
      canvasHandle: canvasRef.current,
    });
  }

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setReferenceImage(reader.result);
      }
    };
    reader.readAsDataURL(f);
    e.target.value = '';
  }

  return (
    <form className="composer" onSubmit={onSubmit}>
      <textarea
        className="composer-input"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Ask Claude to draw something… (Cmd/Ctrl+Enter to send)"
        rows={2}
        disabled={disabled}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
            e.preventDefault();
            void onSubmit(e as unknown as React.FormEvent);
          }
        }}
      />
      <div className="composer-row">
        <input
          type="file"
          accept="image/*"
          ref={fileRef}
          onChange={onFile}
          style={{ display: 'none' }}
        />
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => fileRef.current?.click()}
          disabled={disabled}
          title="Upload a reference image"
        >
          {referenceImage ? 'Change reference' : 'Add reference'}
        </button>
        {referenceImage && (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setReferenceImage(null)}
            disabled={disabled}
          >
            Remove
          </button>
        )}
        <div className="composer-spacer" />
        <button type="submit" className="btn btn-primary" disabled={disabled || !text.trim()}>
          Send
        </button>
      </div>
    </form>
  );
}
