/**
 * IframeBridge — injects interaction script into parsed HTML,
 * loads it in an iframe, and mediates postMessage communication.
 */
class IframeBridge {
  /**
   * @param {HTMLIFrameElement} iframe
   * @param {function(msg: object): void} onMessage — called when iframe sends a message
   */
  constructor(iframe, onMessage) {
    this.iframe = iframe;
    this.onMessage = onMessage;
    this._blobUrl = null;
    this._messageHandler = (e) => {
      if (e.source === this.iframe.contentWindow) {
        onMessage(e.data);
      }
    };
    window.addEventListener('message', this._messageHandler);
  }

  destroy() {
    window.removeEventListener('message', this._messageHandler);
    if (this._blobUrl) URL.revokeObjectURL(this._blobUrl);
  }

  /** Load HTML content into the iframe with interaction scripts injected */
  load(html) {
    if (this._blobUrl) URL.revokeObjectURL(this._blobUrl);

    const injected = this._inject(html);
    const blob = new Blob([injected], { type: 'text/html; charset=utf-8' });
    this._blobUrl = URL.createObjectURL(blob);
    this.iframe.src = this._blobUrl;
  }

  /** Send a message to the iframe — targets blob: origin only */
  send(msg) {
    // blob: URLs have a unique opaque origin; '*' is safe here because
    // the iframe is sandboxed (no allow-same-origin) and the blob: origin
    // is unique per session and not accessible to third parties.
    // We additionally guard by checking the source on the receiving end.
    this.iframe.contentWindow?.postMessage(msg, '*');
  }

  /** Scroll to and highlight element by selector */
  scrollTo(selector) {
    this.send({ type: 'scrollTo', selector });
  }

  /** Deselect element by selector */
  deselect(selector) {
    this.send({ type: 'deselect', selector });
  }

  /** Clear all selections */
  clearAll() {
    this.send({ type: 'clearAll' });
  }

