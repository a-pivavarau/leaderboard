/**
 * Obfuscator — applies obfuscation to a parsed HTML document.
 * Works on a DOMParser Document instance.
 */
class Obfuscator {
  constructor() {
    this._nameCounters = {};  // per-selector counter so same name repeats consistently
  }

  /**
   * @param {string} html — original HTML
   * @param {Array<{selector, mode}>} items
   * @param {{stripLinks?: boolean, keywords?: string[], replacement?: string}} [globalSettings]
   * @returns {string} obfuscated HTML
   */
  obfuscate(html, items, globalSettings = {}) {
    this._nameCounters = {};
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');

    for (const item of items) {
      let els;
      try { els = doc.querySelectorAll(item.selector); } catch (_) { continue; }
      els.forEach(el => this._obfuscateEl(el, item.mode || 'lorem'));
    }

    if (globalSettings.stripLinks) {
      this._globalStripLinks(doc);
    }

    const keywords = (globalSettings.keywords || []).filter(k => k.trim());
    if (keywords.length > 0) {
      this._globalReplaceKeywords(doc, keywords, globalSettings.replacement ?? '***');
    }

    return '<!DOCTYPE html>\n' + doc.documentElement.outerHTML;
  }

  _obfuscateEl(el, mode) {
    const textModes = ['lorem', 'firstname', 'lastname', 'fullname', 'email', 'phone', 'number', 'date', 'all'];
    if (textModes.includes(mode)) {
      this._obfuscateText(el, mode === 'all' ? 'lorem' : mode);
    }
    if (mode === 'all' || mode === 'image') {
      this._obfuscateImages(el);
    }
    if (mode === 'all' || mode === 'link') {
      this._obfuscateLinks(el);
    }
  }

  // ─── Text obfuscation ────────────────────────────────────────────────────

  _obfuscateText(el, textMode) {
    this._walkTextNodes(el, textMode);
    const tag = el.tagName?.toLowerCase();
    if (tag === 'img') {
      if (el.hasAttribute('alt')) el.setAttribute('alt', this._generate(el.getAttribute('alt'), textMode));
      if (el.hasAttribute('title')) el.setAttribute('title', this._generate(el.getAttribute('title'), textMode));
    }
    if (tag === 'input' || tag === 'textarea') {
      if (el.hasAttribute('value')) el.setAttribute('value', this._generate(el.getAttribute('value'), textMode));
      if (el.hasAttribute('placeholder')) el.setAttribute('placeholder', this._generate(el.getAttribute('placeholder'), textMode));
    }
  }

  _walkTextNodes(el, textMode) {
    for (const node of Array.from(el.childNodes)) {
      if (node.nodeType === 3) {
        if (node.textContent.trim()) {
          node.textContent = this._generate(node.textContent, textMode);
        }
      } else if (node.nodeType === 1) {
        const tag = node.tagName?.toLowerCase();
        if (tag && !['script', 'style', 'code', 'pre'].includes(tag)) {
          this._walkTextNodes(node, textMode);
        }
      }
    }
  }

  /** Route to the appropriate generator */
  _generate(original, mode) {
    if (!original || !original.trim()) return original;
    switch (mode) {
      case 'firstname':  return this._fakeFirstName(original);
      case 'lastname':   return this._fakeLastName(original);
      case 'fullname':   return this._fakeFullName(original);
      case 'email':      return this._fakeEmail(original);
      case 'phone':      return this._fakePhone(original);
      case 'number':     return this._fakeNumber(original);
      case 'date':       return this._fakeDate(original);
      default:           return this._fakeLorem(original);
    }
  }

  // ─── Generators ──────────────────────────────────────────────────────────

  _fakeLorem(original) {
    const words = original.trim().split(/\s+/);
    const lorem = 'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt labore dolore magna aliqua enim minim veniam nostrud exercitation ullamco laboris aliquip commodo consequat'.split(' ');
    let i = 0;
    return words.map(w => {
      const l = lorem[i++ % lorem.length];
      if (w === w.toUpperCase() && w.length > 1) return l.toUpperCase();
      if (w[0] === w[0].toUpperCase()) return l[0].toUpperCase() + l.slice(1);
      return l;
    }).join(' ');
  }

  _fakeFirstName(original) {
    const names = ['Alex','Jordan','Morgan','Taylor','Casey','Riley','Avery','Parker','Quinn','Drew','Blake','Cameron','Sage','Reese','Finley','Dakota','Hayden','Emerson','Rowan','Skyler'];
    return this._pickByLength(names, original);
  }

  _fakeLastName(original) {
    const names = ['Smith','Johnson','Williams','Brown','Jones','Miller','Davis','Wilson','Moore','Taylor','Anderson','Thomas','Jackson','White','Harris','Martin','Garcia','Lee','Walker','Hall'];
    return this._pickByLength(names, original);
  }

