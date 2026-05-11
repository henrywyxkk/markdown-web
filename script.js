const fileInput = document.querySelector("#fileInput");
const dropZone = document.querySelector("#dropZone");
const fileName = document.querySelector("#fileName");
const preview = document.querySelector("#preview");
const source = document.querySelector("#source");
const emptyState = document.querySelector("#emptyState");
const outline = document.querySelector("#outline");
const searchInput = document.querySelector("#searchInput");
const wordCount = document.querySelector("#wordCount");
const headingCount = document.querySelector("#headingCount");
const readTime = document.querySelector("#readTime");
const exportButton = document.querySelector("#exportButton");
const viewButtons = document.querySelectorAll("[data-view]");

let currentMarkdown = "";
let currentHtml = "";
let currentView = "preview";

const sampleMarkdown = `# Markdown \u9605\u8bfb\u5668

\u9009\u62e9\u5de6\u4fa7\u6309\u94ae\u6216\u62d6\u5165\u4e00\u4e2a .md \u6587\u4ef6\u3002

## \u652f\u6301\u5185\u5bb9

- \u6807\u9898\u3001\u6bb5\u843d\u3001\u5217\u8868
- **\u52a0\u7c97**\u3001*\u659c\u4f53*\u3001\`\u884c\u5185\u4ee3\u7801\`
- \u5f15\u7528\u3001\u4ee3\u7801\u5757\u3001\u8868\u683c\u3001\u94fe\u63a5\u548c\u56fe\u7247
- \u884c\u5185\u516c\u5f0f $J_{eddy}$ \u548c\u5757\u7ea7\u516c\u5f0f

> \u6587\u4ef6\u53ea\u5728\u6d4f\u89c8\u5668\u672c\u5730\u89e3\u6790\u3002

$$J = J_{source} + J_{eddy}$$

\`\`\`js
console.log("Hello Markdown");
\`\`\`
`;

function escapeHtml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function slugify(text, index) {
  const slug = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/\s+/g, "-");
  return slug || `heading-${index + 1}`;
}

