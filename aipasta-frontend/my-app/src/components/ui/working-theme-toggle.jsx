'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { IconSun, IconMoon } from '@tabler/icons-react';

const ThemeToggle = ({ className = '', size = 'md' }) => {
  const [theme, setTheme] = useState('dark');
  const [mounted, setMounted] = useState(false);

  const sizeClasses = {
    sm: 'w-8 h-8 rounded-lg',
    md: 'w-9 h-9 rounded-xl',
    lg: 'w-11 h-11 rounded-xl',
  };

  const iconSizeClasses = {
    sm: 'w-4 h-4',
    md: 'w-[18px] h-[18px]',
    lg: 'w-5 h-5',
  };

  const applyTheme = useCallback((nextTheme) => {
    const html = document.documentElement;
    html.classList.remove('light', 'dark');
    html.classList.add(nextTheme);
    html.setAttribute('data-theme', nextTheme);
    html.style.colorScheme = nextTheme;

    try {
      localStorage.setItem('aipasta-theme', nextTheme);
    } catch (error) {
      console.error('Failed to save theme to localStorage:', error);
    }
  }, []);

  useEffect(() => {
    let initialTheme = 'dark';
    try {
      const saved = localStorage.getItem('aipasta-theme');
      if (saved === 'light' || saved === 'dark') {
        initialTheme = saved;
      } else if (document.documentElement.classList.contains('light')) {
        initialTheme = 'light';
      }
    } catch {
      initialTheme = document.documentElement.classList.contains('light') ? 'light' : 'dark';
    }

    setTheme(initialTheme);
    applyTheme(initialTheme);
    setMounted(true);
  }, [applyTheme]);

  const toggleTheme = () => {
    if (!mounted) return;
    const nextTheme = theme === 'light' ? 'dark' : 'light';
    setTheme(nextTheme);
    applyTheme(nextTheme);
  };

  const nextLabel = theme === 'light' ? 'dark' : 'light';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      disabled={!mounted}
      aria-label={mounted ? `Switch to ${nextLabel} mode` : 'Toggle color theme'}
      aria-pressed={mounted ? theme === 'dark' : undefined}
      title={mounted ? `Switch to ${nextLabel} mode` : 'Toggle theme'}
      className={`
        ${sizeClasses[size] || sizeClasses.md}
        relative inline-flex items-center justify-center shrink-0
        border border-slate-200/90 dark:border-white/10
        bg-white/90 dark:bg-zinc-900/90
        text-slate-700 dark:text-zinc-200
        shadow-sm
        hover:bg-slate-100 dark:hover:bg-zinc-800
        hover:border-slate-300 dark:hover:border-white/20
        active:scale-[0.97]
        transition-[transform,background-color,border-color,color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]
        focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2
        focus-visible:ring-offset-white dark:focus-visible:ring-offset-zinc-950
        disabled:opacity-70
        ${className}
      `}
    >
      <IconSun
        aria-hidden="true"
        stroke={1.9}
        className={`
          ${iconSizeClasses[size] || iconSizeClasses.md}
          absolute text-amber-500
          transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]
          ${!mounted || theme === 'dark' ? 'opacity-0 scale-90 rotate-45' : 'opacity-100 scale-100 rotate-0'}
        `}
      />
      <IconMoon
        aria-hidden="true"
        stroke={1.9}
        className={`
          ${iconSizeClasses[size] || iconSizeClasses.md}
          absolute text-violet-400
          transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]
          ${!mounted || theme === 'light' ? 'opacity-0 scale-90 -rotate-45' : 'opacity-100 scale-100 rotate-0'}
        `}
      />
    </button>
  );
};

export default ThemeToggle;