  _fakeFullName(original) {
    // Preserve word count
    const words = original.trim().split(/\s+/);
    if (words.length === 1) return this._fakeFirstName(original);
    return this._fakeFirstName(words[0]) + ' ' + this._fakeLastName(words.slice(1).join(' '));
  }

  _fakeEmail(original) {
    const users = ['user','contact','info','hello','support','admin','team','mail'];
    const domains = ['example.com','sample.org','test.net','demo.io','placeholder.com'];
    const u = users[Math.floor(Math.random() * users.length)];
    const d = domains[Math.floor(Math.random() * domains.length)];
    const n = Math.floor(Math.random() * 999) + 1;
    return `${u}${n}@${d}`;
  }

  _fakePhone(original) {
    const rand = (n) => String(Math.floor(Math.random() * n)).padStart(String(n).length - 1, '0');
    // Detect format by looking at original
    if (/^\+/.test(original.trim())) return `+${rand(10000000000)}`;
    if (/^\(/.test(original.trim())) return `(${rand(900) + 100}) ${rand(1000)}-${rand(10000).padStart(4,'0')}`;
    return `${rand(900) + 100}-${rand(1000)}-${rand(10000).padStart(4,'0')}`;
  }

  _fakeNumber(original) {
    return original.replace(/\d+/g, (m) => String(Math.floor(Math.random() * Math.pow(10, m.length))).padStart(m.length, '0'));
  }

  _fakeDate(original) {
    const y = 2020 + Math.floor(Math.random() * 5);
    const m = String(Math.floor(Math.random() * 12) + 1).padStart(2, '0');
    const d = String(Math.floor(Math.random() * 28) + 1).padStart(2, '0');
    // Try to preserve original date format
    if (/\d{4}-\d{2}-\d{2}/.test(original)) return `${y}-${m}-${d}`;
    if (/\d{2}\/\d{2}\/\d{4}/.test(original)) return `${d}/${m}/${y}`;
    if (/\d{2}\.\d{2}\.\d{4}/.test(original)) return `${d}.${m}.${y}`;
    return `${d}.${m}.${y}`;
  }

  _pickByLength(arr, original) {
    // Deterministically pick based on original string hash so same text → same fake name
    let hash = 0;
    for (let i = 0; i < original.length; i++) hash = (hash * 31 + original.charCodeAt(i)) & 0xFFFFFF;
    return arr[hash % arr.length];
  }

  // ─── Image obfuscation ────────────────────────────────────────────────────

  _obfuscateImages(el) {
    const imgs = el.tagName?.toLowerCase() === 'img' ? [el] : Array.from(el.querySelectorAll('img'));
    imgs.forEach(img => {
      img.setAttribute('src', this._grayPlaceholder(img.getAttribute('width') || 300, img.getAttribute('height') || 200));
      img.removeAttribute('srcset');
      img.removeAttribute('data-src');
      img.removeAttribute('data-srcset');
    });
    this._walkInlineStyles(el);
    if (el.ownerDocument) {
      this._walkStyleTags(el.ownerDocument);
    }
  }

  // Regex matching any url(...) that references an image: http(s), relative path or data:image/... (including base64)
  get _imageUrlRe() {
    return /url\s*\(\s*["']?\s*(?:https?:\/\/[^"')]*|data:image\/[^"')]*|[^"')]*\.(?:png|jpe?g|gif|webp|svg|bmp|ico|avif|tiff?)(?:[?#][^"')"]*)?)\s*["']?\s*\)/gi;
  }

  _walkInlineStyles(el) {
    const placeholder = `url("${this._grayPlaceholder(300, 200)}")`;
    const processEl = (node) => {
      if (node.nodeType !== 1) return;
      const style = node.getAttribute?.('style');
      if (style) {
        const updated = this._replaceBackgroundImageUrls(style, placeholder);
        if (updated !== style) node.setAttribute('style', updated);
      }
      Array.from(node.children || []).forEach(processEl);
    };
    processEl(el);
  }

  _walkStyleTags(doc) {
    const placeholder = `url("${this._grayPlaceholder(300, 200)}")`;
    Array.from(doc.querySelectorAll('style')).forEach(styleEl => {
      if (!styleEl.textContent) return;
      const updated = this._replaceBackgroundImageUrls(styleEl.textContent, placeholder);
      if (updated !== styleEl.textContent) styleEl.textContent = updated;
    });
  }

  /**
   * Replaces image url() references inside CSS background / background-image / content declarations.
   * Handles http(s) URLs, relative paths with image extensions, and data:image/... base64 values.
   */
  _replaceBackgroundImageUrls(css, placeholder) {
    return css.replace(this._imageUrlRe, placeholder);
  }

