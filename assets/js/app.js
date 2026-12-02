/* ============================================================
   KSKBL — tongji.navigation
   Native JavaScript · compact index + local folders
   ============================================================ */

(function () {
  "use strict";

  const STORAGE_KEY = "kskbl.index.v1";
  const UNLOCK_KEY = "kskbl.unlocked";
  const PASSWORD_HASH =
    "65be1c229bf2fe4ee22ae2a9eb06d7463d2808f5591a7d98374769be85d2a65f";
  const PASSWORD_HASH_FALLBACK = "f84335d5";
  const MAX_ENTRIES = 100;
  const MAX_FOLDERS = 40;
  const MAX_FILE_SIZE = 15 * 1024 * 1024;
  const STORAGE_BUDGET = 5 * 1024 * 1024;

  const DEFAULT_FOLDERS = [
    { id: "folder-work", name: "工作台" },
    { id: "folder-reading", name: "灵感库" },
  ];

  const DEFAULT_ENTRIES = [
    {
      id: "entry-github",
      title: "GitHub",
      note: "代码、版本与协作",
      url: "https://github.com",
      image: "assets/images/entry-01.svg",
      folderId: "folder-work",
    },
    {
      id: "entry-notion",
      title: "Notion",
      note: "笔记、知识与计划",
      url: "https://www.notion.so",
      image: "assets/images/entry-02.svg",
      folderId: "folder-reading",
    },
    {
      id: "entry-figma",
      title: "Figma",
      note: "界面与视觉设计",
      url: "https://www.figma.com",
      image: "assets/images/entry-03.svg",
      folderId: "folder-work",
    },
    {
      id: "entry-drive",
      title: "Drive",
      note: "文件与资料",
      url: "https://drive.google.com",
      image: "assets/images/entry-04.svg",
      folderId: "folder-work",
    },
  ];

  const dom = {};
  let state = null;
  let initialized = false;
  let saveTimer = null;
  let toastTimer = null;
  let imageTarget = null;
  let confirmAction = null;
  let folderEditorState = null;
  let currentFolderId = null;
  let selectionMode = false;
  let sortMode = false;
  let draggedId = null;
  const selectedIds = new Set();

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
      "item-" +
      Date.now().toString(36) +
      "-" +
      Math.random().toString(36).slice(2, 9)
    );
  }

  function clip(value, max) {
    if (typeof value !== "string") return "";
    return value.slice(0, max);
  }

  function pad(value) {
    return String(value).padStart(2, "0");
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

  function prefersReducedMotion() {
    return (
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }

  function scrollPageTop() {
    window.scrollTo({
      top: 0,
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  }

  function canDragSort() {
    if (!sortMode || !window.matchMedia) return sortMode;
    return !(
      window.matchMedia("(max-width: 760px)").matches ||
      window.matchMedia("(pointer: coarse)").matches
    );
  }

  /* ------------------------------------------------------------
     Data
     ------------------------------------------------------------ */

  function createDefaultState() {
    return {
      version: 2,
      folders: DEFAULT_FOLDERS.map(function (folder) {
        return Object.assign({}, folder);
      }),
      entries: DEFAULT_ENTRIES.map(function (entry) {
        return Object.assign({}, entry);
      }),
      updatedAt: new Date().toISOString(),
    };
  }

  function sanitizeState(raw) {
    const fallback = createDefaultState();
    const source = raw && typeof raw === "object" ? raw : {};

    const folders = [];
    const folderIds = new Set();
    const folderSource = Array.isArray(source.folders) ? source.folders : [];

    folderSource.slice(0, MAX_FOLDERS).forEach(function (item) {
      if (!item || typeof item !== "object") return;
      let id =
        typeof item.id === "string" && /^[\w-]{1,80}$/.test(item.id)
          ? item.id
          : uid();
      if (folderIds.has(id)) id = uid();
      folderIds.add(id);
      const name = clip(item.name, 30).replace(/\s+/g, " ").trim();
      folders.push({ id: id, name: name || "未命名文件夹" });
    });

    const entries = [];
    const seen = new Set();
    const entrySource = Array.isArray(source.entries) ? source.entries : [];

    entrySource.slice(0, MAX_ENTRIES).forEach(function (item, index) {
      if (!item || typeof item !== "object") return;
      let id =
        typeof item.id === "string" && /^[\w-]{1,80}$/.test(item.id)
          ? item.id
          : uid();
      if (seen.has(id)) id = uid();
      seen.add(id);

      const folderId =
        typeof item.folderId === "string" && folderIds.has(item.folderId)
          ? item.folderId
          : null;

      entries.push({
        id: id,
        title: clip(item.title, 100),
        note: clip(item.note, 300),
        url: clip(item.url, 2000),
        image: cleanImage(
          item.image,
          DEFAULT_ENTRIES[index % DEFAULT_ENTRIES.length].image
        ),
        folderId: folderId,
      });
    });

    const updatedAt =
      typeof source.updatedAt === "string" &&
      !Number.isNaN(new Date(source.updatedAt).getTime())
        ? source.updatedAt
        : fallback.updatedAt;

    return {
      version: 2,
      folders: folders,
      entries: entries,
      updatedAt: updatedAt,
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

  function folderById(id) {
    if (!state || !id) return null;
    return (
      state.folders.find(function (folder) {
        return folder.id === id;
      }) || null
    );
  }

  function entryById(id) {
    if (!state) return null;
    return (
      state.entries.find(function (entry) {
        return entry.id === id;
      }) || null
    );
  }

  function folderEntryCount(id) {
    if (!state) return 0;
    return state.entries.filter(function (entry) {
      return entry.folderId === id;
    }).length;
  }

  function unfiledCount() {
    if (!state) return 0;
    return state.entries.filter(function (entry) {
      return !folderById(entry.folderId);
    }).length;
  }

  function visibleEntries() {
    if (!state) return [];
    if (currentFolderId === null) return state.entries;
    if (currentFolderId === "unfiled") {
      return state.entries.filter(function (entry) {
        return !folderById(entry.folderId);
      });
    }
    return state.entries.filter(function (entry) {
      return entry.folderId === currentFolderId;
    });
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
    if (dom.indexCount) {
      dom.indexCount.textContent = pad(visibleEntries().length);
    }
    if (dom.indexUpdated) {
      dom.indexUpdated.textContent = formatUpdated(state.updatedAt);
    }
    if (dom.folderCount) {
      dom.folderCount.textContent = String(state.folders.length);
    }
    updateFilterBar();
    updateSelectionBar();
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

  function bindDialogBackdrop(dialog) {
    if (!dialog) return;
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
    closeDrawer();
    setSortMode(false, { render: false, silent: true });
    setSelectionMode(false);
    closeDialog(dom.backupDialog);
    closeDialog(dom.confirmDialog);
    closeDialog(dom.folderDialog);
    closeDialog(dom.folderPickerDialog);
    folderEditorState = null;
    try {
      sessionStorage.removeItem(UNLOCK_KEY);
    } catch (error) {}
    document.documentElement.classList.remove("is-unlocked");
    document.body.classList.remove("is-selecting", "drawer-open");
    if (dom.selectionBar) dom.selectionBar.hidden = true;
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
    renderFolders();
    renderEntries();
    updateMeta();
    setSaveStatus("saved");
  }

  function makeFolderRow(key, label, count, active, isReal, iconName) {
    const row = createEl("div", "folder-row");
    const main = createEl("button", "folder-main");
    main.type = "button";
    main.dataset.folderFilter = key;
    main.setAttribute("aria-pressed", active ? "true" : "false");
    if (active) main.classList.add("is-active");
    main.append(createIcon(iconName || "i-folder"));
    main.append(createEl("span", "folder-name-text", label));
    main.append(createEl("span", "folder-count", String(count)));

    row.append(main);

    if (isReal) {
      const actions = createEl("div", "folder-actions");
      const rename = createEl("button", "folder-action");
      rename.type = "button";
      rename.dataset.folderRename = "";
      rename.dataset.id = key;
      rename.setAttribute("aria-label", "重命名文件夹 " + label);
      rename.title = "重命名";
      rename.append(createIcon("i-edit"));

      const remove = createEl("button", "folder-action");
      remove.type = "button";
      remove.dataset.folderDelete = "";
      remove.dataset.id = key;
      remove.setAttribute("aria-label", "删除文件夹 " + label);
      remove.title = "删除";
      remove.append(createIcon("i-trash"));

      actions.append(rename, remove);
      row.append(actions);
    }

    return row;
  }

  function renderFolders() {
    if (!dom.folderList) return;
    dom.folderList.replaceChildren();
    dom.folderList.append(
      makeFolderRow("all", "全部入口", state.entries.length, currentFolderId === null, false, "i-folder")
    );
    dom.folderList.append(
      makeFolderRow(
        "unfiled",
        "未分类",
        unfiledCount(),
        currentFolderId === "unfiled",
        false,
        "i-minus"
      )
    );

    state.folders.forEach(function (folder) {
      dom.folderList.append(
        makeFolderRow(
          folder.id,
          folder.name,
          folderEntryCount(folder.id),
          currentFolderId === folder.id,
          true,
          "i-folder"
        )
      );
    });

    if (!state.folders.length) {
      const empty = createEl("div", "folder-empty");
      empty.textContent = "还没有文件夹。新建一个，把入口收进去。";
      dom.folderList.append(empty);
    }

    if (dom.folderCount) dom.folderCount.textContent = String(state.folders.length);
    if (dom.folderCountInline) {
      dom.folderCountInline.textContent = String(state.folders.length);
    }
  }

  function renderEntries(options) {
    const opts = options || {};
    const entries = visibleEntries();
    dom.entryList.replaceChildren();

    if (!entries.length) {
      const empty = createEl("div", "empty-state");
      let title = "还没有入口";
      let copy = "点击下方「添加新入口」，把第一个重要的网站放进来。";
      if (currentFolderId === "unfiled") {
        title = "未分类里还没有入口";
        copy = "所有入口都已归入文件夹，或可以新建一个入口。";
      } else if (currentFolderId !== null) {
        const folder = folderById(currentFolderId);
        title = "「" + (folder ? folder.name : "文件夹") + "」还是空的";
        copy = "点击下方「添加新入口」，它会自动加入这个文件夹。";
      }
      empty.append(createEl("strong", "", title), createEl("p", "", copy));
      dom.entryList.appendChild(empty);
    }

    entries.forEach(function (entry, index) {
      const card = buildEntry(entry, index, entries.length);
      if (opts.newId && entry.id === opts.newId) card.classList.add("is-new");
      dom.entryList.appendChild(card);
    });

    updateMeta();
  }

  function buildEntry(entry, index, total) {
    const card = createEl("article", "entry");
    card.dataset.id = entry.id;
    card.tabIndex = -1;
    card.draggable = canDragSort();
    if (sortMode) card.classList.add("is-sortable");
    if (selectedIds.has(entry.id)) card.classList.add("is-selected");

    const dragHandle = createEl("span", "entry-drag");
    dragHandle.setAttribute("aria-hidden", "true");
    dragHandle.append(createIcon("i-grip"));

    const select = createEl("label", "entry-select");
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.dataset.select = "";
    checkbox.checked = selectedIds.has(entry.id);
    checkbox.setAttribute("aria-label", "选择 " + (entry.title || "这个入口"));
    select.append(checkbox, createEl("span"));

    const thumb = createEl("div", "entry-thumb");
    const imageLink = createEl("a", "entry-thumb-link");
    imageLink.dataset.link = "";
    imageLink.target = "_blank";
    imageLink.rel = "noopener noreferrer";
    imageLink.tabIndex = sortMode ? -1 : 0;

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
    upload.disabled = sortMode;
    upload.append(createIcon("i-image"));

    imageLink.appendChild(image);
    thumb.append(imageLink, upload);

    const body = createEl("div", "entry-body");
    const kicker = createEl("div", "entry-kicker");
    kicker.append(createEl("span", "entry-number", pad(index + 1)));

    const folder = folderById(entry.folderId);
    if (folder) {
      const chip = createEl("button", "entry-folder-chip");
      chip.type = "button";
      chip.dataset.folderChip = folder.id;
      chip.title = "查看文件夹：" + folder.name;
      chip.disabled = sortMode;
      chip.append(createIcon("i-folder"), createEl("span", "", folder.name));
      kicker.append(chip);
    }

    const title = createEl("h3", "entry-title");
    title.contentEditable = sortMode ? "false" : "true";
    title.spellcheck = false;
    title.setAttribute("role", "textbox");
    title.setAttribute("aria-label", "入口标题");
    title.dataset.field = "title";
    title.dataset.placeholder = "入口名称";
    title.textContent = entry.title;

    const note = createEl("p", "entry-note");
    note.contentEditable = sortMode ? "false" : "true";
    note.spellcheck = false;
    note.setAttribute("role", "textbox");
    note.setAttribute("aria-label", "入口说明");
    note.dataset.field = "note";
    note.dataset.placeholder = "添加一句说明";
    note.textContent = entry.note;

    const bottom = createEl("div", "entry-bottom");
    const urlInput = document.createElement("input");
    urlInput.className = "entry-url";
    urlInput.type = "url";
    urlInput.inputMode = "url";
    urlInput.autocomplete = "off";
    urlInput.spellcheck = false;
    urlInput.placeholder = "https://example.com";
    urlInput.value = entry.url;
    urlInput.dataset.url = "";
    urlInput.disabled = sortMode;
    urlInput.setAttribute("aria-label", "入口网址");

    const open = createEl("a", "entry-open");
    open.dataset.link = "";
    open.target = "_blank";
    open.rel = "noopener noreferrer";
    open.tabIndex = sortMode ? -1 : 0;
    open.append(document.createTextNode("打开"), createIcon("i-external"));

    bottom.append(urlInput, open);
    body.append(kicker, title, note, bottom);

    const remove = createEl("button", "entry-delete");
    remove.type = "button";
    remove.dataset.delete = "";
    remove.setAttribute("aria-label", "删除这个入口");
    remove.title = "删除这一排";
    remove.append(createIcon("i-trash"));

    const sortControls = createEl("div", "entry-sort-controls");
    const moveUp = createEl("button", "entry-sort-btn");
    moveUp.type = "button";
    moveUp.dataset.move = "-1";
    moveUp.disabled = index === 0;
    moveUp.setAttribute("aria-label", "向前移动");
    moveUp.title = "向前移动";
    moveUp.append(createIcon("i-chevron-up"));

    const moveDown = createEl("button", "entry-sort-btn");
    moveDown.type = "button";
    moveDown.dataset.move = "1";
    moveDown.disabled = index === total - 1;
    moveDown.setAttribute("aria-label", "向后移动");
    moveDown.title = "向后移动";
    moveDown.append(createIcon("i-chevron-down"));

    sortControls.append(moveUp, moveDown);

    const actions = createEl("div", "entry-actions");
    actions.append(remove, sortControls);

    card.append(dragHandle, select, thumb, body, actions);
    updateEntryLinks(card, entry);
    return card;
  }

  function updateEntryLinks(card, entry) {
    const href = safeHref(entry.url);
    card.querySelectorAll("[data-link]").forEach(function (link) {
      if (href) {
        link.setAttribute("href", href);
        link.removeAttribute("aria-disabled");
        link.tabIndex = sortMode ? -1 : 0;
      } else {
        link.removeAttribute("href");
        link.setAttribute("aria-disabled", "true");
        link.tabIndex = sortMode ? -1 : 0;
      }
    });
    const image = card.querySelector("img");
    if (image) {
      image.alt = entry.title ? entry.title + " 封面" : "入口封面";
    }
    const imageLink = card.querySelector(".entry-thumb-link");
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

  function cardById(id) {
    if (!dom.entryList) return null;
    return dom.entryList.querySelector(
      '.entry[data-id="' + CSS.escape(id) + '"]'
    );
  }

  function updateFilterBar() {
    if (!dom.filterBar) return;
    if (currentFolderId === null) {
      dom.filterBar.hidden = true;
      return;
    }

    let label = "未分类";
    if (currentFolderId !== "unfiled") {
      const folder = folderById(currentFolderId);
      if (!folder) {
        currentFolderId = null;
        dom.filterBar.hidden = true;
        return;
      }
      label = folder.name;
    }

    dom.filterBar.hidden = false;
    dom.filterName.textContent = label;
    dom.filterCount.textContent = pad(visibleEntries().length);
  }

  function updateSelectionBar() {
    if (!dom.selectionBar) return;
    if (!selectionMode) {
      dom.selectionBar.hidden = true;
      return;
    }

    dom.selectionBar.hidden = false;
    const count = selectedIds.size;
    dom.selectedCount.textContent = String(count);
    dom.assignFolderBtn.disabled = count === 0;

    let hasFolder = false;
    selectedIds.forEach(function (id) {
      const entry = entryById(id);
      if (entry && entry.folderId && folderById(entry.folderId)) {
        hasFolder = true;
      }
    });
    dom.removeFolderBtn.disabled = !hasFolder;

    const visible = visibleEntries();
    const allSelected =
      visible.length > 0 &&
      visible.every(function (entry) {
        return selectedIds.has(entry.id);
      });
    dom.selectAllBtn.textContent = allSelected ? "取消全选" : "全选";
  }

  function clearDropIndicators() {
    if (!dom.entryList) return;
    dom.entryList
      .querySelectorAll(".is-drop-before, .is-drop-after")
      .forEach(function (card) {
        card.classList.remove("is-drop-before", "is-drop-after");
      });
  }

  function clearDragState() {
    clearDropIndicators();
    if (dom.entryList) {
      dom.entryList.querySelectorAll(".is-dragging").forEach(function (card) {
        card.classList.remove("is-dragging");
      });
    }
    draggedId = null;
  }

  function applyVisibleOrder(newVisible) {
    const oldVisible = visibleEntries();
    const visibleIds = new Set(
      oldVisible.map(function (entry) {
        return entry.id;
      })
    );

    let cursor = 0;
    state.entries = state.entries.map(function (entry) {
      if (!visibleIds.has(entry.id)) return entry;
      const replacement = newVisible[cursor];
      cursor += 1;
      return replacement || entry;
    });

    saveNow();
    renderEntries();
  }

  function moveEntryBy(id, delta) {
    const visible = visibleEntries();
    const from = visible.findIndex(function (entry) {
      return entry.id === id;
    });
    if (from < 0) return;
    const target = from + delta;
    if (target < 0 || target >= visible.length) return;

    const moved = visible.splice(from, 1)[0];
    visible.splice(target, 0, moved);
    applyVisibleOrder(visible);
    showToast("已调整顺序。");

    const card = cardById(id);
    if (!card) return;
    const button = card.querySelector('[data-move="' + delta + '"]');
    if (button && !button.disabled) {
      button.focus({ preventScroll: true });
    } else {
      card.focus({ preventScroll: true });
    }
  }

  function moveEntry(id, targetId, position, announce) {
    const visible = visibleEntries();
    const from = visible.findIndex(function (entry) {
      return entry.id === id;
    });
    if (from < 0) return;
    if (targetId === id) return;

    const moved = visible[from];
    const without = visible.filter(function (entry) {
      return entry.id !== id;
    });

    let index = targetId
      ? without.findIndex(function (entry) {
          return entry.id === targetId;
        })
      : without.length;
    if (index < 0) index = without.length;
    if (position === "after") index += 1;
    without.splice(index, 0, moved);
    applyVisibleOrder(without);
    if (announce) showToast("顺序已更新。");
  }

  function setSortMode(enabled, options) {
    const opts = options || {};
    const next = !!enabled;
    if (next && selectionMode) {
      setSelectionMode(false, { render: false });
    }
    sortMode = next;
    document.body.classList.toggle("is-sorting", sortMode);
    if (dom.sortToggle) {
      dom.sortToggle.textContent = sortMode ? "完成" : "排序";
      dom.sortToggle.setAttribute("aria-pressed", sortMode ? "true" : "false");
    }
    if (dom.sectionNote) {
      dom.sectionNote.innerHTML = sortMode
        ? "拖动卡片，或用右侧 ↑ ↓ 调整顺序。<br>完成后点「完成」保存。"
        : "点击图片或「打开」即可跳转。<br>所有更改自动保存在本机。";
    }
    if (sortMode) {
      closeDrawer();
    } else {
      clearDragState();
    }
    if (opts.render !== false) renderEntries();
    if (!opts.silent) {
      showToast(
        sortMode
          ? "拖动卡片，或用右侧 ↑ ↓ 调整顺序。"
          : "排序已保存。"
      );
    }
  }

  function setSelectionMode(enabled, options) {
    const opts = options || {};
    if (enabled && sortMode) {
      setSortMode(false, { render: false, silent: true });
    }
    const was = selectionMode;
    selectionMode = !!enabled;
    if (!selectionMode || !was) selectedIds.clear();

    document.body.classList.toggle("is-selecting", selectionMode);
    if (dom.selectToggle) {
      dom.selectToggle.textContent = selectionMode ? "完成" : "选择";
      dom.selectToggle.setAttribute("aria-pressed", selectionMode ? "true" : "false");
    }
    if (dom.selectionBar) dom.selectionBar.hidden = !selectionMode;
    if (selectionMode) {
      closeDrawer();
    } else {
      closeDialog(dom.folderPickerDialog);
    }

    if (opts.render !== false) {
      renderEntries();
    } else {
      updateSelectionBar();
    }
  }

  function toggleEntrySelection(id, force) {
    if (!selectionMode) return;
    const shouldSelect =
      typeof force === "boolean" ? force : !selectedIds.has(id);
    if (shouldSelect) selectedIds.add(id);
    else selectedIds.delete(id);

    const card = cardById(id);
    if (card) {
      card.classList.toggle("is-selected", shouldSelect);
      const checkbox = card.querySelector("[data-select]");
      if (checkbox) checkbox.checked = shouldSelect;
    }
    updateSelectionBar();
  }

  function selectAllVisible() {
    const entries = visibleEntries();
    if (!entries.length) return;
    const allSelected = entries.every(function (entry) {
      return selectedIds.has(entry.id);
    });
    if (allSelected) selectedIds.clear();
    else {
      entries.forEach(function (entry) {
        selectedIds.add(entry.id);
      });
    }
    renderEntries();
  }

  function setFolderFilter(value) {
    let next = value;
    if (next === "all") next = null;
    if (next !== null && next !== "unfiled" && !folderById(next)) next = null;
    if (sortMode) setSortMode(false, { render: false, silent: true });
    currentFolderId = next;
    setSelectionMode(false, { render: false });
    closeDrawer();
    renderAll();
    scrollPageTop();
  }

  /* ------------------------------------------------------------
     Drawer
     ------------------------------------------------------------ */

  function isDrawerOpen() {
    return !!(dom.folderDrawer && dom.folderDrawer.classList.contains("is-open"));
  }

  function openDrawer() {
    if (sortMode) setSortMode(false, { silent: true });
    if (selectionMode) setSelectionMode(false);
    renderFolders();
    dom.folderDrawer.classList.add("is-open");
    dom.folderDrawer.removeAttribute("inert");
    dom.folderDrawer.setAttribute("aria-hidden", "false");
    dom.folderBackdrop.classList.add("is-open");
    dom.folderToggle.setAttribute("aria-expanded", "true");
    if (dom.folderToggleInline) {
      dom.folderToggleInline.setAttribute("aria-expanded", "true");
    }
    document.body.classList.add("drawer-open");
    window.setTimeout(function () {
      dom.folderClose.focus();
    }, 60);
  }

  function closeDrawer() {
    if (!isDrawerOpen()) return;
    dom.folderDrawer.classList.remove("is-open");
    dom.folderDrawer.setAttribute("aria-hidden", "true");
    dom.folderDrawer.setAttribute("inert", "");
    dom.folderBackdrop.classList.remove("is-open");
    dom.folderToggle.setAttribute("aria-expanded", "false");
    if (dom.folderToggleInline) {
      dom.folderToggleInline.setAttribute("aria-expanded", "false");
    }
    document.body.classList.remove("drawer-open");
    const trigger =
      window.matchMedia && window.matchMedia("(max-width: 1100px)").matches
        ? dom.folderToggleInline
        : dom.folderToggle;
    if (trigger) trigger.focus();
  }

  /* ------------------------------------------------------------
     Folders
     ------------------------------------------------------------ */

  function openFolderEditor(options) {
    const opts = options || {};
    const mode = opts.mode === "rename" ? "rename" : "create";
    let name = "";
    if (mode === "rename") {
      const folder = folderById(opts.folderId);
      if (!folder) return;
      name = folder.name;
    }

    folderEditorState = {
      mode: mode,
      folderId: opts.folderId || null,
      onSave: opts.onSave || null,
    };

    dom.folderDialogTitle.textContent =
      mode === "rename" ? "重命名文件夹" : "新建文件夹";
    dom.folderName.value = name;
    dom.folderError.textContent = "";
    if (!dom.folderDialog.open) dom.folderDialog.showModal();
    window.setTimeout(function () {
      dom.folderName.focus();
      dom.folderName.select();
    }, 60);
  }

  function handleFolderSubmit(event) {
    event.preventDefault();
    const editor = folderEditorState;
    if (!editor) return;

    const name = dom.folderName.value.replace(/\s+/g, " ").trim();
    if (!name) {
      dom.folderError.textContent = "请输入文件夹名称。";
      dom.folderName.focus();
      return;
    }
    if (name.length > 30) {
      dom.folderError.textContent = "名称不能超过 30 个字符。";
      dom.folderName.focus();
      return;
    }
    const duplicate = state.folders.some(function (folder) {
      return (
        folder.id !== editor.folderId &&
        folder.name.toLowerCase() === name.toLowerCase()
      );
    });
    if (duplicate) {
      dom.folderError.textContent = "已经有同名文件夹了。";
      dom.folderName.focus();
      return;
    }

    if (editor.mode === "create" && state.folders.length >= MAX_FOLDERS) {
      dom.folderError.textContent = "最多支持 " + MAX_FOLDERS + " 个文件夹。";
      return;
    }

    let folder = null;
    if (editor.mode === "create") {
      folder = { id: uid(), name: name };
      state.folders.push(folder);
    } else {
      folder = folderById(editor.folderId);
      if (!folder) return;
      folder.name = name;
    }

    saveNow();
    renderAll();
    closeDialog(dom.folderDialog);
    folderEditorState = null;
    showToast(editor.mode === "create" ? "文件夹已创建。" : "文件夹已重命名。");
    if (editor.onSave) editor.onSave(folder);
  }

  function requestDeleteFolder(folder) {
    if (!folder) return;
    const count = folderEntryCount(folder.id);
    openConfirm({
      title: "删除文件夹「" + folder.name + "」？",
      body:
        "文件夹内的 " +
        count +
        " 个入口不会被删除，只会回到未分类。此操作不可撤销。",
      confirmLabel: "删除文件夹",
      danger: true,
      onConfirm: function () {
        state.folders = state.folders.filter(function (item) {
          return item.id !== folder.id;
        });
        state.entries.forEach(function (entry) {
          if (entry.folderId === folder.id) entry.folderId = null;
        });
        if (currentFolderId === folder.id) currentFolderId = null;
        saveNow();
        renderAll();
        showToast("文件夹已删除。");
      },
    });
  }

  function openFolderPicker() {
    if (!selectionMode || selectedIds.size === 0) return;
    if (dom.folderPickerDialog.open) return;
    dom.pickerSelectedCount.textContent = String(selectedIds.size);
    dom.folderPickerList.replaceChildren();

    if (!state.folders.length) {
      const empty = createEl("div", "folder-picker-empty");
      empty.textContent = "还没有文件夹，先新建一个，或直接把所选入口移出文件夹。";
      dom.folderPickerList.append(empty);
    }

    state.folders.forEach(function (folder) {
      const button = createEl("button", "folder-pick");
      button.type = "button";
      button.dataset.pickFolder = folder.id;
      button.append(createIcon("i-folder"));
      button.append(createEl("strong", "", folder.name));
      button.append(
        createEl("small", "", folderEntryCount(folder.id) + " 个入口")
      );
      dom.folderPickerList.append(button);
    });

    const unfiled = createEl("button", "folder-pick folder-pick--unfiled");
    unfiled.type = "button";
    unfiled.dataset.pickFolder = "unfiled";
    unfiled.append(createIcon("i-minus"));
    unfiled.append(createEl("strong", "", "移出文件夹 / 未分类"));
    unfiled.append(createEl("small", "", "不归入任何文件夹"));
    dom.folderPickerList.append(unfiled);

    if (!dom.folderPickerDialog.open) dom.folderPickerDialog.showModal();
  }

  function assignSelectedTo(folderId) {
    if (!selectedIds.size) return;
    if (folderId && !folderById(folderId)) return;

    const ids = new Set(selectedIds);
    state.entries.forEach(function (entry) {
      if (ids.has(entry.id)) entry.folderId = folderId || null;
    });

    saveNow();
    closeDialog(dom.folderPickerDialog);
    setSelectionMode(false, { render: false });
    renderAll();
    const folder = folderById(folderId);
    showToast(folder ? "已加入「" + folder.name + "」。" : "已移出文件夹。");
  }

  function removeSelectedFromFolders() {
    if (!selectedIds.size) return;
    const ids = new Set(selectedIds);
    let changed = false;
    state.entries.forEach(function (entry) {
      if (ids.has(entry.id) && entry.folderId) {
        entry.folderId = null;
        changed = true;
      }
    });
    if (!changed) {
      showToast("所选入口不在文件夹中。");
      return;
    }
    saveNow();
    setSelectionMode(false, { render: false });
    renderAll();
    showToast("已移出文件夹。");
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

  function handleEntryInput(event) {
    const field = event.target.closest("[data-field]");
    if (!field) return;
    const card = field.closest(".entry");
    const entry = entryById(card.dataset.id);
    if (!entry) return;
    entry[field.dataset.field] = sanitizeEditableText(
      field.innerText || field.textContent
    );
    if (field.dataset.field === "title") updateEntryLinks(card, entry);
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
    if (field.dataset.field === "title") updateEntryLinks(card, entry);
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

  function pickImage(entryId) {
    imageTarget = entryId;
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

  async function handleImageFile(file, entryId) {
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
      const dataUrl = await compressImage(file, 1400);
      const entry = entryById(entryId);
      if (!entry) return;
      entry.image = dataUrl;
      const card = cardById(entry.id);
      if (card) updateEntryCard(card, entry);
      saveNow();
      showToast("入口图片已更新。");
    } catch (error) {
      showToast("图片处理失败，请换一张试试。", "error");
    }
  }

  /* ------------------------------------------------------------
     Entries
     ------------------------------------------------------------ */

  function addEntry() {
    if (sortMode) {
      showToast("请先完成排序，再添加入口。");
      return;
    }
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
      folderId:
        currentFolderId && currentFolderId !== "unfiled"
          ? currentFolderId
          : null,
    };
    state.entries.push(entry);
    renderAll();
    saveNow();
    showToast("已添加新入口。");
    window.requestAnimationFrame(function () {
      const card = cardById(entry.id);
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
        selectedIds.delete(entry.id);
        saveNow();
        renderAll();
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
            "当前本机数据将被覆盖，包括入口、图片与文件夹。导入后会自动保存。",
          confirmLabel: "导入并覆盖",
          danger: false,
          onConfirm: function () {
            state = next;
            currentFolderId = null;
            setSortMode(false, { render: false, silent: true });
            setSelectionMode(false, { render: false });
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
      body: "当前所有入口、文件夹与修改将被四条示例入口替换。建议先导出备份。",
      confirmLabel: "恢复示例",
      danger: true,
      onConfirm: function () {
        state = createDefaultState();
        currentFolderId = null;
        setSortMode(false, { render: false, silent: true });
        setSelectionMode(false, { render: false });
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

    dom.indexSection = $("#index");
    dom.entryList = $("#entryList");
    dom.addEntry = $("#addEntry");
    dom.sortToggle = $("#sortToggle");
    dom.selectToggle = $("#selectToggle");
    dom.sectionNote = $(".section-note");
    dom.filterBar = $("#filterBar");
    dom.filterName = $("#filterName");
    dom.filterCount = $("#filterCount");
    dom.filterClear = $("#filterClear");
    dom.indexCount = $("#indexCount");
    dom.indexUpdated = $("#indexUpdated");

    dom.folderToggle = $("#folderToggle");
    dom.folderCount = $("#folderCount");
    dom.folderToggleInline = $("#folderToggleInline");
    dom.folderCountInline = $("#folderCountInline");
    dom.folderBackdrop = $("#folderBackdrop");
    dom.folderDrawer = $("#folderDrawer");
    dom.folderClose = $("#folderClose");
    dom.folderList = $("#folderList");
    dom.newFolderBtn = $("#newFolderBtn");

    dom.selectionBar = $("#selectionBar");
    dom.selectedCount = $("#selectedCount");
    dom.selectAllBtn = $("#selectAllBtn");
    dom.assignFolderBtn = $("#assignFolderBtn");
    dom.removeFolderBtn = $("#removeFolderBtn");
    dom.cancelSelectBtn = $("#cancelSelectBtn");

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

    dom.folderDialog = $("#folderDialog");
    dom.folderForm = $("#folderForm");
    dom.folderDialogTitle = $("#folderDialogTitle");
    dom.folderName = $("#folderName");
    dom.folderError = $("#folderError");
    dom.folderCancel = $("#folderCancel");
    dom.folderSave = $("#folderSave");

    dom.folderPickerDialog = $("#folderPickerDialog");
    dom.folderPickerList = $("#folderPickerList");
    dom.pickerSelectedCount = $("#pickerSelectedCount");
    dom.pickerNewFolder = $("#pickerNewFolder");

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
    dom.sortToggle.addEventListener("click", function () {
      setSortMode(!sortMode);
    });
    dom.selectToggle.addEventListener("click", function () {
      setSelectionMode(!selectionMode);
    });
    dom.selectAllBtn.addEventListener("click", selectAllVisible);
    dom.assignFolderBtn.addEventListener("click", openFolderPicker);
    dom.removeFolderBtn.addEventListener("click", removeSelectedFromFolders);
    dom.cancelSelectBtn.addEventListener("click", function () {
      setSelectionMode(false);
    });
    dom.filterClear.addEventListener("click", function () {
      setFolderFilter(null);
    });

    function toggleDrawer() {
      if (isDrawerOpen()) closeDrawer();
      else openDrawer();
    }

    dom.folderToggle.addEventListener("click", toggleDrawer);
    dom.folderToggleInline.addEventListener("click", toggleDrawer);
    dom.folderClose.addEventListener("click", closeDrawer);
    dom.folderBackdrop.addEventListener("click", closeDrawer);
    dom.newFolderBtn.addEventListener("click", function () {
      openFolderEditor({
        mode: "create",
        onSave: function (folder) {
          currentFolderId = folder.id;
          closeDrawer();
          renderAll();
        },
      });
    });

    dom.folderList.addEventListener("click", function (event) {
      const action = event.target.closest(
        "[data-folder-rename], [data-folder-delete]"
      );
      if (action) {
        event.stopPropagation();
        const folder = folderById(action.dataset.id);
        if (!folder) return;
        if (action.hasAttribute("data-folder-rename")) {
          openFolderEditor({ mode: "rename", folderId: folder.id });
        } else {
          requestDeleteFolder(folder);
        }
        return;
      }

      const filter = event.target.closest("[data-folder-filter]");
      if (filter) setFolderFilter(filter.dataset.folderFilter);
    });

    dom.folderForm.addEventListener("submit", handleFolderSubmit);
    dom.folderCancel.addEventListener("click", function () {
      closeDialog(dom.folderDialog);
    });
    dom.folderName.addEventListener("input", function () {
      dom.folderError.textContent = "";
    });
    dom.folderDialog.addEventListener("close", function () {
      folderEditorState = null;
    });

    dom.folderPickerList.addEventListener("click", function (event) {
      const pick = event.target.closest("[data-pick-folder]");
      if (!pick) return;
      const value = pick.dataset.pickFolder;
      assignSelectedTo(value === "unfiled" ? null : value);
    });
    dom.pickerNewFolder.addEventListener("click", function () {
      closeDialog(dom.folderPickerDialog);
      openFolderEditor({
        mode: "create",
        onSave: function (folder) {
          assignSelectedTo(folder.id);
        },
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

    dom.entryList.addEventListener("paste", function (event) {
      const field = event.target.closest("[data-field]");
      if (!field) return;
      event.preventDefault();
      const text = (event.clipboardData || window.clipboardData).getData(
        "text/plain"
      );
      insertPlainText(text);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });

    dom.entryList.addEventListener("keydown", function (event) {
      const field = event.target.closest("[data-field]");
      if (field && (event.key === "Enter" || event.key === "Escape")) {
        event.preventDefault();
        field.blur();
        return;
      }
      if (event.key !== "Enter" && event.key !== " ") return;
      const link = event.target.closest("[data-link]");
      if (link && !link.getAttribute("href")) {
        event.preventDefault();
        showToast("请先填写有效网址。", "error");
      }
    });

    dom.entryList.addEventListener("change", function (event) {
      if (!event.target.matches("[data-select]")) return;
      const card = event.target.closest(".entry");
      toggleEntrySelection(card.dataset.id, event.target.checked);
    });

    dom.entryList.addEventListener("click", function (event) {
      const card = event.target.closest(".entry");
      if (!card) return;

      const move = event.target.closest("[data-move]");
      if (move) {
        event.preventDefault();
        moveEntryBy(card.dataset.id, Number(move.dataset.move));
        return;
      }

      if (sortMode) return;

      const upload = event.target.closest("[data-upload]");
      if (upload) {
        pickImage(card.dataset.id);
        return;
      }

      const remove = event.target.closest("[data-delete]");
      if (remove) {
        requestDeleteEntry(card);
        return;
      }

      const folderChip = event.target.closest("[data-folder-chip]");
      if (folderChip) {
        setFolderFilter(folderChip.dataset.folderChip);
        return;
      }

      if (selectionMode && event.target.closest(".entry-thumb")) {
        event.preventDefault();
        toggleEntrySelection(card.dataset.id);
        return;
      }

      handleLinkClick(event);
    });

    dom.entryList.addEventListener("dragstart", function (event) {
      if (!sortMode) return;
      const card = event.target.closest(".entry");
      if (!card) return;
      draggedId = card.dataset.id;
      card.classList.add("is-dragging");
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", draggedId);
      }
    });

    dom.entryList.addEventListener("dragover", function (event) {
      if (!sortMode || !draggedId) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";

      clearDropIndicators();
      const target = event.target.closest(".entry");
      if (!target || target.dataset.id === draggedId) return;

      const rect = target.getBoundingClientRect();
      const twoColumns =
        window.matchMedia && window.matchMedia("(min-width: 761px)").matches;
      const before = twoColumns
        ? event.clientX < rect.left + rect.width / 2
        : event.clientY < rect.top + rect.height / 2;
      target.classList.add(before ? "is-drop-before" : "is-drop-after");
    });

    dom.entryList.addEventListener("dragleave", function (event) {
      if (!event.relatedTarget || !dom.entryList.contains(event.relatedTarget)) {
        clearDropIndicators();
      }
    });

    dom.entryList.addEventListener("drop", function (event) {
      if (!sortMode || !draggedId) return;
      event.preventDefault();
      const target = event.target.closest(".entry");
      const position = target && target.classList.contains("is-drop-before")
        ? "before"
        : "after";
      const targetId = target ? target.dataset.id : null;
      const movingId = draggedId;
      clearDragState();
      if (targetId === movingId) return;
      moveEntry(movingId, targetId, position, true);
    });

    dom.entryList.addEventListener("dragend", function () {
      clearDragState();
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

    [dom.backupDialog, dom.confirmDialog, dom.folderDialog, dom.folderPickerDialog].forEach(
      bindDialogBackdrop
    );

    document.addEventListener("keydown", function (event) {
      if (event.key !== "Escape") return;
      if (document.querySelector("dialog[open]")) return;
      if (isDrawerOpen()) {
        closeDrawer();
        return;
      }
      if (selectionMode) setSelectionMode(false);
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
        if (
          currentFolderId &&
          currentFolderId !== "unfiled" &&
          !folderById(currentFolderId)
        ) {
          currentFolderId = null;
        }
        setSortMode(false, { render: false, silent: true });
        setSelectionMode(false, { render: false });
        if (initialized) renderAll();
        showToast("已同步其他标签页的修改。");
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
