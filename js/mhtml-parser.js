/**
 * MHTMLParser — parses .mhtml files, inlines all resources as data: URLs.
 *
 * Handles Chrome/Blink MHTML quirks:
 *  - CSS parts referenced via cid: scheme (no Content-ID on CSS parts)
 *  - QP-encoded UTF-8 text (HTML, CSS, SVG)
 *  - SVG as image/svg+xml with QP encoding
 *  - Base64 binary images (JPEG, PNG, WEBP, etc.)
 */
class MHTMLParser {
  constructor() {
    this.resources = new Map(); // url/cid → dataUrl string OR {type, content} for text
    this.htmlContent = '';
    this.cssBlocks = [];   // ordered array of decoded CSS strings (for cid: fallback)
    this.title = '';
  }

  /** @param {string} raw — full text content of the .mhtml file (read as UTF-8) */
  parse(raw) {
    const text = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

    const firstBlank = text.indexOf('\n\n');
    if (firstBlank === -1) { this.htmlContent = raw; return raw; }

    const outerHeaders = this._parseHeaders(text.substring(0, firstBlank));
    const body = text.substring(firstBlank + 2);

    const ct = outerHeaders['content-type'] || '';
    const boundaryMatch = ct.match(/boundary="([^"]+)"/i) || ct.match(/boundary=([^\s;]+)/i);
    if (!boundaryMatch) {
      this.htmlContent = raw;
      return raw;
    }
    const boundary = boundaryMatch[1];
    this.title = outerHeaders['subject'] || '';

    const delimiter = '\n--' + boundary;
    const parts = body.split(delimiter);

    for (const part of parts) {
      const clean = part.startsWith('--') ? part.substring(2) : part;
      if (clean.trim() === '' || clean.trim() === '--') continue;
      this._parsePart(clean);
    }