function protectInlineSegments(text) {
  const tokens = [];

  function store(value, renderer) {
    const key = `@@MDTOKEN${tokens.length}@@`;
    tokens.push({ key, value, renderer });
    return key;
  }

  let protectedText = text.replace(/`([^`]+)`/g, (_, code) => {
    return store(code, (value) => `<code>${escapeHtml(value)}</code>`);
  });

  protectedText = protectedText.replace(/\$\$([\s\S]+?)\$\$/g, (match) => {
    return store(match, (value) => escapeHtml(value));
  });

  protectedText = protectedText.replace(/(^|[^\\$])\$([^\s$](?:[\s\S]*?[^\s$])?)\$/g, (_, prefix, body) => {
    return `${prefix}${store(`$${body}$`, (value) => escapeHtml(value))}`;
  });

  return {
    text: protectedText,
    restore(html) {
      return tokens.reduce((result, token) => {
        return result.replaceAll(token.key, token.renderer(token.value));
      }, html);
    },
  };
}

function inlineMarkdown(text) {
  const protectedSegments = protectInlineSegments(text);
  let html = escapeHtml(protectedSegments.text);
  html = html.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1" />');
  html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>');
  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/__([^_]+)__/g, "<strong>$1</strong>");
  html = html.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  html = html.replace(/_([^_]+)_/g, "<em>$1</em>");
  return protectedSegments.restore(html);
}

function isTableBlock(lines, index) {
  return (
    index + 1 < lines.length &&
    lines[index].includes("|") &&
    /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(lines[index + 1])
  );
}

function parseTable(lines, startIndex) {
  const rows = [];
  let index = startIndex;

  while (index < lines.length && lines[index].includes("|") && lines[index].trim()) {
    rows.push(
      lines[index]
        .trim()
        .replace(/^\|/, "")
        .replace(/\|$/, "")
        .split("|")
        .map((cell) => cell.trim()),
    );
    index += 1;
  }

  const [head, , ...body] = rows;
  const thead = `<thead><tr>${head.map((cell) => `<th>${inlineMarkdown(cell)}</th>`).join("")}</tr></thead>`;
  const tbody = `<tbody>${body
    .map((row) => `<tr>${row.map((cell) => `<td>${inlineMarkdown(cell)}</td>`).join("")}</tr>`)
    .join("")}</tbody>`;

  return { html: `<table>${thead}${tbody}</table>`, nextIndex: index };
}

function parseMarkdown(markdown) {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const html = [];
  const headings = [];
  let paragraph = [];
  let listType = null;
  let listItems = [];
  let quoteLines = [];
  let inCode = false;
  let codeLines = [];
  let skipUntil = -1;

  function flushParagraph() {
    if (paragraph.length) {
      html.push(`<p>${inlineMarkdown(paragraph.join(" "))}</p>`);
      paragraph = [];
    }
  }

  function flushList() {
    if (listType) {
      html.push(`<${listType}>${listItems.map((item) => `<li>${inlineMarkdown(item)}</li>`).join("")}</${listType}>`);
      listType = null;
      listItems = [];
    }
  }

  function flushQuote() {
    if (quoteLines.length) {
      html.push(`<blockquote>${parseMarkdown(quoteLines.join("\n")).html}</blockquote>`);
      quoteLines = [];
    }
  }

  lines.forEach((rawLine, index) => {
    if (index < skipUntil) {
      return;
    }

    const line = rawLine;
    const trimmed = line.trim();

    if (trimmed.startsWith("```")) {
      flushParagraph();
      flushList();
      flushQuote();
      if (inCode) {
        html.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
        inCode = false;
        codeLines = [];
      } else {
        inCode = true;
      }
      return;
    }

    if (inCode) {
      codeLines.push(line);
      return;
    }

    if (!trimmed) {
      flushParagraph();
      flushList();
      flushQuote();
      return;
    }

    const headingMatch = /^(#{1,6})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      flushParagraph();
      flushList();
      flushQuote();
      const level = headingMatch[1].length;
      const text = headingMatch[2].replace(/#+$/, "").trim();
      const id = slugify(text, headings.length);
      headings.push({ id, level, text });
      html.push(`<h${level} id="${id}">${inlineMarkdown(text)}</h${level}>`);
      return;
    }

    if (isTableBlock(lines, index)) {
      flushParagraph();
      flushList();
      flushQuote();
      const table = parseTable(lines, index);
      html.push(table.html);
      skipUntil = table.nextIndex;
      return;
    }

    const quoteMatch = /^>\s?(.*)$/.exec(line);
    if (quoteMatch) {
      flushParagraph();
      flushList();
      quoteLines.push(quoteMatch[1]);
      return;
    }

    const unorderedMatch = /^\s*[-*+]\s+(.+)$/.exec(line);
    const orderedMatch = /^\s*\d+\.\s+(.+)$/.exec(line);
    if (unorderedMatch || orderedMatch) {
      flushParagraph();
      flushQuote();
      const nextType = unorderedMatch ? "ul" : "ol";
      if (listType && listType !== nextType) {
        flushList();
      }
      listType = nextType;
      listItems.push(unorderedMatch ? unorderedMatch[1] : orderedMatch[1]);
      return;
    }

    flushList();
    flushQuote();
    paragraph.push(trimmed);
  });

  flushParagraph();
  flushList();
  flushQuote();

  if (inCode) {
    html.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
  }

  return { html: html.join("\n"), headings };
}

function highlightSearch(html, query) {
  if (!query.trim()) {
    return html;
  }

  const template = document.createElement("template");
  template.innerHTML = html;
  const escapedQuery = query.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const matcher = new RegExp(escapedQuery, "gi");
  const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT);
  const textNodes = [];

  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (!["SCRIPT", "STYLE", "CODE"].includes(node.parentElement?.tagName)) {
      textNodes.push(node);
    }
  }

  textNodes.forEach((node) => {
    if (!matcher.test(node.nodeValue)) {
      return;
    }
    matcher.lastIndex = 0;
    const span = document.createElement("span");
    span.innerHTML = escapeHtml(node.nodeValue).replace(matcher, (match) => `<mark>${match}</mark>`);
    node.replaceWith(span);
  });

  return template.innerHTML;
}

