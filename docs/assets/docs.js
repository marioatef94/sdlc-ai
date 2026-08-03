(() => {
  "use strict";
  document.documentElement.classList.add("js");

  const dataNode = document.getElementById("poimen-docs-data");
  const data = dataNode ? JSON.parse(dataNode.textContent) : null;
  if (!data) return;

  const announcer = document.querySelector("[data-announcer]");
  const announce = (message) => {
    if (!announcer) return;
    announcer.textContent = "";
    window.setTimeout(() => { announcer.textContent = message; }, 20);
  };

  const boot = document.querySelector("[data-terminal-boot]");
  const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  let bootSeen = true;
  try {
    bootSeen = sessionStorage.getItem("poimen-docs-booted") === "true";
    sessionStorage.setItem("poimen-docs-booted", "true");
  } catch { /* storage may be unavailable */ }
  if (boot && !bootSeen && !reduceMotion) {
    requestAnimationFrame(() => boot.classList.add("is-visible"));
    window.setTimeout(() => boot.classList.add("is-complete"), 1400);
    window.setTimeout(() => boot.setAttribute("hidden", ""), 1800);
  } else boot?.setAttribute("hidden", "");

  const themeToggle = document.querySelector("[data-theme-toggle]");
  const applyTheme = (theme) => {
    document.documentElement.dataset.theme = theme;
    const next = theme === "dark" ? "light" : "dark";
    themeToggle?.setAttribute("aria-label", `Switch to ${next} theme`);
    themeToggle?.querySelectorAll("[data-theme-icon]").forEach((node) => {
      node.hidden = node.dataset.themeIcon !== next;
    });
  };
  let storedTheme = null;
  try { storedTheme = localStorage.getItem("poimen-docs-theme"); } catch { /* use system preference */ }
  applyTheme(storedTheme === "light" || storedTheme === "dark"
    ? storedTheme
    : window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark");
  themeToggle?.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    try { localStorage.setItem("poimen-docs-theme", next); } catch { /* preference remains session-local */ }
    applyTheme(next);
    announce(`${next[0].toUpperCase()}${next.slice(1)} theme selected.`);
  });

  const nav = document.querySelector(".left-nav");
  const navToggle = document.querySelector("[data-nav-toggle]");
  const navBackdrop = document.querySelector("[data-nav-backdrop]");
  const closeNav = (restoreFocus = false) => {
    nav?.classList.remove("is-open");
    navToggle?.setAttribute("aria-expanded", "false");
    if (navBackdrop) navBackdrop.hidden = true;
    if (restoreFocus) navToggle?.focus();
  };
  navToggle?.addEventListener("click", () => {
    const open = !nav?.classList.contains("is-open");
    nav?.classList.toggle("is-open", open);
    navToggle.setAttribute("aria-expanded", String(open));
    if (navBackdrop) navBackdrop.hidden = !open;
    if (open) nav?.querySelector("a")?.focus();
  });
  navBackdrop?.addEventListener("click", () => closeNav(true));
  nav?.addEventListener("click", (event) => { if (event.target.closest("a")) closeNav(); });

  document.querySelectorAll("table").forEach((table) => {
    const headers = [...table.querySelectorAll("th")].map((header) => header.textContent.trim());
    table.querySelectorAll("tbody tr").forEach((row) => {
      [...row.children].forEach((cell, index) => cell.setAttribute("data-label", headers[index] || "Value"));
    });
  });

  const setCopyState = (button, success, message) => {
    window.clearTimeout(Number(button.dataset.resetTimer || 0));
    const copyIcon = button.querySelector("[data-copy-icon]");
    const successIcon = button.querySelector("[data-copy-success]");
    copyIcon && (copyIcon.hidden = success);
    successIcon && (successIcon.hidden = !success);
    button.classList.toggle("is-success", success);
    button.classList.toggle("show-tooltip", success);
    button.dataset.tooltip = success ? "Copied to clipboard" : "Copy command";
    button.title = success ? "Copied to clipboard" : "Copy command";
    announce(message);
    button.dataset.resetTimer = String(window.setTimeout(() => {
      copyIcon && (copyIcon.hidden = false);
      successIcon && (successIcon.hidden = true);
      button.classList.remove("is-success", "show-tooltip");
      button.dataset.tooltip = "Copy command";
      button.title = "Copy command";
    }, 1600));
  };
  document.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-copy]");
    if (!button) return;
    try {
      await navigator.clipboard.writeText(button.dataset.copy || "");
      setCopyState(button, true, "Copied to clipboard");
    } catch {
      setCopyState(button, false, "Clipboard access was unavailable. Select the command text manually.");
    }
  });

  const namespaceInput = document.getElementById("namespace-input");
  const namespaceStatus = document.querySelector("[data-namespace-status]");
  const namespacePattern = new RegExp(data.product.namespacePattern);
  const resolveNamespace = () => {
    const value = namespaceInput?.value.trim() || data.product.defaultNamespace;
    return namespacePattern.test(value) ? value : null;
  };
  const updateNamespace = (namespace) => {
    document.querySelectorAll("[data-namespace-command]").forEach((row) => {
      const command = `${row.dataset.agentPrefix || "/"}${namespace}-${row.dataset.namespaceCommand}${row.dataset.commandSuffix || ""}`;
      const code = row.querySelector("code");
      const copy = row.querySelector("[data-copy]");
      if (code) code.textContent = command;
      if (copy) {
        copy.dataset.copy = command;
        copy.setAttribute("aria-label", `Copy ${command} to clipboard`);
      }
    });
    document.querySelectorAll("[data-namespace-inline]").forEach((node) => {
      node.textContent = `/${namespace}-${node.dataset.namespaceInline}`;
    });
    document.querySelectorAll("[data-namespace-pattern]").forEach((node) => {
      node.textContent = `${node.dataset.agentPrefix || "/"}${namespace}-<workflow>`;
    });
    document.querySelectorAll("[data-namespace-path]").forEach((node) => {
      node.textContent = `.${namespace}${node.dataset.namespacePath}/`;
    });
    document.querySelectorAll("[data-namespace-directories]").forEach((node) => {
      node.replaceChildren(document.createTextNode("Generated directories: "));
      [`.${namespace}/`, `.${namespace}-project/`, `.${namespace}-local/`].forEach((value, index) => {
        const code = document.createElement("code");
        code.textContent = value;
        node.append(code, document.createTextNode(index === 2 ? ". " : ", "));
      });
      const executable = document.createElement("code");
      executable.textContent = "poimen";
      node.append(document.createTextNode("The executable remains "), executable, document.createTextNode("."));
    });
  };
  const renderNamespace = () => {
    if (!namespaceInput || !namespaceStatus) return;
    const namespace = resolveNamespace();
    namespaceInput.setAttribute("aria-invalid", String(!namespace));
    if (!namespace) {
      namespaceStatus.textContent = "Use 1–32 lowercase letters, numbers, or hyphens, starting with a letter.";
      return;
    }
    namespaceStatus.textContent = namespace === data.product.defaultNamespace
      ? "Using the default namespace. Examples only; the executable remains poimen."
      : `Using ${namespace} in documentation examples. The executable remains poimen.`;
    updateNamespace(namespace);
    try { localStorage.setItem("poimen-docs-namespace", namespace); } catch { /* preference remains session-local */ }
  };
  if (namespaceInput) {
    let storedNamespace = null;
    try { storedNamespace = localStorage.getItem("poimen-docs-namespace"); } catch { /* use default */ }
    if (storedNamespace && namespacePattern.test(storedNamespace)) namespaceInput.value = storedNamespace;
    namespaceInput.addEventListener("input", renderNamespace);
    document.querySelector("[data-namespace-reset]")?.addEventListener("click", () => {
      namespaceInput.value = data.product.defaultNamespace;
      renderNamespace();
      namespaceInput.focus();
    });
    renderNamespace();
  }

  const phaseButtons = [...document.querySelectorAll("[data-phase]")];
  const activatePhase = (id, updateHash = true) => {
    phaseButtons.forEach((button) => {
      const active = button.dataset.phase === id;
      button.setAttribute("aria-selected", String(active));
      button.tabIndex = active ? 0 : -1;
    });
    document.querySelectorAll("[data-phase-panel]").forEach((panel) => {
      const active = panel.dataset.phasePanel === id;
      panel.hidden = !active;
      panel.classList.toggle("is-active", active);
    });
    if (updateHash) history.pushState({ phase: id }, "", `#workflow-${id}`);
  };
  phaseButtons.forEach((button, index) => {
    button.addEventListener("click", () => activatePhase(button.dataset.phase));
    button.addEventListener("keydown", (event) => {
      if (!["ArrowDown", "ArrowUp", "Home", "End", "Enter", " "].includes(event.key)) return;
      event.preventDefault();
      if (event.key === "Enter" || event.key === " ") return activatePhase(button.dataset.phase);
      let next = index;
      if (event.key === "ArrowDown") next = (index + 1) % phaseButtons.length;
      if (event.key === "ArrowUp") next = (index - 1 + phaseButtons.length) % phaseButtons.length;
      if (event.key === "Home") next = 0;
      if (event.key === "End") next = phaseButtons.length - 1;
      phaseButtons[next].focus();
      activatePhase(phaseButtons[next].dataset.phase);
    });
  });
  const syncPhaseHash = () => {
    const phase = /^#workflow-(.+)$/.exec(location.hash)?.[1];
    activatePhase(phaseButtons.some((button) => button.dataset.phase === phase) ? phase : phaseButtons[0]?.dataset.phase, false);
  };
  window.addEventListener("popstate", syncPhaseHash);
  window.addEventListener("hashchange", syncPhaseHash);
  syncPhaseHash();

  const searchDialog = document.querySelector("[data-search-dialog]");
  const searchInput = document.querySelector("[data-search-input]");
  const searchResults = document.querySelector("[data-search-results]");
  const searchCount = document.querySelector("[data-search-count]");
  let lastFocused = null;
  const closeSearch = () => { if (searchDialog?.open) searchDialog.close(); lastFocused?.focus(); };
  const score = (entry, query) => `${entry.type} ${entry.title} ${entry.summary}`.toLocaleLowerCase("en-US").includes(query) ? 1 : 0;
  const renderSearch = () => {
    const query = searchInput?.value.trim().toLocaleLowerCase("en-US") || "";
    const matches = (query ? data.searchIndex.filter((entry) => score(entry, query)) : data.searchIndex).slice(0, 12);
    searchResults?.replaceChildren();
    matches.forEach((entry) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "search-result";
      button.setAttribute("role", "option");
      button.textContent = `${entry.type}: ${entry.title}`;
      button.addEventListener("click", () => {
        closeSearch();
        history.pushState({}, "", entry.location);
        document.querySelector(entry.location)?.scrollIntoView();
      });
      searchResults?.append(button);
    });
    if (searchCount) searchCount.textContent = `${matches.length} result${matches.length === 1 ? "" : "s"}.`;
  };
  document.querySelectorAll("[data-search-open]").forEach((button) => button.addEventListener("click", () => {
    lastFocused = document.activeElement;
    searchDialog?.showModal();
    if (searchInput) searchInput.value = "";
    renderSearch();
    searchInput?.focus();
  }));
  document.querySelector("[data-search-close]")?.addEventListener("click", closeSearch);
  searchDialog?.addEventListener("cancel", (event) => { event.preventDefault(); closeSearch(); });
  searchInput?.addEventListener("input", renderSearch);

  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLocaleLowerCase("en-US") === "k") {
      event.preventDefault();
      searchDialog?.open ? closeSearch() : document.querySelector("[data-search-open]")?.click();
    }
    if (event.key === "Escape" && nav?.classList.contains("is-open")) closeNav(true);
  });

  const sections = [...document.querySelectorAll("main > section[id]")];
  const toc = document.querySelector("[data-page-toc]");
  sections.forEach((section) => {
    const heading = section.querySelector("h2");
    if (!toc || !heading) return;
    const link = document.createElement("a");
    link.href = `#${section.id}`;
    link.textContent = heading.textContent;
    toc.append(link);
  });
  const navLinks = [...document.querySelectorAll(".left-nav a, .right-toc a")];
  const promptPath = document.querySelector("[data-prompt-path]");
  const updateActiveLocation = () => {
    const anchor = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--header-height")) + 48;
    const visible = sections.reduce((current, section) => section.getBoundingClientRect().top <= anchor ? section : current, sections[0]);
    if (!visible) return;
    navLinks.forEach((link) => link.getAttribute("href") === `#${visible.id}` ? link.setAttribute("aria-current", "location") : link.removeAttribute("aria-current"));
    if (promptPath) promptPath.textContent = `~/docs/${visible.id}`;
  };
  window.addEventListener("scroll", updateActiveLocation, { passive: true });
  window.addEventListener("resize", updateActiveLocation);
  updateActiveLocation();

  const openHashTarget = () => {
    if (!location.hash) return;
    const target = document.querySelector(location.hash);
    target?.closest("details")?.setAttribute("open", "");
  };
  window.addEventListener("hashchange", openHashTarget);
  openHashTarget();
})();
