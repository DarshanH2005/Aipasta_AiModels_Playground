const fetch = require('node-fetch');
const { AppError } = require('../middleware/errorHandler');

const sharedCatalogCache = {
  models: [],
  cachedAt: 0,
  inflightPromise: null
};

class OpenRouterService {
  constructor(apiKey) {
    this.apiKey = apiKey ? String(apiKey).trim() : '';
    this.baseURL = 'https://openrouter.ai/api/v1';
    this.cachedModels = sharedCatalogCache.models;
    this.cachedAt = sharedCatalogCache.cachedAt;
  }

  ensureConfigured() {
    if (!this.apiKey) {
      const err = new AppError('OpenRouter API key is not configured on the server', 503);
      err.code = 'PROVIDER_ERROR';
      err.provider = 'OpenRouter';
      throw err;
    }
  }

  getHeaders() {
    this.ensureConfigured();
    return {
      'Authorization': `Bearer ${this.apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': process.env.FRONTEND_URL || 'http://localhost:3000',
      'X-Title': 'AI Pasta',
      'User-Agent': 'AI-Pasta/1.0.0'
    };
  }

  createLinkedAbortController(timeoutMs, externalSignal = null) {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort(new Error(`Request timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    const onExternalAbort = () => {
      controller.abort(externalSignal?.reason || new Error('Request aborted'));
    };

    if (externalSignal) {
      if (externalSignal.aborted) {
        onExternalAbort();
      } else {
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    const cleanup = () => {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    };

    return { controller, cleanup };
  }

  buildCompletionBody(modelId, messages, options = {}, stream = false) {
    const body = {
      model: modelId,
      messages,
      stream: Boolean(stream),
      max_tokens: options.max_tokens ?? 1000,
      temperature: options.temperature ?? 0.7,
      top_p: options.top_p ?? 1,
      frequency_penalty: options.frequency_penalty ?? 0,
      presence_penalty: options.presence_penalty ?? 0
    };

    if (options.top_k !== undefined && options.top_k !== null) {
      body.top_k = options.top_k;
    }

    return body;
  }

  async parseErrorResponse(response) {
    const errorText = await response.text().catch(() => '');
    let errorMessage = response.statusText || 'Unknown OpenRouter error';

    if (errorText) {
      try {
        const errorJson = JSON.parse(errorText);
        errorMessage = errorJson.error?.message || errorJson.message || errorText;
      } catch {
        errorMessage = errorText;
      }
    }

    const err = new Error(`OpenRouter chat error (${response.status}): ${errorMessage}`);
    err.statusCode = response.status;
    return err;
  }

  async getModels() {
    this.ensureConfigured();
    if (sharedCatalogCache.inflightPromise) {
      return sharedCatalogCache.inflightPromise;
    }

    const { controller, cleanup } = this.createLinkedAbortController(15000);

    sharedCatalogCache.inflightPromise = (async () => {
      try {
        const response = await fetch(`${this.baseURL}/models`, {
          headers: this.getHeaders(),
          signal: controller.signal
        });

        if (!response.ok) {
          const err = new Error(`OpenRouter API error: ${response.status} ${response.statusText}`);
          err.statusCode = response.status;
          throw err;
        }

        const data = await response.json();
        const formatted = this.formatModels(data.data || []);
        const now = Date.now();
        sharedCatalogCache.models = formatted;
        sharedCatalogCache.cachedAt = now;
        this.cachedModels = formatted;
        this.cachedAt = now;
        return formatted;
      } catch (error) {
        if (error.name === 'AbortError') {
          const timeoutErr = new AppError('OpenRouter models request timed out', 504);
          timeoutErr.code = 'PROVIDER_ERROR';
          timeoutErr.provider = 'OpenRouter';
          throw timeoutErr;
        }
        console.error('OpenRouter getModels error:', error.message);
        throw error;
      } finally {
        sharedCatalogCache.inflightPromise = null;
        cleanup();
      }
    })();

    return sharedCatalogCache.inflightPromise;
  }

  getCachedModel(modelId) {
    if (!modelId) return null;
    const pool = Array.isArray(this.cachedModels) && this.cachedModels.length > 0
      ? this.cachedModels
      : sharedCatalogCache.models;
    if (!Array.isArray(pool)) return null;
    return pool.find((m) => m.modelId === modelId) || null;
  }

  async resolveModel(modelId) {
    const cached = this.getCachedModel(modelId);
    if (cached) return cached;
    if (!this.apiKey) return null;
    try {
      const models = await this.getModels();
      return models.find((m) => m.modelId === modelId) || null;
    } catch {
      return null;
    }
  }

  detectModalities(model) {
    const inputModalities = Array.isArray(model.architecture?.input_modalities)
      ? model.architecture.input_modalities.map((m) => String(m).toLowerCase())
      : [];
    const outputModalities = Array.isArray(model.architecture?.output_modalities)
      ? model.architecture.output_modalities.map((m) => String(m).toLowerCase())
      : [];
    const modalityStr = String(model.architecture?.modality || '').toLowerCase();
    const supportedParams = Array.isArray(model.supported_parameters)
      ? model.supported_parameters.map((p) => String(p).toLowerCase())
      : [];

    const hasImage = Boolean(
      model.multimodal ||
      inputModalities.includes('image') ||
      outputModalities.includes('image') ||
      modalityStr.includes('image')
    );
    const hasAudio = Boolean(
      inputModalities.includes('audio') ||
      outputModalities.includes('audio') ||
      modalityStr.includes('audio')
    );
    const hasVideo = Boolean(
      inputModalities.includes('video') ||
      modalityStr.includes('video')
    );
    const supportsTools = Boolean(
      model.function_calling ||
      supportedParams.includes('tools') ||
      supportedParams.includes('tool_choice')
    );

    return { hasImage, hasAudio, hasVideo, supportsTools };
  }

  formatModels(rawModels) {
    return rawModels
      .filter((model) => model && model.id && model.pricing)
      .map((model) => {
        const { hasImage, hasAudio, hasVideo, supportsTools } = this.detectModalities(model);
        const inputPrice = parseFloat(model.pricing.prompt) || 0;
        const outputPrice = parseFloat(model.pricing.completion) || 0;
        const imagePrice = parseFloat(model.pricing.image) || 0;

        return {
          modelId: model.id,
          name: model.name || model.id.split('/').pop(),
          provider: 'OpenRouter',
          description: model.description || `${model.id} via OpenRouter`,
          category: this.categorizeModel(model, { hasImage, hasAudio, hasVideo }),
          capabilities: {
            text: true,
            image: hasImage,
            audio: hasAudio,
            video: hasVideo,
            code: model.id.toLowerCase().includes('code') || model.id.toLowerCase().includes('coder'),
            function_calling: supportsTools
          },
          pricing: {
            input: inputPrice,
            output: outputPrice,
            image: imagePrice,
            audio: 0
          },
          isFree: inputPrice === 0 && outputPrice === 0 && imagePrice === 0,
          limits: {
            maxTokens: model.context_length || 4096,
            contextLength: model.context_length || 4096,
            rateLimit: model.per_request_limits
          },
          metadata: {
            architecture: model.architecture?.modality,
            parameterCount: model.architecture?.parameters,
            tags: model.architecture?.tokenizer ? [model.architecture.tokenizer] : [],
            popularity: {
              usage: 0
            },
            performance: {
              speed: this.getSpeedRating(model),
              quality: this.getQualityRating(model),
              efficiency: this.getEfficiencyRating(model)
            }
          },
          status: 'active',
          isAvailable: true
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  categorizeModel(model, modalityFlags = null) {
    const flags = modalityFlags || this.detectModalities(model);
    const name = String(model.id || '').toLowerCase();
    if (flags.hasImage || flags.hasAudio || flags.hasVideo) return 'multimodal';
    if (name.includes('code') || name.includes('coder') || name.includes('copilot')) return 'code';
    if (name.includes('image') || name.includes('vision')) return 'image';
    return 'text-only';
  }

  getSpeedRating(model) {
    const name = String(model.id || '').toLowerCase();
    if (name.includes('turbo') || name.includes('fast') || name.includes('flash') || name.includes('mini')) return 'fast';
    if (name.includes('large') || name.includes('175b') || name.includes('405b')) return 'slow';
    return 'medium';
  }

  getQualityRating(model) {
    const name = String(model.id || '').toLowerCase();
    if (name.includes('gpt-4') || name.includes('claude-3') || name.includes('claude-3.5') || name.includes('opus')) return 'high';
    if (name.includes('gpt-3.5') || name.includes('claude-2')) return 'medium';
    return 'medium';
  }

  getEfficiencyRating(model) {
    const inputPrice = parseFloat(model.pricing?.prompt) || 0;
    if (inputPrice === 0) return 'high';
    if (inputPrice < 0.000001) return 'high';
    if (inputPrice < 0.00001) return 'medium';
    return 'low';
  }

  async createChatCompletion(modelId, messages, options = {}, externalSignal = null) {
    this.ensureConfigured();
    const requestBody = this.buildCompletionBody(modelId, messages, options, Boolean(options.stream ?? false));
    const { controller, cleanup } = this.createLinkedAbortController(60000, externalSignal);

    try {
      const response = await fetch(`${this.baseURL}/chat/completions`, {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify(requestBody),
        signal: controller.signal
      });

      if (!response.ok) {
        throw await this.parseErrorResponse(response);
      }

      return await response.json();
    } catch (error) {
      if (error.name === 'AbortError') {
        const timeoutErr = new Error('OpenRouter chat completion timed out or was aborted');
        timeoutErr.statusCode = 504;
        throw timeoutErr;
      }
      console.error('OpenRouter chat completion error:', error.message);
      throw error;
    } finally {
      cleanup();
    }
  }

  async createChatCompletionStream(modelId, messages, options = {}, onDelta = null, externalSignal = null) {
    this.ensureConfigured();
    const requestBody = this.buildCompletionBody(modelId, messages, options, true);
    const { controller, cleanup } = this.createLinkedAbortController(60000, externalSignal);

    let fullContent = '';
    let reasoningContent = '';
    let usage = null;
    let resolvedModel = modelId;

    const processLine = async (rawLine) => {
      const line = rawLine.replace(/\r$/, '').trim();
      if (!line || line.startsWith(':')) {
        return false; // Blank line or SSE comment keepalive
      }
      if (!line.startsWith('data:')) {
        return false;
      }

      const dataStr = line.slice(5).trim();
      if (!dataStr) return false;
      if (dataStr === '[DONE]') {
        return true;
      }

      let parsed;
      try {
        parsed = JSON.parse(dataStr);
      } catch {
        return false;
      }

      if (parsed.error) {
        const streamErr = new Error(parsed.error.message || 'OpenRouter stream error');
        streamErr.statusCode = parsed.error.code || 502;
        throw streamErr;
      }

      if (parsed.model) {
        resolvedModel = parsed.model;
      }
      if (parsed.usage) {
        usage = parsed.usage;
      }

      const deltaObj = parsed.choices?.[0]?.delta;
      const delta = deltaObj?.content;
      const reasoningDelta = deltaObj?.reasoning ?? deltaObj?.reasoning_content;
      if (typeof reasoningDelta === 'string' && reasoningDelta.length > 0) {
        reasoningContent += reasoningDelta;
      }
      if (typeof delta === 'string' && delta.length > 0) {
        fullContent += delta;
        if (typeof onDelta === 'function') {
          await onDelta(delta, parsed);
        }
      }

      return false;
    };

    try {
      const response = await fetch(`${this.baseURL}/chat/completions`, {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify(requestBody),
        signal: controller.signal
      });

      if (!response.ok) {
        throw await this.parseErrorResponse(response);
      }

      if (!response.body) {
        throw new Error('OpenRouter stream response has no body');
      }

      let buffer = '';
      let done = false;

      if (typeof response.body[Symbol.asyncIterator] === 'function') {
        for await (const chunk of response.body) {
          buffer += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';
          for (const line of lines) {
            done = await processLine(line);
            if (done) break;
          }
          if (done) break;
        }
      } else if (typeof response.body.getReader === 'function') {
        const reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8');
        while (!done) {
          const { value, done: readerDone } = await reader.read();
          if (readerDone) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';
          for (const line of lines) {
            done = await processLine(line);
            if (done) break;
          }
        }
      }

      if (!done && buffer.trim()) {
        await processLine(buffer);
      }

      const finalText = fullContent || reasoningContent;
      if (!fullContent && reasoningContent && typeof onDelta === 'function') {
        await onDelta(reasoningContent, { fallbackReasoning: true });
      }

      return {
        content: finalText,
        usage,
        model: resolvedModel
      };
    } catch (error) {
      if (error.name === 'AbortError') {
        const abortErr = new Error('OpenRouter stream timed out or was aborted');
        abortErr.name = 'AbortError';
        abortErr.statusCode = 499;
        throw abortErr;
      }
      console.error('OpenRouter stream error:', error.message);
      throw error;
    } finally {
      cleanup();
    }
  }

  async getModelInfo(modelId) {
    try {
      const models = await this.getModels();
      return models.find((model) => model.modelId === modelId) || null;
    } catch (error) {
      console.error('OpenRouter getModelInfo error:', error.message);
      return null;
    }
  }
}

module.exports = OpenRouterService;
