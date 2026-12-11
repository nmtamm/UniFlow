import { useEffect, useRef, useState } from 'react';

interface DraftHistoryEntry {
  past: string[];
  future: string[];
}

/** Manages per-target draft undo/redo history with typing-burst grouping and Ctrl+Z/Ctrl+Y support. */
export function useDraftHistory(
  activeKey: string,
  currentText: string,
  isLocked: boolean,
  setDrafts: React.Dispatch<React.SetStateAction<Record<string, string>>>,
) {
  const [historyByTarget, setHistoryByTarget] = useState<Record<string, DraftHistoryEntry>>({});
  const typingBurstRef = useRef<Record<string, boolean>>({});
  const typingTimerRef = useRef<Record<string, ReturnType<typeof setTimeout> | null>>({});

  useEffect(() => {
    const timers = typingTimerRef.current;
    return () => {
      Object.values(timers).forEach((timer) => {
        if (timer) clearTimeout(timer);
      });
    };
  }, []);

  const targetHistory = historyByTarget[activeKey] ?? { past: [], future: [] };
  const canUndo = !isLocked && targetHistory.past.length > 0;
  const canRedo = !isLocked && targetHistory.future.length > 0;

  const clearPendingBurst = (targetId: string) => {
    const pendingTimer = typingTimerRef.current[targetId];
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      typingTimerRef.current[targetId] = null;
    }
    typingBurstRef.current[targetId] = false;
  };

  const clearDraftHistory = (targetId: string) => {
    clearPendingBurst(targetId);
    setHistoryByTarget((prev) => ({ ...prev, [targetId]: { past: [], future: [] } }));
  };

  const updateDraftWithHistory = (
    targetId: string,
    nextText: string,
    prevText: string,
    immediate = false,
  ) => {
    if (nextText === prevText) return;
    if (immediate) {
      clearPendingBurst(targetId);
      setHistoryByTarget((prev) => {
        const entry = prev[targetId] ?? { past: [], future: [] };
        return {
          ...prev,
          [targetId]: { past: [...entry.past.slice(-49), prevText], future: [] },
        };
      });
    } else {
      if (!typingBurstRef.current[targetId]) {
        typingBurstRef.current[targetId] = true;
        setHistoryByTarget((prev) => {
          const entry = prev[targetId] ?? { past: [], future: [] };
          return {
            ...prev,
            [targetId]: { past: [...entry.past.slice(-49), prevText], future: [] },
          };
        });
      }
      const existingTimer = typingTimerRef.current[targetId];
      if (existingTimer) clearTimeout(existingTimer);
      typingTimerRef.current[targetId] = setTimeout(() => {
        typingBurstRef.current[targetId] = false;
        typingTimerRef.current[targetId] = null;
      }, 450);
    }
    setDrafts((prev) => ({ ...prev, [targetId]: nextText }));
  };

  const handleUndo = () => {
    if (!canUndo) return;
    clearPendingBurst(activeKey);
    const previousValue = targetHistory.past[targetHistory.past.length - 1];
    setHistoryByTarget((prev) => {
      const entry = prev[activeKey] ?? { past: [], future: [] };
      if (entry.past.length === 0) return prev;
      return {
        ...prev,
        [activeKey]: {
          past: entry.past.slice(0, -1),
          future: [currentText, ...entry.future],
        },
      };
    });
    setDrafts((prev) => ({ ...prev, [activeKey]: previousValue }));
  };

  const handleRedo = () => {
    if (!canRedo) return;
    clearPendingBurst(activeKey);
    const nextValue = targetHistory.future[0];
    setHistoryByTarget((prev) => {
      const entry = prev[activeKey] ?? { past: [], future: [] };
      if (entry.future.length === 0) return prev;
      return {
        ...prev,
        [activeKey]: {
          past: [...entry.past, currentText],
          future: entry.future.slice(1),
        },
      };
    });
    setDrafts((prev) => ({ ...prev, [activeKey]: nextValue }));
  };

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (isLocked || !(e.ctrlKey || e.metaKey) || e.altKey) return;
    const keyLower = e.key.toLowerCase();
    if (keyLower === 'z' && !e.shiftKey) {
      if (canUndo) {
        e.preventDefault();
        handleUndo();
      }
      return;
    }
    if (keyLower === 'y' || (keyLower === 'z' && e.shiftKey)) {
      if (canRedo) {
        e.preventDefault();
        handleRedo();
      }
    }
  };

  return {
    canUndo,
    canRedo,
    updateDraftWithHistory,
    clearDraftHistory,
    handleUndo,
    handleRedo,
    handleEditorKeyDown,
  };
}
