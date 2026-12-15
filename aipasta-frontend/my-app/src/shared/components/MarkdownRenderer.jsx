import React, { memo, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';
import { motion, AnimatePresence } from 'motion/react';
import { IconCopy, IconCheck, IconChevronDown, IconChevronUp } from '@tabler/icons-react';

const EASE_OUT = [0.23, 1, 0.32, 1];

// Extract plain text recursively from highlighted React children
function extractText(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractText).join('');
  if (React.isValidElement(node)) return extractText(node.props?.children);
  return '';
}

function sanitizeHref(href) {
  if (!href || typeof href !== 'string') return '#';
  const trimmed = href.trim();
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('data:text/html')
  ) {
    return '#';
  }
  return trimmed;
}

const CodeBlock = ({ children, className, ...props }) => {
  const [copied, setCopied] = useState(false);
  const [isExpanded, setIsExpanded] = useState(true);

  const match = /language-([\w-]+)/.exec(className || '');
  const language = match ? match[1] : '';
  const code = useMemo(() => extractText(children).replace(/\n$/, ''), [children]);
  const lineCount = useMemo(() => code.split('\n').length, [code]);
  const isLongCode = lineCount > 18;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch (err) {
      console.error('Failed to copy code:', err);
    }
  };

  return (
    <div className="relative group my-3.5 rounded-xl border border-slate-200/90 dark:border-white/10 bg-slate-50 dark:bg-[#0d1117] overflow-hidden shadow-sm">
      <div className="flex items-center justify-between px-3.5 py-2 bg-slate-100/90 dark:bg-white/[0.04] border-b border-slate-200/80 dark:border-white/10">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="text-[11px] font-mono font-medium uppercase tracking-wider text-slate-600 dark:text-zinc-400">
            {language || 'code'}
          </span>
          {isLongCode && (
            <button
              type="button"
              onClick={() => setIsExpanded((prev) => !prev)}
              aria-expanded={isExpanded}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-200/70 dark:hover:bg-white/10 active:scale-[0.97] transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
            >
              {isExpanded ? (
                <>
                  <IconChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Collapse</span>
                </>
              ) : (
                <>
                  <IconChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Expand ({lineCount} lines)</span>
                </>
              )}
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={handleCopy}
          aria-label={copied ? 'Copied code to clipboard' : 'Copy code to clipboard'}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/10 active:scale-[0.97] transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
        >
          <AnimatePresence mode="wait" initial={false}>
            {copied ? (
              <motion.span
                key="check"
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.9, opacity: 0 }}
                transition={{ duration: 0.14, ease: EASE_OUT }}
                className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400"
              >
                <IconCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Copied</span>
              </motion.span>
            ) : (
              <motion.span
                key="copy"
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.9, opacity: 0 }}
                transition={{ duration: 0.14, ease: EASE_OUT }}
                className="inline-flex items-center gap-1"
              >
                <IconCopy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Copy</span>
              </motion.span>
            )}
          </AnimatePresence>
        </button>
      </div>

      <div className={`relative ${isLongCode && !isExpanded ? 'max-h-[240px] overflow-hidden' : ''}`}>
        <pre
          className="p-4 text-[13px] leading-relaxed overflow-x-auto font-mono text-slate-800 dark:text-zinc-100"
          {...props}
        >
          <code className={className ? `${className} hljs` : 'hljs'}>{children}</code>
        </pre>

        {isLongCode && !isExpanded && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-slate-50 dark:from-[#0d1117] to-transparent" />
        )}
      </div>
    </div>
  );
};

