/*
 * app.js
 * Windows 10X Chinese Markdown Studio + Visual Table Builder + Built-in Rime-Ice IME
 */
(function () {
  "use strict";

  const STORAGE_KEY = "win10x_md_studio_drafts_v1";
  const THEME_KEY = "win10x_md_studio_theme_v1";

  const WELCOME_MD = `# 欢迎使用 Windows 10X 中文 Markdown 编辑器

内置 **雾凇拼音（8.3 万高频简体词库）**，无需系统输入法，直接在光标处即可流畅输入中文！

## 快捷操作

- **中 / 英文切换**：单按 \`Shift\` 或 \`Ctrl + Space\`（也支持点击左上角按钮）
- **选词与翻页**：\`空格\` / \`1-7\` 选词，\`-\` / \`=\` 或 \`[\` / \`]\` 翻页，\`Enter\` 上屏原始英文
- **下载文件**：按 \`Ctrl + S\` 或点击右上角 **⬇ 下载 .md**
- **制作表格**：点击工具栏 **📊 表格工具**；如果把光标放在下面表格里再点它，还可以直接**可视化修改已有表格**！

## 示例表格（把光标点进来试试「表格工具」）

| 功能模块 | 说明 | 状态 |
| :--- | :---: | ---: |
| 雾凇全拼引擎 | 支持整句连打与简拼，光标跟随悬浮选词 | 已就绪 |
| 可视化表格工具 | 单元格直接打中文，支持增删行列与对齐 | 已就绪 |
| 离线 PWA | 安装到 10X 任务栏后断网也能永久使用 | 已就绪 |

## 待办清单（预览区可直接点击勾选）

- [x] 在 Windows 10X 上流畅输入中文 Markdown
- [x] 使用可视化工具编辑 Markdown 表格
- [ ] 点击右上角下载保存第一篇 \`.md\` 笔记
`;

  // DOM references
  const imeModeBtn = document.getElementById("imeModeBtn");
  const docTitle = document.getElementById("docTitle");
  const draftSelect = document.getElementById("draftSelect");
  const newDocBtn = document.getElementById("newDocBtn");
  const delDocBtn = document.getElementById("delDocBtn");
  const fileOpenInput = document.getElementById("fileOpenInput");
  const openMdBtn = document.getElementById("openMdBtn");
  const downloadMdBtn = document.getElementById("downloadMdBtn");
  const copyMdBtn = document.getElementById("copyMdBtn");
  const vkBtn = document.getElementById("vkBtn");
  const themeBtn = document.getElementById("themeBtn");
  const workspace = document.getElementById("workspace");
  const mdEditor = document.getElementById("mdEditor");
  const mdPreview = document.getElementById("mdPreview");
  const vkDrawer = document.getElementById("vkDrawer");
  const imeStatusText = document.getElementById("imeStatusText");
  const docStats = document.getElementById("docStats");
  const viewSplitBtn = document.getElementById("viewSplitBtn");
  const viewEditBtn = document.getElementById("viewEditBtn");
  const viewPreviewBtn = document.getElementById("viewPreviewBtn");

  // Table modal DOM
  const openTableBtn = document.getElementById("openTableBtn");
  const tableModalBackdrop = document.getElementById("tableModalBackdrop");
  const tableModalTitle = document.getElementById("tableModalTitle");
  const closeTableModalBtn = document.getElementById("closeTableModalBtn");
  const cancelTableBtn = document.getElementById("cancelTableBtn");
  const applyTableBtn = document.getElementById("applyTableBtn");
  const copyTableOnlyBtn = document.getElementById("copyTableOnlyBtn");
  const addRowBtn = document.getElementById("addRowBtn");
  const addColBtn = document.getElementById("addColBtn");
  const delLastRowBtn = document.getElementById("delLastRowBtn");
  const delLastColBtn = document.getElementById("delLastColBtn");
  const clearTableBtn = document.getElementById("clearTableBtn");
  const visualTableGrid = document.getElementById("visualTableGrid");
  const tableMdPreview = document.getElementById("tableMdPreview");

  let ime = null;
  let lastFocusedInput = mdEditor;

  // Draft state
  let drafts = [];
  let activeDraftId = null;
  let saveTimer = null;

  // Table state
  let tableState = {
    editingRange: null, // { startOffset, endOffset } if editing existing table
    headers: ["列1", "列2", "列3"],
    aligns: ["left", "left", "left"],
    rows: [
      ["", "", ""],
      ["", "", ""],
    ],
  };

  function registerServiceWorker() {
    if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }
  }

  function initIME() {
    if (window.WIN10X_PINYIN_DATA && window.Win10XPinyinEngine && window.FloatingIMEController) {
      const t0 = performance.now();
      const engine = new window.Win10XPinyinEngine(window.WIN10X_PINYIN_DATA);
      const ms = (performance.now() - t0).toFixed(0);
      ime = new window.FloatingIMEController(engine, {
        onModeChange: (isCn) => {
          imeModeBtn.textContent = isCn ? "中 · 全拼" : "英 · EN";
          imeModeBtn.classList.toggle("en", !isCn);
        },
      });
      ime.attach(mdEditor);
      ime.attach(docTitle);
      imeStatusText.innerHTML = '<span class="status-ok">● 雾凇拼音离线词库就绪</span>（8.3 万字词 · ' + ms + "ms · Shift 切中英）";
    } else {
      imeStatusText.textContent = "词库加载失败，请刷新重试";
    }
  }

  // Track last focused input so virtual keyboard knows where to type
  document.addEventListener("focusin", (e) => {
    if (e.target && (e.target.tagName === "TEXTAREA" || (e.target.tagName === "INPUT" && e.target.type === "text"))) {
      lastFocusedInput = e.target;
    }
  });

  // Draft management
  function loadDrafts() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.drafts) && parsed.drafts.length > 0) {
          drafts = parsed.drafts;
          activeDraftId = parsed.activeId || drafts[0].id;
          return;
        }
      }
    } catch (_) {}
    const id = "doc_" + Date.now();
    drafts = [{ id, title: "欢迎指南.md", content: WELCOME_MD, updatedAt: Date.now() }];
    activeDraftId = id;
  }

  function persistDrafts() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ activeId: activeDraftId, drafts }));
    } catch (_) {}
  }

  function getActiveDraft() {
    return drafts.find((d) => d.id === activeDraftId) || drafts[0];
  }

  function renderDraftSelector() {
    draftSelect.innerHTML = "";
    drafts.forEach((d) => {
      const opt = document.createElement("option");
      opt.value = d.id;
      opt.textContent = d.title || "未命名.md";
      if (d.id === activeDraftId) opt.selected = true;
      draftSelect.appendChild(opt);
    });
  }

  function openDraftById(id) {
    activeDraftId = id;
    const d = getActiveDraft();
    docTitle.value = d.title;
    mdEditor.value = d.content;
    renderDraftSelector();
    renderPreviewAndStats("已加载");
    persistDrafts();
  }

  function scheduleSave() {
    const d = getActiveDraft();
    if (!d) return;
    d.title = docTitle.value.trim() || "未命名笔记.md";
    d.content = mdEditor.value;
    d.updatedAt = Date.now();
    renderDraftSelector();
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      persistDrafts();
      updateStats("已自动保存");
    }, 250);
  }

  function updateStats(statusMsg) {
    const text = mdEditor.value;
    const chars = text.replace(/\s/g, "").length;
    const lines = text ? text.split("\n").length : 1;
    docStats.textContent = chars + " 字 · " + lines + " 行 · " + (statusMsg || "已自动保存");
  }

  function renderPreviewAndStats(statusMsg) {
    mdPreview.innerHTML = window.Win10XMarkdown.render(mdEditor.value);
    updateStats(statusMsg);
  }

  // Clickable checkboxes in preview toggle Markdown source lines
  mdPreview.addEventListener("change", (e) => {
    if (e.target && e.target.type === "checkbox" && e.target.dataset.line !== undefined) {
      const lineIdx = parseInt(e.target.dataset.line, 10);
      const lines = mdEditor.value.replace(/\r\n/g, "\n").split("\n");
      if (lineIdx >= 0 && lineIdx < lines.length) {
        if (e.target.checked) {
          lines[lineIdx] = lines[lineIdx].replace(/\[ \]/, "[x]");
        } else {
          lines[lineIdx] = lines[lineIdx].replace(/\[[xX]\]/, "[ ]");
        }
        mdEditor.value = lines.join("\n");
        scheduleSave();
        renderPreviewAndStats("已更新清单");
      }
    }
  });

  // Editor input & Tab key & shortcuts
  mdEditor.addEventListener("input", () => {
    renderPreviewAndStats("保存中…");
    scheduleSave();
  });

  docTitle.addEventListener("input", () => {
    scheduleSave();
  });

  mdEditor.addEventListener("keydown", (e) => {
    if (e.key === "Tab" && (!ime || !ime.rawBuffer)) {
      e.preventDefault();
      insertAroundSelection("  ", "");
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === "s") { e.preventDefault(); downloadMarkdown(); }
      else if (k === "b") { e.preventDefault(); applyMarkdownAction("bold"); }
      else if (k === "i") { e.preventDefault(); applyMarkdownAction("italic"); }
      else if (k === "k") { e.preventDefault(); applyMarkdownAction("link"); }
    }
  });

  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      downloadMarkdown();
    }
    if (e.key === "Escape" && tableModalBackdrop.classList.contains("open")) {
      if (!ime || !ime.rawBuffer) closeTableModal();
    }
  });

  // Formatting toolbar helpers
  function insertAroundSelection(prefix, suffix, placeholder) {
    const start = mdEditor.selectionStart || 0;
    const end = mdEditor.selectionEnd || 0;
    const val = mdEditor.value;
    const selected = val.slice(start, end) || placeholder || "";
    const replacement = prefix + selected + suffix;
    mdEditor.value = val.slice(0, start) + replacement + val.slice(end);
    mdEditor.selectionStart = start + prefix.length;
    mdEditor.selectionEnd = start + prefix.length + selected.length;
    mdEditor.focus();
    mdEditor.dispatchEvent(new Event("input"));
  }

  function prefixCurrentLine(prefix) {
    const start = mdEditor.selectionStart || 0;
    const val = mdEditor.value;
    const lineStart = val.lastIndexOf("\n", start - 1) + 1;
    mdEditor.value = val.slice(0, lineStart) + prefix + val.slice(lineStart);
    mdEditor.selectionStart = mdEditor.selectionEnd = start + prefix.length;
    mdEditor.focus();
    mdEditor.dispatchEvent(new Event("input"));
  }

  function applyMarkdownAction(action) {
    switch (action) {
      case "h1": prefixCurrentLine("# "); break;
      case "h2": prefixCurrentLine("## "); break;
      case "h3": prefixCurrentLine("### "); break;
      case "bold": insertAroundSelection("**", "**", "加粗文字"); break;
      case "italic": insertAroundSelection("*", "*", "斜体文字"); break;
      case "strike": insertAroundSelection("~~", "~~", "删除线文字"); break;
      case "code": insertAroundSelection("`", "`", "code"); break;
      case "codeblock": insertAroundSelection("\n```\n", "\n```\n", "// 代码内容"); break;
      case "quote": prefixCurrentLine("> "); break;
      case "ul": prefixCurrentLine("- "); break;
      case "ol": prefixCurrentLine("1. "); break;
      case "task": prefixCurrentLine("- [ ] "); break;
      case "link": insertAroundSelection("[", "](https://)", "链接文字"); break;
      case "hr": insertAroundSelection("\n---\n", "", ""); break;
      default: break;
    }
  }

  document.querySelectorAll(".tb-btn[data-md]").forEach((btn) => {
    btn.addEventListener("click", () => applyMarkdownAction(btn.dataset.md));
  });

  // View Mode Switcher
  function setViewMode(mode) {
    workspace.classList.remove("mode-edit", "mode-preview");
    [viewSplitBtn, viewEditBtn, viewPreviewBtn].forEach((b) => b.classList.remove("active"));
    if (mode === "edit") {
      workspace.classList.add("mode-edit");
      viewEditBtn.classList.add("active");
    } else if (mode === "preview") {
      workspace.classList.add("mode-preview");
      viewPreviewBtn.classList.add("active");
    } else {
      viewSplitBtn.classList.add("active");
    }
  }
  viewSplitBtn.onclick = () => setViewMode("split");
  viewEditBtn.onclick = () => setViewMode("edit");
  viewPreviewBtn.onclick = () => setViewMode("preview");

  // File Download / Open / Copy
  function downloadMarkdown() {
    let filename = (docTitle.value || "未命名笔记.md").trim();
    if (!/\.(md|markdown|txt)$/i.test(filename)) filename += ".md";
    const blob = new Blob([mdEditor.value], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    updateStats("已导出 " + filename);
  }

  function copyText(text, label) {
    const done = () => updateStats(label || "已复制到剪贴板");
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
    } else {
      fallbackCopy(text, done);
    }
  }

  function fallbackCopy(text, cb) {
    const tmp = document.createElement("textarea");
    tmp.value = text;
    tmp.style.position = "fixed";
    tmp.style.left = "-9999px";
    document.body.appendChild(tmp);
    tmp.select();
    try { document.execCommand("copy"); } catch (_) {}
    document.body.removeChild(tmp);
    if (cb) cb();
  }

  downloadMdBtn.onclick = downloadMarkdown;
  copyMdBtn.onclick = () => copyText(mdEditor.value, "已复制 Markdown 源码");

  openMdBtn.onclick = () => fileOpenInput.click();
  fileOpenInput.addEventListener("change", () => {
    const file = fileOpenInput.files && fileOpenInput.files[0];
    if (!file) return;
    loadLocalFile(file);
    fileOpenInput.value = "";
  });

  function loadLocalFile(file) {
    const reader = new FileReader();
    reader.onload = () => {
      const id = "doc_" + Date.now();
      drafts.unshift({
        id,
        title: file.name,
        content: String(reader.result || ""),
        updatedAt: Date.now(),
      });
      openDraftById(id);
      updateStats("已打开 " + file.name);
    };
    reader.readAsText(file, "utf-8");
  }

  // Drag & drop .md file onto studio
  document.addEventListener("dragover", (e) => e.preventDefault());
  document.addEventListener("drop", (e) => {
    e.preventDefault();
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) loadLocalFile(file);
  });

  // Draft controls
  draftSelect.addEventListener("change", () => openDraftById(draftSelect.value));
  newDocBtn.onclick = () => {
    const id = "doc_" + Date.now();
    drafts.unshift({ id, title: "新建笔记.md", content: "# 新建笔记\n\n", updatedAt: Date.now() });
    openDraftById(id);
    mdEditor.focus();
  };
  delDocBtn.onclick = () => {
    if (drafts.length <= 1) {
      mdEditor.value = "";
      docTitle.value = "未命名笔记.md";
      scheduleSave();
      renderPreviewAndStats("已清空");
      return;
    }
    drafts = drafts.filter((d) => d.id !== activeDraftId);
    openDraftById(drafts[0].id);
  };

  // IME toggle & Theme
  imeModeBtn.onclick = () => {
    if (ime) ime.toggleMode(false);
    if (lastFocusedInput) lastFocusedInput.focus();
  };

  function applyTheme(isDark) {
    document.body.classList.toggle("dark", isDark);
    themeBtn.textContent = isDark ? "☀ 浅色" : "☾ 深色";
    try { localStorage.setItem(THEME_KEY, isDark ? "dark" : "light"); } catch (_) {}
  }
  themeBtn.onclick = () => applyTheme(!document.body.classList.contains("dark"));
  try {
    if (localStorage.getItem(THEME_KEY) === "dark") applyTheme(true);
  } catch (_) {}

  // Virtual touch keyboard drawer
  const VK_ROWS = [
    ["q","w","e","r","t","y","u","i","o","p"],
    ["a","s","d","f","g","h","j","k","l","'"],
    ["中/英","z","x","c","v","b","n","m","⌫"],
    ["#","*","`","|","空格","，","。","换行"]
  ];
  VK_ROWS.forEach((row) => {
    const r = document.createElement("div");
    r.className = "vk-row";
    row.forEach((k) => {
      const b = document.createElement("button");
      b.className = "vk-key" + (k === "空格" ? " space" : (k.length > 1 ? " wide" : ""));
      b.textContent = k;
      b.onmousedown = (e) => {
        e.preventDefault();
        if (ime) ime.feedVirtualKey(lastFocusedInput || mdEditor, k);
      };
      r.appendChild(b);
    });
    vkDrawer.appendChild(r);
  });
  vkBtn.onclick = () => vkDrawer.classList.toggle("open");

  // =========================================================================
  // Visual Markdown Table Builder (Round-Trip Editor + Built-in Chinese IME)
  // =========================================================================
  const ALIGN_CYCLE = ["left", "center", "right"];
  const ALIGN_LABELS = { left: "左对齐", center: "居中", right: "右对齐" };

  function openTableModal() {
    const found = window.Win10XMarkdown.findTableAtCursor(mdEditor.value, mdEditor.selectionStart || 0);
    if (found) {
      tableState = {
        editingRange: { startOffset: found.startOffset, endOffset: found.endOffset },
        headers: found.headers.slice(),
        aligns: found.aligns.slice(),
        rows: found.rows.map((r) => r.slice()),
      };
      tableModalTitle.textContent = "📊 编辑当前 Markdown 表格（所有单元格均支持拼音输入）";
      applyTableBtn.textContent = "✓ 更新文档中的表格";
    } else {
      tableState = {
        editingRange: null,
        headers: ["标题 1", "标题 2", "标题 3"],
        aligns: ["left", "left", "left"],
        rows: [
          ["", "", ""],
          ["", "", ""],
        ],
      };
      tableModalTitle.textContent = "📊 新建 Markdown 表格（所有单元格均支持拼音输入）";
      applyTableBtn.textContent = "✓ 插入到文档";
    }
    renderVisualTableGrid();
    tableModalBackdrop.classList.add("open");
    const firstInput = visualTableGrid.querySelector("input.cell-input");
    if (firstInput) firstInput.focus();
  }

  function closeTableModal() {
    if (ime) ime.clearComposition();
    tableModalBackdrop.classList.remove("open");
    mdEditor.focus();
  }

  function updateTableMarkdownPreview() {
    tableMdPreview.textContent = window.Win10XMarkdown.serializeTable(
      tableState.headers,
      tableState.aligns,
      tableState.rows
    );
  }

  function renderVisualTableGrid() {
    visualTableGrid.innerHTML = "";
    const colCount = tableState.headers.length;

    const thead = document.createElement("thead");
    const hTr = document.createElement("tr");

    // Top-left corner cell
    const cornerTh = document.createElement("th");
    cornerTh.className = "row-ctrl";
    cornerTh.textContent = "#";
    hTr.appendChild(cornerTh);

    for (let c = 0; c < colCount; c++) {
      const th = document.createElement("th");
      const ctrl = document.createElement("div");
      ctrl.className = "col-ctrl-bar";

      const alignBtn = document.createElement("button");
      alignBtn.className = "mini-btn";
      alignBtn.textContent = ALIGN_LABELS[tableState.aligns[c] || "left"];
      alignBtn.onclick = () => {
        const curIdx = ALIGN_CYCLE.indexOf(tableState.aligns[c] || "left");
        tableState.aligns[c] = ALIGN_CYCLE[(curIdx + 1) % ALIGN_CYCLE.length];
        renderVisualTableGrid();
      };

      const delColBtn = document.createElement("button");
      delColBtn.className = "mini-btn";
      delColBtn.textContent = "✕";
      delColBtn.title = "删除此列";
      delColBtn.disabled = colCount <= 1;
      delColBtn.onclick = () => {
        if (tableState.headers.length <= 1) return;
        tableState.headers.splice(c, 1);
        tableState.aligns.splice(c, 1);
        tableState.rows.forEach((r) => r.splice(c, 1));
        renderVisualTableGrid();
      };

      ctrl.appendChild(alignBtn);
      ctrl.appendChild(delColBtn);
      th.appendChild(ctrl);

      const inp = document.createElement("input");
      inp.type = "text";
      inp.className = "cell-input header-cell";
      inp.value = tableState.headers[c];
      inp.style.textAlign = tableState.aligns[c] || "left";
      inp.placeholder = "列标题";
      inp.addEventListener("input", () => {
        tableState.headers[c] = inp.value;
        updateTableMarkdownPreview();
      });
      if (ime) ime.attach(inp);
      th.appendChild(inp);
      hTr.appendChild(th);
    }
    thead.appendChild(hTr);
    visualTableGrid.appendChild(thead);

    const tbody = document.createElement("tbody");
    tableState.rows.forEach((row, rIdx) => {
      const tr = document.createElement("tr");

      const rowCtrl = document.createElement("td");
      rowCtrl.className = "row-ctrl";
      const delRowBtn = document.createElement("button");
      delRowBtn.className = "mini-btn";
      delRowBtn.textContent = "✕";
      delRowBtn.title = "删除第 " + (rIdx + 1) + " 行";
      delRowBtn.disabled = tableState.rows.length <= 1;
      delRowBtn.onclick = () => {
        if (tableState.rows.length <= 1) return;
        tableState.rows.splice(rIdx, 1);
        renderVisualTableGrid();
      };
      rowCtrl.appendChild(delRowBtn);
      tr.appendChild(rowCtrl);

      for (let c = 0; c < colCount; c++) {
        const td = document.createElement("td");
        const inp = document.createElement("input");
        inp.type = "text";
        inp.className = "cell-input";
        inp.value = row[c] || "";
        inp.style.textAlign = tableState.aligns[c] || "left";
        inp.placeholder = "输入内容…";
        inp.addEventListener("input", () => {
          tableState.rows[rIdx][c] = inp.value;
          updateTableMarkdownPreview();
        });
        if (ime) ime.attach(inp);
        td.appendChild(inp);
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    });
    visualTableGrid.appendChild(tbody);
    updateTableMarkdownPreview();
  }

  openTableBtn.onclick = openTableModal;
  closeTableModalBtn.onclick = closeTableModal;
  cancelTableBtn.onclick = closeTableModal;
  tableModalBackdrop.addEventListener("click", (e) => {
    if (e.target === tableModalBackdrop) closeTableModal();
  });

  addRowBtn.onclick = () => {
    tableState.rows.push(new Array(tableState.headers.length).fill(""));
    renderVisualTableGrid();
  };
  addColBtn.onclick = () => {
    tableState.headers.push("列 " + (tableState.headers.length + 1));
    tableState.aligns.push("left");
    tableState.rows.forEach((r) => r.push(""));
    renderVisualTableGrid();
  };
  delLastRowBtn.onclick = () => {
    if (tableState.rows.length > 1) {
      tableState.rows.pop();
      renderVisualTableGrid();
    }
  };
  delLastColBtn.onclick = () => {
    if (tableState.headers.length > 1) {
      tableState.headers.pop();
      tableState.aligns.pop();
      tableState.rows.forEach((r) => r.pop());
      renderVisualTableGrid();
    }
  };
  clearTableBtn.onclick = () => {
    tableState.rows = tableState.rows.map((r) => r.map(() => ""));
    renderVisualTableGrid();
  };

  copyTableOnlyBtn.onclick = () => {
    const md = window.Win10XMarkdown.serializeTable(tableState.headers, tableState.aligns, tableState.rows);
    copyText(md, "已复制表格 Markdown");
  };

  applyTableBtn.onclick = () => {
    const md = window.Win10XMarkdown.serializeTable(tableState.headers, tableState.aligns, tableState.rows);
    const val = mdEditor.value;
    if (tableState.editingRange) {
      const { startOffset, endOffset } = tableState.editingRange;
      mdEditor.value = val.slice(0, startOffset) + md + val.slice(endOffset);
      mdEditor.selectionStart = mdEditor.selectionEnd = startOffset + md.length;
    } else {
      const pos = mdEditor.selectionStart || 0;
      const needLeadingNl = pos > 0 && val[pos - 1] !== "\n" ? "\n\n" : (pos > 0 ? "\n" : "");
      const insertStr = needLeadingNl + md + "\n\n";
      mdEditor.value = val.slice(0, pos) + insertStr + val.slice(pos);
      mdEditor.selectionStart = mdEditor.selectionEnd = pos + insertStr.length;
    }
    closeTableModal();
    mdEditor.dispatchEvent(new Event("input"));
  };

  // Boot
  registerServiceWorker();
  initIME();
  loadDrafts();
  openDraftById(activeDraftId);
  mdEditor.focus();
})();
