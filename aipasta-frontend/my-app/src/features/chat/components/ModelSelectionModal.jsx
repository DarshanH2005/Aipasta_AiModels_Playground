import { useState, useEffect, useRef, useMemo } from 'react';
import {
  IconX,
  IconSearch,
  IconBrain,
  IconPhoto,
  IconMusic,
  IconCurrencyDollar,
  IconCheck,
  IconFilter,
  IconStar,
  IconPlus,
  IconCode,
  IconTrash,
} from '@tabler/icons-react';

const BTN_INTERACTION =
  'transition-[transform,background-color,border-color,color,opacity] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-neutral-900';

const formatPerMillionPrice = (perTokenUsd) => {
  const num = Number(perTokenUsd);
  if (!Number.isFinite(num)) return 'Free';
  if (num < 0) return 'Dynamic';
  if (num === 0) return 'Free';
  const perMillion = num * 1_000_000;
  if (perMillion < 0.01) return '<$0.01/1M';
  if (perMillion < 10) return `$${perMillion.toFixed(2)}/1M`;
  return `$${perMillion.toFixed(1)}/1M`;
};

const formatContext = (model) => {
  const ctx = Number(model?.limits?.contextLength ?? model?.contextLength ?? 0);
  if (!Number.isFinite(ctx) || ctx <= 0) return 'Standard ctx';
  if (ctx >= 1_000_000) return `${(ctx / 1_000_000).toFixed(1).replace(/\.0$/, '')}M ctx`;
  if (ctx >= 1000) return `${Math.round(ctx / 1000)}K ctx`;
  return `${ctx} ctx`;
};

const isModelFree = (model) => {
  if (typeof model?.isFree === 'boolean') return model.isFree;
  const input = Number(model?.pricing?.input ?? 0) || 0;
  const output = Number(model?.pricing?.output ?? 0) || 0;
  const image = Number(model?.pricing?.image ?? 0) || 0;
  return input === 0 && output === 0 && image === 0;
};

