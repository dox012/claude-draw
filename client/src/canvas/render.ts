import { CANVAS_WIDTH, CANVAS_HEIGHT, type CanvasEvent, isStroke } from '../types';

export function clearCanvas(ctx: CanvasRenderingContext2D) {
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  ctx.restore();
}

export function drawStroke(
  ctx: CanvasRenderingContext2D,
  stroke: { points: [number, number][]; color: string; width: number },
) {
  if (stroke.points.length < 1) return;
  ctx.save();
  ctx.strokeStyle = stroke.color;
  ctx.lineWidth = stroke.width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  const first = stroke.points[0]!;
  ctx.moveTo(first[0], first[1]);
  if (stroke.points.length === 1) {
    // single point — render as a dot
    ctx.lineTo(first[0] + 0.01, first[1] + 0.01);
  } else {
    for (let i = 1; i < stroke.points.length; i++) {
      const p = stroke.points[i]!;
      ctx.lineTo(p[0], p[1]);
    }
  }
  ctx.stroke();
  ctx.restore();
}

export function renderAll(ctx: CanvasRenderingContext2D, events: CanvasEvent[]) {
  clearCanvas(ctx);
  for (const ev of events) {
    if (isStroke(ev)) {
      drawStroke(ctx, ev);
    } else {
      // clear marker
      clearCanvas(ctx);
    }
  }
}