  _inject(html) {
    const script = `<script>
(function() {
  var selected = {};

  function getSelector(el) {
    if (!el || el.nodeType !== 1) return null;
    if (el === document.body) return 'body';
    var parts = [];
    var cur = el;
    while (cur && cur.nodeType === 1 && cur !== document.documentElement) {
      var part;
      if (cur.id) {
        part = '#' + CSS.escape(cur.id);
        parts.unshift(part);
        break;
      }
      var tag = cur.tagName.toLowerCase();
      var parent = cur.parentElement;
      if (parent) {
        var sameTag = Array.from(parent.children).filter(function(c){ return c.tagName === cur.tagName; });
        if (sameTag.length > 1) {
          part = tag + ':nth-of-type(' + (sameTag.indexOf(cur) + 1) + ')';
        } else {
          part = tag;
        }
      } else {
        part = tag;
      }
      parts.unshift(part);
      cur = cur.parentElement;
    }
    return parts.join(' > ');
  }

  // Generalized selector: tag + classes (matches ALL similar elements)
  function getGeneralSelector(el) {
    if (!el || el.nodeType !== 1) return null;
    if (el === document.body) return 'body';
    if (el.id) return '#' + CSS.escape(el.id);

    var tag = el.tagName.toLowerCase();
    var cls = '';
    if (el.className && typeof el.className === 'string') {
      var classes = el.className.trim().split(/\s+/)
        .filter(function(c) {
          // Skip utility/state classes, keep structural ones
          return c.length > 1 && !/^(active|open|closed|hover|focus|selected|disabled|hidden|visible|show|hide|is-|has-|js-)/.test(c);
        })
        .slice(0, 3);
      if (classes.length > 0) {
        cls = '.' + classes.map(function(c){ return CSS.escape(c); }).join('.');
      }
    }
    if (!cls) {
      // No useful classes — use specific selector as fallback
      return getSelector(el);
    }
    return tag + cls;
  }

  function getInfo(el) {
    var tag = el.tagName.toLowerCase();
    var id = el.id ? '#' + el.id : '';
    var cls = el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : '';
    var text = el.textContent.trim().replace(/\s+/g, ' ').substring(0, 60);
    return { tag: tag, id: id, cls: cls, text: text };
  }

  function markSelectedBySelector(selector, on) {
    try {
      var els = document.querySelectorAll(selector);
      els.forEach(function(el) { markSelected(el, on); });
    } catch(_) {}
  }

  function markSelected(el, on) {
    if (on) {
      el.setAttribute('data-obf-sel', '1');
      el.style.setProperty('outline', '2px solid #ef4444', 'important');
      el.style.setProperty('outline-offset', '2px', 'important');
      el.style.setProperty('box-shadow', 'inset 0 0 0 9999px rgba(239,68,68,0.08)', 'important');
    } else {
      el.removeAttribute('data-obf-sel');
      el.style.removeProperty('outline');
      el.style.removeProperty('outline-offset');
      el.style.removeProperty('box-shadow');
    }
  }

  var hovered = null;

  document.addEventListener('mouseover', function(e) {
    if (hovered && !hovered.getAttribute('data-obf-sel')) {
      hovered.style.removeProperty('outline');
      hovered.style.removeProperty('outline-offset');
      hovered.style.removeProperty('box-shadow');
    }
    hovered = e.target;
    if (hovered && !hovered.getAttribute('data-obf-sel')) {
      hovered.style.setProperty('outline', '2px solid #3b82f6', 'important');
      hovered.style.setProperty('outline-offset', '2px', 'important');
    }
    var generalSel = getGeneralSelector(hovered);
    var specificSel = getSelector(hovered);
    if (specificSel) {
      var matchCount = 0;
      try { matchCount = document.querySelectorAll(generalSel || specificSel).length; } catch(_) {}
      window.parent.postMessage({ type: 'hover', selector: specificSel, generalSelector: generalSel, info: getInfo(hovered), matchCount: matchCount }, '*');
    }
  }, true);

  document.addEventListener('mouseout', function(e) {
    if (e.target && !e.target.getAttribute('data-obf-sel')) {
      e.target.style.removeProperty('outline');
      e.target.style.removeProperty('outline-offset');
      e.target.style.removeProperty('box-shadow');
    }
  }, true);

  document.addEventListener('click', function(e) {
    e.preventDefault();
    e.stopPropagation();
    var el = e.target;
    var specificSel = getSelector(el);
    var generalSel = getGeneralSelector(el);
    var activeSel = generalSel || specificSel;
    if (!activeSel) return;

    var matchCount = 0;
    try { matchCount = document.querySelectorAll(activeSel).length; } catch(_) {}

    if (selected[activeSel]) {
      // Deselect all matching
      markSelectedBySelector(activeSel, false);
      delete selected[activeSel];
      window.parent.postMessage({ type: 'deselect', selector: activeSel, info: getInfo(el) }, '*');
    } else {
      // Select all matching
      markSelectedBySelector(activeSel, true);
      selected[activeSel] = true;
      window.parent.postMessage({ type: 'select', selector: activeSel, specificSelector: specificSel, info: getInfo(el), matchCount: matchCount }, '*');
    }
  }, true);

  window.addEventListener('message', function(e) {
    // Only accept messages from our direct parent window
    if (e.source !== window.parent) return;
    var data = e.data;
    if (!data || !data.type) return;

    if (data.type === 'scrollTo') {
      try {
        var el = document.querySelector(data.selector);
        if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
      } catch(_) {}
    }

    if (data.type === 'deselect') {
      try {
        markSelectedBySelector(data.selector, false);
        delete selected[data.selector];
      } catch(_) {}
    }

    if (data.type === 'clearAll') {
      document.querySelectorAll('[data-obf-sel]').forEach(function(el) { markSelected(el, false); });
      selected = {};
    }
  });
})();
<\/script>`;

    // Inject before </body> if present, otherwise append
    if (/<\/body>/i.test(html)) {
      return html.replace(/<\/body>/i, script + '</body>');
    }
    return html + script;
  }
}