const ModelSelectionModal = ({
  isOpen,
  onClose,
  models = [],
  selectedModels = [],
  onModelsChange,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [tempSelectedModels, setTempSelectedModels] = useState([]);
  const [activeQuickFilter, setActiveQuickFilter] = useState('all'); // all, free, text, vision, multimodal
  const [providerFilter, setProviderFilter] = useState('all');
  const [showMobileFilters, setShowMobileFilters] = useState(false);
  const [favoriteGroups, setFavoriteGroups] = useState({});
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');

  const searchInputRef = useRef(null);
  const modalRef = useRef(null);

  const safeModels = useMemo(() => (Array.isArray(models) ? models : []), [models]);

  // Load saved favorite groups on client
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const saved = localStorage.getItem('modelFavoriteGroups');
      if (!saved) return;
      const groups = JSON.parse(saved);
      const cleanedGroups = {};
      let needsCleanup = false;

      Object.entries(groups || {}).forEach(([groupName, groupModels]) => {
        const validModels = (Array.isArray(groupModels) ? groupModels : []).filter((m) => {
          const valid = m?.id && typeof m.id === 'string' && m.id.length >= 3;
          if (!valid) needsCleanup = true;
          return valid;
        });
        if (validModels.length > 0) {
          cleanedGroups[groupName] = validModels;
        } else if (Array.isArray(groupModels) && groupModels.length > 0) {
          needsCleanup = true;
        }
      });

      setFavoriteGroups(cleanedGroups);
      if (needsCleanup) {
        localStorage.setItem('modelFavoriteGroups', JSON.stringify(cleanedGroups));
      }
    } catch {
      localStorage.removeItem('modelFavoriteGroups');
    }
  }, []);

  // Sync temp selection and focus search input when modal opens
  useEffect(() => {
    if (!isOpen) return;
    setTempSelectedModels(Array.isArray(selectedModels) ? [...selectedModels] : []);
    setSearchQuery('');
    setActiveQuickFilter('all');
    setProviderFilter('all');
    setShowMobileFilters(false);
    const focusTimer = setTimeout(() => searchInputRef.current?.focus(), 80);
    return () => clearTimeout(focusTimer);
  }, [isOpen, selectedModels]);

  // Escape & scroll lock
  useEffect(() => {
    if (!isOpen) return undefined;

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose?.();
      }
    };

    const prevOverflow = document.body.style.overflow;
    document.addEventListener('keydown', handleKeyDown);
    document.body.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen, onClose]);

  const uniqueProviders = useMemo(() => {
    const providers = safeModels.map((m) => m?.provider).filter(Boolean);
    return [...new Set(providers)].sort();
  }, [safeModels]);

  const filteredModels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return safeModels.filter((model) => {
      if (!model) return false;
      const name = String(model.name || '').toLowerCase();
      const id = String(model.id || model.modelId || '').toLowerCase();
      const provider = String(model.provider || '').toLowerCase();
      const desc = String(model.description || '').toLowerCase();

      if (q && !name.includes(q) && !id.includes(q) && !provider.includes(q) && !desc.includes(q)) {
        return false;
      }

      if (providerFilter !== 'all' && model.provider !== providerFilter) {
        return false;
      }

      const caps = model.capabilities || {};
      if (activeQuickFilter === 'free') return isModelFree(model);
      if (activeQuickFilter === 'text') return caps.text !== false && !caps.image && !caps.audio;
      if (activeQuickFilter === 'vision') return Boolean(caps.image);
      if (activeQuickFilter === 'multimodal') return Boolean(caps.image || caps.audio || caps.video);
      return true;
    });
  }, [safeModels, searchQuery, providerFilter, activeQuickFilter]);

  // Disjoint sections when viewing "all" so no model renders twice and specialized models aren't dropped
  const { freeTierModels, multimodalPaidModels, textPaidModels, specializedOtherModels } =
    useMemo(() => {
      const free = [];
      const multimodal = [];
      const text = [];
      const specialized = [];

      filteredModels.forEach((model) => {
        const caps = model.capabilities || {};
        if (isModelFree(model)) {
          free.push(model);
        } else if (caps.image || caps.audio || caps.video) {
          multimodal.push(model);
        } else if (caps.text !== false) {
          text.push(model);
        } else {
          specialized.push(model);
        }
      });

      return {
        freeTierModels: free,
        multimodalPaidModels: multimodal,
        textPaidModels: text,
        specializedOtherModels: specialized,
      };
    }, [filteredModels]);

  if (!isOpen) return null;

  const selectedIds = new Set(tempSelectedModels.map((m) => m.id || m.modelId));

  const toggleModelSelection = (model) => {
    const targetId = model.id || model.modelId;
    if (selectedIds.has(targetId)) {
      setTempSelectedModels((prev) => prev.filter((m) => (m.id || m.modelId) !== targetId));
    } else {
      setTempSelectedModels((prev) => [...prev, model]);
    }
  };

  const handleApply = () => {
    onModelsChange?.(tempSelectedModels);
    onClose?.();
  };

  const handleSelectAll = () => {
    const merged = new Map(tempSelectedModels.map((m) => [m.id || m.modelId, m]));
    filteredModels.slice(0, 8).forEach((m) => merged.set(m.id || m.modelId, m));
    setTempSelectedModels(Array.from(merged.values()));
  };

  const handleClearAll = () => {
    setTempSelectedModels([]);
  };

  const handleCreateGroup = () => {
    const trimmed = newGroupName.trim();
    if (!trimmed || tempSelectedModels.length === 0) return;

    const validModels = tempSelectedModels.filter(
      (model) => model?.id && typeof model.id === 'string' && model.id.length >= 3
    );
    if (validModels.length === 0) return;

    const newGroups = {
      ...favoriteGroups,
      [trimmed]: validModels.map((model) => ({
        id: model.id,
        name: model.name,
        provider: model.provider,
      })),
    };
    setFavoriteGroups(newGroups);
    if (typeof window !== 'undefined') {
      localStorage.setItem('modelFavoriteGroups', JSON.stringify(newGroups));
    }
    setNewGroupName('');
    setShowCreateGroup(false);
  };

  const handleLoadGroup = (groupName) => {
    const groupModels = favoriteGroups[groupName];
    if (!Array.isArray(groupModels)) return;
    const ids = new Set(groupModels.map((gm) => gm.id));
    const modelsToSelect = safeModels.filter((model) => ids.has(model.id));
    setTempSelectedModels(modelsToSelect);
  };

  const handleDeleteGroup = (groupName) => {
    const newGroups = { ...favoriteGroups };
    delete newGroups[groupName];
    setFavoriteGroups(newGroups);
    if (typeof window !== 'undefined') {
      localStorage.setItem('modelFavoriteGroups', JSON.stringify(newGroups));
    }
  };

  const renderFilterSidebarContent = () => (
    <div className="space-y-5">
      {/* Quick Filters */}
      <div>
        <div className="flex items-center gap-2 mb-2.5">
          <IconFilter className="w-4 h-4 text-neutral-500 dark:text-neutral-400" />
          <span className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
            Quick Filters
          </span>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-1 gap-1.5">
          {[
            { key: 'all', label: 'All Models', icon: IconBrain },
            { key: 'free', label: 'Free Tier', icon: IconCurrencyDollar },
            { key: 'text', label: 'Text Only', icon: IconBrain },
            { key: 'vision', label: 'Vision', icon: IconPhoto },
            { key: 'multimodal', label: 'Multimodal', icon: IconMusic },
          ].map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveQuickFilter(key)}
              aria-pressed={activeQuickFilter === key}
              className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs sm:text-sm font-medium ${BTN_INTERACTION} ${
                activeQuickFilter === key
                  ? 'bg-purple-600 text-white shadow-sm'
                  : 'bg-neutral-100/80 dark:bg-neutral-800/80 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-200/80 dark:hover:bg-neutral-700/80'
              }`}
            >
              <Icon className="w-4 h-4 flex-shrink-0" />
              <span className="truncate">{label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Provider Filter */}
      <div>
        <label
          htmlFor="provider-filter-select"
          className="block text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-2"
        >
          Provider
        </label>
        <select
          id="provider-filter-select"
          value={providerFilter}
          onChange={(e) => setProviderFilter(e.target.value)}
          className="w-full px-3 py-2 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm text-neutral-900 dark:text-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
        >
          <option value="all">All Providers</option>
          {uniqueProviders.map((provider) => (
            <option key={provider} value={provider}>
              {provider}
            </option>
          ))}
        </select>
      </div>

      {/* Favorite Groups */}
      <div>
        <div className="flex items-center justify-between mb-2.5">
          <div className="flex items-center gap-1.5">
            <IconStar className="w-4 h-4 text-amber-500" />
            <span className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
              Saved Baskets
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowCreateGroup((prev) => !prev)}
            disabled={tempSelectedModels.length === 0}
            className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium bg-purple-600 hover:bg-purple-700 text-white rounded-md disabled:opacity-45 disabled:cursor-not-allowed ${BTN_INTERACTION}`}
          >
            <IconPlus className="w-3 h-3" />
            Save
          </button>
        </div>

        {showCreateGroup && (
          <div className="flex items-center gap-1.5 mb-3 p-2 bg-neutral-100 dark:bg-neutral-800 rounded-lg border border-neutral-200 dark:border-neutral-700">
            <input
              type="text"
              placeholder="Basket name..."
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleCreateGroup();
                }
              }}
              aria-label="Basket name"
              className="flex-1 min-w-0 px-2 py-1 text-xs bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded focus:outline-none focus:ring-2 focus:ring-purple-500 text-neutral-900 dark:text-neutral-100"
            />
            <button
              type="button"
              onClick={handleCreateGroup}
              disabled={!newGroupName.trim()}
              className={`px-2 py-1 text-xs font-medium bg-purple-600 text-white rounded hover:bg-purple-700 disabled:opacity-50 ${BTN_INTERACTION}`}
            >
              Add
            </button>
          </div>
        )}

        <div className="space-y-1.5">
          {Object.keys(favoriteGroups).map((groupName) => (
            <div
              key={groupName}
              className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-amber-50/80 dark:bg-amber-900/20 text-amber-800 dark:text-amber-300 rounded-lg border border-amber-200/70 dark:border-amber-800/40"
            >
              <button
                type="button"
                onClick={() => handleLoadGroup(groupName)}
                className="flex-1 text-left text-xs font-medium truncate hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 rounded"
              >
                {groupName} ({favoriteGroups[groupName].length})
              </button>
              <button
                type="button"
                onClick={() => handleDeleteGroup(groupName)}
                aria-label={`Delete basket ${groupName}`}
                className={`p-1 rounded text-amber-700/70 dark:text-amber-400/70 hover:text-red-600 dark:hover:text-red-400 ${BTN_INTERACTION}`}
              >
                <IconTrash className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
          {Object.keys(favoriteGroups).length === 0 && (
            <p className="text-xs text-neutral-500 dark:text-neutral-400 py-2">
              Select models and click &ldquo;Save&rdquo; to create quick presets.
            </p>
          )}
        </div>
      </div>

      {/* Actions */}
      <div className="grid grid-cols-2 md:grid-cols-1 gap-2 pt-3 border-t border-neutral-200 dark:border-neutral-800">
        <button
          type="button"
          onClick={handleSelectAll}
          disabled={filteredModels.length === 0}
          className={`px-3 py-2 text-xs sm:text-sm font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-700 disabled:opacity-45 disabled:cursor-not-allowed ${BTN_INTERACTION}`}
        >
          Add Top {Math.min(filteredModels.length, 8)}
        </button>
        <button
          type="button"
          onClick={handleClearAll}
          disabled={tempSelectedModels.length === 0}
          className={`px-3 py-2 text-xs sm:text-sm font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-700 disabled:opacity-45 disabled:cursor-not-allowed ${BTN_INTERACTION}`}
        >
          Clear Selection ({tempSelectedModels.length})
        </button>
      </div>
    </div>
  );

  const renderModelCard = (model) => {
    const targetId = model.id || model.modelId;
    const isSelected = selectedIds.has(targetId);
    const free = isModelFree(model);
    const caps = model.capabilities || {};

    return (
      <button
        key={targetId}
        type="button"
        onClick={() => toggleModelSelection(model)}
        aria-pressed={isSelected}
        className={`w-full text-left p-3.5 rounded-xl border ${BTN_INTERACTION} flex flex-col gap-2 ${
          isSelected
            ? 'border-purple-500 bg-purple-50/70 dark:bg-purple-900/25 shadow-sm ring-1 ring-purple-500/30'
            : 'border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-800/70 hover:border-purple-300 dark:hover:border-purple-600/60 hover:bg-neutral-50 dark:hover:bg-neutral-800'
        }`}
      >
        {/* Top Header Row */}
        <div className="flex items-start justify-between gap-2 w-full">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <span
              className={`w-4 h-4 rounded border flex items-center justify-center flex-shrink-0 transition-colors ${
                isSelected
                  ? 'border-purple-600 bg-purple-600 text-white'
                  : 'border-neutral-300 dark:border-neutral-600 bg-white dark:bg-neutral-900'
              }`}
            >
              {isSelected && <IconCheck className="w-3 h-3" />}
            </span>
            <div className="min-w-0 flex-1">
              <div className="font-semibold text-sm text-neutral-900 dark:text-neutral-100 truncate">
                {model.name || targetId}
              </div>
              <div className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                {model.provider || 'OpenRouter'}
              </div>
            </div>
          </div>

          <span
            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold flex-shrink-0 ${
              free
                ? 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300'
                : 'bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300'
            }`}
          >
            {free ? 'FREE' : 'PAID'}
          </span>
        </div>

        {/* Short description if available */}
        {model.description && (
          <p className="text-xs text-neutral-600 dark:text-neutral-400 line-clamp-2 leading-relaxed">
            {model.description}
          </p>
        )}

        {/* Bottom row: Capabilities + Context & Pricing */}
        <div className="flex items-center justify-between gap-2 pt-1 border-t border-neutral-100 dark:border-neutral-700/60 w-full flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap">
            {caps.text !== false && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 text-[11px] font-medium rounded">
                <IconBrain className="w-3 h-3" />
                Text
              </span>
            )}
            {caps.image && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 text-[11px] font-medium rounded">
                <IconPhoto className="w-3 h-3" />
                Vision
              </span>
            )}
            {caps.audio && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-purple-50 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 text-[11px] font-medium rounded">
                <IconMusic className="w-3 h-3" />
                Audio
              </span>
            )}
            {caps.code && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 text-[11px] font-medium rounded">
                <IconCode className="w-3 h-3" />
                Code
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5 text-xs text-neutral-500 dark:text-neutral-400 tabular-nums ml-auto">
            <span>{formatContext(model)}</span>
            {!free && (
              <span className="font-medium text-neutral-700 dark:text-neutral-300">
                {formatPerMillionPrice(model.pricing?.input)}
              </span>
            )}
          </div>
        </div>
      </button>
    );
  };

  const renderSection = (title, sectionModels, icon) => {
    if (!sectionModels || sectionModels.length === 0) return null;
    return (
      <div className="mb-6 last:mb-0">
        <div className="flex items-center gap-2 mb-3">
          {icon}
          <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            {title}
          </h3>
          <span className="text-xs px-2 py-0.5 rounded-full bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 tabular-nums">
            {sectionModels.length}
          </span>
        </div>
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-2.5">
          {sectionModels.map(renderModelCard)}
        </div>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-2 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="model-selection-modal-title"
    >
      <div
        ref={modalRef}
        onClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-neutral-900 rounded-2xl shadow-2xl border border-neutral-200 dark:border-neutral-800 w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-4 sm:px-6 border-b border-neutral-200 dark:border-neutral-800 flex-shrink-0">
          <div className="min-w-0">
            <h2
              id="model-selection-modal-title"
              className="text-lg sm:text-xl font-semibold text-neutral-900 dark:text-neutral-100 truncate"
            >
              Select AI Models
            </h2>
            <p className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400 mt-0.5">
              Compare responses across multiple models in parallel
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close model selection modal"
            className={`p-2 rounded-lg text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 ${BTN_INTERACTION}`}
          >
            <IconX className="w-5 h-5" />
          </button>
        </div>

        {/* Search + Mobile Filter Toggle */}
        <div className="px-4 py-3 sm:px-6 border-b border-neutral-200 dark:border-neutral-800 flex items-center gap-2 flex-shrink-0">
          <div className="relative flex-1">
            <IconSearch className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
            <input
              ref={searchInputRef}
              type="text"
              placeholder="Search models by name, provider, or capability..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Search AI models"
              className="w-full pl-9 pr-4 py-2 border border-neutral-200 dark:border-neutral-700 rounded-xl bg-neutral-50 dark:bg-neutral-800/80 text-sm text-neutral-900 dark:text-neutral-100 placeholder-neutral-400 focus:outline-none focus:ring-2 focus:ring-purple-500"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowMobileFilters((prev) => !prev)}
            aria-expanded={showMobileFilters}
            className={`md:hidden inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-xs font-medium text-neutral-700 dark:text-neutral-200 ${BTN_INTERACTION}`}
          >
            <IconFilter className="w-4 h-4" />
            <span>Filters</span>
          </button>
        </div>

        {/* Mobile Collapsible Filters */}
        {showMobileFilters && (
          <div className="md:hidden px-4 py-4 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900 max-h-72 overflow-y-auto flex-shrink-0">
            {renderFilterSidebarContent()}
          </div>
        )}

        {/* Main Body */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* Desktop Left Filters */}
          <aside className="hidden md:block w-72 border-r border-neutral-200 dark:border-neutral-800 p-5 overflow-y-auto scrollbar-custom flex-shrink-0">
            {renderFilterSidebarContent()}
          </aside>

          {/* Right Model Grid */}
          <div className="flex-1 min-w-0 overflow-y-auto scrollbar-custom p-4 sm:p-6">
            {filteredModels.length === 0 ? (
              <div className="text-center text-neutral-500 dark:text-neutral-400 py-12">
                <IconSearch className="w-8 h-8 mx-auto mb-2 opacity-50" />
                <p className="text-sm font-medium">No models found matching your filters</p>
                {searchQuery && (
                  <p className="text-xs mt-1">Try adjusting your search query or filters.</p>
                )}
              </div>
            ) : activeQuickFilter === 'all' ? (
              <div>
                {renderSection(
                  'Free Models',
                  freeTierModels,
                  <IconCurrencyDollar className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                )}
                {renderSection(
                  'Multimodal & Vision Models',
                  multimodalPaidModels,
                  <IconPhoto className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                )}
                {renderSection(
                  'Text Models',
                  textPaidModels,
                  <IconBrain className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                )}
                {renderSection(
                  'Specialized Models',
                  specializedOtherModels,
                  <IconCode className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                )}
              </div>
            ) : (
              renderSection(
                `${
                  activeQuickFilter === 'free'
                    ? 'Free'
                    : activeQuickFilter === 'text'
                      ? 'Text Only'
                      : activeQuickFilter === 'vision'
                        ? 'Vision'
                        : 'Multimodal'
                } Models`,
                filteredModels,
                <IconBrain className="w-4 h-4 text-purple-600 dark:text-purple-400" />
              )
            )}
          </div>
        </div>

        {/* Sticky Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6 border-t border-neutral-200 dark:border-neutral-800 bg-neutral-50/80 dark:bg-neutral-900 flex-shrink-0">
          <div className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-400">
            {tempSelectedModels.length === 0
              ? 'Select at least one model to continue'
              : `${tempSelectedModels.length} model${tempSelectedModels.length === 1 ? '' : 's'} selected`}
          </div>
          <div className="flex items-center gap-2.5 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className={`px-4 py-2 text-sm font-medium text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200/70 dark:hover:bg-neutral-800 rounded-xl ${BTN_INTERACTION}`}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleApply}
              disabled={tempSelectedModels.length === 0}
              className={`px-5 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed shadow-sm ${BTN_INTERACTION}`}
            >
              Apply Selection
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ModelSelectionModal;