function typesetMath() {
  if (!window.MathJax?.typesetPromise || currentView !== "preview" || !currentMarkdown) {
    return;
  }

  window.MathJax.typesetClear?.([preview]);
  window.MathJax.typesetPromise([preview]).catch((error) => {
    console.warn("MathJax typeset failed:", error);
  });
}

function render(markdown, name = "\u793a\u4f8b\u6587\u6863") {
  currentMarkdown = markdown;
  const parsed = parseMarkdown(markdown);
  currentHtml = parsed.html;

  fileName.textContent = name;
  preview.innerHTML = highlightSearch(currentHtml, searchInput.value);
  source.textContent = markdown;
  headingCount.textContent = String(parsed.headings.length);

  const characters = markdown.replace(/\s/g, "").length;
  wordCount.textContent = String(characters);
  readTime.textContent = `${Math.max(1, Math.ceil(characters / 500))} \u5206\u949f`;

  outline.innerHTML = parsed.headings.length
    ? parsed.headings
        .map((heading) => `<a class="level-${heading.level}" href="#${heading.id}">${escapeHtml(heading.text)}</a>`)
        .join("")
    : '<span class="muted">\u8fd9\u4e2a\u6587\u6863\u6ca1\u6709\u6807\u9898</span>';

  emptyState.classList.add("hidden");
  updateView();
  typesetMath();
}

function updateView() {
  preview.classList.toggle("hidden", currentView !== "preview" || !currentMarkdown);
  source.classList.toggle("hidden", currentView !== "source" || !currentMarkdown);
  viewButtons.forEach((button) => {
    button.classList.toggle("active", button.dataset.view === currentView);
  });

  typesetMath();
}

async function loadFile(file) {
  if (!file) {
    return;
  }
  const markdown = await file.text();
  render(markdown, file.name);
}

fileInput.addEventListener("change", (event) => {
  loadFile(event.target.files[0]);
});

dropZone.addEventListener("dragover", (event) => {
  event.preventDefault();
  dropZone.classList.add("dragging");
});

dropZone.addEventListener("dragleave", () => {
  dropZone.classList.remove("dragging");
});

dropZone.addEventListener("drop", (event) => {
  event.preventDefault();
  dropZone.classList.remove("dragging");
  loadFile(event.dataTransfer.files[0]);
});

viewButtons.forEach((button) => {
  button.addEventListener("click", () => {
    currentView = button.dataset.view;
    updateView();
  });
});

searchInput.addEventListener("input", () => {
  preview.innerHTML = highlightSearch(currentHtml, searchInput.value);
  typesetMath();
});

window.addEventListener("load", typesetMath);

exportButton.addEventListener("click", () => {
  if (!currentMarkdown) {
    return;
  }

  const html = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(fileName.textContent)}</title>
  <link rel="stylesheet" href="styles.css" />
  <script>
    window.MathJax = {
      tex: {
        inlineMath: [["$", "$"], ["\\\\(", "\\\\)"]],
        displayMath: [["$$", "$$"], ["\\\\[", "\\\\]"]],
        processEscapes: true,
        processEnvironments: true
      },
      options: {
        skipHtmlTags: ["script", "noscript", "style", "textarea", "pre", "code"]
      }
    };
  </script>
  <script defer src="https://cdn.jsdelivr.net/npm/mathjax@3/es5/tex-chtml.js"></script>
</head>
<body>
  <main class="markdown-body">${currentHtml}</main>
</body>
</html>`;

  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${fileName.textContent.replace(/\.[^.]+$/, "") || "markdown"}.html`;
  link.click();
  URL.revokeObjectURL(url);
});

render(sampleMarkdown);
