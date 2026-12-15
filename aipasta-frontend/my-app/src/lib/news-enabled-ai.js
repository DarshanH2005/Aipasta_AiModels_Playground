// Enhanced AI model with optional web/news search context
class NewsEnabledAI {
  constructor(baseModel, newsAPIEndpoint = '/api/news') {
    this.baseModel = baseModel;
    this.newsAPIEndpoint = newsAPIEndpoint;
  }

  async processQuery(query) {
    if (typeof query !== 'string' || !query.trim()) {
      return {
        hasRealTimeData: false,
        originalQuery: query || '',
      };
    }

    const currentYear = new Date().getFullYear();
    const currentInfoKeywords = [
      'latest',
      'today',
      'recent',
      'current',
      'now',
      'this week',
      'breaking',
      'update',
      String(currentYear),
      String(currentYear - 1),
    ];

    const normalizedQuery = query.toLowerCase();
    const needsCurrentInfo = currentInfoKeywords.some((keyword) =>
      normalizedQuery.includes(keyword)
    );

    if (!needsCurrentInfo) {
      return {
        hasRealTimeData: false,
        originalQuery: query,
      };
    }

    try {
      const newsData = await this.fetchLatestNews(query);
      const articles = Array.isArray(newsData?.articles) ? newsData.articles : [];

      if (articles.length === 0) {
        return {
          hasRealTimeData: false,
          originalQuery: query,
          note: 'No live news context available; answering from model knowledge.',
        };
      }

      const enhancedQuery = [
        'Based on the following recent news and information:',
        JSON.stringify(articles, null, 2),
        '',
        `Please answer this question: ${query}`,
        '',
        'Note: Use the provided real-time information to give an accurate, up-to-date response.',
      ].join('\n');

      return {
        hasRealTimeData: true,
        enhancedQuery,
        sources: articles.map((a) => a?.url).filter(Boolean),
        timestamp: new Date().toISOString(),
      };
    } catch (error) {
      console.warn('Failed to fetch real-time data:', error?.message || error);
      return {
        hasRealTimeData: false,
        originalQuery: query,
        note: 'Could not fetch real-time data, providing response based on training data',
      };
    }
  }

  async fetchLatestNews(query) {
    if (typeof query !== 'string' || !query.trim()) {
      return { articles: [] };
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);

    try {
      const response = await fetch(
        `${this.newsAPIEndpoint}?query=${encodeURIComponent(query)}`,
        { signal: controller.signal }
      );

      if (!response.ok) {
        return { articles: [] };
      }

      const contentType = response.headers.get('content-type') || '';
      if (!contentType.toLowerCase().includes('application/json')) {
        return { articles: [] };
      }

      const data = await response.json();
      return data && typeof data === 'object' ? data : { articles: [] };
    } catch (error) {
      console.warn('News fetch unavailable:', error?.message || error);
      return { articles: [] };
    } finally {
      clearTimeout(timeoutId);
    }
  }
}

export default NewsEnabledAI;
