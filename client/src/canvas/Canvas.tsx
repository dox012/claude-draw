import { useEffect, useImperativeHandle, useRef, forwardRef } from 'react';
import { useCanvasStore } from '../store/canvasStore';
import {
  CANVAS_WIDTH,
  CANVAS_HEIGHT,
  VIEW_EXPORT_WIDTH,
  VIEW_EXPORT_HEIGHT,
  type Stroke,
  isStroke,
} from '../types';
import { renderAll, drawStroke, clearCanvas } from './render';

export type CanvasHandle = {
  exportPng(): string;
};

type LocalDraft = {
  points: [number, number][];
};

export const Canvas = forwardRef<CanvasHandle>((_props, ref) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const draftRef = useRef<LocalDraft | null>(null);

  const events = useCanvasStore((s) => s.events);
  const playbackIndex = useCanvasStore((s) => s.playbackIndex);
  const inStrokePoints = useCanvasStore((s) => s.inStrokePoints);
  const isPlaying = useCanvasStore((s) => s.isPlaying);
  const status = useCanvasStore((s) => s.status);
  const selectedColor = useCanvasStore((s) => s.selectedColor);
  const selectedWidth = useCanvasStore((s) => s.selectedWidth);
  const appendStroke = useCanvasStore((s) => s.appendStroke);

  // Full repaint whenever events, playback index, or partial stroke progress changes.
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const visible = events.slice(0, playbackIndex);
    renderAll(ctx, visible);
    if (inStrokePoints > 0) {
      const next = events[playbackIndex];
      if (next && isStroke(next)) {
        const sliceCount = Math.min(inStrokePoints, next.points.length);
        if (sliceCount >= 1) {
          drawStroke(ctx, {
            points: next.points.slice(0, sliceCount),
            color: next.color,
            width: next.width,
          });
        }
      }
    }
  }, [events, playbackIndex, inStrokePoints]);

  useImperativeHandle(ref, () => ({
    exportPng() {
      const src = canvasRef.current;
      if (!src) return '';
      const off = document.createElement('canvas');
      off.width = VIEW_EXPORT_WIDTH;
      off.height = VIEW_EXPORT_HEIGHT;
      const octx = off.getContext('2d');
      if (!octx) return '';
      octx.fillStyle = '#ffffff';
      octx.fillRect(0, 0, VIEW_EXPORT_WIDTH, VIEW_EXPORT_HEIGHT);
      octx.drawImage(src, 0, 0, VIEW_EXPORT_WIDTH, VIEW_EXPORT_HEIGHT);
      return off.toDataURL('image/png');
    },
  }));

  // Pointer-based drawing for the user. Disabled during playback/streaming.
  const userDrawingDisabled = isPlaying || status === 'streaming';

  function localToCanvas(e: React.PointerEvent<HTMLCanvasElement>): [number, number] {
    const c = canvasRef.current!;
    const rect = c.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * CANVAS_WIDTH;
    const y = ((e.clientY - rect.top) / rect.height) * CANVAS_HEIGHT;
    return [Math.round(x), Math.round(y)];
  }

  function onPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (userDrawingDisabled) return;
    e.preventDefault();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    draftRef.current = { points: [localToCanvas(e)] };
  }

  function onPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!draftRef.current) return;
    const p = localToCanvas(e);
    const last = draftRef.current.points[draftRef.current.points.length - 1];
    if (last && last[0] === p[0] && last[1] === p[1]) return;
    draftRef.current.points.push(p);
    // Draw incremental segment.
    const ctx = canvasRef.current?.getContext('2d');
    if (ctx && last) {
      drawStroke(ctx, { points: [last, p], color: selectedColor, width: selectedWidth });
    }
  }

  function endStroke() {
    const draft = draftRef.current;
    draftRef.current = null;
    if (!draft || draft.points.length === 0) return;
    appendStroke({
      author: 'user',
      points: draft.points,
      color: selectedColor,
      width: selectedWidth,
    } as Omit<Stroke, 'id' | 'createdAt'>);
  }

  return (
    <div className="canvas-wrap">
      <canvas
        ref={canvasRef}
        width={CANVAS_WIDTH}
        height={CANVAS_HEIGHT}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endStroke}
        onPointerCancel={endStroke}
        onPointerLeave={(e) => {
          if (draftRef.current) endStroke();
          else void e;
        }}
        style={{ cursor: userDrawingDisabled ? 'not-allowed' : 'crosshair' }}
      />
      {isPlaying && <div className="canvas-overlay">Replaying…</div>}
    </div>
  );
});

Canvas.displayName = 'Canvas';

// Helper for tests / utilities
export function freshBlankCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = CANVAS_WIDTH;
  c.height = CANVAS_HEIGHT;
  const ctx = c.getContext('2d')!;
  clearCanvas(ctx);
  return c;
}
