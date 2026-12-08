'use strict';

const config = require('../config');
const Advertisement = require('../models/Advertisement');
const SiteSetting = require('../models/SiteSetting');
const { e } = require('../core/helpers');

async function getPublisherId() {
  const fromSetting = await SiteSetting.get('adsense_publisher_id', '');
  return (fromSetting || config.adsensePublisherId || '').trim();
}

async function renderSlot(slotKey, extraClass = '') {
  const ad = await Advertisement.bySlot(slotKey);
  if (!ad || !ad.is_enabled) return '';

  const pubId = await getPublisherId();
  let innerHtml = '';

  if (ad.ad_type === 'adsense') {
    if (ad.ad_code && ad.ad_code.trim()) {
      innerHtml = ad.ad_code.trim();
    } else if (pubId) {
      // Automatic responsive Google AdSense display unit driven solely by Publisher ID
      innerHtml = `<ins class="adsbygoogle" style="display:block;width:100%;" data-ad-client="${e(pubId)}" data-ad-format="auto" data-full-width-responsive="true"></ins>`
        + `<script>(adsbygoogle = window.adsbygoogle || []).push({});</script>`;
    } else {
      // AdSense not configured yet -> render nothing (no placeholder boxes)
      return '';
    }
  } else if (ad.ad_type === 'custom_html' && ad.ad_code && ad.ad_code.trim()) {
    innerHtml = ad.ad_code.trim();
  } else {
    return '';
  }

  const visibility = [];
  if (!ad.show_desktop) visibility.push('d-lg-none');
  if (!ad.show_mobile) visibility.push('d-none d-lg-flex');
  const visClass = visibility.join(' ');

  const minHDesktop = Math.max(50, Number(ad.min_height_desktop || 90));
  const minHMobile = Math.max(50, Number(ad.min_height_mobile || 100));

  return `<aside class="wpn-ad-slot ${e(extraClass)} ${e(visClass)}" aria-label="Advertisement" style="--ad-min-desktop:${minHDesktop}px;--ad-min-mobile:${minHMobile}px;">`
    + `<div class="wpn-ad-label">Advertisement</div>`
    + `<div class="wpn-ad-frame">${innerHtml}</div>`
    + `</aside>`;
}

async function renderAllMap() {
  const all = await Advertisement.all();
  const map = {};
  for (const ad of all) {
    map[ad.slot_key] = await renderSlot(
      ad.slot_key,
      ad.slot_key === 'homepage_top' ? 'mt-0 mb-4' : ad.slot_key === 'category_top' ? 'mb-4' : ''
    );
  }
  return map;
}

module.exports = { getPublisherId, renderSlot, renderAllMap };
