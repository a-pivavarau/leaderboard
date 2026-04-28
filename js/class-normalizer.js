/**
 * ClassNormalizer — cleans up obfuscated/hashed CSS class names and removes
 * non-rendering attributes from the exported HTML.
 *
 * What it does:
 *  1. Strips hash suffixes from class names:  someclass_294a232 → someclass
 *  2. Removes Vue/React scoped suffixes:       [data-v-abc123] removed from CSS + HTML
 *  3. Renames pure-hash classes:               t4daf23b71... → inferred from CSS properties
 *  4. Assigns semantic names to structural elements that have no readable class
 *  5. Updates both HTML class= attributes and <style> blocks in sync
 *  6. Removes all data-* attributes except a rendering whitelist
 *  7. Removes id= attributes that are not referenced in CSS or as label targets
 */
class ClassNormalizer {
  normalize(html) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');

    // Build rename map: old class name → clean class name
    const renameMap = this._buildRenameMap(doc);

    // Apply renames to HTML elements
    if (renameMap.size > 0) {
      this._applyRenameToDOM(doc, renameMap);
    }

    // Process all <style> blocks (strip scoped, rename hashes, apply map)
    this._processStyleBlocks(doc, renameMap);

    // Assign semantic classes to structural elements with no readable class
    this._assignSemanticClasses(doc);

    // Remove non-rendering data-* attributes and unused id= attributes
    this._cleanAttributes(doc);

