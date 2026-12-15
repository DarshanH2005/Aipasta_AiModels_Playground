"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState, useCallback } from "react";
import { IconArrowUp, IconPlayerStopFilled } from "@tabler/icons-react";
import { cn } from "../../../lib/utils";

const INTERACTIVE_BTN =
  "transition-[transform,background-color,color,opacity,box-shadow] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-neutral-900";

export function PlaceholdersAndVanishInput({
  placeholders = [],
  value,
  onChange,
  onSubmit,
  isStreaming = false,
  onStopGeneration,
  disabled = false,
  onKeyDown,
  leftAccessory = null,
  hasAttachments = false,
  className = "",
  ariaLabel = "Chat message input",
}) {
  const safePlaceholders =
    Array.isArray(placeholders) && placeholders.length > 0
      ? placeholders
      : ["Ask anything..."];

  const [currentPlaceholder, setCurrentPlaceholder] = useState(0);
  const [internalValue, setInternalValue] = useState("");
  const [isSendingPulse, setIsSendingPulse] = useState(false);

  const isControlled = value !== undefined;
  const currentValue = isControlled ? String(value ?? "") : internalValue;

  const intervalRef = useRef(null);
  const textareaRef = useRef(null);
  const pulseTimeoutRef = useRef(null);

  const startAnimation = useCallback(() => {
    if (intervalRef.current) clearInterval(intervalRef.current);
    if (safePlaceholders.length <= 1) return;
    intervalRef.current = setInterval(() => {
      setCurrentPlaceholder((prev) => (prev + 1) % safePlaceholders.length);
    }, 3200);
  }, [safePlaceholders.length]);

  useEffect(() => {
    setCurrentPlaceholder(0);
    startAnimation();

    const handleVisibilityChange = () => {
      if (document.visibilityState !== "visible") {
        if (intervalRef.current) {
          clearInterval(intervalRef.current);
          intervalRef.current = null;
        }
      } else {
        startAnimation();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [startAnimation]);

  useEffect(() => {
    return () => {
      if (pulseTimeoutRef.current) clearTimeout(pulseTimeoutRef.current);
    };
  }, []);

  // Auto-resize textarea smoothly to fit content (1 to ~6 lines)
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const nextHeight = Math.min(Math.max(el.scrollHeight, 44), 160);
    el.style.height = `${nextHeight}px`;
  }, [currentValue]);

  const canSend =
    !disabled && (currentValue.trim().length > 0 || Boolean(hasAttachments));

  const triggerSubmit = useCallback(
    (event) => {
      if (!canSend || isStreaming) return;
      setIsSendingPulse(true);
      if (pulseTimeoutRef.current) clearTimeout(pulseTimeoutRef.current);
      pulseTimeoutRef.current = setTimeout(() => {
        setIsSendingPulse(false);
      }, 180);

      onSubmit?.(event);
      if (!isControlled) {
        setInternalValue("");
      }
    },
    [canSend, isStreaming, onSubmit, isControlled]
  );

  const handleTextareaChange = (e) => {
    const nextVal = e.target.value;
    if (!isControlled) {
      setInternalValue(nextVal);
    }
    onChange?.(e);
  };

  const handleKeyDown = (e) => {
    onKeyDown?.(e);
    if (e.defaultPrevented) return;
    if (
      e.key === "Enter" &&
      !e.shiftKey &&
      !e.nativeEvent?.isComposing
    ) {
      e.preventDefault();
      triggerSubmit(e);
    }
  };

  const handleFormSubmit = (e) => {
    e.preventDefault();
    triggerSubmit(e);
  };

  return (
    <form
      onSubmit={handleFormSubmit}
      className={cn(
        "w-full relative flex items-end gap-2 bg-gray-50 dark:bg-neutral-800/90 rounded-xl border border-neutral-200 dark:border-neutral-700 px-2.5 py-2 transition-[border-color,background-color,box-shadow] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] focus-within:border-purple-500 dark:focus-within:border-purple-400 focus-within:ring-2 focus-within:ring-purple-500/20",
        currentValue && "bg-white dark:bg-neutral-800",
        isSendingPulse && "ring-2 ring-purple-400/40",
        disabled && "opacity-75",
        className
      )}
    >
      {leftAccessory && (
        <div className="flex items-center pb-0.5 flex-shrink-0">
          {leftAccessory}
        </div>
      )}

      <div className="relative flex-1 min-w-0 flex items-center">
        <textarea
          ref={textareaRef}
          rows={1}
          value={currentValue}
          onChange={handleTextareaChange}
          onKeyDown={handleKeyDown}
          disabled={disabled}
          aria-label={ariaLabel}
          placeholder=""
          className={cn(
            "w-full resize-none bg-transparent text-sm sm:text-base text-neutral-900 dark:text-neutral-100 leading-6 py-2.5 px-2 focus:outline-none scrollbar-custom max-h-40 overflow-y-auto",
            "disabled:cursor-not-allowed"
          )}
          style={{ minHeight: "44px" }}
        />

        {/* Animated Rotating Placeholder when empty */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center px-2 overflow-hidden"
        >
          <AnimatePresence mode="wait" initial={false}>
            {!currentValue && (
              <motion.p
                key={`placeholder-${currentPlaceholder}`}
                initial={{ y: 6, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: -6, opacity: 0 }}
                transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
                className="text-sm sm:text-base text-neutral-500 dark:text-neutral-400 truncate w-full select-none"
              >
                {safePlaceholders[currentPlaceholder % safePlaceholders.length]}
              </motion.p>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Action Button: Stop while streaming, Send otherwise */}
      <div className="flex items-center pb-0.5 flex-shrink-0">
        {isStreaming ? (
          <button
            type="button"
            onClick={() => onStopGeneration?.()}
            disabled={!onStopGeneration}
            aria-label="Stop generation"
            title={
              onStopGeneration
                ? "Stop generation"
                : "Generating response..."
            }
            className={cn(
              "h-10 w-10 rounded-lg bg-red-600 hover:bg-red-700 text-white flex items-center justify-center shadow-sm disabled:opacity-70",
              INTERACTIVE_BTN
            )}
          >
            <IconPlayerStopFilled className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!canSend}
            aria-label="Send message"
            title="Send message (Enter)"
            className={cn(
              "h-10 w-10 rounded-lg bg-purple-600 hover:bg-purple-700 text-white disabled:bg-neutral-200 disabled:text-neutral-400 dark:disabled:bg-neutral-700 dark:disabled:text-neutral-500 disabled:cursor-not-allowed flex items-center justify-center shadow-sm",
              INTERACTIVE_BTN
            )}
          >
            <IconArrowUp className="w-5 h-5" />
          </button>
        )}
      </div>
    </form>
  );
}

export default PlaceholdersAndVanishInput;
