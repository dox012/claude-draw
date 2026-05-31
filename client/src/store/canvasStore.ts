import { create } from 'zustand';
import { nanoid } from 'nanoid';
import type { CanvasEvent, ChatMessage, Stroke, ToolCallState } from '../types';
import { DEFAULT_STROKE_WIDTH } from '../types';

type Status = 'idle' | 'streaming' | 'error';

type Store = {
  conversationId: string;
  events: CanvasEvent[]; // strokes + clear markers, in insertion order
  messages: ChatMessage[];
  status: Status;
  errorMessage: string | null;
  turnId: string | null;
  referenceImage: string | null; // dataURL
  selectedColor: string;
  selectedWidth: number;

  // playback
  isPlaying: boolean;
  playbackIndex: number; // number of FULLY-rendered events (0..events.length)
  inStrokePoints: number; // for events[playbackIndex] if it's a stroke: how many points are visible (0 = none)

  // setters / actions
  setStatus(s: Status, err?: string | null): void;
  setTurnId(t: string | null): void;
  setColor(c: string): void;
  setWidth(w: number): void;
  setReferenceImage(d: string | null): void;

  appendStroke(input: Omit<Stroke, 'id' | 'createdAt'> & { id?: string; createdAt?: number }): Stroke;
  appendClear(author: 'user' | 'claude'): void;
  undo(): void;

  appendUserMessage(text: string, refImage?: string): void;
  appendAssistantTextDelta(delta: string): void;
  appendToolCall(toolUseId: string, name: string, input: unknown): void;
  updateToolCall(toolUseId: string, state: ToolCallState): void;

  startPlayback(): void;
  pausePlayback(): void;
  setPlaybackIndex(i: number): void;
  setInStrokePoints(n: number): void;
  resetForPlayback(): void;
};

export const useCanvasStore = create<Store>((set, get) => ({
  conversationId: nanoid(),
  events: [],
  messages: [],
  status: 'idle',
  errorMessage: null,
  turnId: null,
  referenceImage: null,
  selectedColor: '#000000',
  selectedWidth: DEFAULT_STROKE_WIDTH,
  isPlaying: false,
  playbackIndex: 0,
  inStrokePoints: 0,

  setStatus(s, err = null) {
    set({ status: s, errorMessage: err });
  },
  setTurnId(t) {
    set({ turnId: t });
  },
  setColor(c) {
    set({ selectedColor: c });
  },
  setWidth(w) {
    set({ selectedWidth: Math.max(1, Math.min(12, Math.round(w))) });
  },
  setReferenceImage(d) {
    set({ referenceImage: d });
  },

  appendStroke(input) {
    const stroke: Stroke = {
      id: input.id ?? nanoid(),
      author: input.author,
      tool: 'pencil',
      points: input.points,
      color: input.color,
      width: input.width ?? DEFAULT_STROKE_WIDTH,
      createdAt: input.createdAt ?? Date.now(),
    };
    set((state) => ({
      events: [...state.events, stroke],
      playbackIndex: state.events.length + 1,
    }));
    return stroke;
  },

  appendClear(author) {
    set((state) => ({
      events: [
        ...state.events,
        { id: nanoid(), kind: 'clear', author, createdAt: Date.now() },
      ],
      playbackIndex: state.events.length + 1,
    }));
  },

  undo() {
    set((state) => {
      if (state.events.length === 0) return state;
      const next = state.events.slice(0, -1);
      return { events: next, playbackIndex: next.length };
    });
  },

  appendUserMessage(text, refImage) {
    set((state) => ({
      messages: [...state.messages, { id: nanoid(), role: 'user', text, refImage }],
    }));
  },

  appendAssistantTextDelta(delta) {
    set((state) => {
      const msgs = state.messages;
      const last = msgs[msgs.length - 1];
      if (last && last.role === 'assistant') {
        const updated: ChatMessage = { ...last, text: last.text + delta };
        return { messages: [...msgs.slice(0, -1), updated] };
      }
      return {
        messages: [...msgs, { id: nanoid(), role: 'assistant', text: delta }],
      };
    });
  },

  appendToolCall(toolUseId, name, input) {
    set((state) => ({
      messages: [
        ...state.messages,
        {
          id: nanoid(),
          role: 'tool_call',
          toolUseId,
          name,
          input,
          state: { status: 'pending' },
        },
      ],
    }));
  },

  updateToolCall(toolUseId, state) {
    set((s) => ({
      messages: s.messages.map((m) =>
        m.role === 'tool_call' && m.toolUseId === toolUseId ? { ...m, state } : m,
      ),
    }));
  },

  startPlayback() {
    set({ isPlaying: true, playbackIndex: 0, inStrokePoints: 0 });
  },
  pausePlayback() {
    set({ isPlaying: false, inStrokePoints: 0 });
  },
  setPlaybackIndex(i) {
    const total = get().events.length;
    set({ playbackIndex: Math.max(0, Math.min(total, i)), inStrokePoints: 0 });
  },
  setInStrokePoints(n) {
    set({ inStrokePoints: Math.max(0, n) });
  },
  resetForPlayback() {
    set({ playbackIndex: 0, inStrokePoints: 0 });
  },
}));
