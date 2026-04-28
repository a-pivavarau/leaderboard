/**
 * DOMInspector — builds an interactive tree view from a parsed HTML string.
 */
class DOMInspector {
  /**
   * @param {HTMLElement} container — the left panel container element
   * @param {function(selector: string): void} onSelect — called when user clicks a tree node
   */
  constructor(container, onSelect) {
    this.container = container;
    this.onSelect = onSelect;
    this._doc = null;
  }

  /** Build tree from HTML string */
  build(html) {
    const parser = new DOMParser();
    this._doc = parser.parseFromString(html, 'text/html');
    this.container.innerHTML = '';
    const root = this._doc.body;
    if (!root) return;

    const tree = this._buildNode(root, 'body');
    this.container.appendChild(tree);
  }

  _buildNode(el, selectorPath, depth = 0) {
    const wrapper = document.createElement('div');
    wrapper.className = 'tree-node';
    wrapper.style.paddingLeft = depth === 0 ? '0' : '14px';

    const row = document.createElement('div');
    row.className = 'tree-row flex items-center gap-1 cursor-pointer rounded px-1 py-0.5 hover:bg-gray-700 text-sm select-none';
    row.dataset.selector = selectorPath;

    // Toggle arrow (only if has children)
    const hasChildren = Array.from(el.children).filter(c => this._isInteresting(c)).length > 0;
    const arrow = document.createElement('span');
    arrow.className = 'tree-arrow text-gray-400 w-3 inline-block text-xs';
    arrow.textContent = hasChildren ? '▶' : ' ';
    row.appendChild(arrow);

    // Tag label
    const label = document.createElement('span');
    label.className = 'tree-label';
    label.innerHTML = this._formatTag(el);
    row.appendChild(label);

    // Click → scroll to element in iframe
    row.addEventListener('click', (e) => {
      e.stopPropagation();
      this.onSelect(selectorPath);
    });

    wrapper.appendChild(row);

    if (hasChildren) {
      const childrenWrap = document.createElement('div');
      childrenWrap.className = 'tree-children hidden';

      let childIndex = {};
      Array.from(el.children).filter(c => this._isInteresting(c)).forEach(child => {
        const tag = child.tagName.toLowerCase();
        childIndex[tag] = (childIndex[tag] || 0) + 1;

        let childSelector;
        if (child.id) {
          childSelector = '#' + child.id;
        } else {
          const sameTagCount = Array.from(el.children).filter(c => c.tagName === child.tagName).length;
          if (sameTagCount > 1) {
            childSelector = selectorPath + ' > ' + tag + ':nth-of-type(' + childIndex[tag] + ')';
          } else {
            childSelector = selectorPath + ' > ' + tag;
          }
        }

        childrenWrap.appendChild(this._buildNode(child, childSelector, depth + 1));
      });

      wrapper.appendChild(childrenWrap);

      // Toggle expand/collapse
      arrow.addEventListener('click', (e) => {
        e.stopPropagation();
        const expanded = childrenWrap.classList.toggle('hidden');
        arrow.textContent = expanded ? '▶' : '▼';
        // hidden was toggled: if hidden → collapsed, !hidden → expanded
        if (!childrenWrap.classList.contains('hidden')) {
          arrow.textContent = '▼';
        } else {
          arrow.textContent = '▶';
        }
      });
      row.querySelector('.tree-arrow').addEventListener('click', (e) => { e.stopPropagation(); });
    }

    return wrapper;
  }

  _isInteresting(el) {
    const skip = ['script', 'style', 'meta', 'link', 'noscript', 'head', 'template'];
    return !skip.includes(el.tagName.toLowerCase());
  }

  _formatTag(el) {
    const tag = el.tagName.toLowerCase();
    const id = el.id ? `<span class="text-yellow-400">#${this._esc(el.id)}</span>` : '';
    const cls = el.className && typeof el.className === 'string' && el.className.trim()
      ? `<span class="text-blue-400">.${this._esc(el.className.trim().split(/\s+/).slice(0, 2).join('.'))}</span>`
      : '';
    const tagColor = this._tagColor(tag);
    return `<span class="${tagColor}">&lt;${tag}&gt;</span>${id}${cls}`;
  }

  _tagColor(tag) {
    if (['div', 'section', 'article', 'main', 'aside', 'nav', 'header', 'footer'].includes(tag)) return 'text-purple-400';
    if (['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].includes(tag)) return 'text-orange-400';
    if (['p', 'span', 'a', 'strong', 'em', 'b', 'i'].includes(tag)) return 'text-green-400';
    if (['img', 'picture', 'figure', 'video', 'audio', 'svg'].includes(tag)) return 'text-pink-400';
    if (['ul', 'ol', 'li', 'dl', 'dt', 'dd'].includes(tag)) return 'text-cyan-400';
    if (['table', 'thead', 'tbody', 'tr', 'td', 'th'].includes(tag)) return 'text-indigo-400';
    if (['form', 'input', 'button', 'select', 'textarea', 'label'].includes(tag)) return 'text-red-400';
    return 'text-gray-300';
  }

  _esc(str) {
    return str.replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /** Highlight a tree row as active */
  setActive(selector) {
    this.container.querySelectorAll('.tree-row').forEach(r => r.classList.remove('bg-blue-900', 'bg-opacity-50'));
    const row = this.container.querySelector(`[data-selector="${CSS.escape(selector)}"]`);
    if (row) {
      row.classList.add('bg-blue-900', 'bg-opacity-50');
      row.scrollIntoView({ block: 'nearest' });
    }
  }
}
