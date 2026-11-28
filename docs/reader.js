"use strict";

const content = document.querySelector("#content");
const outline = document.querySelector("#outline-links");
const fileInput = document.querySelector("#file-input");
const fileName = document.querySelector("#file-name");
const documentKind = document.querySelector("#document-kind");
const encodingLabel = document.querySelector("#encoding");
const notification = document.querySelector("#notification");
const dropOverlay = document.querySelector("#drop-overlay");
const menuButton = document.querySelector(".menu-button");
const themeButtons = document.querySelectorAll(".theme button");

let readRequest = 0;
let notificationTimer;
let dragDepth = 0;

const markdown = window.markdownit({ html: false });

// Show image descriptions without loading resources referenced by the document.
markdown.renderer.rules.image = (tokens, index, options, env, renderer) => {
  const description = renderer.renderInlineAsText(tokens[index].children, options, env);
  return `<span class="image-description">${markdown.utils.escapeHtml(description || "图片")}</span>`;
};

// Use classes for Markdown column alignment so the page can disallow inline CSS.
for (const tag of ["th_open", "td_open"]) {
  markdown.renderer.rules[tag] = (tokens, index, options, env, renderer) => {
    const token = tokens[index];
    const styleIndex = token.attrIndex("style");
    if (styleIndex !== -1) {
      const alignment = token.attrs[styleIndex][1].split(":")[1];
      token.attrs[styleIndex] = ["class", `align-${alignment}`];
    }
    return renderer.renderToken(tokens, index, options);
  };
}

function decodeMarkdown(buffer) {
  const bytes = new Uint8Array(buffer);
  const [first, second] = bytes;
  if (first === 0xff && second === 0xfe) {
    return { source: new TextDecoder("utf-16le", { fatal: true }).decode(bytes), encoding: "UTF-16 LE" };
  }
  if (first === 0xfe && second === 0xff) {
    return { source: new TextDecoder("utf-16be", { fatal: true }).decode(bytes), encoding: "UTF-16 BE" };
  }
  try {
    return { source: new TextDecoder("utf-8", { fatal: true }).decode(bytes), encoding: "UTF-8" };
  } catch {
    return { source: new TextDecoder("gb18030", { fatal: true }).decode(bytes), encoding: "GB18030" };
  }
}

function buildOutline() {
  const links = document.createDocumentFragment();
  const ids = new Set();
  const headings = [...content.querySelectorAll("h1, h2, h3, h4, h5, h6")];
  const topLevel = Math.min(...headings.map(heading => Number(heading.tagName[1])));

  for (const heading of headings) {
    const label = heading.textContent.trim() || "无标题";
    const slug = label.toLowerCase().replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, "").replace(/\s+/g, "-") || "section";
    let id = slug;
    for (let suffix = 1; ids.has(id) || document.getElementById(id); suffix++) {
      id = `${slug}-${suffix}`;
    }
    ids.add(id);
    heading.id = id;
    const link = document.createElement("a");
    link.href = `#${encodeURIComponent(id)}`;
    link.textContent = label;
    link.dataset.level = Number(heading.tagName[1]) - topLevel;
    links.append(link);
  }

  outline.replaceChildren(links);
  if (!headings.length) {
    const empty = document.createElement("p");
    empty.textContent = "此文档没有标题";
    outline.append(empty);
  }
}

function decorateBlocks() {
  for (const table of content.querySelectorAll("table")) {
    const wrapper = document.createElement("div");
    wrapper.className = "table-scroll";
    table.before(wrapper);
    wrapper.append(table);
  }

  for (const code of content.querySelectorAll("pre > code")) {
    const block = code.parentElement;
    const frame = document.createElement("div");
    const label = document.createElement("div");
    frame.className = "code-block";
    label.className = "code-label";
    label.textContent = [...code.classList].find(name => name.startsWith("language-"))?.slice(9) || "代码";
    block.before(frame);
    frame.append(label, block);
  }

  for (const container of content.querySelectorAll(".table-scroll, pre")) {
    if (container.scrollWidth > container.clientWidth) container.tabIndex = 0;
  }
}

