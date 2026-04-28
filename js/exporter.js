/**
 * Exporter — generates the final obfuscated HTML file for download.
 */
class Exporter {
  /**
   * @param {Obfuscator} obfuscator
   */
  constructor(obfuscator) {
    this.obfuscator = obfuscator;
  }

  /**
   * Trigger file download of obfuscated HTML.
   * @param {string} html — original parsed HTML (with inlined resources)
   * @param {Array<{selector: string, mode: string}>} selectedItems
   * @param {string} [filename]
   * @param {object} [globalSettings]
   */
  download(html, selectedItems, filename = 'obfuscated-page.html', globalSettings = {}) {
    const result = new ClassNormalizer().normalize(this.obfuscator.obfuscate(html, selectedItems, globalSettings));
    const blob = new Blob([result], { type: 'text/html; charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  /**
   * Copy obfuscated HTML to clipboard.
   * @param {string} html
   * @param {Array<{selector: string, mode: string}>} selectedItems
   * @param {object} [globalSettings]
   * @returns {Promise<void>}
   */
  async copyToClipboard(html, selectedItems, globalSettings = {}) {
    const result = new ClassNormalizer().normalize(this.obfuscator.obfuscate(html, selectedItems, globalSettings));
    await navigator.clipboard.writeText(result);
  }

  /**
   * Get the obfuscated HTML string.
   * @param {string} html
   * @param {Array<{selector: string, mode: string}>} selectedItems
   * @param {object} [globalSettings]
   * @returns {string}
   */
  getHTML(html, selectedItems, globalSettings = {}) {
    const obfuscated = this.obfuscator.obfuscate(html, selectedItems, globalSettings);
    return new ClassNormalizer().normalize(obfuscated);
  }
}