const MarkdownRenderer = memo(
  ({
    content,
    className = '',
    enableSyntaxHighlighting = true,
    enableGfm = true,
  }) => {
    const remarkPlugins = useMemo(
      () => (enableGfm ? [remarkGfm] : []),
      [enableGfm]
    );

    const rehypePlugins = useMemo(
      () => (enableSyntaxHighlighting ? [[rehypeHighlight, { ignoreMissing: true }]] : []),
      [enableSyntaxHighlighting]
    );

    if (!content) return null;

    return (
      <div className={`markdown-content text-[15px] leading-relaxed break-words ${className}`}>
        <ReactMarkdown
          remarkPlugins={remarkPlugins}
          rehypePlugins={rehypePlugins}
          components={{
            h1: ({ children }) => (
              <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-zinc-50 mb-3 mt-5 first:mt-0 border-b border-slate-200 dark:border-zinc-800 pb-2">
                {children}
              </h1>
            ),
            h2: ({ children }) => (
              <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-zinc-100 mb-2.5 mt-4 first:mt-0">
                {children}
              </h2>
            ),
            h3: ({ children }) => (
              <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-100 mb-2 mt-3.5 first:mt-0">
                {children}
              </h3>
            ),
            h4: ({ children }) => (
              <h4 className="text-sm font-semibold text-slate-900 dark:text-zinc-100 mb-1.5 mt-3 first:mt-0">
                {children}
              </h4>
            ),
            h5: ({ children }) => (
              <h5 className="text-sm font-medium text-slate-800 dark:text-zinc-200 mb-1.5 mt-2.5 first:mt-0">
                {children}
              </h5>
            ),
            h6: ({ children }) => (
              <h6 className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-zinc-400 mb-1.5 mt-2.5 first:mt-0">
                {children}
              </h6>
            ),

            p: ({ children }) => (
              <p className="text-slate-800 dark:text-zinc-200 leading-relaxed mb-3 last:mb-0">
                {children}
              </p>
            ),

            pre: ({ children }) => <>{children}</>,

            code: ({ className: codeClassName, children, ...props }) => {
              const codeText = extractText(children);
              const isInline = !codeClassName && !codeText.includes('\n');

              if (isInline) {
                return (
                  <code
                    className="bg-slate-100 dark:bg-zinc-800 text-violet-700 dark:text-violet-300 px-1.5 py-0.5 rounded-md text-[0.85em] font-mono border border-slate-200/80 dark:border-white/10"
                    {...props}
                  >
                    {children}
                  </code>
                );
              }

              return (
                <CodeBlock className={codeClassName} {...props}>
                  {children}
                </CodeBlock>
              );
            },

            ul: ({ children }) => (
              <ul className="list-disc pl-6 space-y-1.5 my-2 text-slate-800 dark:text-zinc-200">
                {children}
              </ul>
            ),
            ol: ({ children }) => (
              <ol className="list-decimal pl-6 space-y-1.5 my-2 text-slate-800 dark:text-zinc-200">
                {children}
              </ol>
            ),
            li: ({ children }) => (
              <li className="leading-relaxed pl-0.5 [&>p]:mb-1 [&>p:last-child]:mb-0">
                {children}
              </li>
            ),

            blockquote: ({ children }) => (
              <blockquote className="border-l-[3px] border-violet-500 dark:border-violet-400 bg-violet-50/70 dark:bg-violet-500/10 pl-4 pr-3 py-2 my-3 rounded-r-lg text-slate-700 dark:text-zinc-300 italic [&>p]:mb-1 [&>p:last-child]:mb-0">
                {children}
              </blockquote>
            ),

            table: ({ children }) => (
              <div className="overflow-x-auto my-3.5 rounded-xl border border-slate-200 dark:border-zinc-800">
                <table className="min-w-full divide-y divide-slate-200 dark:divide-zinc-800 text-sm">
                  {children}
                </table>
              </div>
            ),
            thead: ({ children }) => (
              <thead className="bg-slate-50 dark:bg-zinc-900/90">{children}</thead>
            ),
            tbody: ({ children }) => (
              <tbody className="bg-white dark:bg-zinc-950/60 divide-y divide-slate-200 dark:divide-zinc-800/80">
                {children}
              </tbody>
            ),
            tr: ({ children }) => (
              <tr className="hover:bg-slate-50/80 dark:hover:bg-zinc-900/50 transition-colors">
                {children}
              </tr>
            ),
            th: ({ children }) => (
              <th className="px-4 py-2.5 text-left text-xs font-semibold text-slate-600 dark:text-zinc-300 uppercase tracking-wider whitespace-nowrap">
                {children}
              </th>
            ),
            td: ({ children }) => (
              <td className="px-4 py-2.5 text-sm text-slate-800 dark:text-zinc-200 align-top">
                {children}
              </td>
            ),

            a: ({ children, href }) => (
              <a
                href={sanitizeHref(href)}
                target="_blank"
                rel="noopener noreferrer"
                className="text-violet-600 dark:text-violet-400 hover:text-violet-700 dark:hover:text-violet-300 underline decoration-violet-500/40 underline-offset-2 hover:decoration-violet-500 transition-colors"
              >
                {children}
              </a>
            ),

            img: ({ src, alt }) => (
              <img
                src={src}
                alt={alt || ''}
                loading="lazy"
                className="my-3 max-w-full rounded-xl border border-slate-200 dark:border-zinc-800"
              />
            ),

            hr: () => (
              <hr className="my-5 border-t border-slate-200 dark:border-zinc-800" />
            ),

            strong: ({ children }) => (
              <strong className="font-semibold text-slate-900 dark:text-white">
                {children}
              </strong>
            ),
            em: ({ children }) => (
              <em className="italic text-slate-800 dark:text-zinc-200">{children}</em>
            ),
            del: ({ children }) => (
              <del className="line-through text-slate-500 dark:text-zinc-500">{children}</del>
            ),
          }}
        >
          {content}
        </ReactMarkdown>
      </div>
    );
  }
);

MarkdownRenderer.displayName = 'MarkdownRenderer';

export default MarkdownRenderer;
