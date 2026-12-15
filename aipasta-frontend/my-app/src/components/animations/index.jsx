"use client";

import { motion, useReducedMotion } from "motion/react";
import { forwardRef } from "react";

const EASE_OUT = [0.23, 1, 0.32, 1];
const capDelay = (delay = 0) => Math.min(Math.max(delay, 0), 0.2);
const capDuration = (duration = 0.2) => Math.min(Math.max(duration, 0.08), 0.24);

// Fade In Animation
export const FadeIn = forwardRef(
  ({ children, duration = 0.18, delay = 0, className = "", ...props }, ref) => (
    <motion.div
      ref={ref}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{
        duration: capDuration(duration),
        delay: capDelay(delay),
        ease: EASE_OUT,
      }}
      className={className}
      {...props}
    >
      {children}
    </motion.div>
  )
);
FadeIn.displayName = "FadeIn";

// Slide Up Animation
export const SlideUp = forwardRef(
  (
    { children, duration = 0.22, delay = 0, distance = 12, className = "", ...props },
    ref
  ) => {
    const prefersReducedMotion = useReducedMotion();
    const offset = prefersReducedMotion ? 0 : Math.min(distance, 16);

    return (
      <motion.div
        ref={ref}
        initial={{
          opacity: 0,
          y: offset,
        }}
        animate={{
          opacity: 1,
          y: 0,
        }}
        exit={{
          opacity: 0,
          y: prefersReducedMotion ? 0 : -Math.min(offset, 8),
        }}
        transition={{
          duration: capDuration(duration),
          delay: capDelay(delay),
          ease: EASE_OUT,
        }}
        className={className}
        {...props}
      >
        {children}
      </motion.div>
    );
  }
);
SlideUp.displayName = "SlideUp";

// Slide In From Right
export const SlideInRight = forwardRef(
  (
    { children, duration = 0.2, delay = 0, distance = 16, className = "", ...props },
    ref
  ) => {
    const prefersReducedMotion = useReducedMotion();
    const offset = prefersReducedMotion ? 0 : Math.min(distance, 24);

    return (
      <motion.div
        ref={ref}
        initial={{ opacity: 0, x: offset }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: offset }}
        transition={{
          duration: capDuration(duration),
          delay: capDelay(delay),
          ease: EASE_OUT,
        }}
        className={className}
        {...props}
      >
        {children}
      </motion.div>
    );
  }
);
SlideInRight.displayName = "SlideInRight";

// Slide In From Left
export const SlideInLeft = forwardRef(
  (
    { children, duration = 0.2, delay = 0, distance = 16, className = "", ...props },
    ref
  ) => {
    const prefersReducedMotion = useReducedMotion();
    const offset = prefersReducedMotion ? 0 : Math.min(distance, 24);

    return (
      <motion.div
        ref={ref}
        initial={{ opacity: 0, x: -offset }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: -offset }}
        transition={{
          duration: capDuration(duration),
          delay: capDelay(delay),
          ease: EASE_OUT,
        }}
        className={className}
        {...props}
      >
        {children}
      </motion.div>
    );
  }
);
SlideInLeft.displayName = "SlideInLeft";

// Scale In Animation (never scales from 0)
export const ScaleIn = forwardRef(
  (
    { children, duration = 0.18, delay = 0, scale = 0.95, className = "", ...props },
    ref
  ) => {
    const prefersReducedMotion = useReducedMotion();
    const initialScale = prefersReducedMotion ? 1 : Math.max(scale, 0.9);

    return (
      <motion.div
        ref={ref}
        initial={{ opacity: 0, scale: initialScale }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: initialScale }}
        transition={{
          duration: capDuration(duration),
          delay: capDelay(delay),
          ease: EASE_OUT,
        }}
        className={className}
        {...props}
      >
        {children}
      </motion.div>
    );
  }
);
ScaleIn.displayName = "ScaleIn";

// Stagger Container for animating children (capped stagger delay)
export const StaggerContainer = forwardRef(
  ({ children, staggerDelay = 0.03, className = "", ...props }, ref) => (
    <motion.div
      ref={ref}
      initial="hidden"
      animate="visible"
      exit="hidden"
      variants={{
        hidden: { opacity: 0 },
        visible: {
          opacity: 1,
          transition: {
            staggerChildren: Math.min(staggerDelay, 0.04),
            delayChildren: 0,
          },
        },
      }}
      className={className}
      {...props}
    >
      {children}
    </motion.div>
  )
);
StaggerContainer.displayName = "StaggerContainer";

// Stagger Item for use within StaggerContainer
export const StaggerItem = forwardRef(
  ({ children, index, className = "", ...props }, ref) => {
    const prefersReducedMotion = useReducedMotion();
    const delay = typeof index === "number" ? Math.min(index * 0.03, 0.2) : 0;

    return (
      <motion.div
        ref={ref}
        variants={{
          hidden: {
            opacity: 0,
            y: prefersReducedMotion ? 0 : 8,
          },
          visible: {
            opacity: 1,
            y: 0,
            transition: {
              duration: 0.2,
              delay,
              ease: EASE_OUT,
            },
          },
        }}
        className={className}
        {...props}
      >
        {children}
      </motion.div>
    );
  }
);
StaggerItem.displayName = "StaggerItem";

