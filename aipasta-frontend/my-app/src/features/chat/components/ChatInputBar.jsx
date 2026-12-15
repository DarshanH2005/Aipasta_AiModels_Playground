import React, { useRef, useState } from 'react';
import {
  IconAlertTriangle,
  IconBrain,
  IconCoins,
  IconLoader2,
  IconPhotoPlus,
  IconWifiOff,
  IconX,
} from '@tabler/icons-react';
import { PlaceholdersAndVanishInput } from './PlaceholdersAndVanishInput';

const ALLOWED_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);
const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // 4MB

const INTERACTIVE_BTN =
  'transition-[transform,background-color,color,border-color,opacity] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-neutral-900';

const formatFileSize = (bytes) => {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const ChatInputBar = ({
  inputValue = '',
  setInputValue,
  attachedFiles = [],
  setAttachedFiles,
  isSubmitting = false,
  hasActiveResponses = false,
  onStopGeneration,
  selectedModels = [],
  credits = 0,
  isAuthenticated = false,
  isClient = false,
  sendMessage,
  backendOnline = true,
  isReconnecting = false,
  AI_CHAT_PLACEHOLDERS = [],
  onOpenModelModal,
}) => {
  const fileInputRef = useRef(null);
  const [fallbackFiles, setFallbackFiles] = useState([]);
  const [fileError, setFileError] = useState('');

  const safeModels = Array.isArray(selectedModels) ? selectedModels : [];
  const safeCredits = Number.isFinite(Number(credits)) ? Number(credits) : 0;
  const hasExternalFilesSetter = typeof setAttachedFiles === 'function';
  const activeFiles = hasExternalFilesSetter
    ? Array.isArray(attachedFiles)
      ? attachedFiles
      : []
    : fallbackFiles;

  const tokensNeeded = safeModels.reduce((total, model) => {
    const pricing = model?.pricing || {};
    const hasPaidPricing =
      (typeof pricing.input === 'number' && pricing.input > 0) ||
      (typeof pricing.output === 'number' && pricing.output > 0);
    const isPaid = hasPaidPricing || Boolean(model?.isPaid || model?.paid);
    return total + (isPaid ? 10 : 1);
  }, 0);

  const isStreaming = Boolean(isSubmitting || hasActiveResponses);
  const noModelsSelected = safeModels.length === 0;
  const noCredits = Boolean(isClient && isAuthenticated && safeCredits <= 0);
  const insufficientCredits = Boolean(
    isClient &&
      isAuthenticated &&
      safeCredits > 0 &&
      safeModels.length > 0 &&
      tokensNeeded > safeCredits
  );
  const inputDisabled = noModelsSelected || noCredits;

  const updateFiles = (updater) => {
    if (hasExternalFilesSetter) {
      setAttachedFiles(updater);
    } else {
      setFallbackFiles(updater);
    }
  };

  const handleFileSelect = async (event) => {
    const fileList = Array.from(event.target.files || []);
    event.target.value = '';
    if (fileList.length === 0) return;

    setFileError('');
    const errors = [];
    const validFiles = [];

    fileList.forEach((file) => {
      if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
        errors.push(`${file.name}: only PNG, JPEG, WEBP, or GIF images are supported.`);
        return;
      }
      if (file.size > MAX_IMAGE_BYTES) {
        errors.push(`${file.name}: exceeds 4 MB limit.`);
        return;
      }
      validFiles.push(file);
    });

    if (errors.length > 0) {
      setFileError(errors[0]);
    }

    if (validFiles.length === 0) return;

    const readPromises = validFiles.map(
      (file) =>
        new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = () => {
            const dataUrl = typeof reader.result === 'string' ? reader.result : '';
            resolve({
              id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
              name: file.name,
              type: file.type,
              size: file.size,
              url: dataUrl,
              preview: dataUrl,
            });
          };
          reader.onerror = () => resolve(null);
          reader.readAsDataURL(file);
        })
    );

    const parsed = (await Promise.all(readPromises)).filter(Boolean);
    if (parsed.length > 0) {
      updateFiles((prev) => [...(Array.isArray(prev) ? prev : []), ...parsed]);
    }
  };

  const handleRemoveFile = (fileId) => {
    updateFiles((prev) =>
      (Array.isArray(prev) ? prev : []).filter((item) => item.id !== fileId)
    );
  };

  const handleSubmit = () => {
    const hasContent =
      (typeof inputValue === 'string' && inputValue.trim().length > 0) ||
      activeFiles.length > 0;
    if (!hasContent || isStreaming || inputDisabled || insufficientCredits) return;
    sendMessage?.();
  };

  const placeholders = noModelsSelected
    ? ['Select at least one model to start chatting...']
    : Array.isArray(AI_CHAT_PLACEHOLDERS) && AI_CHAT_PLACEHOLDERS.length > 0
    ? AI_CHAT_PLACEHOLDERS
    : ['Ask anything across your selected AI models...'];

  const attachButton = (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        multiple
        onChange={handleFileSelect}
        className="hidden"
        aria-hidden="true"
      />
      <button
        type="button"
        onClick={() => fileInputRef.current?.click()}
        disabled={inputDisabled}
        aria-label="Attach image (PNG, JPEG, WEBP, GIF up to 4MB)"
        title="Attach image (up to 4MB)"
        className={`h-10 w-10 rounded-lg flex items-center justify-center text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200/70 dark:hover:bg-neutral-700/70 disabled:opacity-40 disabled:cursor-not-allowed ${INTERACTIVE_BTN}`}
      >
        <IconPhotoPlus className="w-5 h-5" />
      </button>
    </>
  );

  return (
    <div className="sticky bottom-0 z-20 p-3 sm:p-4 bg-white/90 dark:bg-neutral-900/90 backdrop-blur-md border-t border-neutral-200 dark:border-neutral-800 rounded-none sm:rounded-b-xl safe-area-inset-bottom">
      <div className="max-w-5xl mx-auto space-y-2.5">
        {/* Offline Banner */}
        {!backendOnline && (
          <div
            role="status"
            className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-red-50 dark:bg-red-900/30 ring-1 ring-red-200 dark:ring-red-800/60 text-xs sm:text-sm font-medium text-red-700 dark:text-red-300"
          >
            {isReconnecting ? (
              <IconLoader2 className="w-4 h-4 animate-spin flex-shrink-0" />
            ) : (
              <IconWifiOff className="w-4 h-4 flex-shrink-0" />
            )}
            <span>
              {isReconnecting
                ? 'Reconnecting to backend server...'
                : 'Backend is currently offline. Attempting to reconnect...'}
            </span>
          </div>
        )}

        {/* File Validation Error */}
        {fileError && (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-amber-50 dark:bg-amber-900/30 ring-1 ring-amber-200 dark:ring-amber-800/60 text-xs font-medium text-amber-800 dark:text-amber-300"
          >
            <div className="flex items-center gap-2 min-w-0">
              <IconAlertTriangle className="w-4 h-4 flex-shrink-0" />
              <span className="truncate">{fileError}</span>
            </div>
            <button
              type="button"
              onClick={() => setFileError('')}
              aria-label="Dismiss file error"
              className={`p-1 rounded-md hover:bg-amber-200/50 dark:hover:bg-amber-800/40 ${INTERACTIVE_BTN}`}
            >
              <IconX className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Attached Image Thumbnails */}
        {activeFiles.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {activeFiles.map((file) => (
              <div
                key={file.id}
                className="group relative flex items-center gap-2 pl-1.5 pr-2 py-1.5 rounded-xl bg-neutral-100 dark:bg-neutral-800 ring-1 ring-neutral-200 dark:ring-neutral-700 max-w-[220px]"
              >
                {file.preview || file.url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={file.preview || file.url}
                    alt={file.name || 'Attached preview'}
                    className="w-8 h-8 rounded-lg object-cover flex-shrink-0 bg-neutral-200 dark:bg-neutral-700"
                  />
                ) : null}
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium text-neutral-800 dark:text-neutral-200 truncate">
                    {file.name || 'Image'}
                  </div>
                  <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    {formatFileSize(file.size)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleRemoveFile(file.id)}
                  aria-label={`Remove ${file.name || 'attachment'}`}
                  className={`p-1 rounded-md text-neutral-500 hover:text-red-600 dark:text-neutral-400 dark:hover:text-red-400 hover:bg-neutral-200/70 dark:hover:bg-neutral-700/70 flex-shrink-0 ${INTERACTIVE_BTN}`}
                >
                  <IconX className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Main Input Box (never blocked by an overlay) */}
        <PlaceholdersAndVanishInput
          placeholders={placeholders}
          value={inputValue}
          onChange={(e) => setInputValue?.(e.target.value)}
          onSubmit={handleSubmit}
          isStreaming={isStreaming}
          onStopGeneration={onStopGeneration}
          disabled={inputDisabled}
          leftAccessory={attachButton}
          hasAttachments={activeFiles.length > 0}
        />

        {/* Compact Status Bar Below Input */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-neutral-600 dark:text-neutral-400">
          {/* Selected Models Summary / CTA */}
          <div className="flex items-center gap-2 min-w-0">
            {noModelsSelected ? (
              <button
                type="button"
                onClick={() => onOpenModelModal?.()}
                disabled={!onOpenModelModal}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-semibold bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300 hover:bg-purple-200/80 dark:hover:bg-purple-900/60 disabled:opacity-60 ${INTERACTIVE_BTN}`}
              >
                <IconBrain className="w-3.5 h-3.5" />
                <span>Select models</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onOpenModelModal?.()}
                disabled={!onOpenModelModal}
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-200/80 dark:hover:bg-neutral-700 truncate max-w-[240px] sm:max-w-sm disabled:cursor-default ${INTERACTIVE_BTN}`}
              >
                <IconBrain className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400 flex-shrink-0" />
                <span className="truncate font-medium">
                  {safeModels.length === 1
                    ? safeModels[0]?.name || '1 model'
                    : `${safeModels.length} models: ${safeModels
                        .slice(0, 2)
                        .map((m) => m?.name)
                        .filter(Boolean)
                        .join(', ')}${safeModels.length > 2 ? ` +${safeModels.length - 2}` : ''}`}
                </span>
              </button>
            )}

            {isStreaming && (
              <span className="inline-flex items-center gap-1 text-purple-600 dark:text-purple-400 font-medium">
                <IconLoader2 className="w-3 h-3 animate-spin" />
                <span className="hidden sm:inline">Streaming...</span>
              </span>
            )}
          </div>

          {/* Token Estimate & Balance Warning */}
          <div className="flex items-center gap-2 flex-wrap justify-end">
            {noCredits ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-300 font-medium ring-1 ring-red-200 dark:ring-red-800/50">
                <IconAlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
                <span>No tokens left — upgrade plan</span>
              </span>
            ) : insufficientCredits ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-900/30 text-amber-800 dark:text-amber-300 font-medium ring-1 ring-amber-200 dark:ring-amber-800/50">
                <IconAlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
                <span>
                  Need ~{tokensNeeded} tokens (have {safeCredits.toLocaleString()})
                </span>
              </span>
            ) : (
              <div className="inline-flex items-center gap-2 tabular-nums">
                {safeModels.length > 0 && (
                  <span>
                    Est. <strong className="font-semibold text-neutral-800 dark:text-neutral-200">~{tokensNeeded}</strong> tok
                  </span>
                )}
                {isClient && isAuthenticated && (
                  <span
                    className={`inline-flex items-center gap-1 ${
                      safeCredits < 50
                        ? 'text-amber-600 dark:text-amber-400 font-medium'
                        : 'text-neutral-500 dark:text-neutral-400'
                    }`}
                  >
                    <IconCoins className="w-3.5 h-3.5" />
                    <span>{safeCredits.toLocaleString()} left</span>
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default ChatInputBar;
