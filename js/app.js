/**
 * Main Application Controller
 */
class App {
  constructor() {
    this.parsedHTML = '';          // HTML string with inlined resources
    this.selectedItems = [];       // [{selector, mode, info}]
    this.bridge = null;
    this.inspector = null;
    this.obfuscator = new Obfuscator();
    this.exporter = new Exporter(this.obfuscator);

    this._initElements();
    this._initEvents();
  }

  _getGlobalSettings() {
    const stripLinks = this.chkStripLinks?.checked ?? false;
    const raw = this.txtKeywords?.value ?? '';
    const keywords = raw.split('\n').map(s => s.trim()).filter(s => s.length > 0);
    const replacement = this.txtReplacement?.value ?? '***';
    return { stripLinks, keywords, replacement };
  }

  _initElements() {
    this.uploadScreen    = document.getElementById('upload-screen');
    this.appScreen       = document.getElementById('app-screen');
    this.fileInput       = document.getElementById('file-input');
    this.dropZone        = document.getElementById('drop-zone');
    this.loader          = document.getElementById('loader');
    this.iframe          = document.getElementById('preview-iframe');
    this.treeContainer   = document.getElementById('dom-tree');
    this.selectedList    = document.getElementById('selected-list');
    this.selectedCount   = document.getElementById('selected-count');
    this.btnExport       = document.getElementById('btn-export');
    this.btnCopy         = document.getElementById('btn-copy');
    this.btnClearAll     = document.getElementById('btn-clear-all');
    this.btnNewFile      = document.getElementById('btn-new-file');
    this.tabTree         = document.getElementById('tab-tree');
    this.tabSelected     = document.getElementById('tab-selected');
    this.panelTree       = document.getElementById('panel-tree');
    this.panelSelected   = document.getElementById('panel-selected');
    this.statusBar       = document.getElementById('status-bar');
    this.previewToggle   = document.getElementById('preview-toggle');
    this.globalModeSelect = document.getElementById('global-mode');
    this.chkStripLinks   = document.getElementById('chk-strip-links');
    this.txtKeywords     = document.getElementById('txt-keywords');
    this.txtReplacement  = document.getElementById('txt-replacement');
  }

  _initEvents() {
    // File input change
    this.fileInput.addEventListener('change', (e) => {
      if (e.target.files[0]) this._loadFile(e.target.files[0]);
    });

    // Drop zone
    this.dropZone.addEventListener('dragover', (e) => {
      e.preventDefault();
      this.dropZone.classList.add('border-blue-400', 'bg-gray-700');
    });
    this.dropZone.addEventListener('dragleave', () => {
      this.dropZone.classList.remove('border-blue-400', 'bg-gray-700');
    });
    this.dropZone.addEventListener('drop', (e) => {
      e.preventDefault();
      this.dropZone.classList.remove('border-blue-400', 'bg-gray-700');
      const file = e.dataTransfer.files[0];
      if (file) this._loadFile(file);
    });
    this.dropZone.addEventListener('click', () => this.fileInput.click());

    // Toolbar
    this.btnExport.addEventListener('click', () => this._export());
    this.btnCopy.addEventListener('click', () => this._copy());
    this.btnClearAll.addEventListener('click', () => this._clearAll());
    this.btnNewFile.addEventListener('click', () => this._reset());

    // Tabs
    this.tabTree.addEventListener('click', () => this._switchTab('tree'));
    this.tabSelected.addEventListener('click', () => this._switchTab('selected'));

    // Preview toggle (before/after)
    this.previewToggle.addEventListener('change', (e) => {
      if (e.target.checked) this._showObfuscatedPreview();
      else this._showOriginalPreview();
    });
  }

  async _loadFile(file) {
    this._showLoader(true);
    try {
      const text = await file.text();
      const parser = new MHTMLParser();
      const html = parser.parse(text);

      if (!html) throw new Error('Не удалось извлечь HTML из файла');

      this.parsedHTML = html;
      this.selectedItems = [];
      this._renderApp(file.name);
    } catch (err) {
      this._showLoader(false);
      alert('Ошибка при парсинге файла:\n' + err.message);
      console.error(err);
    }
  }

