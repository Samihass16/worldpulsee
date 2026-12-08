/**
 * WorldPulse News — Frontend Interactions
 * - Theme toggle (keyboard accessible, localStorage + OS preference)
 * - Live search suggestions
 * - Article reading progress indicator
 * - Newsletter AJAX submission
 * - Copy article link helper
 */
(function () {
  'use strict';

  var STORAGE_KEY = 'wpn_theme';

  // Mark document ready for smooth transitions on subsequent toggles
  window.addEventListener('DOMContentLoaded', function () {
    requestAnimationFrame(function () {
      document.documentElement.classList.add('wpn-theme-ready');
    });

    initThemeToggle();
    initReadingProgress();
    initSearchSuggestions();
    initNewsletterForm();
    initCopyButtons();
  });

  function getCurrentTheme() {
    return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  }

  function applyTheme(theme, persist) {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.style.colorScheme = theme;
    if (persist) {
      try {
        localStorage.setItem(STORAGE_KEY, theme);
      } catch (e) {}
    }
    var btns = document.querySelectorAll('[data-theme-toggle]');
    btns.forEach(function (btn) {
      var nextLabel = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
      btn.setAttribute('aria-label', nextLabel);
      btn.setAttribute('title', nextLabel);
      btn.setAttribute('aria-pressed', theme === 'dark' ? 'true' : 'false');
    });
  }

  function initThemeToggle() {
    var btns = document.querySelectorAll('[data-theme-toggle]');
    applyTheme(getCurrentTheme(), false);

    btns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var next = getCurrentTheme() === 'dark' ? 'light' : 'dark';
        applyTheme(next, true);
      });
    });

    // Listen for OS color-scheme changes if user has not manually chosen
    if (window.matchMedia) {
      var mq = window.matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener('change', function (e) {
        var saved = null;
        try { saved = localStorage.getItem(STORAGE_KEY); } catch (err) {}
        if (!saved) {
          applyTheme(e.matches ? 'dark' : 'light', false);
        }
      });
    }
  }

  function initReadingProgress() {
    var bar = document.getElementById('wpnReadingProgress');
    var articleBody = document.getElementById('wpnArticleContent');
    if (!bar || !articleBody) return;

    function updateProgress() {
      var rect = articleBody.getBoundingClientRect();
      var total = articleBody.offsetHeight - window.innerHeight * 0.55;
      var scrolled = -rect.top + window.innerHeight * 0.15;
      var pct = total > 0 ? Math.max(0, Math.min(100, (scrolled / total) * 100)) : 0;
      bar.style.width = pct.toFixed(1) + '%';
    }

    window.addEventListener('scroll', updateProgress, { passive: true });
    updateProgress();
  }

  function initSearchSuggestions() {
    var input = document.getElementById('wpnHeaderSearchInput');
    var box = document.getElementById('wpnSearchSuggest');
    if (!input || !box) return;

    var timer = null;

    input.addEventListener('input', function () {
      var q = input.value.trim();
      clearTimeout(timer);
      if (q.length < 2) {
        box.classList.remove('show');
        box.innerHTML = '';
        return;
      }

      timer = setTimeout(function () {
        fetch('/api/search-suggest?q=' + encodeURIComponent(q), {
          headers: { 'Accept': 'application/json' }
        })
          .then(function (r) { return r.json(); })
          .then(function (data) {
            var items = data.suggestions || [];
            if (!items.length) {
              box.classList.remove('show');
              box.innerHTML = '';
              return;
            }
            box.innerHTML = items.map(function (item) {
              var title = escapeHtml(item.title);
              var cat = escapeHtml(item.category_name || '');
              var href = '/article/' + encodeURIComponent(item.slug);
              return '<a class="wpn-suggest-item" href="' + href + '">'
                + '<div class="fw-semibold">' + title + '</div>'
                + '<div class="small text-muted">' + cat + '</div>'
                + '</a>';
            }).join('');
            box.classList.add('show');
          })
          .catch(function () {
            box.classList.remove('show');
          });
      }, 220);
    });

    document.addEventListener('click', function (e) {
      if (!box.contains(e.target) && e.target !== input) {
        box.classList.remove('show');
      }
    });

    input.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        box.classList.remove('show');
      }
    });
  }

  function initNewsletterForm() {
    var form = document.getElementById('wpnNewsletterForm');
    if (!form) return;

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var feedback = document.getElementById('wpnNewsletterFeedback');
      var submitBtn = form.querySelector('button[type="submit"]');
      if (submitBtn) submitBtn.disabled = true;

      var formData = new FormData(form);
      fetch(form.getAttribute('action') || '/newsletter/subscribe', {
        method: 'POST',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          'Accept': 'application/json'
        },
        body: formData
      })
        .then(function (r) { return r.json(); })
        .then(function (data) {
          if (feedback) {
            feedback.className = 'mt-2 small fw-semibold ' + (data.ok ? 'text-success' : 'text-danger');
            feedback.textContent = data.message || 'Subscription updated.';
          }
          if (data.ok) {
            form.reset();
          }
        })
        .catch(function () {
          if (feedback) {
            feedback.className = 'mt-2 small text-danger';
            feedback.textContent = 'Unable to process subscription right now. Please try again.';
          }
        })
        .finally(function () {
          if (submitBtn) submitBtn.disabled = false;
        });
    });
  }

  function initCopyButtons() {
    document.querySelectorAll('[data-copy-url]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var url = btn.getAttribute('data-copy-url') || window.location.href;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(url).then(function () {
            var orig = btn.innerHTML;
            btn.innerHTML = '<i class="bi bi-check2"></i> Copied';
            setTimeout(function () { btn.innerHTML = orig; }, 1800);
          });
        }
      });
    });
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, function (s) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[s];
    });
  }
})();