  // ─── Global: strip all external links & navigations ──────────────────────

  _globalStripLinks(doc) {
    // <a href> — replace external URLs with #
    doc.querySelectorAll('a[href]').forEach(a => {
      const href = a.getAttribute('href') || '';
      if (/^https?:\/\//i.test(href) || (href && href !== '#' && !href.startsWith('#') && !href.startsWith('mailto:') && !href.startsWith('tel:'))) {
        a.setAttribute('href', '#');
      }
      a.removeAttribute('target');
    });

    // <form action> — block submission
    doc.querySelectorAll('form').forEach(form => {
      if (form.hasAttribute('action')) form.setAttribute('action', '#');
      form.setAttribute('onsubmit', 'return false;');
    });

    // <iframe src>, <frame src> — strip external src
    doc.querySelectorAll('iframe[src], frame[src]').forEach(f => {
      if (/^https?:\/\//i.test(f.getAttribute('src') || '')) f.removeAttribute('src');
    });

    // Inline event handlers that navigate
    const navEvents = ['onclick','onsubmit','onchange','onkeyup','onkeydown','onfocus',
                       'onblur','onmouseenter','onmouseleave','onmouseover','onmouseout',
                       'ontouchstart','ontouchend'];
    doc.querySelectorAll('*').forEach(el => {
      navEvents.forEach(ev => { if (el.hasAttribute(ev)) el.removeAttribute(ev); });
    });

    // data-href / data-url / data-link / data-action attributes
    doc.querySelectorAll('[data-href],[data-url],[data-link],[data-action]').forEach(el => {
      ['data-href','data-url','data-link','data-action'].forEach(attr => {
        if (el.hasAttribute(attr)) el.removeAttribute(attr);
      });
    });

    // <meta http-equiv="refresh"> — remove redirect
    doc.querySelectorAll('meta[http-equiv="refresh"]').forEach(m => m.remove());
  }

  // ─── Global: keyword replacement ──────────────────────────────────────────

  _globalReplaceKeywords(doc, keywords, replacement) {
    const escaped = keywords.map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const pattern = new RegExp(escaped.join('|'), 'gi');

    const walkNode = (node) => {
      if (node.nodeType === 3) {
        if (pattern.test(node.textContent)) {
          node.textContent = node.textContent.replace(pattern, replacement);
        }
        pattern.lastIndex = 0;
      } else if (node.nodeType === 1) {
        const tag = node.tagName?.toLowerCase();
        if (!['script', 'style'].includes(tag)) {
          Array.from(node.childNodes).forEach(walkNode);
        }
        // Replace in visible/meaningful attributes
        ['alt','title','placeholder','value','aria-label','aria-description',
         'data-text','data-content','data-value','data-title'].forEach(attr => {
          if (node.hasAttribute(attr)) {
            const v = node.getAttribute(attr);
            const updated = v.replace(pattern, replacement);
            if (updated !== v) node.setAttribute(attr, updated);
            pattern.lastIndex = 0;
          }
        });
        // Replace in href/src if they contain the keyword
        ['href','src','action'].forEach(attr => {
          if (node.hasAttribute(attr)) {
            const v = node.getAttribute(attr);
            const updated = v.replace(pattern, replacement);
            if (updated !== v) node.setAttribute(attr, updated);
            pattern.lastIndex = 0;
          }
        });
      }
    };

    walkNode(doc.body);

    // Also replace inside <style> tags (e.g. URLs, labels)
    doc.querySelectorAll('style').forEach(styleEl => {
      const updated = styleEl.textContent.replace(pattern, replacement);
      if (updated !== styleEl.textContent) styleEl.textContent = updated;
      pattern.lastIndex = 0;
    });
  }

  _obfuscateLinks(el) {
    const links = el.tagName?.toLowerCase() === 'a' ? [el] : Array.from(el.querySelectorAll('a'));
    links.forEach(a => { a.setAttribute('href', '#'); });
    [el, ...Array.from(el.querySelectorAll('*'))].forEach(node => {
      ['onclick', 'data-href', 'data-url', 'data-link'].forEach(attr => {
        if (node.hasAttribute?.(attr)) node.removeAttribute(attr);
      });
    });
  }

  _grayPlaceholder(w = 300, h = 200) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#cbd5e1"/><line x1="0" y1="0" x2="${w}" y2="${h}" stroke="#94a3b8" stroke-width="1"/><line x1="${w}" y1="0" x2="0" y2="${h}" stroke="#94a3b8" stroke-width="1"/></svg>`;
    return 'data:image/svg+xml;base64,' + btoa(svg);
  }
}