  _renderApp(filename) {
    // Show app screen
    this.uploadScreen.classList.add('hidden');
    this.appScreen.classList.remove('hidden');

    // Set title
    document.getElementById('page-title').textContent = filename;

    // Init iframe bridge
    if (this.bridge) this.bridge.destroy();
    this.bridge = new IframeBridge(this.iframe, (msg) => this._onIframeMessage(msg));

    // Init DOM inspector
    this.inspector = new DOMInspector(this.treeContainer, (selector) => {
      this.bridge.scrollTo(selector);
    });
    this.inspector.build(this.parsedHTML);

    // Load iframe
    this.bridge.load(this.parsedHTML);
    this.iframe.onload = () => this._showLoader(false);

    // Clear selected list
    this._renderSelectedList();
    this._switchTab('tree');
    this._updateStatus('Файл загружен. Кликайте на элементы для выбора обфускации.');
  }

  _onIframeMessage(msg) {
    if (!msg || !msg.type) return;

    if (msg.type === 'select') {
      const existing = this.selectedItems.find(i => i.selector === msg.selector);
      if (!existing) {
        const mode = this.globalModeSelect?.value || 'lorem';
        this.selectedItems.push({ selector: msg.selector, mode, info: msg.info, matchCount: msg.matchCount || 1 });
        this._renderSelectedList();
        this._updateCount();
        const cnt = msg.matchCount > 1 ? ` (${msg.matchCount} элементов)` : '';
        this._updateStatus(`Добавлено правило: ${msg.selector}${cnt}`);
        if (this.selectedItems.length === 1) this._switchTab('selected');
      }
      if (this.inspector) this.inspector.setActive(msg.selector);
    }

    if (msg.type === 'deselect') {
      this.selectedItems = this.selectedItems.filter(i => i.selector !== msg.selector);
      this._renderSelectedList();
      this._updateCount();
    }

    if (msg.type === 'hover') {
      const cnt = msg.matchCount > 1 ? ` · ${msg.matchCount} совпадений` : '';
      this._updateStatus(`<${msg.info?.tag}>${msg.info?.id}${msg.info?.cls}${cnt}`);
    }
  }

  _renderSelectedList() {
    this.selectedList.innerHTML = '';

    if (this.selectedItems.length === 0) {
      this.selectedList.innerHTML = `
        <div class="text-gray-500 text-sm text-center py-8 px-4">
          Кликните на элемент в правой панели чтобы добавить правило обфускации
        </div>`;
      return;
    }

    this.selectedItems.forEach((item, idx) => {
      const row = document.createElement('div');
      row.className = 'selected-item bg-gray-700 rounded-lg p-3 mb-2 border border-gray-600 hover:border-gray-500';
      const matchBadge = item.matchCount > 1
        ? `<span class="ml-1 text-xs bg-blue-600 text-white rounded-full px-1.5 py-0.5">${item.matchCount}</span>`
        : '';
      row.innerHTML = `
        <div class="flex items-start justify-between gap-2">
          <div class="flex-1 min-w-0">
            <div class="flex items-center gap-1 mb-1 flex-wrap">
              <span class="tag-badge">&lt;${item.info?.tag || 'el'}&gt;</span>
              ${item.info?.id ? `<span class="text-yellow-400 text-xs">${this._esc(item.info.id)}</span>` : ''}
              ${item.info?.cls ? `<span class="text-blue-400 text-xs truncate max-w-[110px]">${this._esc(item.info.cls)}</span>` : ''}
              ${matchBadge}
            </div>
            <div class="text-gray-500 text-xs font-mono truncate mb-1" title="${this._esc(item.selector)}">${this._esc(item.selector)}</div>
            ${item.info?.text ? `<div class="text-gray-400 text-xs truncate">"${this._esc(item.info.text)}"</div>` : ''}
            <div class="mt-2">
              <select class="mode-select text-xs bg-gray-600 border border-gray-500 rounded px-1.5 py-0.5 text-gray-200 w-full" data-idx="${idx}">
                <optgroup label="── Текст ──">
                  <option value="lorem"    ${item.mode === 'lorem'    ? 'selected' : ''}>Lorem Ipsum</option>
                  <option value="firstname" ${item.mode === 'firstname' ? 'selected' : ''}>Имя (First Name)</option>
                  <option value="lastname"  ${item.mode === 'lastname'  ? 'selected' : ''}>Фамилия (Last Name)</option>
                  <option value="fullname"  ${item.mode === 'fullname'  ? 'selected' : ''}>Полное имя</option>
                  <option value="email"     ${item.mode === 'email'     ? 'selected' : ''}>Email</option>
                  <option value="phone"     ${item.mode === 'phone'     ? 'selected' : ''}>Телефон</option>
                  <option value="number"    ${item.mode === 'number'    ? 'selected' : ''}>Число</option>
                  <option value="date"      ${item.mode === 'date'      ? 'selected' : ''}>Дата</option>
                </optgroup>
                <optgroup label="── Медиа ──">
                  <option value="image" ${item.mode === 'image' ? 'selected' : ''}>Изображения</option>
                  <option value="link"  ${item.mode === 'link'  ? 'selected' : ''}>Ссылки (href)</option>
                </optgroup>
                <optgroup label="── Комбо ──">
                  <option value="all" ${item.mode === 'all' ? 'selected' : ''}>Всё (текст + фото + ссылки)</option>
                </optgroup>
              </select>
            </div>
          </div>
          <div class="flex flex-col gap-1 flex-shrink-0">
            <button class="btn-scroll text-gray-400 hover:text-blue-400 text-xs px-1" title="Прокрутить к элементу" data-selector="${this._esc(item.selector)}">
              <svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"/></svg>
            </button>
            <button class="btn-remove text-gray-400 hover:text-red-400 text-xs px-1" title="Убрать правило" data-idx="${idx}">
              <svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg>
            </button>
          </div>
        </div>`;

      row.querySelector('.mode-select').addEventListener('change', (e) => {
        this.selectedItems[e.target.dataset.idx].mode = e.target.value;
      });

      row.querySelector('.btn-scroll').addEventListener('click', (e) => {
        this.bridge?.scrollTo(e.currentTarget.dataset.selector);
      });

      row.querySelector('.btn-remove').addEventListener('click', (e) => {
        const i = parseInt(e.currentTarget.dataset.idx);
        const removed = this.selectedItems[i];
        this.selectedItems.splice(i, 1);
        this.bridge?.deselect(removed.selector);
        this._renderSelectedList();
        this._updateCount();
      });

      this.selectedList.appendChild(row);
    });
  }