    return this._buildHTML();
  }

  // ─── Part parsing ────────────────────────────────────────────────────────

  _parsePart(partText) {
    const sepIdx = partText.indexOf('\n\n');
    if (sepIdx === -1) return;

    const headerStr = partText.substring(0, sepIdx);
    let bodyStr = partText.substring(sepIdx + 2);
    if (bodyStr.endsWith('\n')) bodyStr = bodyStr.slice(0, -1);

    const headers = this._parseHeaders(headerStr);
    const rawCT = headers['content-type'] || '';
    const contentType = rawCT.split(';')[0].trim().toLowerCase();
    const contentLocation = (headers['content-location'] || '').trim();
    const contentId = (headers['content-id'] || '').replace(/^<|>$/g, '').trim();
    const encoding = (headers['content-transfer-encoding'] || '').trim().toLowerCase();
    const isBinary = (encoding === 'base64');
    const isTextEncoded = (encoding === 'quoted-printable' || encoding === '7bit' || encoding === '8bit' || encoding === '');

    // ── Decode body ──
    let decoded;
    if (isBinary) {
      // Strip whitespace from base64
      decoded = bodyStr.replace(/\s+/g, '');
    } else if (encoding === 'quoted-printable') {
      decoded = this._decodeQP(bodyStr);
    } else {
      decoded = bodyStr;
    }

    // ── Route by content-type ──
    if (contentType === 'text/html') {
      // Take the FIRST (main) HTML part only
      if (!this.htmlContent) this.htmlContent = decoded;
      if (contentLocation) this.resources.set(contentLocation, { type: contentType, content: decoded });
      if (contentId) this.resources.set('cid:' + contentId, { type: contentType, content: decoded });
      return;
    }

    if (contentType === 'text/css') {
      this.cssBlocks.push(decoded);
      const key = `__css_${this.cssBlocks.length - 1}__`;
      if (contentLocation) {
        this.resources.set(contentLocation, { type: contentType, content: decoded, _cssIdx: this.cssBlocks.length - 1 });
        this._storeVariants(contentLocation, { type: contentType, content: decoded, _cssIdx: this.cssBlocks.length - 1 });
      }
      if (contentId) {
        this.resources.set('cid:' + contentId, { type: contentType, content: decoded });
      }
      return;
    }

    if (contentType === 'application/javascript' || contentType === 'application/x-javascript' || contentType === 'text/javascript') {
      if (contentLocation) this.resources.set(contentLocation, { type: contentType, content: decoded });
      return;
    }

    // ── Image / binary resources ──
    let dataUrl;
    if (isBinary) {
      dataUrl = `data:${contentType};base64,${decoded}`;
    } else {
      // Text-based image (SVG, etc.) or other text resource encoded as QP/7bit
      dataUrl = `data:${contentType},` + encodeURIComponent(decoded);
    }

    if (contentLocation) {
      this.resources.set(contentLocation, dataUrl);
      this._storeVariants(contentLocation, dataUrl);
    }
    if (contentId) {
      this.resources.set('cid:' + contentId, dataUrl);
    }
  }

  // ─── HTML post-processing ─────────────────────────────────────────────────

  _buildHTML() {
    let html = this.htmlContent;
    if (!html) return '';

    // 1. Replace <link rel="stylesheet"> — inline CSS
    html = this._inlineStylesheets(html);

    // 2. Replace src/srcset on images and other media
    html = this._replaceMediaSrc(html);

    // 3. Replace url() inside inline styles
    html = this._replaceInlineStyleUrls(html);

    // 4. Replace inline <style> blocks — patch url() inside CSS
    html = this._replaceStyleBlockUrls(html);

    // 5. Remove external resource hints that would cause browser to fetch
    html = this._removeExternalFetches(html);

    return html;
  }

  _inlineStylesheets(html) {
    // Track which cid: CSS indices we've consumed in document order
    let cidCssIdx = 0;

    html = html.replace(/<link([^>]*?)>/gi, (match, attrs) => {
      const isCSS = /rel=["']stylesheet["']/i.test(attrs) || /type=["']text\/css["']/i.test(attrs);
      if (!isCSS) return match;

      const hrefMatch = attrs.match(/href=["']([^"']+)["']/i);
      if (!hrefMatch) return match;
      const href = hrefMatch[1].trim();

      // cid: reference — Chrome doesn't add Content-ID to CSS parts,
      // so consume cssBlocks in order
      if (href.startsWith('cid:')) {
        const res = this.resources.get(href);
        if (res && res.content) {
          return `<style>${this._replaceResourcesInCSS(res.content)}</style>`;
        }
        // Fallback: consume next cssBlock in order
        if (cidCssIdx < this.cssBlocks.length) {
          const css = this._replaceResourcesInCSS(this.cssBlocks[cidCssIdx++]);
          return `<style>${css}</style>`;
        }
        return ''; // remove unresolvable link
      }

      // Regular URL reference
      const res = this._findResource(href);
      if (res && typeof res === 'object' && res.content) {
        return `<style>${this._replaceResourcesInCSS(res.content)}</style>`;
      }
      // Unresolved — remove to avoid external fetch
      return '';
    });

    return html;
  }

  _replaceMediaSrc(html) {
    // src="..."
    html = html.replace(/\bsrc=["']([^"']+)["']/gi, (match, url) => {
      const r = this._findResource(url);
      if (r && typeof r === 'string') return `src="${r}"`;
      return match;
    });

    // srcset="..."
    html = html.replace(/\bsrcset=["']([^"']+)["']/gi, (match, srcset) => {
      const replaced = srcset.replace(/([^\s,]+)(\s[^,]*)?/g, (m, url, rest) => {
        const r = this._findResource(url.trim());
        return r && typeof r === 'string' ? r + (rest || '') : m;
      });
      return `srcset="${replaced}"`;
    });

    // data-src / data-lazy-src (lazy-load fallback)
    html = html.replace(/\bdata-src=["']([^"']+)["']/gi, (match, url) => {
      const r = this._findResource(url);
      if (r && typeof r === 'string') return `data-src="${r}"`;
      return match;
    });

    return html;
  }

  _replaceInlineStyleUrls(html) {
    return html.replace(/(<[^>]+\bstyle=["'][^"']*url\()[^)]*(\)[^"']*["'][^>]*>)/gi,
      (wholeTag) => wholeTag.replace(/url\(["']?([^"')]+)["']?\)/gi, (m, url) => {
        const r = this._findResource(url);
        return r && typeof r === 'string' ? `url("${r}")` : m;
      })
    );
  }

  _replaceStyleBlockUrls(html) {
    return html.replace(/(<style[^>]*>)([\s\S]*?)(<\/style>)/gi, (_, open, css, close) => {
      return open + this._replaceResourcesInCSS(css) + close;
    });
  }

  _removeExternalFetches(html) {
    // Remove embedded <iframe src="cid:..."> (e.g., reCAPTCHA frames)
    html = html.replace(/<iframe[^>]+src=["']cid:[^"']+["'][^>]*>[\s\S]*?<\/iframe>/gi, '');
    html = html.replace(/<iframe[^>]+src=["']cid:[^"']+["'][^>]*\/>/gi, '');

    // Remove ALL external <script src="..."> — no external JS allowed
    html = html.replace(/<script[^>]+\bsrc=["'][^"']*["'][^>]*>[\s\S]*?<\/script>/gi, '');

    // Remove inline analytics scripts (GTM, GA, Yandex Metrika, etc.)
    html = html.replace(/<script[^>]*>[\s\S]*?(googletagmanager|google-analytics|gtag\(|gtm\.js|ya\.metrika|mc\.yandex|metrika|pixel|analytics|fbq\(|_gaq|dataLayer)[\s\S]*?<\/script>/gi, '<!-- [analytics removed] -->');

    // Remove <noscript> iframes used by GTM / tracking
    html = html.replace(/<noscript>[\s\S]*?<\/noscript>/gi, '');

    // Remove <link rel="preconnect|dns-prefetch"> — leaks hostnames
    html = html.replace(/<link[^>]+rel=["'](preconnect|dns-prefetch|prefetch|preload)[^"']*["'][^>]*>/gi, '');

    // Remove <meta http-equiv="refresh"> redirects
    html = html.replace(/<meta[^>]+http-equiv=["']refresh["'][^>]*>/gi, '');

    // Replace external img src that couldn't be inlined with a tiny transparent SVG
    const blankSvg = `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1' height='1'%3E%3C/svg%3E`;
    html = html.replace(/(<img[^>]*)\bsrc=["']https?:\/\/[^"']+["']([^>]*>)/gi,
      (_, before, after) => `${before}src="${blankSvg}"${after}`);

    // Remove external <source src|srcset>
    html = html.replace(/\bsrcset=["'][^"']*https?:\/\/[^"']*["']/gi, 'srcset=""');

    // Remove window.location / document.referrer leakage via inline onclick/href
    html = html.replace(/\bon\w+=["'][^"']*["']/gi, '');

    return html;
  }

  // ─── CSS URL replacement ──────────────────────────────────────────────────

  _replaceResourcesInCSS(css) {
    return css.replace(/url\(["']?([^"')]+)["']?\)/gi, (match, url) => {
      if (!url || url.startsWith('data:')) return match;
      const r = this._findResource(url.trim());
      return r && typeof r === 'string' ? `url("${r}")` : match;
    });
  }

  // ─── Resource lookup ──────────────────────────────────────────────────────

  _findResource(url) {
    if (!url) return null;
    const t = url.trim();
    if (t.startsWith('data:') || t.startsWith('#') || t.startsWith('javascript:') || t === '') return null;

    if (this.resources.has(t)) return this.resources.get(t);

    for (const [key, value] of this.resources.entries()) {
      if (typeof key !== 'string') continue;
      // Exact after stripping query/hash
      const kClean = key.split('?')[0].split('#')[0];
      const tClean = t.split('?')[0].split('#')[0];
      if (kClean === tClean) return value;

      // Filename match (last path segment, no query)
      const kFile = kClean.split('/').pop();
      const tFile = tClean.split('/').pop();
      if (kFile && tFile && kFile === tFile && kFile.includes('.')) return value;
    }
    return null;
  }

  _storeVariants(url, value) {
    try {
      const u = new URL(url);
      // Without query string
      const noQuery = u.origin + u.pathname;
      if (noQuery !== url) this.resources.set(noQuery, value);
    } catch (_) {}
  }

  // ─── Headers parser ───────────────────────────────────────────────────────

  _parseHeaders(str) {
    const headers = {};
    const unfolded = str.replace(/\n[ \t]+/g, ' ');
    for (const line of unfolded.split('\n')) {
      const idx = line.indexOf(':');
      if (idx === -1) continue;
      const key = line.substring(0, idx).trim().toLowerCase();
      const val = line.substring(idx + 1).trim();
      if (key) headers[key] = val;
    }
    return headers;
  }

  // ─── QP decoder (UTF-8 aware) ─────────────────────────────────────────────

  _decodeQP(str) {
    // Remove soft line breaks
    const joined = str.replace(/=\r?\n/g, '');
    // Decode =XX sequences to raw byte values
    const raw = joined.replace(/=([0-9A-Fa-f]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    // Re-interpret byte string as UTF-8
    try {
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i) & 0xFF;
      return new TextDecoder('utf-8').decode(bytes);
    } catch (_) {
      return raw;
    }
  }

  // Legacy alias kept for compatibility
  parseHeaders(str) { return this._parseHeaders(str); }
}
