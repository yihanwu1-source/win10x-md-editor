/*
 * markdown.js
 * Zero-dependency offline GFM Markdown renderer & Markdown Table parser/serializer.
 */
(function () {
  "use strict";

  function escapeHtml(str) {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderInline(text) {
    // Extract inline code spans first so inner markdown syntax isn't parsed
    const codeSpans = [];
    let s = text.replace(/`([^`]+)`/g, (_, code) => {
      const idx = codeSpans.length;
      codeSpans.push("<code>" + escapeHtml(code) + "</code>");
      return "\u0000CODE" + idx + "\u0000";
    });

    s = escapeHtml(s);

    // Images ![alt](url)
    s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g, (_, alt, url, title) => {
      const safeUrl = /^(https?:|data:image\/|\.?\/)/i.test(url) ? url : "";
      return '<img src="' + safeUrl + '" alt="' + alt + '"' + (title ? ' title="' + title + '"' : "") + ' />';
    });

    // Links [text](url)
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g, (_, label, url, title) => {
      const safeUrl = /^(https?:|mailto:|#|\.?\/)/i.test(url) ? url : "#";
      return '<a href="' + safeUrl + '" target="_blank" rel="noopener noreferrer"' +
        (title ? ' title="' + title + '"' : "") + ">" + label + "</a>";
    });

    // Bold + Italic ***text***
    s = s.replace(/\*\*\*([^*]+)\*\*\*/g, "<strong><em>$1</em></strong>");
    // Bold **text** or __text__
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/__([^_]+)__/g, "<strong>$1</strong>");
    // Italic *text* or _text_
    s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
    s = s.replace(/(^|[^_])_([^_\n]+)_/g, "$1<em>$2</em>");
    // Strikethrough ~~text~~
    s = s.replace(/~~([^~]+)~~/g, "<del>$1</del>");

    // Restore inline code spans
    s = s.replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => codeSpans[parseInt(idx, 10)] || "");
    return s;
  }

  function splitTableRow(line) {
    let trimmed = line.trim();
    if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
    if (trimmed.endsWith("|") && !trimmed.endsWith("\\|")) trimmed = trimmed.slice(0, -1);
    const cells = [];
    let cur = "";
    for (let i = 0; i < trimmed.length; i++) {
      if (trimmed[i] === "\\" && i + 1 < trimmed.length && trimmed[i + 1] === "|") {
        cur += "|";
        i++;
      } else if (trimmed[i] === "|") {
        cells.push(cur.trim());
        cur = "";
      } else {
        cur += trimmed[i];
      }
    }
    cells.push(cur.trim());
    return cells;
  }

  function isTableSeparatorLine(line) {
    const t = line.trim();
    if (!t.includes("-") || !t.includes("|")) return false;
    const cells = splitTableRow(t);
    return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c.trim()));
  }

  function parseAlignments(sepLine) {
    return splitTableRow(sepLine).map((c) => {
      const s = c.trim();
      const left = s.startsWith(":");
      const right = s.endsWith(":");
      if (left && right) return "center";
      if (right) return "right";
      return "left";
    });
  }

  function renderMarkdown(mdText) {
    if (!mdText) {
      return '<div class="md-empty">在左侧开始输入中文或 Markdown，右侧实时预览…</div>';
    }
    const lines = mdText.replace(/\r\n/g, "\n").split("\n");
    const out = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];

      // Fenced code block ```lang
      const fenceMatch = line.match(/^```(\S*)\s*$/);
      if (fenceMatch) {
        const lang = fenceMatch[1] || "";
        const codeLines = [];
        i++;
        while (i < lines.length && !/^```\s*$/.test(lines[i])) {
          codeLines.push(lines[i]);
          i++;
        }
        if (i < lines.length) i++;
        const langBadge = lang ? '<span class="code-lang">' + escapeHtml(lang) + "</span>" : "";
        out.push('<pre class="md-code-block">' + langBadge + "<code>" + escapeHtml(codeLines.join("\n")) + "</code></pre>");
        continue;
      }

      // Blank line
      if (/^\s*$/.test(line)) {
        i++;
        continue;
      }

      // Horizontal rule
      if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
        out.push("<hr />");
        i++;
        continue;
      }

      // Heading # .. ######
      const headingMatch = line.match(/^(#{1,6})\s+(.*)$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        out.push("<h" + level + ">" + renderInline(headingMatch[2].trim()) + "</h" + level + ">");
        i++;
        continue;
      }

      // GFM Table
      if (line.includes("|") && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1])) {
        const headers = splitTableRow(line);
        const aligns = parseAlignments(lines[i + 1]);
        const colCount = Math.max(headers.length, aligns.length);
        i += 2;
        const bodyRows = [];
        while (i < lines.length && lines[i].includes("|") && !/^\s*$/.test(lines[i])) {
          bodyRows.push(splitTableRow(lines[i]));
          i++;
        }

        let html = '<div class="md-table-wrap"><table><thead><tr>';
        for (let c = 0; c < colCount; c++) {
          const al = aligns[c] || "left";
          html += '<th style="text-align:' + al + '">' + renderInline(headers[c] || "") + "</th>";
        }
        html += "</tr></thead><tbody>";
        for (const r of bodyRows) {
          html += "<tr>";
          for (let c = 0; c < colCount; c++) {
            const al = aligns[c] || "left";
            html += '<td style="text-align:' + al + '">' + renderInline(r[c] || "") + "</td>";
          }
          html += "</tr>";
        }
        html += "</tbody></table></div>";
        out.push(html);
        continue;
      }

      // Blockquote >
      if (/^\s*>\s?/.test(line)) {
        const qLines = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
          qLines.push(lines[i].replace(/^\s*>\s?/, ""));
          i++;
        }
        out.push("<blockquote>" + renderMarkdown(qLines.join("\n")) + "</blockquote>");
        continue;
      }

      // Unordered list or task list
      if (/^\s*[-*+]\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
          const lineIdx = i;
          const content = lines[i].replace(/^\s*[-*+]\s+/, "");
          const taskMatch = content.match(/^\[([ xX])\]\s*(.*)$/);
          if (taskMatch) {
            const checked = taskMatch[1].toLowerCase() === "x";
            items.push(
              '<li class="task-item"><label><input type="checkbox" data-line="' +
                lineIdx +
                '"' +
                (checked ? " checked" : "") +
                " /> <span>" +
                renderInline(taskMatch[2]) +
                "</span></label></li>"
            );
          } else {
            items.push("<li>" + renderInline(content) + "</li>");
          }
          i++;
        }
        out.push("<ul>" + items.join("") + "</ul>");
        continue;
      }

      // Ordered list
      if (/^\s*\d+\.\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          const content = lines[i].replace(/^\s*\d+\.\s+/, "");
          items.push("<li>" + renderInline(content) + "</li>");
          i++;
        }
        out.push("<ol>" + items.join("") + "</ol>");
        continue;
      }

      // Paragraph
      const pLines = [];
      while (
        i < lines.length &&
        !/^\s*$/.test(lines[i]) &&
        !/^```/.test(lines[i]) &&
        !/^#{1,6}\s+/.test(lines[i]) &&
        !/^\s*>\s?/.test(lines[i]) &&
        !/^\s*[-*+]\s+/.test(lines[i]) &&
        !/^\s*\d+\.\s+/.test(lines[i]) &&
        !/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(lines[i]) &&
        !(lines[i].includes("|") && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1]))
      ) {
        pLines.push(renderInline(lines[i]));
        i++;
      }
      out.push("<p>" + pLines.join("<br />") + "</p>");
    }

    return out.join("\n");
  }

  /**
   * Detects if the cursor in `mdText` is inside an existing Markdown table.
   * Returns { startOffset, endOffset, headers, aligns, rows } or null.
   */
  function findTableAtCursor(mdText, cursorPos) {
    const lines = mdText.replace(/\r\n/g, "\n").split("\n");
    const lineStarts = [];
    let off = 0;
    for (let i = 0; i < lines.length; i++) {
      lineStarts.push(off);
      off += lines[i].length + 1;
    }

    let curLine = 0;
    for (let i = 0; i < lines.length; i++) {
      if (cursorPos >= lineStarts[i] && cursorPos <= lineStarts[i] + lines[i].length) {
        curLine = i;
        break;
      }
    }

    if (!lines[curLine] || !lines[curLine].includes("|")) return null;

    // Expand upward and downward across contiguous lines containing '|'
    let top = curLine;
    while (top > 0 && lines[top - 1].includes("|") && !/^\s*$/.test(lines[top - 1])) top--;
    let bot = curLine;
    while (bot + 1 < lines.length && lines[bot + 1].includes("|") && !/^\s*$/.test(lines[bot + 1])) bot++;

    if (bot - top < 1 || !isTableSeparatorLine(lines[top + 1])) return null;

    const headers = splitTableRow(lines[top]);
    const aligns = parseAlignments(lines[top + 1]);
    const colCount = Math.max(headers.length, aligns.length);
    while (headers.length < colCount) headers.push("");
    while (aligns.length < colCount) aligns.push("left");

    const rows = [];
    for (let r = top + 2; r <= bot; r++) {
      const row = splitTableRow(lines[r]);
      while (row.length < colCount) row.push("");
      rows.push(row.slice(0, colCount));
    }
    if (rows.length === 0) {
      rows.push(new Array(colCount).fill(""));
    }

    const startOffset = lineStarts[top];
    const endOffset = lineStarts[bot] + lines[bot].length;
    return { startOffset, endOffset, headers, aligns, rows };
  }

  function escapeCell(text) {
    return (text || "").replace(/\r?\n/g, " ").replace(/\|/g, "\\|").trim();
  }

  function serializeMarkdownTable(headers, aligns, rows) {
    const colCount = headers.length;
    const hCells = headers.map((h, i) => escapeCell(h) || ("列" + (i + 1)));
    const sepCells = aligns.map((al) => {
      if (al === "center") return ":---:";
      if (al === "right") return "---:";
      return ":---";
    });
    const out = [];
    out.push("| " + hCells.join(" | ") + " |");
    out.push("| " + sepCells.join(" | ") + " |");
    for (const r of rows) {
      const rowCells = [];
      for (let c = 0; c < colCount; c++) {
        rowCells.push(escapeCell(r[c] || ""));
      }
      out.push("| " + rowCells.join(" | ") + " |");
    }
    return out.join("\n");
  }

  window.Win10XMarkdown = {
    render: renderMarkdown,
    findTableAtCursor,
    serializeTable: serializeMarkdownTable,
  };
})();
