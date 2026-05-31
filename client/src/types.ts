export const CANVAS_WIDTH = 800;
export const CANVAS_HEIGHT = 600;
export const VIEW_EXPORT_WIDTH = 768;
export const VIEW_EXPORT_HEIGHT = 576;
export const DEFAULT_STROKE_WIDTH = 3;

export type Author = 'user' | 'claude';

export type Stroke = {
  id: string;
  author: Author;
  tool: 'pencil';
  points: [number, number][];
  color: string;
  width: number;
  createdAt: number;
};

export type ClearMarker = {
  id: string;
  kind: 'clear';
  author: Author;
  createdAt: number;
};

export type CanvasEvent = Stroke | ClearMarker;

export function isStroke(e: CanvasEvent): e is Stroke {
  return (e as Stroke).points !== undefined;
}

export type ToolCallState =
  | { status: 'pending' }
  | { status: 'done'; result?: unknown };

export type ChatMessage =
  | { id: string; role: 'user'; text: string; refImage?: string }
  | { id: string; role: 'assistant'; text: string }
  | {
      id: string;
      role: 'tool_call';
      toolUseId: string;
      name: string;
      input: unknown;
      state: ToolCallState;
    };
