/*
 * ime-attach.js
 * Universal Caret-Following Floating Chinese Pinyin IME Controller.
 * Attaches seamlessly to any <textarea> or <input type="text"> (Markdown editor,
 * visual table cells, filename input), rendering a native-style floating candidate
 * popup directly underneath the active text caret.
 */
(function () {
  "use strict";

  const PAGE_SIZE = 7;

  // Mirror properties used to compute exact (x, y) pixel coordinates of caret inside textarea/input
  const MIRROR_PROPS = [
    "direction", "boxSizing", "width", "height", "overflowX", "overflowY",
    "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth", "borderStyle",
    "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
    "fontStyle", "fontVariant", "fontWeight", "fontStretch", "fontSize",
    "fontSizeAdjust", "lineHeight", "fontFamily", "textAlign", "textTransform",
    "textIndent", "textDecoration", "letterSpacing", "wordSpacing", "tabSize"
  ];

  function getCaretViewportRect(el) {
    const isInput = el.tagName === "INPUT";
    const elRect = el.getBoundingClientRect();
    const style = window.getComputedStyle(el);

    const div = document.createElement("div");
    div.style.position = "fixed";
    div.style.top = "-9999px";
    div.style.left = "-9999px";
    div.style.visibility = "hidden";
    div.style.whiteSpace = isInput ? "pre" : "pre-wrap";
    if (!isInput) div.style.wordWrap = "break-word";

    for (const prop of MIRROR_PROPS) {
      div.style[prop] = style[prop];
    }
    if (isInput) {
      div.style.width = "auto";
      div.style.overflow = "hidden";
    }

    const pos = el.selectionStart || 0;
    div.textContent = el.value.slice(0, pos);
    if (isInput) {
      div.textContent = div.textContent.replace(/\s/g, "\u00a0");
    }

    const marker = document.createElement("span");
    marker.textContent = el.value.slice(pos, pos + 1) || "\u200b";
    div.appendChild(marker);
    document.body.appendChild(div);

    const divRect = div.getBoundingClientRect();
    const markerRect = marker.getBoundingClientRect();
    const lineHeight = parseFloat(style.lineHeight) || (parseFloat(style.fontSize) * 1.4) || 22;

    const relLeft = markerRect.left - divRect.left - el.scrollLeft;
    const relTop = markerRect.top - divRect.top - el.scrollTop;
    document.body.removeChild(div);

    const x = Math.max(elRect.left + 6, Math.min(elRect.right - 20, elRect.left + relLeft));
    const y = Math.max(elRect.top + 4, Math.min(elRect.bottom - 4, elRect.top + relTop));
    return { x, y, lineHeight };
  }

  function isInsideCodeContext(text, cursorPos) {
    const before = text.slice(0, cursorPos);
    // Check fenced code blocks ```
    const fences = before.match(/^```/gm);
    if (fences && fences.length % 2 === 1) return true;
    // Check unclosed inline backtick on current line
    const lineStart = before.lastIndexOf("\n") + 1;
    const lineBefore = before.slice(lineStart);
    let ticks = 0;
    for (let i = 0; i < lineBefore.length; i++) {
      if (lineBefore[i] === "`") ticks++;
    }
    return (ticks % 2 === 1);
  }

  class FloatingIMEController {
    constructor(engine, options) {
      this.engine = engine;
      this.onModeChange = (options && options.onModeChange) || function () {};
      this.cnMode = true;
      this.cnPunct = true;
      this.activeEl = null;
      this.rawBuffer = "";
      this.candidates = [];
      this.pageNo = 0;
      this.highlightIdx = 0;
      this.shiftTapCandidate = false;
      this.quoteToggle = false;
      this.badgeTimer = null;

      this._createPopupDOM();
    }

    _createPopupDOM() {
      this.popup = document.createElement("div");
      this.popup.className = "ime-floating-popup";
      this.popup.style.display = "none";
      this.popup.innerHTML =
        '<div class="ime-popup-top">' +
          '<span class="ime-popup-preedit"></span>' +
          '<span class="ime-popup-page"></span>' +
        "</div>" +
        '<div class="ime-popup-cands"></div>';
      document.body.appendChild(this.popup);

      this.preeditEl = this.popup.querySelector(".ime-popup-preedit");
      this.pageEl = this.popup.querySelector(".ime-popup-page");
      this.candsEl = this.popup.querySelector(".ime-popup-cands");

      this.modeTip = document.createElement("div");
      this.modeTip.className = "ime-mode-floattip";
      this.modeTip.style.display = "none";
      document.body.appendChild(this.modeTip);
    }

    setMode(isCn, showTipAtCaret) {
      if (this.rawBuffer && this.activeEl) {
        this._insertText(this.activeEl, this.rawBuffer);
        this.clearComposition();
      }
      this.cnMode = !!isCn;
      this.onModeChange(this.cnMode);
      if (showTipAtCaret && this.activeEl) {
        const rect = getCaretViewportRect(this.activeEl);
        this.modeTip.textContent = this.cnMode ? "中" : "英";
        this.modeTip.classList.toggle("en", !this.cnMode);
        this.modeTip.style.left = Math.min(window.innerWidth - 50, rect.x) + "px";
        this.modeTip.style.top = Math.max(8, rect.y + rect.lineHeight + 4) + "px";
        this.modeTip.style.display = "block";
        if (this.badgeTimer) clearTimeout(this.badgeTimer);
        this.badgeTimer = setTimeout(() => {
          this.modeTip.style.display = "none";
        }, 750);
      }
    }

    toggleMode(showTipAtCaret) {
      this.setMode(!this.cnMode, showTipAtCaret !== false);
    }

    clearComposition() {
      this.rawBuffer = "";
      this.candidates = [];
      this.pageNo = 0;
      this.highlightIdx = 0;
      this.popup.style.display = "none";
    }

    _insertText(el, str) {
      if (!el || !str) return;
      const start = el.selectionStart || 0;
      const end = el.selectionEnd || 0;
      const val = el.value;
      el.value = val.slice(0, start) + str + val.slice(end);
      const next = start + str.length;
      el.selectionStart = el.selectionEnd = next;
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }

    _updateComposition() {
      if (!this.rawBuffer || !this.engine || !this.activeEl) {
        this.clearComposition();
        return;
      }
      const res = this.engine.query(this.rawBuffer);
      this.preeditEl.textContent = res.preedit;
      this.candidates = res.candidates || [];
      this.pageNo = 0;
      this.highlightIdx = 0;
      this._renderPopup();
    }

    selectCandidateOnPage(idxOnPage) {
      const abs = this.pageNo * PAGE_SIZE + idxOnPage;
      if (abs < 0 || abs >= this.candidates.length || !this.activeEl) return false;
      const cand = this.candidates[abs];
      this._insertText(this.activeEl, cand.text);
      if (this.engine && cand.key) {
        this.engine.recordSelection(cand.key, cand.text);
      }
      this.rawBuffer = this.rawBuffer.slice(cand.consumeRaw);
      if (this.rawBuffer.startsWith("'")) this.rawBuffer = this.rawBuffer.slice(1);
      if (this.rawBuffer.length > 0) {
        this._updateComposition();
      } else {
        this.clearComposition();
      }
      return true;
    }

    _renderPopup() {
      if (!this.rawBuffer || !this.activeEl) {
        this.popup.style.display = "none";
        return;
      }
      this.candsEl.innerHTML = "";
      const start = this.pageNo * PAGE_SIZE;
      const slice = this.candidates.slice(start, start + PAGE_SIZE);
      const totalPages = Math.max(1, Math.ceil(this.candidates.length / PAGE_SIZE));

      this.pageEl.textContent = totalPages > 1 ? (this.pageNo + 1) + "/" + totalPages + " (-/=)" : "";

      slice.forEach((c, idx) => {
        const item = document.createElement("div");
        item.className = "ime-cand" + (idx === this.highlightIdx ? " active" : "");
        item.innerHTML = '<span class="ime-cand-num">' + (idx + 1) + ".</span><span>" + c.text + "</span>";
        item.onmousedown = (ev) => {
          ev.preventDefault();
          this.selectCandidateOnPage(idx);
        };
        this.candsEl.appendChild(item);
      });

      if (totalPages > 1) {
        const nav = document.createElement("div");
        nav.className = "ime-nav-btns";
        const prev = document.createElement("button");
        prev.textContent = "‹";
        prev.disabled = this.pageNo <= 0;
        prev.onmousedown = (ev) => {
          ev.preventDefault();
          if (this.pageNo > 0) { this.pageNo--; this.highlightIdx = 0; this._renderPopup(); }
        };
        const next = document.createElement("button");
        next.textContent = "›";
        next.disabled = this.pageNo + 1 >= totalPages;
        next.onmousedown = (ev) => {
          ev.preventDefault();
          if (this.pageNo + 1 < totalPages) { this.pageNo++; this.highlightIdx = 0; this._renderPopup(); }
        };
        nav.appendChild(prev);
        nav.appendChild(next);
        this.candsEl.appendChild(nav);
      }

      this.popup.style.display = "flex";
      this._positionPopup();
    }

    _positionPopup() {
      if (!this.activeEl || this.popup.style.display === "none") return;
      const caret = getCaretViewportRect(this.activeEl);
      const pw = this.popup.offsetWidth || 380;
      const ph = this.popup.offsetHeight || 68;

      let left = caret.x;
      if (left + pw + 12 > window.innerWidth) {
        left = Math.max(8, window.innerWidth - pw - 12);
      }
      let top = caret.y + caret.lineHeight + 6;
      if (top + ph + 10 > window.innerHeight) {
        top = Math.max(8, caret.y - ph - 6);
      }
      this.popup.style.left = left + "px";
      this.popup.style.top = top + "px";
    }

    _mapSmartMarkdownPunct(el, key) {
      if (!this.cnPunct) return null;
      const pos = el.selectionStart || 0;
      const val = el.value;
      const isMarkdownArea = el.dataset.markdownAware === "true";

      if (isMarkdownArea) {
        // Keep backticks ` always ASCII for inline code & ``` code blocks!
        if (key === "`") return null;
        if (isInsideCodeContext(val, pos)) return null;

        // Keep Markdown line-prefix markers (#, >, -, *, 1.) ASCII at start of line!
        const lineStart = val.lastIndexOf("\n", pos - 1) + 1;
        const linePrefix = val.slice(lineStart, pos);
        if (/^\s*$/.test(linePrefix) && (key === "#" || key === ">" || key === "-" || key === "*" || key === "+")) {
          return null;
        }
        if (/^\s*\d+$/.test(linePrefix) && key === ".") {
          return null;
        }
      }

      const prevChar = pos > 0 ? val[pos - 1] : "";
      if (key === "." && /[0-9a-zA-Z]/.test(prevChar)) {
        return null; // Keep 3.14, 192.168.0.1, file.md ASCII
      }

      switch (key) {
        case ",": return "，";
        case ".": return "。";
        case "?": return "？";
        case "!": return "！";
        case ";": return "；";
        case ":": return "：";
        case "\\": return "、";
        case "(": return isMarkdownArea && prevChar === "]" ? null : "（"; // Keep [text](url) Markdown links ASCII!
        case ")": return "）";
        case "<": return "《";
        case ">": return "》";
        case "\"":
          this.quoteToggle = !this.quoteToggle;
          return this.quoteToggle ? "“" : "”";
        default:
          return null;
      }
    }

    /**
     * Feeds a virtual key (from touch keyboard) into the currently active element
     */
    feedVirtualKey(el, k) {
      if (!el) return;
      this.activeEl = el;
      el.focus();
      if (k === "中/英") { this.toggleMode(true); return; }
      if (k === "⌫") {
        if (this.rawBuffer.length > 0) {
          this.rawBuffer = this.rawBuffer.slice(0, -1);
          this._updateComposition();
        } else {
          const s = el.selectionStart || 0, e = el.selectionEnd || 0;
          if (s !== e) {
            el.value = el.value.slice(0, s) + el.value.slice(e);
            el.selectionStart = el.selectionEnd = s;
          } else if (s > 0) {
            el.value = el.value.slice(0, s - 1) + el.value.slice(s);
            el.selectionStart = el.selectionEnd = s - 1;
          }
          el.dispatchEvent(new Event("input", { bubbles: true }));
        }
        return;
      }
      if (k === "空格") {
        if (this.rawBuffer.length > 0) this.selectCandidateOnPage(this.highlightIdx);
        else this._insertText(el, " ");
        return;
      }
      if (k === "换行") {
        if (this.rawBuffer.length > 0) {
          this._insertText(el, this.rawBuffer);
          this.clearComposition();
        } else if (el.tagName === "TEXTAREA") {
          this._insertText(el, "\n");
        }
        return;
      }
      if (this.cnMode && /^[a-z']$/.test(k)) {
        this.rawBuffer += k;
        this._updateComposition();
        return;
      }
      this._insertText(el, k);
    }

    attach(el) {
      if (!el || el._win10xImeAttached) return;
      el._win10xImeAttached = true;

      el.addEventListener("focus", () => {
        if (this.activeEl !== el && this.rawBuffer) {
          this.clearComposition();
        }
        this.activeEl = el;
      });

      el.addEventListener("blur", () => {
        // Delay slightly so mousedown on candidate item completes first
        setTimeout(() => {
          if (document.activeElement !== el && this.activeEl === el) {
            this.clearComposition();
          }
        }, 120);
      });

      el.addEventListener("scroll", () => this._positionPopup());

      el.addEventListener("keydown", (e) => {
        this.activeEl = el;

        if (e.key === "Shift") {
          if (!e.repeat) this.shiftTapCandidate = true;
          return;
        }
        this.shiftTapCandidate = false;

        if (e.ctrlKey || e.metaKey || e.altKey) {
          if (e.ctrlKey && e.code === "Space") {
            e.preventDefault();
            this.toggleMode(true);
          }
          return;
        }

        if (!this.cnMode) return;

        const totalPages = Math.ceil(this.candidates.length / PAGE_SIZE);
        const curPageCount = Math.min(PAGE_SIZE, Math.max(0, this.candidates.length - this.pageNo * PAGE_SIZE));

        if (this.rawBuffer.length > 0) {
          if (/^[a-zA-Z]$/.test(e.key) || e.key === "'") {
            e.preventDefault();
            this.rawBuffer += e.key.toLowerCase();
            this._updateComposition();
            return;
          }
          if (e.key === " ") {
            e.preventDefault();
            this.selectCandidateOnPage(this.highlightIdx);
            return;
          }
          if (e.key >= "1" && e.key <= String(PAGE_SIZE)) {
            e.preventDefault();
            this.selectCandidateOnPage(parseInt(e.key, 10) - 1);
            return;
          }
          if (e.key === "Backspace") {
            e.preventDefault();
            this.rawBuffer = this.rawBuffer.slice(0, -1);
            this._updateComposition();
            return;
          }
          if (e.key === "Escape") {
            e.preventDefault();
            this.clearComposition();
            return;
          }
          if (e.key === "Enter") {
            e.preventDefault();
            this._insertText(el, this.rawBuffer);
            this.clearComposition();
            return;
          }
          if (e.key === "=" || e.key === "." || e.key === "PageDown" || e.key === "]") {
            e.preventDefault();
            if (this.pageNo + 1 < totalPages) {
              this.pageNo++;
              this.highlightIdx = 0;
              this._renderPopup();
            }
            return;
          }
          if (e.key === "-" || e.key === "," || e.key === "PageUp" || e.key === "[") {
            e.preventDefault();
            if (this.pageNo > 0) {
              this.pageNo--;
              this.highlightIdx = 0;
              this._renderPopup();
            }
            return;
          }
          if (e.key === "ArrowDown" || e.key === "ArrowRight") {
            e.preventDefault();
            if (this.highlightIdx + 1 < curPageCount) {
              this.highlightIdx++;
              this._renderPopup();
            } else if (this.pageNo + 1 < totalPages) {
              this.pageNo++;
              this.highlightIdx = 0;
              this._renderPopup();
            }
            return;
          }
          if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
            e.preventDefault();
            if (this.highlightIdx > 0) {
              this.highlightIdx--;
              this._renderPopup();
            } else if (this.pageNo > 0) {
              this.pageNo--;
              this.highlightIdx = PAGE_SIZE - 1;
              this._renderPopup();
            }
            return;
          }
        } else {
          // Idle in Chinese mode: start composition on lowercase a-z (if not inside code block? Even inside code comments users may want Chinese; Shift toggles English anytime!)
          if (/^[a-z]$/.test(e.key)) {
            e.preventDefault();
            this.rawBuffer = e.key;
            this._updateComposition();
            return;
          }
          const punct = this._mapSmartMarkdownPunct(el, e.key);
          if (punct) {
            e.preventDefault();
            this._insertText(el, punct);
            return;
          }
        }
      });

      el.addEventListener("keyup", (e) => {
        if (e.key === "Shift" && this.shiftTapCandidate) {
          this.shiftTapCandidate = false;
          this.toggleMode(true);
        }
      });
    }
  }

  window.FloatingIMEController = FloatingIMEController;
})();
