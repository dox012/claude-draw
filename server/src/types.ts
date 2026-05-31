import type { MessageParam } from '@anthropic-ai/sdk/resources/messages.js';

export const CANVAS_WIDTH = 800;
export const CANVAS_HEIGHT = 600;

export type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
};

export function makeDeferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void;
  let reject!: (e?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export type ToolResultPayload = unknown;

export type TurnState = {
  turnId: string;
  conversationId: string;
  pending: Map<string, Deferred<ToolResultPayload>>;
  resolvedIds: Set<string>;
  abort: AbortController;
};

export type ConversationState = {
  id: string;
  messages: MessageParam[];
  lastAttachedRefImage: string | null;
};
