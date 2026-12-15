"use client";

import React, { useState, createContext, useContext, useMemo, useEffect } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { IconX } from "@tabler/icons-react";
import { cn } from "../../lib/utils";

const SidebarContext = createContext(undefined);

const EASE_OUT = [0.23, 1, 0.32, 1];
const EASE_DRAWER = [0.32, 0.72, 0, 1];

export const useSidebar = () => {
  const context = useContext(SidebarContext);
  if (!context) {
    throw new Error("useSidebar must be used within a SidebarProvider");
  }
  return context;
};

export const SidebarProvider = ({
  children,
  open: openProp,
  setOpen: setOpenProp,
  animate = true,
  locked: lockedProp,
  setLocked: setLockedProp,
}) => {
  const [openState, setOpenState] = useState(false);
  const [lockedState, setLockedState] = useState(false);

  const open = openProp !== undefined ? openProp : openState;
  const setOpen = setOpenProp !== undefined ? setOpenProp : setOpenState;
  const locked = lockedProp !== undefined ? lockedProp : lockedState;
  const setLocked = setLockedProp !== undefined ? setLockedProp : setLockedState;

  const value = useMemo(
    () => ({ open, setOpen, animate, locked, setLocked }),
    [open, setOpen, animate, locked, setLocked]
  );

  return <SidebarContext.Provider value={value}>{children}</SidebarContext.Provider>;
};

export const Sidebar = ({
  children,
  open,
  setOpen,
  animate = true,
  locked,
  setLocked,
}) => {
  const existingContext = useContext(SidebarContext);

  if (existingContext) {
    return <>{children}</>;
  }

  return (
    <SidebarProvider
      open={open}
      setOpen={setOpen}
      animate={animate}
      locked={locked}
      setLocked={setLocked}
    >
      {children}
    </SidebarProvider>
  );
};

export const SidebarBody = (props) => {
  return (
    <>
      <DesktopSidebar {...props} />
      <MobileSidebar {...props} />
    </>
  );
};

export const SidebarFooter = ({ children, className }) => {
  return (
    <div className={cn("mt-auto flex-shrink-0 w-full", className)}>
      {children}
    </div>
  );
};

export const DesktopSidebar = ({ className, children, ...props }) => {
  const { open, setOpen, animate, locked } = useSidebar();
  const isExpanded = locked ? true : open;
  const widthPx = animate ? (isExpanded ? 260 : 64) : 260;

  return (
    <aside
      aria-label="Sidebar navigation"
      style={{ width: `${widthPx}px` }}
      onMouseEnter={() => {
        if (!locked) setOpen(true);
      }}
      onMouseLeave={() => {
        if (!locked) setOpen(false);
      }}
      className={cn(
        "hidden lg:flex lg:flex-col h-full shrink-0 overflow-hidden",
        "bg-white/95 dark:bg-zinc-900/95 backdrop-blur-xl",
        "border border-slate-200/80 dark:border-white/10 rounded-2xl shadow-sm",
        isExpanded ? "p-3" : "p-2",
        "transition-[width,padding] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]",
        className
      )}
      {...props}
    >
      <div className="flex flex-col h-full min-h-0 overflow-hidden">
        {children}
      </div>
    </aside>
  );
};

export const MobileSidebar = ({ className, children }) => {
  const { open, setOpen } = useSidebar();
  const prefersReducedMotion = useReducedMotion();

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, setOpen]);

  return (
    <AnimatePresence>
      {open && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: EASE_OUT }}
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm"
          />

          <motion.aside
            role="dialog"
            aria-modal="true"
            aria-label="Navigation drawer"
            initial={prefersReducedMotion ? { opacity: 0 } : { x: "-100%" }}
            animate={prefersReducedMotion ? { opacity: 1 } : { x: 0 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { x: "-100%" }}
            transition={{ duration: 0.22, ease: EASE_DRAWER }}
            className={cn(
              "fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] flex flex-col p-4",
              "bg-white dark:bg-zinc-900 border-r border-slate-200 dark:border-white/10 shadow-2xl",
              className
            )}
          >
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close sidebar"
              className="absolute top-3.5 right-3.5 z-10 inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800 hover:text-slate-900 dark:hover:text-zinc-100 active:scale-[0.97] transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
            >
              <IconX className="w-4 h-4" aria-hidden="true" />
            </button>

            <div className="flex flex-col h-full min-h-0 overflow-hidden">
              {children}
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
};

export const SidebarLink = ({ link, className, ...props }) => {
  const { open, locked, animate } = useSidebar();
  const showLabel = !animate || open || locked;

  return (
    <a
      href={link.href}
      className={cn(
        "flex items-center p-2.5 rounded-xl text-slate-600 dark:text-zinc-300",
        "hover:bg-slate-100 dark:hover:bg-zinc-800 hover:text-slate-900 dark:hover:text-zinc-100",
        "active:scale-[0.97] transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500",
        className
      )}
      {...props}
    >
      <span className="flex-shrink-0">{link.icon}</span>
      {showLabel && (
        <span className="ml-3 text-sm font-medium whitespace-nowrap truncate">
          {link.label}
        </span>
      )}
    </a>
  );
};