// Premium Button with crisp tactile press feedback
export const PremiumButton = forwardRef(
  (
    {
      children,
      variant = "primary",
      size = "md",
      className = "",
      disabled = false,
      loading = false,
      type = "button",
      onClick,
      ...props
    },
    ref
  ) => {
    const variants = {
      primary:
        "bg-violet-600 hover:bg-violet-500 text-white shadow-sm shadow-violet-600/20",
      secondary:
        "bg-white dark:bg-zinc-800 hover:bg-slate-50 dark:hover:bg-zinc-700 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-700 shadow-sm",
      ghost:
        "hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-700 dark:text-zinc-300",
      gradient:
        "bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white shadow-sm shadow-violet-600/25",
    };

    const sizes = {
      sm: "px-3 py-1.5 text-sm rounded-lg",
      md: "px-4 py-2 text-sm rounded-xl",
      lg: "px-6 py-3 text-base rounded-xl",
      xl: "px-8 py-4 text-lg rounded-2xl",
    };

    return (
      <motion.button
        ref={ref}
        type={type}
        className={`
          ${variants[variant] || variants.primary}
          ${sizes[size] || sizes.md}
          font-medium
          transition-[transform,background-color,border-color,box-shadow,color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]
          active:scale-[0.97]
          disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100
          focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2
          dark:focus-visible:ring-offset-zinc-950
          relative inline-flex items-center justify-center
          ${className}
        `}
        whileTap={!disabled && !loading ? { scale: 0.97, transition: { duration: 0.1 } } : undefined}
        disabled={disabled || loading}
        onClick={onClick}
        {...props}
      >
        {loading ? (
          <span className="inline-flex items-center gap-2">
            <span
              aria-hidden="true"
              className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin"
            />
            <span>Loading...</span>
          </span>
        ) : (
          children
        )}
      </motion.button>
    );
  }
);
PremiumButton.displayName = "PremiumButton";

// Typing Animation for AI responses
export const TypingAnimation = ({ className = "" }) => {
  const prefersReducedMotion = useReducedMotion();

  return (
    <div className={`inline-flex items-center space-x-1 ${className}`} aria-hidden="true">
      {[0, 0.15, 0.3].map((dotDelay, idx) => (
        <motion.span
          key={idx}
          className="w-1.5 h-1.5 bg-current rounded-full"
          animate={
            prefersReducedMotion
              ? { opacity: [0.45, 0.9, 0.45] }
              : {
                  scale: [0.9, 1.1, 0.9],
                  opacity: [0.45, 1, 0.45],
                }
          }
          transition={{
            duration: 0.9,
            repeat: Infinity,
            delay: dotDelay,
            ease: "easeInOut",
          }}
        />
      ))}
    </div>
  );
};

// Skeleton Loader (GPU opacity pulse, no background-position repaints)
export const SkeletonLoader = ({
  width = "100%",
  height = "1rem",
  rounded = "rounded-lg",
  className = "",
}) => (
  <div
    aria-hidden="true"
    className={`${rounded} bg-slate-200/80 dark:bg-zinc-800/80 animate-pulse ${className}`}
    style={{ width, height }}
  />
);

// Floating Action Button
export const FloatingButton = forwardRef(
  ({ children, className = "", pulse = false, type = "button", ...props }, ref) => (
    <motion.button
      ref={ref}
      type={type}
      className={`
        fixed bottom-6 right-6 w-12 h-12
        bg-violet-600 hover:bg-violet-500
        text-white rounded-full shadow-lg shadow-violet-600/25
        flex items-center justify-center
        active:scale-[0.97]
        transition-[transform,background-color,box-shadow] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]
        focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2
        dark:focus-visible:ring-offset-zinc-950
        z-50 ${pulse ? "ring-4 ring-violet-500/25" : ""} ${className}
      `}
      whileTap={{ scale: 0.97, transition: { duration: 0.1 } }}
      {...props}
    >
      {children}
    </motion.button>
  )
);
FloatingButton.displayName = "FloatingButton";

// Glass Card
export const GlassCard = forwardRef(
  ({ children, className = "", hover = true, ...props }, ref) => (
    <div
      ref={ref}
      className={`
        backdrop-blur-md bg-white/85 dark:bg-zinc-900/85
        border border-slate-200/80 dark:border-white/10
        rounded-2xl shadow-lg
        ${hover ? "hover:border-slate-300 dark:hover:border-white/20 hover:shadow-xl" : ""}
        transition-[background-color,border-color,box-shadow] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]
        ${className}
      `}
      {...props}
    >
      {children}
    </div>
  )
);
GlassCard.displayName = "GlassCard";
