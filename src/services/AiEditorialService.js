'use strict';

const config = require('../config');
const httpClient = require('./news/httpClient');
const { e, formatDate, truncateText } = require('../core/helpers');

class AiEditorialService {
  async draftFromSource(story, availableCategories) {
    const { provider, apiKey, model } = config.ai;
    const categoryList = (availableCategories || []).map((c) => c.slug).join(', ');

    if (apiKey) {
      try {
        return await this.callAiApi(provider, apiKey, model, story, categoryList);
      } catch (err) {
        const fb = this.structuredGroundedFallback(story);
        fb.ai_mode = 'fallback_after_error';
        fb.ai_error = err.message;
        return fb;
      }
    }

    const draft = this.structuredGroundedFallback(story);
    draft.ai_mode = 'grounded_template';
    return draft;
  }

  async callAiApi(provider, apiKey, model, story, categoryList) {
    const systemPrompt = `You are a senior international news desk assistant for WorldPulse News ("The World. In Focus.").
STRICT JOURNALISTIC RULES:
1. Base your draft EXCLUSIVELY on the verified source metadata provided below.
2. NEVER invent quotations, statistics, dates, named officials, or unverified facts.
3. If the story appears to be breaking or developing with limited details, explicitly note what remains unconfirmed and mark is_developing=true.
4. Write in crisp, neutral, Reuters/BBC-style international English.
5. Return valid JSON ONLY with keys: title, subtitle, summary, category_slug (one of: ${categoryList}), is_developing (boolean), body_html (clean <p>, <h2>, <ul> HTML paragraphs).`;

    const userPrompt = JSON.stringify({
      source_headline: story.title || '',
      source_description: story.description || '',
      source_publisher: story.source_publisher || '',
      source_url: story.url || '',
      published_at: story.published_at || '',
      category_hint: story.category_hint || 'international',
    });

    let rawText = '';

    if (provider === 'gemini') {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model || 'gemini-2.0-flash')}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await httpClient.postJson(endpoint, {
        contents: [{ parts: [{ text: `${systemPrompt}\n\nSOURCE DATA:\n${userPrompt}` }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.3 },
      });
      rawText = res?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    } else if (provider === 'anthropic') {
      const res = await httpClient.postJson(
        'https://api.anthropic.com/v1/messages',
        {
          model: model || 'claude-3-5-sonnet-latest',
          max_tokens: 1400,
          system: systemPrompt,
          messages: [{ role: 'user', content: userPrompt }],
        },
        { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }
      );
      rawText = res?.content?.[0]?.text || '';
    } else {
      const res = await httpClient.postJson(
        'https://api.openai.com/v1/chat/completions',
        {
          model: model || 'gpt-4o-mini',
          temperature: 0.3,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        },
        { Authorization: `Bearer ${apiKey}` }
      );
      rawText = res?.choices?.[0]?.message?.content || '';
    }

    let parsed = null;
    try {
      parsed = JSON.parse(String(rawText).trim());
    } catch (_) {}

    if (!parsed || !parsed.title || !parsed.body_html) {
      return this.structuredGroundedFallback(story);
    }
    parsed.ai_mode = `live_api_${provider}`;
    return parsed;
  }

  structuredGroundedFallback(story) {
    const title = String(story.title || 'Developing International Report').trim();
    const publisher = String(story.source_publisher || 'Verified Wire Source').trim();
    const desc = String(story.description || 'Initial wire notice received via news discovery pipeline.').trim();
    const sourceUrl = String(story.url || '').trim();
    const publishedAt = formatDate(story.published_at, true);
    const hint = String(story.category_hint || 'international').toLowerCase();
    const categorySlug = ['international', 'sports', 'technology', 'general', 'breaking-news'].includes(hint) ? hint : 'international';

    const bodyHtml = `<p><strong>Editorial Review Draft — Developing Report:</strong> Initial reporting surfaced by <strong>${e(publisher)}</strong> (${e(publishedAt)}) indicates developments regarding: ${e(title)}.</p>
<p>${e(desc)}</p>
<h2>Verified Source Summary</h2>
<ul>
  <li><strong>Originating Publisher:</strong> ${e(publisher)}</li>
  <li><strong>Reference Link:</strong> <a href="${e(sourceUrl)}" target="_blank" rel="noopener noreferrer">${e(sourceUrl)}</a></li>
  <li><strong>Verification Status:</strong> Pending full editorial review and independent corroboration before publication.</li>
</ul>
<h2>Editorial Desk Notes</h2>
<p><em>Editor action required:</em> Expand this draft with verified background context, regional impact, and direct attribution before changing the article status from <strong>Pending Review</strong> to <strong>Published</strong>. Per WorldPulse News editorial standards, no unverified quotes or figures have been added.</p>`;

    return {
      title,
      subtitle: `Developing story flagged via ${publisher} — awaiting editorial verification`,
      summary: truncateText(desc || title, 180),
      category_slug: categorySlug,
      is_developing: true,
      body_html: bodyHtml,
    };
  }
}

module.exports = AiEditorialService;
