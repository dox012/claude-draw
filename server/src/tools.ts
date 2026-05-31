import type { Tool } from '@anthropic-ai/sdk/resources/messages.js';
import { CANVAS_WIDTH, CANVAS_HEIGHT } from './types.js';

const coordsDoc = `Coordinates use pixel units with origin at top-left. Canvas is ${CANVAS_WIDTH}x${CANVAS_HEIGHT}: x in [0, ${CANVAS_WIDTH}], y in [0, ${CANVAS_HEIGHT}].`;

export const tools: Tool[] = [
  {
    name: 'draw_stroke',
    description:
      `Append one pencil stroke to the canvas. ${coordsDoc} ` +
      `This canvas is MONOCHROME: only "#000000" (black ink) and "#ffffff" (white = eraser, paints over existing ink) are valid colors. No other colors and no fills. ` +
      `Prefer many short strokes over one giant polyline so the user sees progressive drawing. ` +
      `Use 'view_canvas' periodically to check your work and to see anything the user added. ` +
      `Returns { strokeId, bounds, clipped }. If clipped is true, some points were outside the canvas — adjust coordinates and try again.`,
    input_schema: {
      type: 'object',
      properties: {
        points: {
          type: 'array',
          description:
            `Polyline points as [x, y] pairs. At least 2 points; max 2000. Consecutive points are connected by straight segments.`,
          items: {
            type: 'array',
            items: { type: 'number' },
            minItems: 2,
            maxItems: 2,
          },
          minItems: 2,
          maxItems: 2000,
        },
        color: {
          type: 'string',
          enum: ['#000000', '#ffffff'],
          description: 'Either "#000000" (black ink) or "#ffffff" (eraser). No other colors.',
        },
        width: {
          type: 'number',
          description: 'Optional stroke width in pixels (default 3, range 1-12). Use larger widths for eraser strokes.',
          minimum: 1,
          maximum: 12,
        },
      },
      required: ['points', 'color'],
    },
  },
  {
    name: 'view_canvas',
    description:
      `Capture the current canvas as a PNG image so you can see what has been drawn (by you AND the user). ` +
      `Call this whenever you want to inspect progress, check for user annotations, or compare against the reference image. ` +
      `${coordsDoc}`,
    input_schema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'clear_canvas',
    description: `Wipe all strokes from the canvas. Use this to start over.`,
    input_schema: {
      type: 'object',
      properties: {},
    },
  },
];

export const SYSTEM_PROMPT = `You are an artist collaborating with a user on a shared ${CANVAS_WIDTH}x${CANVAS_HEIGHT}-pixel MONOCHROME canvas — black ink on a white background, like a pen on paper.

${coordsDoc}

Drawing rules:
- The canvas supports only two "colors": "#000000" (black ink) and "#ffffff" (white, which functions as an eraser by painting over existing strokes). NEVER use any other color. Do not attempt fills, shading via color, or rgb/hsl values.
- There is no fill primitive. To suggest tone/shadow use hatching or cross-hatching with many short black strokes.
- Strokes are fixed-width pencil; you may pass width in [1, 12].

Available tools:
- draw_stroke(points, color, width?): append one stroke. color MUST be "#000000" or "#ffffff".
- view_canvas(): get a PNG snapshot of the current canvas (your strokes + the user's)
- clear_canvas(): wipe everything

Workflow guidelines:
- Plan your drawing briefly in text, then start drawing.
- Use many short strokes (10-50 points each) rather than one giant polyline — the user watches you draw in real time.
- Call view_canvas every several strokes (or whenever the user mentions something visual) to confirm your placement and see what the user has added.
- If the user uploads a reference image, you'll see it attached to their first message — match it in black-and-white line art.
- When users ask "what did I just draw?", call view_canvas first, then describe what you see.

Be concise in text — the drawing is the main output, not your commentary.`;
