import { useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import {
  IconArrowRight,
  IconBolt,
  IconCheck,
  IconCoins,
  IconLayoutColumns,
  IconPhoto,
  IconSparkles,
  IconTerminal2,
} from '@tabler/icons-react';
import ThemeToggle from '../components/ui/working-theme-toggle';

function AiPastaLogo({ className = 'w-8 h-8' }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="32" height="32" rx="9" className="fill-violet-600 dark:fill-violet-500" />
      <path
        d="M8.5 11.5C11.5 8.5 15 8.5 16 12C17 15.5 20.5 15.5 23.5 12.5"
        stroke="white"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M8.5 16.5C11.5 13.5 15 13.5 16 17C17 20.5 20.5 20.5 23.5 17.5"
        stroke="white"
        strokeOpacity="0.82"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M8.5 21.5C11.5 18.5 15 18.5 16 22C17 24 20.5 24 23.5 22"
        stroke="white"
        strokeOpacity="0.6"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

const PREVIEW_SCENARIOS = [
  {
    id: 'webhook',
    label: 'Architecture',
    prompt: 'Design an idempotent webhook retry queue with exponential backoff and dead-letter handling.',
    models: [
      {
        id: 'gpt',
        name: 'GPT-4o',
        provider: 'OpenAI',
        badgeClass:
          'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20',
        latency: '0.84s',
        tokens: '10 TOK',
        snippet:
          'Store an idempotency key `(provider, event_id)` with a unique index before enqueuing. Compute retry delays via `min(base * 2^attempt + jitter, maxDelay)` and move exhausted jobs after 5 attempts.',
      },
      {
        id: 'claude',
        name: 'Claude 3.5 Sonnet',
        provider: 'Anthropic',
        badgeClass:
          'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20',
        latency: '0.92s',
        tokens: '10 TOK',
        snippet:
          'Separate ingestion from delivery: verify HMAC signatures synchronously, persist raw payloads with `status = pending`, then process via worker leases with full-jitter backoff and replayable DLQ.',
      },
      {
        id: 'llama',
        name: 'Llama 3.1 405B',
        provider: 'Meta',
        badgeClass:
          'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/20',
        latency: '1.12s',
        tokens: '1 TOK',
        snippet:
          'Use Redis ZSET delayed queues keyed by `next_retry_at` timestamp, atomic `ZRANGEBYSCORE` + `ZREM` claiming, and circuit-breakers per destination host to avoid retry storms.',
      },
      {
        id: 'deepseek',
        name: 'DeepSeek R1',
        provider: 'DeepSeek',
        badgeClass:
          'bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-500/20',
        latency: '1.31s',
        tokens: '1 TOK',
        snippet:
          'Combine transactional outbox writes with bounded concurrency pools. Record `attempt_count`, `last_http_status`, and `next_run_at` so operators can inspect and replay DLQ events safely.',
      },
    ],
  },
  {
    id: 'sql',
    label: 'Code & SQL',
    prompt: 'Refactor a slow pagination query over 20M events to use keyset cursor pagination.',
    models: [
      {
        id: 'gpt',
        name: 'GPT-4o',
        provider: 'OpenAI',
        badgeClass:
          'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20',
        latency: '0.71s',
        tokens: '10 TOK',
        snippet:
          'Replace `OFFSET 50000` with `(created_at, id) < ($cursor_ts, $cursor_id)` backed by a composite `DESC` index so every page stays O(log N) regardless of depth.',
      },
      {
        id: 'claude',
        name: 'Claude 3.5 Sonnet',
        provider: 'Anthropic',
        badgeClass:
          'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20',
        latency: '0.79s',
        tokens: '10 TOK',
        snippet:
          'Encode `(created_at, id)` as an opaque base64url cursor, query `LIMIT pageSize + 1` to derive `hasNextPage` without running an expensive `COUNT(*)`.',
      },
      {
        id: 'llama',
        name: 'Llama 3.1 405B',
        provider: 'Meta',
        badgeClass:
          'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/20',
        latency: '0.96s',
        tokens: '1 TOK',
        snippet:
          'Create `INDEX idx_events_tenant_cursor ON events (tenant_id, created_at DESC, id DESC)` and filter by `tenant_id = $1` first to narrow the B-tree scan.',
      },
      {
        id: 'deepseek',
        name: 'DeepSeek R1',
        provider: 'DeepSeek',
        badgeClass:
          'bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-500/20',
        latency: '1.18s',
        tokens: '1 TOK',
        snippet:
          'Always include a deterministic tie-breaker (`id`) alongside `created_at` to guarantee zero skipped or duplicated rows when events share the same millisecond.',
      },
    ],
  },
];

const FEATURES = [
  {
    title: 'Side-by-Side Comparison',
    description:
      'Prompt GPT-4o, Claude 3.5, Llama 3.1, and DeepSeek simultaneously. Compare reasoning, tone, and accuracy in columns, tabs, or stacked cards.',
    icon: IconLayoutColumns,
    accent: 'text-violet-600 dark:text-violet-400 bg-violet-500/10 border-violet-500/20',
  },
  {
    title: 'Real-Time SSE Streaming',
    description:
      'Watch every model stream token-by-token over Server-Sent Events with instant generation abort, latency telemetry, and live response timing.',
    icon: IconBolt,
    accent: 'text-sky-600 dark:text-sky-400 bg-sky-500/10 border-sky-500/20',
  },
  {
    title: 'Smart Token Wallet',
    description:
      'Clear upfront per-model token estimates, free open-weights tiers, and unified balance tracking so you never guess API spend.',
    icon: IconCoins,
    accent: 'text-amber-600 dark:text-amber-400 bg-amber-500/10 border-amber-500/20',
  },
  {
    title: 'Vision & Multimodal',
    description:
      'Attach screenshots, diagrams, audio, and documents directly in the composer to evaluate multimodal reasoning across models side-by-side.',
    icon: IconPhoto,
    accent: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
  },
];

export default function Home() {
  const [activeScenarioId, setActiveScenarioId] = useState('webhook');
  const [focusedModelId, setFocusedModelId] = useState(null);

  const activeScenario =
    PREVIEW_SCENARIOS.find((s) => s.id === activeScenarioId) || PREVIEW_SCENARIOS[0];

  const displayedModels = focusedModelId
    ? activeScenario.models.filter((m) => m.id === focusedModelId)
    : activeScenario.models;

  return (
    <>
      <Head>
        <title>AI Pasta — Multi-Model AI Playground</title>
        <meta
          name="description"
          content="Mix, compare, and stream top AI models side-by-side in one unified playground."
        />
      </Head>

      <div className="min-h-screen flex flex-col bg-[var(--bg-app)] text-[var(--text-primary)]">
        {/* Top Navigation */}
        <header className="sticky top-0 z-40 border-b border-slate-200/80 dark:border-white/10 bg-white/80 dark:bg-zinc-950/80 backdrop-blur-xl">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
            <Link
              href="/"
              className="inline-flex items-center gap-2.5 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
            >
              <AiPastaLogo className="w-8 h-8" />
              <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                AI Pasta
              </span>
            </Link>

            <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-zinc-400">
              <a
                href="#preview"
                className="hover:text-slate-900 dark:hover:text-white transition-colors"
              >
                Playground Preview
              </a>
              <a
                href="#features"
                className="hover:text-slate-900 dark:hover:text-white transition-colors"
              >
                Features
              </a>
            </nav>

            <div className="flex items-center gap-2.5">
              <ThemeToggle size="sm" />
              <Link
                href="/chat"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-sm font-medium shadow-sm shadow-violet-600/20 active:scale-[0.97] transition-[transform,background-color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-zinc-950"
              >
                <span>Open Playground</span>
                <IconArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </header>

        <main className="flex-1">
          {/* Hero Section */}
          <section className="relative overflow-hidden pt-14 pb-12 sm:pt-20 sm:pb-16">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[420px] bg-[radial-gradient(ellipse_at_top,rgba(124,58,237,0.14),transparent_65%)] dark:bg-[radial-gradient(ellipse_at_top,rgba(139,92,246,0.18),transparent_65%)]"
            />

            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-violet-200/80 dark:border-violet-500/30 bg-violet-50/90 dark:bg-violet-500/10 text-violet-700 dark:text-violet-300 text-xs font-medium mb-6">
                <IconSparkles className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Multi-Model AI Kitchen</span>
              </div>

              <h1 className="max-w-4xl mx-auto text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight text-slate-900 dark:text-white leading-[1.08]">
                Mix, Compare &amp; Stream Top AI Models Side-by-Side
              </h1>

              <p className="mt-5 max-w-2xl mx-auto text-base sm:text-lg text-slate-600 dark:text-zinc-400 leading-relaxed">
                Send one prompt to GPT-4o, Claude 3.5 Sonnet, Llama 3.1, and DeepSeek at once.
                Watch live SSE streams, inspect code side-by-side, and meter every token cleanly.
              </p>

              <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
                <Link
                  href="/chat"
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-sm sm:text-base font-semibold shadow-lg shadow-violet-600/20 active:scale-[0.97] transition-[transform,background-color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-zinc-950"
                >
                  <span>Open Playground</span>
                  <IconArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>

                <a
                  href="#features"
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-slate-800 dark:text-zinc-200 text-sm sm:text-base font-medium active:scale-[0.97] transition-[transform,background-color,border-color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                >
                  <span>Explore Capabilities</span>
                </a>
              </div>
            </div>
          </section>

          {/* Interactive Product Preview Card */}
          <section id="preview" className="pb-16 sm:pb-24">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
              <div className="rounded-2xl border border-slate-200/90 dark:border-white/10 bg-white/95 dark:bg-zinc-900/90 shadow-2xl shadow-slate-900/5 dark:shadow-black/50 overflow-hidden">
                {/* Preview Window Header */}
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-slate-200/80 dark:border-white/10 bg-slate-50/90 dark:bg-zinc-950/60">
                  <div className="flex items-center gap-3">
                    <div className="flex items-center gap-1.5" aria-hidden="true">
                      <span className="w-2.5 h-2.5 rounded-full bg-rose-400/80" />
                      <span className="w-2.5 h-2.5 rounded-full bg-amber-400/80" />
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-400/80" />
                    </div>
                    <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-zinc-400">
                      <IconTerminal2 className="w-3.5 h-3.5 text-violet-500" aria-hidden="true" />
                      <span>Multi-Model Comparison Workspace</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex rounded-lg bg-slate-200/70 dark:bg-zinc-800 p-0.5">
                      {PREVIEW_SCENARIOS.map((scenario) => {
                        const isActive = scenario.id === activeScenario.id;
                        return (
                          <button
                            key={scenario.id}
                            type="button"
                            onClick={() => {
                              setActiveScenarioId(scenario.id);
                              setFocusedModelId(null);
                            }}
                            className={`px-2.5 py-1 rounded-md text-xs font-medium active:scale-[0.97] transition-[transform,background-color,color] duration-150 ${
                              isActive
                                ? 'bg-white dark:bg-zinc-700 text-slate-900 dark:text-white shadow-sm'
                                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
                            }`}
                          >
                            {scenario.label}
                          </button>
                        );
                      })}
                    </div>

                    {focusedModelId && (
                      <button
                        type="button"
                        onClick={() => setFocusedModelId(null)}
                        className="px-2.5 py-1 rounded-lg text-xs font-medium bg-violet-500/10 text-violet-700 dark:text-violet-300 border border-violet-500/20 hover:bg-violet-500/20 active:scale-[0.97] transition-[transform,background-color] duration-150"
                      >
                        Show all 4
                      </button>
                    )}
                  </div>
                </div>

                {/* Prompt Bar inside Preview */}
                <div className="p-4 sm:p-5 border-b border-slate-200/70 dark:border-white/10 bg-white dark:bg-zinc-900">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/80 dark:bg-zinc-950/70 px-4 py-3">
                    <div className="min-w-0">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-violet-600 dark:text-violet-400">
                        Prompt
                      </span>
                      <p className="text-sm font-medium text-slate-800 dark:text-zinc-100 mt-0.5">
                        {activeScenario.prompt}
                      </p>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20">
                      <IconCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>4/4 streamed</span>
                    </span>
                  </div>
                </div>

                {/* 4-Model Comparison Grid */}
                <div
                  className={`p-4 sm:p-5 grid gap-3.5 ${
                    focusedModelId
                      ? 'grid-cols-1'
                      : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-4'
                  }`}
                >
                  {displayedModels.map((model) => (
                    <div
                      key={model.id}
                      onClick={() =>
                        setFocusedModelId((prev) => (prev === model.id ? null : model.id))
                      }
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setFocusedModelId((prev) => (prev === model.id ? null : model.id));
                        }
                      }}
                      aria-pressed={focusedModelId === model.id}
                      className="group text-left rounded-xl border border-slate-200/90 dark:border-white/10 bg-slate-50/60 dark:bg-zinc-950/60 p-4 hover:border-violet-400/60 dark:hover:border-violet-500/40 active:scale-[0.99] transition-[transform,border-color,background-color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                    >
                      <div className="flex items-center justify-between gap-2 mb-3">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                            {model.name}
                          </div>
                          <span
                            className={`mt-1 inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border ${model.badgeClass}`}
                          >
                            {model.provider}
                          </span>
                        </div>
                        <div className="text-right text-[11px] font-mono tabular-nums text-slate-500 dark:text-zinc-400 shrink-0">
                          <div>{model.latency}</div>
                          <div className="text-slate-700 dark:text-zinc-300 font-medium">
                            {model.tokens}
                          </div>
                        </div>
                      </div>

                      <p className="text-xs sm:text-[13px] leading-relaxed text-slate-700 dark:text-zinc-300">
                        {model.snippet}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* Feature Grid */}
          <section
            id="features"
            className="py-16 sm:py-20 border-t border-slate-200/80 dark:border-white/10 bg-white/60 dark:bg-zinc-950/40"
          >
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
              <div className="max-w-2xl mb-12">
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                  Built for fast, side-by-side model evaluation
                </h2>
                <p className="mt-3 text-sm sm:text-base text-slate-600 dark:text-zinc-400 leading-relaxed">
                  Stop copy-pasting prompts across separate browser tabs. AI Pasta gives you one
                  clean workspace for streaming, comparing, and managing model costs.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                {FEATURES.map((feature) => {
                  const Icon = feature.icon;
                  return (
                    <div
                      key={feature.title}
                      className="rounded-2xl border border-slate-200/90 dark:border-white/10 bg-white dark:bg-zinc-900/90 p-6 shadow-sm"
                    >
                      <div
                        className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border mb-4 ${feature.accent}`}
                      >
                        <Icon className="w-5 h-5" aria-hidden="true" />
                      </div>
                      <h3 className="text-base font-semibold text-slate-900 dark:text-white mb-2">
                        {feature.title}
                      </h3>
                      <p className="text-sm text-slate-600 dark:text-zinc-400 leading-relaxed">
                        {feature.description}
                      </p>
                    </div>
                  );
                })}
              </div>

              {/* Bottom CTA Banner */}
              <div className="mt-12 rounded-2xl border border-violet-200/80 dark:border-violet-500/20 bg-gradient-to-r from-violet-50 via-white to-indigo-50 dark:from-violet-950/40 dark:via-zinc-900 dark:to-indigo-950/40 p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div>
                  <h3 className="text-lg sm:text-xl font-semibold text-slate-900 dark:text-white">
                    Ready to test models side-by-side?
                  </h3>
                  <p className="mt-1 text-sm text-slate-600 dark:text-zinc-400">
                    Launch the playground and start comparing responses in seconds.
                  </p>
                </div>
                <Link
                  href="/chat"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-sm font-semibold shadow-sm active:scale-[0.97] transition-[transform,background-color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 shrink-0"
                >
                  <span>Open Playground</span>
                  <IconArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
              </div>
            </div>
          </section>
        </main>

        {/* Footer */}
        <footer className="border-t border-slate-200/80 dark:border-white/10 bg-white dark:bg-zinc-950 py-8">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <AiPastaLogo className="w-6 h-6" />
              <span className="text-sm font-semibold text-slate-900 dark:text-white">
                AI Pasta
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-zinc-500">
              © 2026 AI Pasta. All rights reserved.
            </p>
            <Link
              href="/chat"
              className="text-xs sm:text-sm font-medium text-violet-600 dark:text-violet-400 hover:underline"
            >
              Launch Playground →
            </Link>
          </div>
        </footer>
      </div>
    </>
  );
}
