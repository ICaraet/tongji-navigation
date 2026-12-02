/* ============================================================
   KSKBL — tongji.navigation
   Native JavaScript · local-first link index
   ============================================================ */

(function () {
  "use strict";

  const STORAGE_KEY = "kskbl.index.v1";
  const UNLOCK_KEY = "kskbl.unlocked";
  const PASSWORD_HASH =
    "65be1c229bf2fe4ee22ae2a9eb06d7463d2808f5591a7d98374769be85d2a65f";
  // Only used when the Web Crypto API is unavailable (e.g. some file:// contexts).
  const PASSWORD_HASH_FALLBACK = "f84335d5";
  const MAX_ENTRIES = 100;
  const MAX_IMAGE_EDGE = 1800;
  const MAX_FILE_SIZE = 15 * 1024 * 1024;
  const STORAGE_BUDGET = 5 * 1024 * 1024;

  const DEFAULT_HERO = {
    title: "KSKBL",
    subtitle: "只有最帅气的人才能够访问",
    description:
      "一个安静、克制的私人入口。把重要的网站留在手边，把其余噪音关在门外。",
    image: "assets/images/hero-default.svg",
  };

  const DEFAULT_ENTRIES = [
    {
      id: "entry-github",
      title: "GitHub",
      note: "代码、版本与协作",
      url: "https://github.com",
      image: "assets/images/entry-01.svg",
    },
    {
      id: "entry-notion",
      title: "Notion",
      note: "笔记、知识与计划",
      url: "https://www.notion.so",
      image: "assets/images/entry-02.svg",
    },
    {
      id: "entry-figma",
      title: "Figma",
      note: "界面与视觉设计",
      url: "https://www.figma.com",
      image: "assets/images/entry-03.svg",
    },
  ];

  const dom = {};
  let state = null;
  let initialized = false;
  let saveTimer = null;
  let toastTimer = null;
  let imageTarget = null;
  let confirmAction = null;

  /* ------------------------------------------------------------
     Utilities
     ------------------------------------------------------------ */

  function $(selector, root) {
    return (root || document).querySelector(selector);
  }

  function createEl(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (typeof text === "string") node.textContent = text;
    return node;
  }

  function createIcon(name) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "icon");
    svg.setAttribute("aria-hidden", "true");
    const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
    use.setAttribute("href", "#" + name);
    svg.appendChild(use);
    return svg;
  }

  function uid() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return (
      "entry-" +
      Date.now().toString(36) +
      "-" +
      Math.random().toString(36).slice(2, 9)
    );
  }

  function clip(value, max) {
    if (typeof value !== "string") return "";
    return value.slice(0, max);
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / (1024 * 1024)).toFixed(2) + " MB";
  }

  function formatUpdated(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "—";
    try {
      return new Intl.DateTimeFormat("zh-CN", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      })
        .format(date)
        .replace(/\//g, ".");
    } catch (error) {
      return date.toISOString().slice(5, 16).replace("T", " ");
    }
  }

  function safeHref(value) {
    const raw = typeof value === "string" ? value.trim() : "";
    if (!raw) return "";
    const candidate = /^[a-z][a-z0-9+.-]*:/i.test(raw)
      ? raw
      : "https://" + raw;
    try {
      const url = new URL(candidate);
      if (url.protocol !== "http:" && url.protocol !== "https:") return "";
      return url.href;
    } catch (error) {
      return "";
    }
  }

  function normalizeUrl(value) {
    return safeHref(value);
  }

  function cleanImage(value, fallback) {
    if (typeof value !== "string") return fallback;
    if (
      /^data:image\/(?:png|jpeg|webp|avif);base64,[a-z0-9+/=\s]+$/i.test(value) &&
      value.length < 9 * 1024 * 1024
    ) {
      return value;
    }
    if (/^assets\/images\/[a-z0-9._-]+\.(?:svg|png|jpe?g|webp|avif)$/i.test(value)) {
      return value;
    }
    return fallback;
  }

  function sanitizeState(raw) {
    const fallback = createDefaultState();
    const source = raw && typeof raw === "object" ? raw : {};
    const heroSource =
      source.hero && typeof source.hero === "object" ? source.hero : {};

    const hero = {
      title:
        typeof heroSource.title === "string"
          ? clip(heroSource.title, 80)
          : DEFAULT_HERO.title,
      subtitle:
        typeof heroSource.subtitle === "string"
          ? clip(heroSource.subtitle, 200)
          : DEFAULT_HERO.subtitle,
      description:
        typeof heroSource.description === "string"
          ? clip(heroSource.description, 600)
          : DEFAULT_HERO.description,
      image: cleanImage(heroSource.image, DEFAULT_HERO.image),
    };

    const seen = new Set();
    const entries = [];
    const list = Array.isArray(source.entries) ? source.entries : [];

    list.slice(0, MAX_ENTRIES).forEach(function (item, index) {
      if (!item || typeof item !== "object") return;
      let id =
        typeof item.id === "string" && /^[\w-]{1,80}$/.test(item.id)
          ? item.id
          : uid();
      if (seen.has(id)) id = uid();
      seen.add(id);

      entries.push({
        id: id,
        title: clip(item.title, 100),
        note: clip(item.note, 300),
        url: clip(item.url, 2000),
        image: cleanImage(
          item.image,
          DEFAULT_ENTRIES[index % DEFAULT_ENTRIES.length].image
        ),
      });
    });

    const updatedAt =
      typeof source.updatedAt === "string" &&
      !Number.isNaN(new Date(source.updatedAt).getTime())
        ? source.updatedAt
        : fallback.updatedAt;

    return { version: 1, hero: hero, entries: entries, updatedAt: updatedAt };
  }

  function createDefaultState() {
    return {
      version: 1,
      hero: Object.assign({}, DEFAULT_HERO),
      entries: DEFAULT_ENTRIES.map(function (entry) {
        return Object.assign({}, entry);
      }),
      updatedAt: new Date().toISOString(),
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createDefaultState();
      return sanitizeState(JSON.parse(raw));
    } catch (error) {
      return createDefaultState();
    }
  }

  function fnv1a(value) {
    let hash = 0x811c9dc5;
    for (let i = 0; i < value.length; i += 1) {
      hash ^= value.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(16).padStart(8, "0");
  }

  async function sha256Hex(value) {
    const bytes = new TextEncoder().encode(value);
    const digest = await window.crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest))
      .map(function (byte) {
        return byte.toString(16).padStart(2, "0");
      })
      .join("");
  }

  /* ------------------------------------------------------------
     Persistence
     ------------------------------------------------------------ */

  function setSaveStatus(mode) {
    if (!dom.saveStatus || !dom.saveStatusText) return;
    dom.saveStatus.classList.toggle("is-saving", mode === "saving");
    dom.saveStatus.classList.toggle("is-error", mode === "error");
    if (mode === "saving") {
      dom.saveStatusText.textContent = "保存中…";
    } else if (mode === "error") {
      dom.saveStatusText.textContent = "保存失败";
    } else {
      dom.saveStatusText.textContent = "已保存到本机";
    }
  }

  function persistState(options) {
    const opts = options || {};
    state.updatedAt = new Date().toISOString();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      if (!opts.silent) setSaveStatus("saved");
      updateMeta();
      updateStorageSize();
      return true;
    } catch (error) {
      setSaveStatus("error");
      showToast("本机空间不足，请先导出备份或更换更小的图片。", "error");
      return false;
    }
  }

  function scheduleSave() {
    setSaveStatus("saving");
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(function () {
      saveTimer = null;
      persistState();
    }, 350);
  }

  function saveNow(options) {
    clearTimeout(saveTimer);
    saveTimer = null;
    return persistState(options);
  }

  function updateMeta() {
    if (!state) return;
    if (dom.heroCount) {
      dom.heroCount.textContent = String(state.entries.length).padStart(2, "0");
    }
    if (dom.heroUpdated) {
      dom.heroUpdated.textContent = formatUpdated(state.updatedAt);
    }
    updateStorageSize();
  }

  function updateStorageSize() {
    if (!state || !dom.storageSize) return;
    let bytes = 0;
    try {
      bytes = new Blob([JSON.stringify(state)]).size;
    } catch (error) {
      bytes = 0;
    }
    dom.storageSize.textContent = formatBytes(bytes);
    if (dom.storageMeter) {
      const percent = Math.min(100, (bytes / STORAGE_BUDGET) * 100);
      dom.storageMeter.style.width = Math.max(percent, bytes > 0 ? 2 : 0) + "%";
    }
  }

  /* ------------------------------------------------------------
     Toast / dialogs
     ------------------------------------------------------------ */

  function showToast(message, type) {
    if (!dom.toast || !dom.toastText) return;
    dom.toastText.textContent = message;
    dom.toast.classList.toggle("is-error", type === "error");
    dom.toast.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      dom.toast.classList.remove("is-visible");
    }, 2800);
  }

  function openBackupDialog() {
    updateStorageSize();
    if (!dom.backupDialog.open) dom.backupDialog.showModal();
  }

  function closeDialog(dialog) {
    if (dialog && dialog.open) dialog.close();
  }

  function openConfirm(options) {
    confirmAction = options.onConfirm || null;
    dom.confirmTitle.textContent = options.title || "确认操作？";
    dom.confirmBody.textContent = options.body || "";
    dom.confirmOk.textContent = options.confirmLabel || "确认";
    dom.confirmOk.className =
      "btn " + (options.danger === false ? "btn--primary" : "btn--danger");
    if (!dom.confirmDialog.open) dom.confirmDialog.showModal();
    window.setTimeout(function () {
      dom.confirmCancel.focus();
    }, 30);
  }

  /* ------------------------------------------------------------
     Auth
     ------------------------------------------------------------ */

  async function verifyPassword(value) {
    const normalized = value.trim().toUpperCase();
    if (!normalized) return false;
    if (
      window.crypto &&
      window.crypto.subtle &&
      typeof window.crypto.subtle.digest === "function"
    ) {
      const digest = await sha256Hex(normalized);
      return digest === PASSWORD_HASH;
    }
    return fnv1a(normalized) === PASSWORD_HASH_FALLBACK;
  }

  function initApp() {
    if (initialized) return;
    initialized = true;
    renderAll();
    if (!localStorage.getItem(STORAGE_KEY)) {
      persistState({ silent: true });
      setSaveStatus("saved");
    }
  }

  function unlock(options) {
    const opts = options || {};
    initApp();
    document.documentElement.classList.add("is-unlocked");
    if (dom.app) dom.app.removeAttribute("inert");
    if (dom.gate) {
      dom.gate.setAttribute("aria-hidden", "true");
      dom.gate.inert = true;
    }
    try {
      sessionStorage.setItem(UNLOCK_KEY, "1");
    } catch (error) {}
    if (!opts.instant && dom.gateForm) {
      dom.gateForm.reset();
      dom.passwordField.classList.remove("is-error");
      dom.gateError.textContent = "";
    }
  }

  function lock() {
    closeDialog(dom.backupDialog);
    closeDialog(dom.confirmDialog);
    try {
      sessionStorage.removeItem(UNLOCK_KEY);
    } catch (error) {}
    document.documentElement.classList.remove("is-unlocked");
    if (dom.app) dom.app.setAttribute("inert", "");
    if (dom.gate) {
      dom.gate.removeAttribute("aria-hidden");
      dom.gate.inert = false;
    }
    if (dom.gateForm) dom.gateForm.reset();
    if (dom.passwordField) dom.passwordField.classList.remove("is-error");
    if (dom.gateError) dom.gateError.textContent = "";
    if (dom.password) {
      window.setTimeout(function () {
        dom.password.focus();
      }, 120);
    }
    window.scrollTo(0, 0);
  }

  async function handleUnlock(event) {
    event.preventDefault();
    const value = dom.password.value;
    if (!value.trim()) {
      dom.gateError.textContent = "请输入访问密码。";
      dom.password.focus();
      return;
    }

    dom.unlockBtn.disabled = true;
    dom.unlockBtn.setAttribute("aria-busy", "true");
    dom.unlockBtn.querySelector("span").textContent = "验证中…";
    dom.gateError.textContent = "";
    dom.passwordField.classList.remove("is-error");

    const isValid = await verifyPassword(value);

    if (!isValid) {
      await new Promise(function (resolve) {
        window.setTimeout(resolve, 320);
      });
      dom.gateError.textContent = "密码不正确，请重试。";
      dom.passwordField.classList.add("is-error");
      dom.unlockBtn.disabled = false;
      dom.unlockBtn.removeAttribute("aria-busy");
      dom.unlockBtn.querySelector("span").textContent = "进入索引";
      window.setTimeout(function () {
        dom.passwordField.classList.remove("is-error");
      }, 650);
      dom.password.focus();
      dom.password.select();
      return;
    }

    dom.unlockBtn.querySelector("span").textContent = "验证通过";
    window.setTimeout(function () {
      unlock();
      dom.unlockBtn.disabled = false;
      dom.unlockBtn.removeAttribute("aria-busy");
      dom.unlockBtn.querySelector("span").textContent = "进入索引";
    }, 180);
  }

  function togglePasswordVisibility() {
    const show = dom.password.type === "password";
    dom.password.type = show ? "text" : "password";
    dom.passwordToggle.setAttribute("aria-label", show ? "隐藏密码" : "显示密码");
    const use = dom.passwordToggle.querySelector("use");
    if (use) use.setAttribute("href", show ? "#i-eye-off" : "#i-eye");
    dom.password.focus();
  }

  /* ------------------------------------------------------------
     Rendering
     ------------------------------------------------------------ */

  function renderAll() {
    if (!state) return;

    dom.heroTitle.textContent = state.hero.title;
    dom.heroSub.textContent = state.hero.subtitle;
    dom.heroDesc.textContent = state.hero.description;
    dom.heroImage.src = cleanImage(state.hero.image, DEFAULT_HERO.image);
    dom.heroImage.alt = state.hero.title
      ? state.hero.title + " 封面"
      : "首屏封面";

    renderEntries();
    updateMeta();
    updateStorageSize();
    setSaveStatus("saved");
  }

  function entryById(id) {
    return state.entries.find(function (entry) {
      return entry.id === id;
    });
  }

  function renderEntries(options) {
    const opts = options || {};
    dom.entryList.replaceChildren();

    if (!state.entries.length) {
      const empty = createEl("div", "empty-state");
      const emptyTitle = createEl("strong", "", "还没有入口");
      const emptyCopy = createEl(
        "p",
        "",
        "点击下方「添加新入口」，把第一个重要的网站放进来。"
      );
      empty.append(emptyTitle, emptyCopy);
      dom.entryList.appendChild(empty);
    }

    state.entries.forEach(function (entry, index) {
      const card = buildEntry(entry, index);
      if (opts.newId && entry.id === opts.newId) {
        card.classList.add("is-new");
      }
      dom.entryList.appendChild(card);
    });

    updateMeta();
  }

  function buildEntry(entry, index) {
    const card = createEl("article", "entry");
    card.dataset.id = entry.id;

    const number = createEl(
      "div",
      "entry-index",
      String(index + 1).padStart(2, "0")
    );
    number.setAttribute("aria-hidden", "true");

    const copy = createEl("div", "entry-copy");
    const title = createEl("h3", "entry-title");
    title.contentEditable = "true";
    title.spellcheck = false;
    title.setAttribute("role", "textbox");
    title.setAttribute("aria-label", "入口标题");
    title.dataset.field = "title";
    title.dataset.placeholder = "入口名称";
    title.textContent = entry.title;

    const note = createEl("p", "entry-note");
    note.contentEditable = "true";
    note.spellcheck = false;
    note.setAttribute("role", "textbox");
    note.setAttribute("aria-label", "入口说明");
    note.dataset.field = "note";
    note.dataset.placeholder = "添加一句说明";
    note.textContent = entry.note;
    copy.append(title, note);

    const media = createEl("div", "entry-media");
    const imageLink = createEl("a", "entry-image-link");
    imageLink.dataset.link = "";
    imageLink.target = "_blank";
    imageLink.rel = "noopener noreferrer";
    imageLink.tabIndex = 0;

    const image = document.createElement("img");
    image.src = cleanImage(entry.image, DEFAULT_ENTRIES[0].image);
    image.alt = entry.title ? entry.title + " 封面" : "入口封面";
    image.loading = "lazy";
    image.draggable = false;
    image.addEventListener(
      "error",
      function () {
        image.src = "assets/images/entry-01.svg";
      },
      { once: true }
    );

    const upload = createEl("button", "entry-upload");
    upload.type = "button";
    upload.dataset.upload = "";
    upload.setAttribute("aria-label", "更换入口图片");
    upload.title = "更换图片";
    upload.appendChild(createIcon("i-image"));

    imageLink.appendChild(image);
    media.append(imageLink, upload);

    const linkWrap = createEl("div", "entry-link");
    const urlLabel = createEl("label", "entry-link-label", "URL");
    const urlId = "url-" + entry.id.replace(/[^\w-]/g, "");
    urlLabel.htmlFor = urlId;

    const urlInput = document.createElement("input");
    urlInput.className = "entry-url";
    urlInput.id = urlId;
    urlInput.type = "url";
    urlInput.inputMode = "url";
    urlInput.autocomplete = "off";
    urlInput.spellcheck = false;
    urlInput.placeholder = "https://example.com";
    urlInput.value = entry.url;
    urlInput.dataset.url = "";

    const open = createEl("a", "entry-open");
    open.dataset.link = "";
    open.target = "_blank";
    open.rel = "noopener noreferrer";
    open.tabIndex = 0;
    open.append(document.createTextNode("打开"), createIcon("i-external"));

    linkWrap.append(urlLabel, urlInput, open);

    const remove = createEl("button", "entry-delete");
    remove.type = "button";
    remove.dataset.delete = "";
    remove.setAttribute("aria-label", "删除这个入口");
    remove.title = "删除这一排";
    remove.append(createIcon("i-trash"), createEl("span", "delete-label", "删除"));

    card.append(number, copy, media, linkWrap, remove);
    updateEntryLinks(card, entry);
    return card;
  }

  function updateEntryLinks(card, entry) {
    const href = safeHref(entry.url);
    card.querySelectorAll("[data-link]").forEach(function (link) {
      if (href) {
        link.setAttribute("href", href);
        link.removeAttribute("aria-disabled");
        link.tabIndex = 0;
      } else {
        link.removeAttribute("href");
        link.setAttribute("aria-disabled", "true");
        link.tabIndex = 0;
      }
    });
    const image = card.querySelector("img");
    if (image) {
      image.alt = entry.title ? entry.title + " 封面" : "入口封面";
    }
    const imageLink = card.querySelector(".entry-image-link");
    if (imageLink) {
      imageLink.setAttribute(
        "aria-label",
        href ? "打开 " + (entry.title || "入口") : "尚未填写有效网址"
      );
    }
  }

  function updateEntryCard(card, entry) {
    const image = card.querySelector("img");
    if (image) image.src = cleanImage(entry.image, DEFAULT_ENTRIES[0].image);
    updateEntryLinks(card, entry);
  }

  /* ------------------------------------------------------------
     Editing
     ------------------------------------------------------------ */

  function sanitizeEditableText(value) {
    return String(value || "")
      .replace(/\u00a0/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function readEditableText(node) {
    return sanitizeEditableText(node.innerText || node.textContent || "");
  }

  function placeCaretAtEnd(node) {
    node.focus();
    const range = document.createRange();
    range.selectNodeContents(node);
    range.collapse(false);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }

  function insertPlainText(text) {
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount) return;
    const range = selection.getRangeAt(0);
    range.deleteContents();
    const node = document.createTextNode(text.replace(/\s+/g, " "));
    range.insertNode(node);
    range.setStartAfter(node);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  function bindEditable(node, onCommit) {
    node.addEventListener("paste", function (event) {
      event.preventDefault();
      const text = (event.clipboardData || window.clipboardData).getData(
        "text/plain"
      );
      insertPlainText(text);
      node.dispatchEvent(new Event("input", { bubbles: true }));
    });

    node.addEventListener("keydown", function (event) {
      if (event.key === "Enter") {
        event.preventDefault();
        node.blur();
      }
      if (event.key === "Escape") {
        event.preventDefault();
        node.blur();
      }
    });

    node.addEventListener("blur", function () {
      const text = readEditableText(node);
      node.textContent = text;
      onCommit(text, true);
    });
  }

  function handleHeroInput(event) {
    const field = event.target.closest("[data-hero]");
    if (!field) return;
    state.hero[field.dataset.hero] = sanitizeEditableText(
      field.innerText || field.textContent
    );
    scheduleSave();
  }

  function handleHeroCommit(field, text) {
    state.hero[field.dataset.hero] = text;
    scheduleSave();
  }

  function handleEntryInput(event) {
    const field = event.target.closest("[data-field]");
    if (!field) return;
    const card = field.closest(".entry");
    const entry = entryById(card.dataset.id);
    if (!entry) return;
    entry[field.dataset.field] = sanitizeEditableText(
      field.innerText || field.textContent
    );
    if (field.dataset.field === "title") {
      updateEntryLinks(card, entry);
    }
    scheduleSave();
  }

  function handleEntryCommit(event) {
    const field = event.target.closest("[data-field]");
    if (!field) return;
    const card = field.closest(".entry");
    const entry = entryById(card.dataset.id);
    if (!entry) return;
    const text = readEditableText(field);
    field.textContent = text;
    entry[field.dataset.field] = text;
    if (field.dataset.field === "title") {
      updateEntryLinks(card, entry);
    }
    scheduleSave();
  }

  function handleUrlInput(event) {
    const input = event.target.closest("[data-url]");
    if (!input) return;
    const card = input.closest(".entry");
    const entry = entryById(card.dataset.id);
    if (!entry) return;
    entry.url = input.value;
    input.removeAttribute("aria-invalid");
    updateEntryLinks(card, entry);
    scheduleSave();
  }

  function handleUrlBlur(event) {
    const input = event.target.closest("[data-url]");
    if (!input) return;
    const card = input.closest(".entry");
    const entry = entryById(card.dataset.id);
    if (!entry) return;
    const normalized = normalizeUrl(input.value);
    if (input.value.trim() && !normalized) {
      input.setAttribute("aria-invalid", "true");
      showToast("请输入有效的 http:// 或 https:// 网址。", "error");
      entry.url = input.value.trim();
    } else {
      input.removeAttribute("aria-invalid");
      input.value = normalized;
      entry.url = normalized;
    }
    updateEntryLinks(card, entry);
    scheduleSave();
  }

  function handleLinkClick(event) {
    const link = event.target.closest("[data-link]");
    if (!link) return;
    if (!link.getAttribute("href")) {
      event.preventDefault();
      showToast("请先填写有效网址。", "error");
    }
  }

  /* ------------------------------------------------------------
     Images
     ------------------------------------------------------------ */

  function pickImage(target) {
    imageTarget = target;
    dom.imagePicker.value = "";
    dom.imagePicker.click();
  }

  function loadImageFromFile(file) {
    return new Promise(function (resolve, reject) {
      const objectUrl = URL.createObjectURL(file);
      const image = new Image();
      image.onload = function () {
        URL.revokeObjectURL(objectUrl);
        resolve(image);
      };
      image.onerror = function () {
        URL.revokeObjectURL(objectUrl);
        reject(new Error("无法读取图片"));
      };
      image.src = objectUrl;
    });
  }

  async function compressImage(file, maxEdge) {
    const image = await loadImageFromFile(file);
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    const scale = Math.min(1, maxEdge / Math.max(width, height));
    const targetWidth = Math.max(1, Math.round(width * scale));
    const targetHeight = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("无法处理图片");
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.fillStyle = "#f5f8fd";
    context.fillRect(0, 0, targetWidth, targetHeight);
    context.drawImage(image, 0, 0, targetWidth, targetHeight);

    let dataUrl = canvas.toDataURL("image/webp", 0.82);
    if (!dataUrl.startsWith("data:image/webp")) {
      dataUrl = canvas.toDataURL("image/jpeg", 0.86);
    }
    return dataUrl;
  }

  async function handleImageFile(file, target) {
    if (!file) return;
    if (!/^image\/(jpeg|png|webp|avif)$/i.test(file.type)) {
      showToast("请选择 JPG、PNG、WebP 或 AVIF 图片。", "error");
      return;
    }
    if (file.size > MAX_FILE_SIZE) {
      showToast("图片超过 15MB，请压缩后再试。", "error");
      return;
    }

    showToast("正在处理图片…");
    try {
      const dataUrl = await compressImage(
        file,
        target.type === "hero" ? MAX_IMAGE_EDGE : 1400
      );
      if (target.type === "hero") {
        state.hero.image = dataUrl;
        dom.heroImage.src = dataUrl;
        dom.heroImage.alt = state.hero.title
          ? state.hero.title + " 封面"
          : "首屏封面";
        saveNow();
        showToast("封面已更新。");
      } else {
        const entry = entryById(target.id);
        if (!entry) return;
        entry.image = dataUrl;
        const card = dom.entryList.querySelector(
          '.entry[data-id="' + CSS.escape(entry.id) + '"]'
        );
        if (card) updateEntryCard(card, entry);
        saveNow();
        showToast("入口图片已更新。");
      }
    } catch (error) {
      showToast("图片处理失败，请换一张试试。", "error");
    }
  }

  /* ------------------------------------------------------------
     Entries
     ------------------------------------------------------------ */

  function addEntry() {
    if (state.entries.length >= MAX_ENTRIES) {
      showToast("最多支持 " + MAX_ENTRIES + " 个入口。", "error");
      return;
    }
    const index = state.entries.length;
    const entry = {
      id: uid(),
      title: "",
      note: "",
      url: "",
      image: DEFAULT_ENTRIES[index % DEFAULT_ENTRIES.length].image,
    };
    state.entries.push(entry);
    renderEntries({ newId: entry.id });
    saveNow();
    showToast("已添加新入口。");
    window.requestAnimationFrame(function () {
      const card = dom.entryList.querySelector(
        '.entry[data-id="' + CSS.escape(entry.id) + '"]'
      );
      if (!card) return;
      const title = card.querySelector(".entry-title");
      card.scrollIntoView({ behavior: "smooth", block: "center" });
      window.setTimeout(function () {
        placeCaretAtEnd(title);
      }, 220);
    });
  }

  function requestDeleteEntry(card) {
    const entry = entryById(card.dataset.id);
    if (!entry) return;
    const name = entry.title || "这个入口";
    openConfirm({
      title: "删除「" + name + "」？",
      body: "删除后，该入口的文字、图片与网址将从本机数据中移除。此操作不可撤销。",
      confirmLabel: "删除",
      danger: true,
      onConfirm: function () {
        state.entries = state.entries.filter(function (item) {
          return item.id !== entry.id;
        });
        renderEntries();
        saveNow();
        showToast("入口已删除。");
      },
    });
  }

  /* ------------------------------------------------------------
     Backup
     ------------------------------------------------------------ */

  function exportBackup() {
    if (saveTimer) saveNow();
    const payload = {
      app: "tongji.navigation",
      exportedAt: new Date().toISOString(),
      state: state,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download =
      "tongji-navigation-backup-" +
      new Date().toISOString().slice(0, 10).replace(/-/g, "") +
      ".json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1000);
    showToast("备份已开始下载。");
  }

  function handleImportFile(event) {
    const file = event.target.files && event.target.files[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) {
      showToast("备份文件过大，无法导入。", "error");
      return;
    }

    const reader = new FileReader();
    reader.onload = function () {
      try {
        const parsed = JSON.parse(String(reader.result));
        const source = parsed && parsed.state ? parsed.state : parsed;
        if (!source || typeof source !== "object") throw new Error("invalid");
        const next = sanitizeState(source);
        openConfirm({
          title: "导入这份备份？",
          body:
            "当前本机数据将被覆盖，包括首屏文字、入口与图片。导入后会自动保存。",
          confirmLabel: "导入并覆盖",
          danger: false,
          onConfirm: function () {
            state = next;
            persistState();
            renderAll();
            closeDialog(dom.backupDialog);
            showToast("备份已导入。");
          },
        });
      } catch (error) {
        showToast("备份文件格式不正确。", "error");
      }
    };
    reader.onerror = function () {
      showToast("无法读取备份文件。", "error");
    };
    reader.readAsText(file);
  }

  function requestReset() {
    openConfirm({
      title: "恢复初始示例？",
      body: "当前所有入口与首屏修改将被三条示例入口替换。建议先导出备份。",
      confirmLabel: "恢复示例",
      danger: true,
      onConfirm: function () {
        state = createDefaultState();
        persistState();
        renderAll();
        closeDialog(dom.backupDialog);
        showToast("已恢复初始示例。");
      },
    });
  }

  /* ------------------------------------------------------------
     Event wiring
     ------------------------------------------------------------ */

  function cacheDom() {
    dom.gate = $("#gate");
    dom.app = $("#app");
    dom.gateForm = $("#gateForm");
    dom.password = $("#password");
    dom.passwordField = $(".password-field");
    dom.passwordToggle = $("#togglePassword");
    dom.gateError = $("#gateError");
    dom.unlockBtn = $("#unlockBtn");

    dom.saveStatus = $("#saveStatus");
    dom.saveStatusText = $("#saveStatusText");
    dom.backupBtn = $("#backupBtn");
    dom.lockBtn = $("#lockBtn");

    dom.heroTitle = $("#heroTitle");
    dom.heroSub = $(".hero-sub");
    dom.heroDesc = $(".hero-desc");
    dom.heroImage = $("#heroImage");
    dom.heroMedia = $("#heroMedia");
    dom.heroUpload = $("#heroUpload");
    dom.heroCount = $("#heroCount");
    dom.heroUpdated = $("#heroUpdated");

    dom.entryList = $("#entryList");
    dom.addEntry = $("#addEntry");

    dom.backupDialog = $("#backupDialog");
    dom.exportBtn = $("#exportBtn");
    dom.importBtn = $("#importBtn");
    dom.resetBtn = $("#resetBtn");
    dom.storageSize = $("#storageSize");
    dom.storageMeter = $("#storageMeter");
    dom.footerBackup = $("#footerBackup");

    dom.confirmDialog = $("#confirmDialog");
    dom.confirmTitle = $("#confirmTitle");
    dom.confirmBody = $("#confirmBody");
    dom.confirmCancel = $("#confirmCancel");
    dom.confirmOk = $("#confirmOk");

    dom.toast = $("#toast");
    dom.toastText = $("#toastText");
    dom.imagePicker = $("#imagePicker");
    dom.importPicker = $("#importPicker");
  }

  function bindEvents() {
    dom.gateForm.addEventListener("submit", handleUnlock);
    dom.passwordToggle.addEventListener("click", togglePasswordVisibility);
    dom.password.addEventListener("input", function () {
      dom.gateError.textContent = "";
      dom.passwordField.classList.remove("is-error");
    });

    dom.lockBtn.addEventListener("click", lock);
    dom.backupBtn.addEventListener("click", openBackupDialog);
    dom.footerBackup.addEventListener("click", openBackupDialog);

    document.querySelectorAll("[data-close]").forEach(function (button) {
      button.addEventListener("click", function () {
        closeDialog(document.getElementById(button.dataset.close));
      });
    });

    dom.exportBtn.addEventListener("click", exportBackup);
    dom.importBtn.addEventListener("click", function () {
      dom.importPicker.value = "";
      dom.importPicker.click();
    });
    dom.resetBtn.addEventListener("click", requestReset);
    dom.importPicker.addEventListener("change", handleImportFile);

    dom.addEntry.addEventListener("click", addEntry);

    dom.heroUpload.addEventListener("click", function () {
      pickImage({ type: "hero" });
    });
    dom.heroImage.addEventListener("click", function () {
      pickImage({ type: "hero" });
    });
    dom.heroImage.addEventListener("keydown", function (event) {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        pickImage({ type: "hero" });
      }
    });
    dom.heroImage.tabIndex = 0;
    dom.heroImage.setAttribute("role", "button");
    dom.heroImage.setAttribute("aria-label", "更换首屏封面");

    document.querySelectorAll("[data-hero]").forEach(function (field) {
      field.addEventListener("input", handleHeroInput);
      bindEditable(field, function (text) {
        handleHeroCommit(field, text);
      });
    });

    dom.entryList.addEventListener("input", function (event) {
      if (event.target.closest("[data-field]")) {
        handleEntryInput(event);
      } else if (event.target.closest("[data-url]")) {
        handleUrlInput(event);
      }
    });

    dom.entryList.addEventListener(
      "blur",
      function (event) {
        if (event.target.closest("[data-field]")) {
          handleEntryCommit(event);
        } else if (event.target.closest("[data-url]")) {
          handleUrlBlur(event);
        }
      },
      true
    );

    dom.entryList.addEventListener("click", function (event) {
      const upload = event.target.closest("[data-upload]");
      if (upload) {
        const card = upload.closest(".entry");
        pickImage({ type: "entry", id: card.dataset.id });
        return;
      }

      const remove = event.target.closest("[data-delete]");
      if (remove) {
        requestDeleteEntry(remove.closest(".entry"));
        return;
      }

      handleLinkClick(event);
    });

    dom.entryList.addEventListener("keydown", function (event) {
      if (event.key !== "Enter" && event.key !== " ") return;
      const link = event.target.closest("[data-link]");
      if (link && !link.getAttribute("href")) {
        event.preventDefault();
        showToast("请先填写有效网址。", "error");
      }
    });

    dom.imagePicker.addEventListener("change", function (event) {
      const file = event.target.files && event.target.files[0];
      const target = imageTarget;
      imageTarget = null;
      if (file && target) handleImageFile(file, target);
    });

    dom.confirmCancel.addEventListener("click", function () {
      confirmAction = null;
      closeDialog(dom.confirmDialog);
    });
    dom.confirmOk.addEventListener("click", function () {
      const action = confirmAction;
      confirmAction = null;
      closeDialog(dom.confirmDialog);
      if (action) action();
    });
    dom.confirmDialog.addEventListener("close", function () {
      confirmAction = null;
    });

    [dom.backupDialog, dom.confirmDialog].forEach(function (dialog) {
      dialog.addEventListener("click", function (event) {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        const outside =
          event.clientX < rect.left ||
          event.clientX > rect.right ||
          event.clientY < rect.top ||
          event.clientY > rect.bottom;
        if (outside) dialog.close();
      });
    });

    // Hero image drag & drop
    ["dragenter", "dragover"].forEach(function (type) {
      dom.heroMedia.addEventListener(type, function (event) {
        event.preventDefault();
        dom.heroMedia.classList.add("is-dragover");
      });
    });
    ["dragleave", "drop"].forEach(function (type) {
      dom.heroMedia.addEventListener(type, function (event) {
        event.preventDefault();
        dom.heroMedia.classList.remove("is-dragover");
      });
    });
    dom.heroMedia.addEventListener("drop", function (event) {
      const file =
        event.dataTransfer &&
        event.dataTransfer.files &&
        event.dataTransfer.files[0];
      if (file) handleImageFile(file, { type: "hero" });
    });

    window.addEventListener("pagehide", function () {
      if (saveTimer) persistState({ silent: true });
    });

    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden" && saveTimer) {
        persistState({ silent: true });
      }
    });

    window.addEventListener("storage", function (event) {
      if (event.key !== STORAGE_KEY || !event.newValue) return;
      try {
        state = sanitizeState(JSON.parse(event.newValue));
        if (initialized) {
          renderAll();
          showToast("已同步其他标签页的修改。");
        }
      } catch (error) {}
    });
  }

  function init() {
    cacheDom();
    state = loadState();
    bindEvents();

    const unlocked = document.documentElement.classList.contains("is-unlocked");
    if (unlocked) {
      unlock({ instant: true });
    } else {
      window.setTimeout(function () {
        dom.password.focus();
      }, 400);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
