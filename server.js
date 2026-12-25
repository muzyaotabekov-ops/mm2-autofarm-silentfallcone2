
/**
 * MM2 AutoFarm — Roblox API Server
 * Node.js 20+
 */

'use strict';

const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

const app = express();
const PORT = process.env.PORT || 3000;

app.disable('x-powered-by');

app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false
}));

app.use(express.json({ limit: '32kb' }));

app.use('/api/', rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: {
    error: 'Слишком много запросов. Попробуй через минуту.'
  }
}));

async function fetchRoblox(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);

  try {
    const response = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'MM2-AutoFarm/1.0'
      },
      signal: controller.signal
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      const error = new Error(
        response.status === 429
          ? 'Roblox временно ограничил запросы.'
          : `Ошибка Roblox API: ${response.status}`
      );
      error.status = response.status === 429 ? 429 : 502;
      throw error;
    }

    return data;
  } catch (error) {
    if (error.name === 'AbortError') {
      const timeoutError = new Error('Roblox не ответил вовремя.');
      timeoutError.status = 504;
      throw timeoutError;
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    service: 'MM2 AutoFarm API'
  });
});

app.get('/api/roblox/search', async (req, res) => {
  res.set('Cache-Control', 'no-store');

  const keyword = typeof req.query.keyword === 'string'
    ? req.query.keyword.trim()
    : '';

  if (keyword.length < 3 || keyword.length > 40) {
    return res.status(400).json({
      error: 'Ник должен содержать от 3 до 40 символов.'
    });
  }

  if (!/^[\p{L}\p{N}_ ]+$/u.test(keyword)) {
    return res.status(400).json({
      error: 'Недопустимые символы в нике.'
    });
  }

  try {
    const searchUrl = new URL(
      'https://users.roblox.com/v1/users/search'
    );

    searchUrl.searchParams.set('keyword', keyword);
    searchUrl.searchParams.set('limit', '10');

    const searchData = await fetchRoblox(searchUrl);

    const users = (Array.isArray(searchData.data)
      ? searchData.data
      : []
    ).filter(user =>
      Number.isSafeInteger(user.id) &&
      typeof user.name === 'string'
    ).slice(0, 10);

    if (!users.length) {
      return res.json({ data: [] });
    }

    const thumbnailUrl = new URL(
      'https://thumbnails.roblox.com/v1/users/avatar-headshot'
    );

    thumbnailUrl.searchParams.set(
      'userIds',
      users.map(user => user.id).join(',')
    );

    thumbnailUrl.searchParams.set('size', '150x150');
    thumbnailUrl.searchParams.set('format', 'Png');
    thumbnailUrl.searchParams.set('isCircular', 'false');

    let thumbnails = [];

    try {
      const thumbnailData = await fetchRoblox(thumbnailUrl);
      thumbnails = Array.isArray(thumbnailData.data)
        ? thumbnailData.data
        : [];
    } catch (error) {
      console.warn('Avatar service:', error.message);
    }

    const avatars = new Map(
      thumbnails
        .filter(item =>
          Number.isSafeInteger(item.targetId) &&
          typeof item.imageUrl === 'string'
        )
        .map(item => [item.targetId, item.imageUrl])
    );

    const result = users.map(user => ({
      id: user.id,
      name: user.name,
      displayName: user.displayName || user.name,
      avatarUrl: avatars.get(user.id) || null,
      profileUrl:
        `https://www.roblox.com/users/${user.id}/profile`
    }));

    return res.json({ data: result });

  } catch (error) {
    console.error('Roblox search error:', error.message);

    return res.status(error.status || 502).json({
      error: error.message || 'Не удалось подключиться к Roblox.'
    });
  }
});

// Главная страница приложения
app.use(express.static(__dirname, {
  index: 'index.html'
}));

app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({
      error: 'API-маршрут не найден.'
    });
  }

  res.status(404).send('Страница не найдена.');
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`MM2 AutoFarm запущен на порту ${PORT}`);
});
