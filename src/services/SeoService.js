'use strict';

const { absoluteUrl } = require('../core/helpers');

function organizationSchema(req, siteSettings) {
  const siteUrl = absoluteUrl(req, '/');
  return {
    '@context': 'https://schema.org',
    '@type': 'NewsMediaOrganization',
    '@id': siteUrl + '#organization',
    name: siteSettings.site_name || 'WorldPulse News',
    alternateName: 'WorldPulse',
    url: siteUrl,
    logo: {
      '@type': 'ImageObject',
      url: absoluteUrl(req, '/assets/images/favicon.svg'),
    },
    slogan: siteSettings.site_tagline || 'The World, In Focus.',
    sameAs: [siteSettings.social_x, siteSettings.social_facebook, siteSettings.social_linkedin, siteSettings.social_youtube].filter(Boolean),
  };
}

function websiteSearchSchema(req, siteSettings) {
  const siteUrl = absoluteUrl(req, '/');
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': siteUrl + '#website',
    name: siteSettings.site_name || 'WorldPulse News',
    alternateName: 'WorldPulse',
    url: siteUrl,
    inLanguage: 'en',
    publisher: { '@id': siteUrl + '#organization' },
    potentialAction: {
      '@type': 'SearchAction',
      target: absoluteUrl(req, '/search?q={search_term_string}'),
      'query-input': 'required name=search_term_string',
    },
  };
}

function newsArticleSchema(req, article, siteSettings) {
  const siteUrl = absoluteUrl(req, '/');
  const url = absoluteUrl(req, '/article/' + article.slug);
  const imageUrl = article.featured_image
    ? (String(article.featured_image).startsWith('http') ? article.featured_image : absoluteUrl(req, article.featured_image))
    : absoluteUrl(req, '/assets/images/demo/diplomacy-summit.svg');

  return {
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    headline: article.title,
    description: article.meta_description || article.summary,
    image: [imageUrl],
    datePublished: new Date(article.published_at || article.created_at).toISOString(),
    dateModified: new Date(article.updated_at || article.published_at || article.created_at).toISOString(),
    author: [{ '@type': 'Person', name: article.author_name, url: absoluteUrl(req, '/author/' + article.author_slug) }],
    publisher: {
      '@type': 'NewsMediaOrganization',
      '@id': siteUrl + '#organization',
      name: siteSettings.site_name || 'WorldPulse News',
      url: siteUrl,
      logo: {
        '@type': 'ImageObject',
        url: absoluteUrl(req, '/assets/images/favicon.svg'),
      },
    },
    articleSection: article.category_name,
  };
}

function breadcrumbSchema(req, items) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: item.name,
      item: absoluteUrl(req, item.url),
    })),
  };
}

module.exports = { organizationSchema, websiteSearchSchema, newsArticleSchema, breadcrumbSchema };
