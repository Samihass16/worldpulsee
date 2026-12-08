'use strict';

async function getText(url, headers = {}, timeoutMs = 12000) {
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json, application/xml, application/rss+xml, text/xml;q=0.9, */*;q=0.8',
      'User-Agent': 'WorldPulseNews/2.0 (+https://worldpulsenews.example)',
      ...headers,
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`API returned HTTP ${res.status}`);
  }
  return res.text();
}

async function getMultiText(urlMap, timeoutMs = 12000) {
  const entries = Object.entries(urlMap || {});
  const settled = await Promise.allSettled(
    entries.map(async ([key, url]) => {
      const text = await getText(url, {}, timeoutMs);
      return [key, text];
    })
  );
  const out = {};
  for (let i = 0; i < entries.length; i++) {
    const key = entries[i][0];
    const r = settled[i];
    out[key] = r.status === 'fulfilled' ? r.value[1] : '';
  }
  return out;
}

async function getJson(url, headers = {}, timeoutMs = 10000) {
  const text = await getText(url, { Accept: 'application/json', ...headers }, timeoutMs);
  return JSON.parse(text);
}

async function postJson(url, payload, headers = {}, timeoutMs = 25000) {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...headers,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch (_) {}
  if (!res.ok) {
    const errMsg = parsed?.error?.message || parsed?.message || text;
    throw new Error(`API returned HTTP ${res.status}: ${String(errMsg).slice(0, 220)}`);
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('API returned invalid JSON payload.');
  }
  return parsed;
}

module.exports = { getText, getMultiText, getJson, postJson };