function renderDocument({ source, name, encoding, sample = false }) {
  content.innerHTML = markdown.render(source);
  if (!content.hasChildNodes()) {
    const empty = document.createElement("p");
    empty.className = "empty-document";
    empty.textContent = "此文件没有可显示的内容。";
    content.append(empty);
  }
  buildOutline();
  decorateBlocks();
  fileName.textContent = name;
  fileName.title = name;
  documentKind.textContent = sample ? "内置示例" : "本地文件";
  encodingLabel.textContent = encoding;
  document.title = `${name} · 墨页`;
  if (location.hash) history.replaceState(null, "", location.href.split("#")[0]);
  window.scrollTo(0, 0);
  setMenuOpen(false);
}

function showNotification(message) {
  clearTimeout(notificationTimer);
  notification.textContent = message;
  notification.hidden = !message;
  if (message) notificationTimer = setTimeout(() => { notification.hidden = true; }, 5500);
}

async function openFile(file) {
  if (!file) return;
  const request = ++readRequest;
  if (!/\.(md|markdown)$/i.test(file.name)) {
    showNotification("请选择 .md 或 .markdown 文件。");
    return;
  }

  let buffer;
  try {
    buffer = await file.arrayBuffer();
  } catch {
    if (readRequest === request) showNotification("无法读取这个文件，请重新选择。");
    return;
  }
  if (readRequest !== request) return;

  try {
    renderDocument({ ...decodeMarkdown(buffer), name: file.name });
    showNotification("");
  } catch {
    showNotification("无法显示这个文件。请确认它是 Markdown 文本，或将它另存为 UTF-8 后重试。");
  }
}

function openSample() {
  readRequest++;
  renderDocument({
    source: document.querySelector("#sample").content.textContent,
    name: "阅读示例.md",
    encoding: "UTF-8",
    sample: true,
  });
  showNotification("");
}

function setMenuOpen(open) {
  document.body.classList.toggle("menu-open", open);
  menuButton.setAttribute("aria-expanded", String(open));
}

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  for (const button of themeButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.theme === theme));
  }
}

function storedTheme() {
  try {
    return localStorage.getItem("moye-theme");
  } catch {
    return null;
  }
}

const systemTheme = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
const preference = storedTheme();
setTheme(preference === "light" || preference === "dark" ? preference : systemTheme);

for (const button of themeButtons) {
  button.addEventListener("click", () => {
    const theme = button.dataset.theme;
    setTheme(theme);
    try {
      localStorage.setItem("moye-theme", theme);
    } catch {
      // Theme switching still works when file URLs have no storage access.
    }
  });
}

function isFileDrag(event) {
  return event.dataTransfer?.types.includes("Files");
}

window.addEventListener("dragenter", event => {
  if (!isFileDrag(event)) return;
  event.preventDefault();
  dragDepth++;
  dropOverlay.hidden = false;
});

window.addEventListener("dragover", event => {
  if (!isFileDrag(event)) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "copy";
});

window.addEventListener("dragleave", event => {
  if (!isFileDrag(event)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) dropOverlay.hidden = true;
});

window.addEventListener("drop", event => {
  if (!isFileDrag(event)) return;
  event.preventDefault();
  dragDepth = 0;
  dropOverlay.hidden = true;
  if (event.dataTransfer.files.length === 1) {
    openFile(event.dataTransfer.files[0]);
  } else {
    showNotification("每次请拖入一个 Markdown 文件。");
  }
});

for (const button of document.querySelectorAll("#open-file, .mobile-open")) {
  button.addEventListener("click", () => fileInput.click());
}
fileInput.addEventListener("change", () => {
  openFile(fileInput.files[0]);
  fileInput.value = "";
});
document.querySelector("#open-sample").addEventListener("click", openSample);
menuButton.addEventListener("click", () => setMenuOpen(!document.body.classList.contains("menu-open")));
outline.addEventListener("click", event => {
  if (event.target.closest("a")) setMenuOpen(false);
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && document.body.classList.contains("menu-open")) {
    setMenuOpen(false);
    menuButton.focus();
  }
});

openSample();