  _clearAll() {
    this.selectedItems = [];
    this.bridge?.clearAll();
    this._renderSelectedList();
    this._updateCount();
    // Reset preview toggle
    if (this.previewToggle.checked) {
      this.previewToggle.checked = false;
      this._showOriginalPreview();
    }
  }

  _switchTab(tab) {
    if (tab === 'tree') {
      this.tabTree.classList.add('tab-active');
      this.tabSelected.classList.remove('tab-active');
      this.panelTree.classList.remove('hidden');
      this.panelSelected.classList.add('hidden');
    } else {
      this.tabSelected.classList.add('tab-active');
      this.tabTree.classList.remove('tab-active');
      this.panelSelected.classList.remove('hidden');
      this.panelTree.classList.add('hidden');
    }
  }

  _showOriginalPreview() {
    if (this.bridge) this.bridge.load(this.parsedHTML);
  }

  _showObfuscatedPreview() {
    if (!this.parsedHTML) return;
    const obfHTML = this.exporter.getHTML(this.parsedHTML, this.selectedItems, this._getGlobalSettings());
    if (this.bridge) {
      if (this.bridge._blobUrl) URL.revokeObjectURL(this.bridge._blobUrl);
      const blob = new Blob([obfHTML], { type: 'text/html; charset=utf-8' });
      this.bridge._blobUrl = URL.createObjectURL(blob);
      this.iframe.src = this.bridge._blobUrl;
    }
  }

  _export() {
    if (!this.parsedHTML) return;
    const name = (document.getElementById('page-title').textContent || 'page').replace(/\.mhtml?$/i, '') + '-obfuscated.html';
    this.exporter.download(this.parsedHTML, this.selectedItems, name, this._getGlobalSettings());
    this._updateStatus('Файл скачан: ' + name);
  }

  async _copy() {
    if (!this.parsedHTML) return;
    try {
      await this.exporter.copyToClipboard(this.parsedHTML, this.selectedItems, this._getGlobalSettings());
      this._updateStatus('HTML скопирован в буфер обмена!');
    } catch (e) {
      alert('Не удалось скопировать: ' + e.message);
    }
  }

  _reset() {
    if (this.bridge) { this.bridge.destroy(); this.bridge = null; }
    this.parsedHTML = '';
    this.selectedItems = [];
    this.appScreen.classList.add('hidden');
    this.uploadScreen.classList.remove('hidden');
    this.fileInput.value = '';
    if (this.previewToggle) this.previewToggle.checked = false;
  }

  _showLoader(show) {
    this.loader.classList.toggle('hidden', !show);
  }

  _updateCount() {
    this.selectedCount.textContent = this.selectedItems.length;
    this.selectedCount.classList.toggle('hidden', this.selectedItems.length === 0);
  }

  _updateStatus(msg) {
    this.statusBar.textContent = msg;
  }

  _esc(str) {
    if (!str) return '';
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
}

// Boot
document.addEventListener('DOMContentLoaded', () => { new App(); });
