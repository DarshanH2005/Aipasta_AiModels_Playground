const fetch = require('node-fetch');
const { AppError } = require('../middleware/errorHandler');

class HuggingFaceService {
  constructor(apiKey) {
    this.apiKey = apiKey ? String(apiKey).trim() : '';
    this.baseURL = 'https://huggingface.co/api';
    this.routerChatURL = 'https://router.huggingface.co/v1/chat/completions';
  }

  ensureConfigured() {
    if (!this.apiKey) {
      const err = new AppError('Hugging Face API key is not configured on the server', 503);
      err.code = 'PROVIDER_ERROR';
      err.provider = 'Hugging Face';
      throw err;
    }
  }

  getHeaders(includeAuth = true) {
    const headers = {
      'Content-Type': 'application/json'
    };
    if (includeAuth && this.apiKey) {
      headers['Authorization'] = `Bearer ${this.apiKey}`;
    }
    return headers;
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

  async getModels() {
    try {
      const [textModels, multimodalModels, codeModels] = await Promise.allSettled([
        this.getModelsByTask('text-generation', 30),
        this.getModelsByTask('image-to-text', 10),
        this.getModelsByTask('text-generation', 15, 'code')
      ]);

      const allModels = [];

      if (textModels.status === 'fulfilled') {
        allModels.push(...textModels.value);
      }
      if (multimodalModels.status === 'fulfilled') {
        allModels.push(...multimodalModels.value);
      }
      if (codeModels.status === 'fulfilled') {
        allModels.push(...codeModels.value);
      }

      const uniqueModels = this.removeDuplicates(allModels, 'id');
      return this.formatModels(uniqueModels);
    } catch (error) {
      console.error('HuggingFace getModels error:', error.message);
      throw error;
    }
  }

  async getModelsByTask(task, limit = 50, filter = null) {
    const { controller, cleanup } = this.createLinkedAbortController(15000);
    try {
      let url = `${this.baseURL}/models?pipeline_tag=${encodeURIComponent(task)}&sort=downloads&direction=-1&limit=${limit}`;
      if (filter) {
        url += `&search=${encodeURIComponent(filter)}`;
      }

      const headers = {};
      if (this.apiKey) {
        headers['Authorization'] = `Bearer ${this.apiKey}`;
      }

      const response = await fetch(url, {
        headers,
        signal: controller.signal
      });

      if (!response.ok) {
        throw new Error(`HuggingFace API error: ${response.status} ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      console.error(`HuggingFace getModelsByTask (${task}) error:`, error.message);
      return [];
    } finally {
      cleanup();
    }
  }

  removeDuplicates(array, key) {
    const seen = new Set();
    return array.filter((item) => {
      const keyValue = item[key];
      if (seen.has(keyValue)) {
        return false;
      }
      seen.add(keyValue);
      return true;
    });
  }

  formatModels(rawModels) {
    return rawModels
      .filter((model) =>
        model &&
        model.id &&
        !model.disabled &&
        !model.private &&
        this.isValidModel(model)
      )
      .map((model) => ({
        modelId: model.id,
        name: this.getModelName(model.id),
        provider: 'Hugging Face',
        description: this.truncateDescription(model.description || `${model.id} via Hugging Face`),
        category: this.categorizeModel(model),
        capabilities: {
          text: model.pipeline_tag === 'text-generation',
          image: model.pipeline_tag === 'image-to-text' || model.pipeline_tag === 'text-to-image',
          audio: model.pipeline_tag === 'audio-to-audio' || model.pipeline_tag === 'automatic-speech-recognition',
          video: false,
          code: this.isCodeModel(model),
          function_calling: false
        },
        pricing: {
          input: 0,
          output: 0,
          image: 0,
          audio: 0
        },
        isFree: true,
        limits: {
          maxTokens: this.getMaxTokens(model),
          contextLength: this.getContextLength(model),
          rateLimit: {
            requests: 30,
            period: '1m'
          }
        },
        metadata: {
          architecture: this.getArchitecture(model),
          parameterCount: this.getParameterCount(model),
          languages: this.getLanguages(model),
          tags: (model.tags || []).slice(0, 5),
          popularity: {
            downloads: model.downloads || 0,
            likes: model.likes || 0,
            usage: model.downloads || 0
          },
          performance: {
            speed: this.getSpeedRating(model),
            quality: this.getQualityRating(model),
            efficiency: 'high'
          }
        },
        status: this.getModelStatus(model),
        isAvailable: !model.disabled && !model.private
      }))
      .sort((a, b) => (b.metadata.popularity.downloads || 0) - (a.metadata.popularity.downloads || 0));
  }

  isValidModel(model) {
    const validTasks = [
      'text-generation',
      'text2text-generation',
      'image-to-text',
      'text-to-image',
      'conversational',
      'question-answering'
    ];
    return validTasks.includes(model.pipeline_tag);
  }

  getModelName(modelId) {
    const parts = modelId.split('/');
    const name = parts[parts.length - 1];
    return name.replace(/-/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase());
  }

  truncateDescription(description, maxLength = 200) {
    if (!description || description.length <= maxLength) return description;
    return description.substring(0, maxLength).trim() + '...';
  }

  categorizeModel(model) {
    const tags = (model.tags || []).map((t) => t.toLowerCase());
    if (model.pipeline_tag === 'image-to-text' || model.pipeline_tag === 'text-to-image') {
      return 'multimodal';
    }
    if (this.isCodeModel(model)) {
      return 'code';
    }
    if (tags.includes('conversational') || tags.includes('chat')) {
      return 'text-only';
    }
    return 'text-only';
  }

  isCodeModel(model) {
    const name = model.id.toLowerCase();
    const tags = (model.tags || []).map((t) => t.toLowerCase());
    return name.includes('code') ||
      name.includes('codegen') ||
      name.includes('starcoder') ||
      name.includes('incoder') ||
      tags.includes('code') ||
      tags.includes('coding');
  }

  getMaxTokens(model) {
    const name = model.id.toLowerCase();
    if (name.includes('longformer') || name.includes('long')) return 8192;
    if (name.includes('large') || name.includes('xl')) return 2048;
    return 1024;
  }

  getContextLength(model) {
    return this.getMaxTokens(model);
  }

  getArchitecture(model) {
    const name = model.id.toLowerCase();
    if (name.includes('llama')) return 'LLaMA';
    if (name.includes('mistral')) return 'Mistral';
    if (name.includes('phi')) return 'Phi';
    if (name.includes('gemma')) return 'Gemma';
    if (name.includes('t5')) return 'T5';
    if (name.includes('bart')) return 'BART';
    if (name.includes('gpt')) return 'GPT';
    return 'Transformer';
  }

  getParameterCount(model) {
    const name = model.id.toLowerCase();
    if (name.includes('7b')) return '7B';
    if (name.includes('13b')) return '13B';
    if (name.includes('70b')) return '70B';
    if (name.includes('3b')) return '3B';
    if (name.includes('1.5b')) return '1.5B';
    if (name.includes('large')) return 'Large';
    if (name.includes('base')) return 'Base';
    if (name.includes('small')) return 'Small';
    return 'Unknown';
  }

  getLanguages(model) {
    const tags = (model.tags || []).map((t) => t.toLowerCase());
    const languages = [];
    if (tags.includes('multilingual')) return ['multilingual'];
    if (tags.includes('en')) languages.push('English');
    if (tags.includes('zh')) languages.push('Chinese');
    if (tags.includes('es')) languages.push('Spanish');
    if (tags.includes('fr')) languages.push('French');
    return languages.length > 0 ? languages : ['English'];
  }

  getSpeedRating(model) {
    const name = model.id.toLowerCase();
    const downloads = model.downloads || 0;
    if (name.includes('fast') || name.includes('distil')) return 'fast';
    if (name.includes('large') || name.includes('70b')) return 'slow';
    if (downloads > 100000) return 'medium';
    return 'medium';
  }

  getQualityRating(model) {
    const downloads = model.downloads || 0;
    const likes = model.likes || 0;
    if (downloads > 1000000 || likes > 100) return 'high';
    if (downloads > 100000 || likes > 20) return 'medium';
    return 'medium';
  }

  getModelStatus(model) {
    const lastModified = model.lastModified ? new Date(model.lastModified) : new Date(0);
    const daysSinceModified = (Date.now() - lastModified.getTime()) / (1000 * 60 * 60 * 24);
    if (daysSinceModified > 365) return 'deprecated';
    if (model.tags && model.tags.includes('beta')) return 'beta';
    return 'active';
  }

  normalizeMessages(inputOrMessages) {
    if (Array.isArray(inputOrMessages)) {
      return inputOrMessages;
    }
    return [{ role: 'user', content: String(inputOrMessages || '') }];
  }

  buildChatPayload(modelId, inputOrMessages, options = {}, stream = false) {
    return {
      model: modelId,
      messages: this.normalizeMessages(inputOrMessages),
      max_tokens: options.max_tokens ?? 1000,
      temperature: options.temperature ?? 0.7,
      top_p: options.top_p ?? 0.9,
      stream: Boolean(stream)
    };
  }

  async createChatCompletion(modelId, inputOrMessages, options = {}, externalSignal = null) {
    this.ensureConfigured();
    const payload = this.buildChatPayload(modelId, inputOrMessages, options, false);
    const { controller, cleanup } = this.createLinkedAbortController(60000, externalSignal);

    try {
      const response = await fetch(this.routerChatURL, {
        method: 'POST',
        headers: this.getHeaders(true),
        body: JSON.stringify(payload),
        signal: controller.signal
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => response.statusText);
        let msg = errorText;
        try {
          const parsed = JSON.parse(errorText);
          msg = parsed.error?.message || parsed.message || errorText;
        } catch {
          // keep errorText
        }
        const err = new Error(`HuggingFace inference error (${response.status}): ${msg}`);
        err.statusCode = response.status;
        throw err;
      }

      return await response.json();
    } catch (error) {
      if (error.name === 'AbortError') {
        const timeoutErr = new Error('HuggingFace request timed out or was aborted');
        timeoutErr.statusCode = 504;
        throw timeoutErr;
      }
      console.error('HuggingFace chat completion error:', error.message);
      throw error;
    } finally {
      cleanup();
    }
  }

  async createChatCompletionStream(modelId, inputOrMessages, options = {}, onDelta = null, externalSignal = null) {
    this.ensureConfigured();
    const payload = this.buildChatPayload(modelId, inputOrMessages, options, true);
    const { controller, cleanup } = this.createLinkedAbortController(60000, externalSignal);

    let fullContent = '';
    let usage = null;
    let resolvedModel = modelId;

    const processLine = async (rawLine) => {
      const line = rawLine.replace(/\r$/, '').trim();
      if (!line || line.startsWith(':') || !line.startsWith('data:')) {
        return false;
      }
      const dataStr = line.slice(5).trim();
      if (!dataStr) return false;
      if (dataStr === '[DONE]') return true;

      let parsed;
      try {
        parsed = JSON.parse(dataStr);
      } catch {
        return false;
      }

      if (parsed.error) {
        const err = new Error(parsed.error.message || 'HuggingFace stream error');
        err.statusCode = parsed.error.code || 502;
        throw err;
      }

      if (parsed.model) resolvedModel = parsed.model;
      if (parsed.usage) usage = parsed.usage;

      const delta = parsed.choices?.[0]?.delta?.content;
      if (typeof delta === 'string' && delta.length > 0) {
        fullContent += delta;
        if (typeof onDelta === 'function') {
          await onDelta(delta, parsed);
        }
      }
      return false;
    };

    try {
      const response = await fetch(this.routerChatURL, {
        method: 'POST',
        headers: this.getHeaders(true),
        body: JSON.stringify(payload),
        signal: controller.signal
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => response.statusText);
        const err = new Error(`HuggingFace inference error (${response.status}): ${errorText}`);
        err.statusCode = response.status;
        throw err;
      }

      if (!response.body) {
        throw new Error('HuggingFace stream response has no body');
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

      return {
        content: fullContent,
        usage,
        model: resolvedModel
      };
    } catch (error) {
      if (error.name === 'AbortError') {
        const abortErr = new Error('HuggingFace stream timed out or was aborted');
        abortErr.name = 'AbortError';
        abortErr.statusCode = 499;
        throw abortErr;
      }
      console.error('HuggingFace stream error:', error.message);
      throw error;
    } finally {
      cleanup();
    }
  }

  // Backwards-compatible wrapper
  async createTextGeneration(modelId, inputOrMessages, options = {}) {
    return this.createChatCompletion(modelId, inputOrMessages, options);
  }

  async getModelInfo(modelId) {
    const { controller, cleanup } = this.createLinkedAbortController(15000);
    try {
      const headers = {};
      if (this.apiKey) {
        headers['Authorization'] = `Bearer ${this.apiKey}`;
      }

      const response = await fetch(`${this.baseURL}/models/${encodeURIComponent(modelId)}`, {
        headers,
        signal: controller.signal
      });

      if (!response.ok) {
        return null;
      }

      const model = await response.json();
      const formatted = this.formatModels([model]);
      return formatted[0] || null;
    } catch (error) {
      console.error('HuggingFace getModelInfo error:', error.message);
      return null;
    } finally {
      cleanup();
    }
  }
}

module.exports = HuggingFaceService;
