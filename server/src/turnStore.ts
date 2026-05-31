import type { ConversationState, TurnState } from './types.js';

const conversations = new Map<string, ConversationState>();
const turns = new Map<string, TurnState>();

export function getOrCreateConversation(id: string): ConversationState {
  let c = conversations.get(id);
  if (!c) {
    c = { id, messages: [], lastAttachedRefImage: null };
    conversations.set(id, c);
  }
  return c;
}

export function registerTurn(state: TurnState) {
  turns.set(state.turnId, state);
}

export function getTurn(turnId: string): TurnState | undefined {
  return turns.get(turnId);
}

export function disposeTurn(turnId: string) {
  turns.delete(turnId);
}