    return '<!DOCTYPE html>\n' + doc.documentElement.outerHTML;
  }

  // ─── Attribute cleanup ───────────────────────────────────────────────────

  /**
   * data-* attributes that are needed for rendering (lazy-load, inline style).
   * Everything else is JS/analytics glue and gets removed.
   */
  static DATA_KEEP = new Set([
    'data-src',       // lazy image src
    'data-srcset',    // lazy image srcset
    'data-bg',        // lazy background image
    'data-background',// lazy background (alt name)
    'data-href',      // lazy link target
    'data-lazy',      // generic lazy flag
    'data-lazy-src',  // WP lazy images
    'data-style',     // inline style override
    'data-width',     // explicit dimensions (img/video)
    'data-height',
    'data-poster',    // video poster
    'data-autoplay',  // media autoplay
    'data-muted',
    'data-controls',
  ]);

  _cleanAttributes(doc) {
    // Collect IDs that are actually used:
    //   (a) referenced in a CSS rule as #id
    //   (b) referenced by a <label for="id">
    //   (c) referenced by an anchor <a href="#id">
    let cssText = '';
    doc.querySelectorAll('style').forEach(s => { cssText += s.textContent; });
    const cssIds = new Set(
      (cssText.match(/#([a-zA-Z][\w-]*)/g) || []).map(x => x.slice(1))
    );

    const labelIds = new Set();
    doc.querySelectorAll('label[for]').forEach(l => labelIds.add(l.getAttribute('for')));

    const anchorIds = new Set();
    doc.querySelectorAll('a[href^="#"]').forEach(a => {
      const id = a.getAttribute('href').slice(1);
      if (id) anchorIds.add(id);
    });

    const keepIds = new Set([...cssIds, ...labelIds, ...anchorIds]);

    doc.querySelectorAll('*').forEach(el => {
      // Remove unused id=
      const id = el.getAttribute('id');
      if (id && !keepIds.has(id)) {
        el.removeAttribute('id');
      }

      // Remove non-whitelisted data-* attributes
      const toRemove = [];
      for (const attr of el.attributes) {
        if (attr.name.startsWith('data-') && !ClassNormalizer.DATA_KEEP.has(attr.name)) {
          toRemove.push(attr.name);
        }
      }
      toRemove.forEach(name => el.removeAttribute(name));
    });
  }

  // ─── Build rename map ────────────────────────────────────────────────────

  _buildRenameMap(doc) {
    const renameMap = new Map();
    const takenNames = new Set();

    // Seed taken names with classes that are already clean
    const allClasses = new Set();
    doc.querySelectorAll('[class]').forEach(el => {
      el.getAttribute('class').trim().split(/\s+/).filter(Boolean).forEach(c => allClasses.add(c));
    });

    // First pass: mark already-clean names as taken
    for (const cls of allClasses) {
      if (this._isCleanName(cls)) takenNames.add(cls);
    }

    // Second pass: build renames for hashed names
    for (const cls of allClasses) {
      if (this._isCleanName(cls)) continue;
      const proposed = this._stripHash(cls);
      if (!proposed || proposed === cls) continue;
      const final = this._uniqueName(proposed, takenNames);
      takenNames.add(final);
      renameMap.set(cls, final);
    }

    return renameMap;
  }

  // ─── Hash detection & stripping ──────────────────────────────────────────

  _isCleanName(cls) {
    if (!cls || cls.length < 2) return false;
    // Pure hex hash (8+ chars), optionally with a single letter prefix
    if (/^[a-z]?[a-f0-9]{8,}$/i.test(cls)) return false;
    // Ends with _hexhash  (e.g.  wrapper_a1b2c3d4)
    if (/_[a-f0-9]{6,}$/.test(cls)) return false;
    // Ends with -HashedSuffix  (Vite/webpack: index-CvZZsu6R, btn-A1b2C3d4)
    //   criterion: trailing segment after last dash is 6–12 chars AND contains both letters and digits
    const lastSeg = cls.split('-').pop();
    if (lastSeg && lastSeg.length >= 6 && lastSeg.length <= 12 &&
        /[a-zA-Z]/.test(lastSeg) && /[0-9]/.test(lastSeg) &&
        /^[a-zA-Z0-9]+$/.test(lastSeg)) return false;
    return true;
  }

  _stripHash(cls) {
    let c = cls;

    // 1. Pure hex hash class (entire name is hex-like) → empty, will get semantic name
    if (/^[a-z]?[a-f0-9]{8,}$/i.test(c)) return '';

    // 2. CSS-modules double-underscore + hash:  Block__element___HASH  or  Block__el--HASH
    c = c.replace(/___[a-zA-Z0-9]{5,}$/, '');

    // 3. Underscore + hex hash suffix: name_a1b2c3d4
    c = c.replace(/_[a-f0-9]{6,}$/i, '');

    // 4. Vite/webpack content-hash suffix: name-CvZZsu6R (mixed case, 6-12 chars, alphanumeric)
    c = c.replace(/-([a-zA-Z0-9]{6,12})$/, (m, seg) => {
      // Only strip if the segment looks like a hash (has both letters AND digits, not all lowercase)
      const hasUpper = /[A-Z]/.test(seg);
      const hasDigit = /[0-9]/.test(seg);
      const isHex = /^[a-f0-9]+$/i.test(seg);
      if (isHex && seg.length >= 6) return '';      // hex hash
      if (hasDigit && (hasUpper || seg.length >= 8)) return ''; // content hash
      return m; // keep (likely a BEM modifier or real name)
    });

    // Clean up trailing separators
    c = c.replace(/[-_]+$/, '').replace(/^[-_]+/, '');

    if (!c || c.length < 2) return '';
    return c;
  }

  _uniqueName(name, takenNames) {
    if (!takenNames.has(name)) return name;
    let i = 2;
    while (takenNames.has(`${name}-${i}`)) i++;
    return `${name}-${i}`;
  }

  // ─── Apply renames to DOM ────────────────────────────────────────────────

  _applyRenameToDOM(doc, renameMap) {
    doc.querySelectorAll('[class]').forEach(el => {
      const classes = el.getAttribute('class').trim().split(/\s+/).filter(Boolean);
      const updated = [...new Set(classes.map(c => renameMap.get(c) || c).filter(Boolean))];
      if (updated.join(' ') !== classes.join(' ')) {
        el.setAttribute('class', updated.join(' '));
      }
    });
  }

  // ─── Process <style> blocks ──────────────────────────────────────────────

  _processStyleBlocks(doc, renameMap) {
    doc.querySelectorAll('style').forEach(styleEl => {
      let css = styleEl.textContent;

      // 1. Strip Vue/React/Styled scoped data-v-* selectors entirely
      css = css.replace(/\[data-v-[a-f0-9]+\]/gi, '');

      // 2. Rename hash-only CSS classes found in this CSS block
      //    (these may not appear in HTML class attrs — CSS-in-JS injected)
      css = this._renameHashCSSSelectors(css);

      // 3. Apply rename map from HTML class analysis
      if (renameMap.size > 0) {
        css = this._applyRenameMapToCSS(css, renameMap);
      }

      // 4. Collapse duplicate selectors caused by stripping scoped attrs
      //    (e.g.  .foo[data-v-x] + .foo[data-v-y] → two identical .foo rules)
      //    Just collapse empty selectors that are now identical — skip for now,
      //    browser handles duplicate rules fine (last one wins).

      styleEl.textContent = css;
    });
  }

  _renameHashCSSSelectors(css) {
    // Find all .hashclass selectors and build local rename map
    const hashSelectorRe = /\.(([a-z][a-f0-9]{10,}|[a-f0-9]{10,}))\s*[{,\s:]/g;
    const localRenames = new Map();
    const taken = new Set();
    let m;

    while ((m = hashSelectorRe.exec(css)) !== null) {
      const cls = m[1];
      if (!localRenames.has(cls)) {
        // Try to infer a name from the CSS rule properties
        const ruleName = this._inferNameFromRule(css, cls);
        const final = this._uniqueName(ruleName, taken);
        taken.add(final);
        localRenames.set(cls, final);
      }
    }

    if (localRenames.size === 0) return css;

    // Apply renames (longest first to avoid partial matches)
    const pairs = [...localRenames.entries()].sort((a, b) => b[0].length - a[0].length);
    for (const [oldCls, newCls] of pairs) {
      const escaped = oldCls.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      css = css.replace(new RegExp('\\.' + escaped + '(?![a-zA-Z0-9_-])', 'g'), '.' + newCls);
    }

    return css;
  }

  _inferNameFromRule(css, cls) {
    // Extract the CSS rule body for this class
    const escaped = cls.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const ruleMatch = css.match(new RegExp('\\.' + escaped + '[^{]*\\{([^}]{0,500})\\}'));
    const body = ruleMatch ? ruleMatch[1] : '';

    // Map common property signatures to readable names
    const hints = [
      [/position\s*:\s*fixed/i,       'fixed-overlay'],
      [/position\s*:\s*sticky/i,      'sticky-element'],
      [/position\s*:\s*absolute/i,    'absolute-element'],
      [/display\s*:\s*none/i,         'hidden-element'],
      [/display\s*:\s*flex/i,         'flex-container'],
      [/display\s*:\s*grid/i,         'grid-container'],
      [/display\s*:\s*inline/i,       'inline-element'],
      [/display\s*:\s*block/i,        'block-element'],
      [/z-index\s*:\s*[1-9][0-9]{2}/i,'overlay'],
      [/animation\s*:/i,              'animated-element'],
      [/transition\s*:/i,             'transition-element'],
      [/border-radius\s*:/i,          'rounded-element'],
      [/background(-color)?\s*:/i,    'styled-block'],
      [/font(-size|-weight)?\s*:/i,   'text-element'],
      [/width\s*:\s*100%/i,           'full-width'],
      [/cursor\s*:\s*pointer/i,       'clickable'],
      [/overflow\s*:\s*hidden/i,      'clipped'],
    ];

    for (const [re, name] of hints) {
      if (re.test(body)) return name;
    }

    return 'styled-element';
  }

  _applyRenameMapToCSS(css, renameMap) {
    const pairs = [...renameMap.entries()].sort((a, b) => b[0].length - a[0].length);
    for (const [oldCls, newCls] of pairs) {
      const escaped = oldCls.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      css = css.replace(new RegExp('\\.' + escaped + '(?![a-zA-Z0-9_-])', 'g'), '.' + newCls);
    }
    return css;
  }

  // ─── Semantic class assignment ────────────────────────────────────────────

  _assignSemanticClasses(doc) {
    // Semantic HTML5 elements and elements with role — assign class if they have none
    // or only have meaningless classes (all stripped to empty)
    const structural = doc.querySelectorAll(
      'header:not([class]), nav:not([class]), main:not([class]), ' +
      'footer:not([class]), aside:not([class]), article:not([class]), ' +
      'section:not([class])'
    );

    const counters = {};
    structural.forEach(el => {
      const tag = el.tagName.toLowerCase();
      counters[tag] = (counters[tag] || 0) + 1;
      const name = counters[tag] === 1 ? tag : `${tag}-${counters[tag]}`;
      el.setAttribute('class', name);
    });

    // Elements with role but no class
    const roled = doc.querySelectorAll('[role]:not([class])');
    const roleCounters = {};
    roled.forEach(el => {
      const role = el.getAttribute('role');
      roleCounters[role] = (roleCounters[role] || 0) + 1;
      const name = roleCounters[role] === 1 ? role : `${role}-${roleCounters[role]}`;
      el.setAttribute('class', name);
    });
  }
}
