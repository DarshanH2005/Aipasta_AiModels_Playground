import { useState, useMemo, useCallback, useEffect } from 'react';

function normalizeDisplayModelName(rawModel = '', provider = 'OpenRouter') {
  const safeProvider =
    provider && provider !== 'Direct API' ? provider : 'OpenRouter';
  let name = String(rawModel || '').trim();

  if (name.startsWith(`${safeProvider}/`)) {
    name = name.slice(safeProvider.length + 1);
  }

  return {
    provider: safeProvider,
    displayName: name || 'AI Assistant',
    fullLabel: name.includes('/') ? name : `${safeProvider}/${name || 'AI Assistant'}`,
  };
}

export const useChatMessages = (
  allResponses,
  clearResponses,
  hasActiveResponses,
  loadingStates
) => {
  const [messages, setMessages] = useState([]);

  const saveCompletedResponses = useCallback(() => {
    const completedResponses = (allResponses || []).filter(
      (r) => r.isComplete || r.error
    );
    if (completedResponses.length === 0) return;

    const responseMessages = completedResponses.map((response) => {
      const { provider, displayName } = normalizeDisplayModelName(
        response.model,
        response.provider
      );

      return {
        id: `ai_${response.id}`,
        turnId: response.turnId || null,
        content: response.content || '',
        isUser: false,
        timestamp: response.timestamp || new Date().toISOString(),
        model: {
          id: response.modelId || undefined,
          name: displayName,
          provider,
        },
        usage: response.usage || null,
        cost: response.cost ?? null,
        responseTime: response.responseTime ?? null,
        status: response.error
          ? 'failed'
          : response.aborted
            ? 'cancelled'
            : 'completed',
        error: response.error || null,
      };
    });

    clearResponses();

    setMessages((prev) => {
      const byId = new Map(prev.map((m) => [m.id, m]));
      responseMessages.forEach((rm) => {
        byId.set(rm.id, rm);
      });
      return Array.from(byId.values()).sort(
        (a, b) => new Date(a.timestamp) - new Date(b.timestamp)
      );
    });
  }, [allResponses, clearResponses]);

  // Persist completed streaming cards into messages as soon as all models finish
  useEffect(() => {
    if (allResponses.length > 0 && !hasActiveResponses) {
      const timer = setTimeout(() => {
        saveCompletedResponses();
      }, 150);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [allResponses, hasActiveResponses, saveCompletedResponses]);

  const conversationFlow = useMemo(() => {
    const flow = [];
    const sortedMessages = [...messages].sort(
      (a, b) => new Date(a.timestamp) - new Date(b.timestamp)
    );

    const userMessages = sortedMessages.filter((msg) => msg.isUser);
    const aiMessages = sortedMessages.filter((msg) => !msg.isUser);
    const assignedAiIds = new Set();

    const conversationTurns = userMessages.map((userMsg, index) => {
      const userTimestamp = new Date(userMsg.timestamp).getTime();
      const nextUserTimestamp = userMessages[index + 1]
        ? new Date(userMessages[index + 1].timestamp).getTime()
        : Infinity;

      const userTurnId = userMsg.turnId || userMsg.id;

      const relatedAiResponses = aiMessages.filter((aiMsg) => {
        if (assignedAiIds.has(aiMsg.id)) return false;

        if (userTurnId && aiMsg.turnId) {
          if (aiMsg.turnId === userTurnId) {
            assignedAiIds.add(aiMsg.id);
            return true;
          }
          return false;
        }

        const aiTimestamp = new Date(aiMsg.timestamp).getTime();
        if (aiTimestamp >= userTimestamp && aiTimestamp < nextUserTimestamp) {
          assignedAiIds.add(aiMsg.id);
          return true;
        }
        return false;
      });

      return {
        userMessage: userMsg,
        aiResponses: relatedAiResponses,
        timestamp: userTimestamp,
      };
    });

    conversationTurns.forEach((turn, idx) => {
      const baseTime = Number.isFinite(turn.timestamp) ? turn.timestamp : idx;

      flow.push({
        type: 'message',
        data: turn.userMessage,
        timestamp: baseTime,
      });

      if (turn.aiResponses.length > 1) {
        flow.push({
          type: 'responses',
          data: {
            responses: turn.aiResponses.map((msg) => {
              const { provider, fullLabel } = normalizeDisplayModelName(
                msg.model?.name && msg.model.name !== 'Unknown Model'
                  ? msg.model.name
                  : msg.model?.id || 'AI Assistant',
                msg.model?.provider
              );

              return {
                id: msg.id,
                content: msg.content,
                model: fullLabel,
                modelId: msg.model?.id,
                provider,
                timestamp: msg.timestamp,
                isComplete: true,
                usage: msg.usage || null,
                cost: msg.cost ?? null,
                responseTime: msg.responseTime ?? null,
                error: msg.error || null,
              };
            }),
            timestamp: turn.aiResponses[0].timestamp,
            hasActiveResponses: false,
            loadingStates: [],
          },
          timestamp: baseTime + 1,
        });
      } else if (turn.aiResponses.length === 1) {
        flow.push({
          type: 'message',
          data: turn.aiResponses[0],
          timestamp: baseTime + 1,
        });
      }
    });

    if (allResponses.length > 0) {
      const lastUserMessage = userMessages[userMessages.length - 1];
      const baseTimestamp = lastUserMessage
        ? new Date(lastUserMessage.timestamp).getTime() + 1
        : Date.now();

      flow.push({
        type: 'responses',
        data: {
          responses: allResponses,
          timestamp: new Date(baseTimestamp).toISOString(),
          hasActiveResponses,
          loadingStates,
        },
        timestamp: baseTimestamp,
      });
    }

    return flow.sort((a, b) => a.timestamp - b.timestamp);
  }, [messages, allResponses, hasActiveResponses, loadingStates]);

  return {
    messages,
    setMessages,
    conversationFlow,
    saveCompletedResponses,
  };
};
