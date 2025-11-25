'use strict';

/**
 * In-memory conversation state manager for multi-step commands
 * Maps userId -> { command, step, data }
 */
const conversationStates = new Map();

/**
 * Start a new conversation flow for a user
 */
function startConversation(userId, command, initialData = {}) {
  conversationStates.set(userId, {
    command,
    step: 0,
    data: initialData,
    startedAt: Date.now()
  });
}

/**
 * Get the current conversation state for a user
 */
function getConversation(userId) {
  return conversationStates.get(userId);
}

/**
 * Update conversation data and advance to next step
 */
function updateConversation(userId, dataUpdate) {
  const state = conversationStates.get(userId);
  if (!state) return null;

  state.data = { ...state.data, ...dataUpdate };
  state.step++;
  return state;
}

/**
 * Clear conversation state for a user
 */
function clearConversation(userId) {
  conversationStates.delete(userId);
}

/**
 * Check if user is in a conversation
 */
function isInConversation(userId) {
  return conversationStates.has(userId);
}

/**
 * Clear stale conversations (older than 5 minutes)
 */
function clearStaleConversations() {
  const now = Date.now();
  const maxAge = 5 * 60 * 1000; // 5 minutes

  for (const [userId, state] of conversationStates.entries()) {
    if (now - state.startedAt > maxAge) {
      conversationStates.delete(userId);
    }
  }
}

// Clean up stale conversations every minute
setInterval(clearStaleConversations, 60 * 1000);

module.exports = {
  startConversation,
  getConversation,
  updateConversation,
  clearConversation,
  isInConversation
};
