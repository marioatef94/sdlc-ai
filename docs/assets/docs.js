(() => {
  "use strict";
  document.documentElement.classList.add("js");

  const dataNode = document.getElementById("poimen-docs-data");
  const data = dataNode ? JSON.parse(dataNode.textContent) : null;
  if (!data) return;

  const boot = document.querySelector("[data-terminal-boot]");
  const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  let bootSeen = false;
  try {
    bootSeen = sessionStorage.getItem("poimen-docs-booted") === "true";
    sessionStorage.setItem("poimen-docs-booted", "true");
  } catch {
    bootSeen = true;
  }
  if (boot && !bootSeen && !reduceMotion) {
    requestAnimationFrame(() => boot.classList.add("is-visible"));
    window.setTimeout(() => boot.classList.add("is-complete"), 1750);
    window.setTimeout(() => boot.setAttribute("hidden", ""), 2200);
  } else {
    boot?.setAttribute("hidden", "");
  }

  const announcer = document.querySelector("[data-announcer]");
  const announce = (message) => {
    if (!announcer) return;
    announcer.textContent = "";
    window.setTimeout(() => { announcer.textContent = message; }, 20);
  };

  const themeToggle = document.querySelector("[data-theme-toggle]");
  const systemLight = window.matchMedia?.("(prefers-color-scheme: light)").matches;
  const storedTheme = localStorage.getItem("poimen-docs-theme");
  const initialTheme = storedTheme === "light" || storedTheme === "dark"
    ? storedTheme
    : systemLight ? "light" : "dark";
  const applyTheme = (theme) => {
    document.documentElement.dataset.theme = theme;
    if (themeToggle) themeToggle.setAttribute("aria-label", `Switch to ${theme === "dark" ? "light" : "dark"} theme`);
  };
  applyTheme(initialTheme);
  themeToggle?.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    localStorage.setItem("poimen-docs-theme", next);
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
  nav?.addEventListener("click", (event) => {
    if (event.target.closest("a")) closeNav(false);
  });

  document.querySelectorAll("table").forEach((table) => {
    const headers = [...table.querySelectorAll("th")].map((header) => header.textContent.trim());
    table.querySelectorAll("tbody tr").forEach((row) => {
      [...row.children].forEach((cell, index) => cell.setAttribute("data-label", headers[index] || "Value"));
    });
  });

  const setCopyState = (button, success, message) => {
    const icon = button.querySelector("svg");
    if (icon) icon.classList.toggle("is-success", success);
    button.classList.toggle("is-success", success);
    button.dataset.tooltip = success ? "Copied" : "Copy command";
    button.title = success ? "Copied" : "Copy command";
    announce(message);
    window.setTimeout(() => {
      icon?.classList.remove("is-success");
      button.classList.remove("is-success");
      button.dataset.tooltip = "Copy command";
      button.title = "Copy command";
    }, 1400);
  };

  const copyText = async (button, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopyState(button, true, `Copied ${text}`);
    } catch {
      setCopyState(button, false, "Clipboard access was unavailable. Select the command text manually.");
    }
  };

  document.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-copy]");
    if (!button) return;
    const text = button.getAttribute("data-copy") || "";
    await copyText(button, text);
  });

  const namespaceInput = document.getElementById("namespace-input");
  const namespaceStatus = document.querySelector("[data-namespace-status]");
  const namespaceResults = document.querySelector("[data-namespace-results]");
  const namespacePattern = new RegExp(data.product.namespacePattern);
  const resolveNamespace = () => {
    const namespace = namespaceInput?.value.trim() || data.product.defaultNamespace;
    return namespacePattern.test(namespace) ? namespace : null;
  };
  const commandForNamespace = (template, namespace) => template.replace(/(^|[^a-z])poimen(?=-|\b)/g, `$1${namespace}`);
  const renderNamespaceCommands = (namespace) => {
    document.querySelectorAll("[data-namespace-command]").forEach((row) => {
      const workflow = row.getAttribute("data-namespace-command");
      const prefix = row.getAttribute("data-agent-prefix") || "/";
      const suffix = row.getAttribute("data-command-suffix") || "";
      const command = `${prefix}${namespace}-${workflow}${suffix}`;
      const code = row.querySelector("code");
      const copy = row.querySelector("[data-copy]");
      if (code) code.textContent = command;
      copy?.setAttribute("data-copy", command);
      copy?.setAttribute("aria-label", `Copy ${command} to clipboard`);
    });
    document.querySelectorAll("[data-namespace-directories]").forEach((node) => {
      node.replaceChildren(
        document.createTextNode(`With namespace ${namespace}, generated directories are `),
        ...[`.${namespace}/`, `.${namespace}-project/`, `.${namespace}-local/`].flatMap((value, index, values) => {
          const code = document.createElement("code");
          code.textContent = value;
          return index === values.length - 1 ? [code] : [code, document.createTextNode(", ")];
        }),
        document.createTextNode(". The executable remains poimen.")
      );
    });
  };
  const renderNamespace = () => {
    const namespace = namespaceInput.value.trim();
    const valid = namespacePattern.test(namespace);
    namespaceInput.setAttribute("aria-invalid", String(!valid));
    namespaceResults.replaceChildren();
    if (!valid) {
      namespaceStatus.textContent = "Use 1–32 lowercase letters, numbers, or hyphens, starting with a letter.";
      return;
    }
    namespaceStatus.textContent = namespace === data.product.defaultNamespace
      ? "Using the default namespace. The executable remains poimen."
      : `Using ${namespace}. The executable remains poimen; generated directories and workflow names change.`;
    const fragment = document.createDocumentFragment();
    renderNamespaceCommands(namespace);
    data.adapters.forEach((adapter) => {
      const row = document.createElement("div");
      row.className = "namespace-result";
      const label = document.createElement("span");
      label.textContent = adapter.product;
      const code = document.createElement("code");
      code.textContent = commandForNamespace(adapter.requirementsFileInvocation, namespace);
      row.append(label, code);
      fragment.append(row);
    });
    namespaceResults.append(fragment);
  };
  namespaceInput?.addEventListener("input", renderNamespace);
  document.querySelector("[data-namespace-reset]")?.addEventListener("click", () => {
    namespaceInput.value = data.product.defaultNamespace;
    renderNamespace();
    namespaceInput.focus();
  });
  renderNamespace();

  const terminalInput = document.getElementById("terminal-input");
  const terminalOutput = document.querySelector("[data-terminal-output]");
  const terminalHistory = [];
  let historyIndex = 0;
  const normalizeCommand = (value) => value.trim().replace(/\s+/g, " ");
  const findCommand = (value) => {
    const normalized = normalizeCommand(value);
    const child = [...data.commands]
      .filter((command) => command.command !== data.product.executable)
      .sort((a, b) => b.command.length - a.command.length)
      .find((command) => normalized === command.command ||
        normalized.startsWith(`${command.command} `) ||
        normalized === command.syntax);
    if (child) return child;
    return data.commands.find((command) =>
      command.command === data.product.executable &&
      (normalized === command.command || normalized === command.syntax));
  };
  const renderTerminal = () => {
    const entered = normalizeCommand(terminalInput.value);
    if (!entered) return;
    terminalHistory.push(entered);
    historyIndex = terminalHistory.length;
    terminalOutput.replaceChildren();
    const command = findCommand(entered);
    const heading = document.createElement("p");
    const strong = document.createElement("strong");
    strong.textContent = entered;
    heading.append(strong);
    terminalOutput.append(heading);
    if (!command) {
      const message = document.createElement("p");
      message.textContent = "This command is not in the generated Poimen command catalog.";
      const suggestions = data.commands.filter((item) =>
        item.command.includes(entered.split(" ").at(-1)) || entered.includes(item.command.split(" ").at(-1))).slice(0, 3);
      const next = document.createElement("p");
      next.className = "muted";
      next.textContent = suggestions.length
        ? `Documented matches: ${suggestions.map((item) => item.command).join(", ")}`
        : "Open search to find a documented command.";
      terminalOutput.append(message, next);
      announce("Unknown documentation command.");
      return;
    }
    const purpose = document.createElement("p");
    purpose.textContent = command.purpose;
    const syntax = document.createElement("p");
    syntax.textContent = `Syntax: ${command.syntax}`;
    const options = document.createElement("p");
    options.textContent = command.options.length
      ? `Options: ${command.options.map((option) => option.flags).join(", ")}`
      : "Options: No command-specific options.";
    const writes = document.createElement("p");
    writes.textContent = `May change: ${command.writes.join(" ")}`;
    const never = document.createElement("p");
    never.textContent = `Never: ${command.nonActions.join(" ")}`;
    const example = document.createElement("pre");
    example.className = "terminal-example";
    example.textContent = command.exampleOutput;
    const notice = document.createElement("p");
    notice.className = "muted";
    notice.textContent = "Documentation simulation — no command ran and no repository was accessed.";
    terminalOutput.append(purpose, syntax, options, writes, never, example, notice);
    announce(`Documentation simulation for ${command.command}. No command was executed.`);
  };
  document.querySelector("[data-terminal-run]")?.addEventListener("click", renderTerminal);
  terminalInput?.addEventListener("keydown", (event) => {
    if (event.key === "Enter") renderTerminal();
    if (event.key === "ArrowUp" && terminalHistory.length) {
      event.preventDefault();
      historyIndex = Math.max(0, historyIndex - 1);
      terminalInput.value = terminalHistory[historyIndex];
    }
    if (event.key === "ArrowDown" && terminalHistory.length) {
      event.preventDefault();
      historyIndex = Math.min(terminalHistory.length, historyIndex + 1);
      terminalInput.value = terminalHistory[historyIndex] || "";
    }
  });
  document.querySelector("[data-terminal-reset]")?.addEventListener("click", () => {
    terminalInput.value = "poimen repo list";
    terminalOutput.replaceChildren();
    const message = document.createElement("p");
    message.textContent = "Choose or enter a documented command, then select Inspect.";
    const notice = document.createElement("p");
    notice.className = "muted";
    notice.textContent = "No commands are executed.";
    terminalOutput.append(message, notice);
    terminalInput.focus();
  });
  document.querySelector("[data-terminal-copy]")?.addEventListener("click", async (event) => {
    await copyText(event.currentTarget, normalizeCommand(terminalInput.value));
  });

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
      if (!["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      let next = index;
      if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (index + 1) % phaseButtons.length;
      if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (index - 1 + phaseButtons.length) % phaseButtons.length;
      if (event.key === "Home") next = 0;
      if (event.key === "End") next = phaseButtons.length - 1;
      phaseButtons[next].focus();
      activatePhase(phaseButtons[next].dataset.phase);
    });
  });

  const searchDialog = document.querySelector("[data-search-dialog]");
  const searchInput = document.querySelector("[data-search-input]");
  const searchResults = document.querySelector("[data-search-results]");
  const searchCount = document.querySelector("[data-search-count]");
  let searchSelection = 0;
  let lastFocused = null;
  const getFocusable = () => [...searchDialog.querySelectorAll("button, input, [href], [tabindex]:not([tabindex='-1'])")]
    .filter((element) => !element.disabled && !element.hidden);
  const closeSearch = () => {
    if (!searchDialog.open) return;
    searchDialog.close();
    lastFocused?.focus();
  };
  const openSearch = () => {
    lastFocused = document.activeElement;
    searchDialog.showModal();
    searchInput.value = "";
    renderSearch();
    searchInput.focus();
  };
  document.querySelectorAll("[data-search-open]").forEach((button) => button.addEventListener("click", openSearch));
  document.querySelector("[data-search-close]")?.addEventListener("click", closeSearch);
  searchDialog?.addEventListener("cancel", (event) => {
    event.preventDefault();
    closeSearch();
  });
  searchDialog?.addEventListener("keydown", (event) => {
    if (event.key === "Tab") {
      const focusable = getFocusable();
      const first = focusable[0];
      const last = focusable.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });
  const score = (entry, query) => {
    const title = entry.title.toLocaleLowerCase("en-US");
    const summary = entry.summary.toLocaleLowerCase("en-US");
    const type = entry.type.toLocaleLowerCase("en-US");
    if (title === query) return 100;
    if (title.startsWith(query)) return 70;
    if (title.includes(query)) return 50;
    if (type.includes(query)) return 30;
    if (summary.includes(query)) return 20;
    return 0;
  };
  const renderSearch = () => {
    const query = searchInput.value.trim().toLocaleLowerCase("en-US");
    const matches = query
      ? data.searchIndex.map((entry) => ({ entry, score: score(entry, query) }))
        .filter((item) => item.score > 0)
        .sort((a, b) => b.score - a.score || a.entry.title.localeCompare(b.entry.title))
        .slice(0, 12).map((item) => item.entry)
      : data.searchIndex.slice(0, 8);
    searchSelection = Math.min(searchSelection, Math.max(0, matches.length - 1));
    searchResults.replaceChildren();
    matches.forEach((entry, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "search-result";
      button.setAttribute("role", "option");
      button.setAttribute("aria-selected", String(index === searchSelection));
      button.dataset.location = entry.location;
      const type = document.createElement("span");
      type.textContent = entry.type;
      const body = document.createElement("div");
      const title = document.createElement("strong");
      title.textContent = entry.title;
      const summary = document.createElement("small");
      summary.textContent = entry.summary;
      body.append(title, summary);
      button.append(type, body);
      button.addEventListener("click", () => {
        closeSearch();
        history.pushState({}, "", entry.location);
        document.querySelector(entry.location)?.scrollIntoView();
      });
      searchResults.append(button);
    });
    searchCount.textContent = query
      ? `${matches.length} result${matches.length === 1 ? "" : "s"} found.`
      : "Popular generated documentation entries.";
  };
  searchInput?.addEventListener("input", () => {
    searchSelection = 0;
    renderSearch();
  });
  searchInput?.addEventListener("keydown", (event) => {
    const results = [...searchResults.querySelectorAll(".search-result")];
    if (event.key === "ArrowDown" && results.length) {
      event.preventDefault();
      searchSelection = (searchSelection + 1) % results.length;
      renderSearch();
    }
    if (event.key === "ArrowUp" && results.length) {
      event.preventDefault();
      searchSelection = (searchSelection - 1 + results.length) % results.length;
      renderSearch();
    }
    if (event.key === "Enter" && results[searchSelection]) {
      event.preventDefault();
      results[searchSelection].click();
    }
  });
  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLocaleLowerCase("en-US") === "k") {
      event.preventDefault();
      if (searchDialog.open) closeSearch(); else openSearch();
    }
    if (event.key === "Escape" && searchDialog.open) {
      event.preventDefault();
      closeSearch();
    }
    if (event.key === "Escape" && nav?.classList.contains("is-open")) closeNav(true);
  });

  const toc = document.querySelector("[data-page-toc]");
  const sections = [...document.querySelectorAll("main > section[id]")];
  if (toc) {
    const fragment = document.createDocumentFragment();
    sections.forEach((section) => {
      const heading = section.querySelector("h2");
      if (!heading) return;
      const link = document.createElement("a");
      link.href = `#${section.id}`;
      link.textContent = heading.textContent;
      fragment.append(link);
    });
    toc.append(fragment);
  }
  const navLinks = [...document.querySelectorAll(".left-nav a, .right-toc a")];
  const promptPath = document.querySelector("[data-prompt-path]");
  let locationFrame = 0;
  const updateActiveLocation = () => {
    const anchor = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--header-height")) + 48;
    const visible = sections.reduce((current, section) => section.getBoundingClientRect().top <= anchor ? section : current, sections[0]);
    if (!visible) return;
    navLinks.forEach((link) => {
      if (link.getAttribute("href") === `#${visible.id}`) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    });
    if (promptPath) promptPath.textContent = `~/docs/${visible.id}`;
  };
  const scheduleActiveLocation = () => {
    if (locationFrame) return;
    locationFrame = requestAnimationFrame(() => {
      locationFrame = 0;
      updateActiveLocation();
    });
  };
  window.addEventListener("scroll", scheduleActiveLocation, { passive: true });
  window.addEventListener("resize", scheduleActiveLocation);
  scheduleActiveLocation();

  document.querySelectorAll("details.command-details").forEach((details) => {
    const summary = details.querySelector("summary");
    details.addEventListener("toggle", () => {
      if (summary) summary.textContent = details.open ? "Hide details" : "Show details";
    });
  });
  const openHashTarget = () => {
    if (!location.hash) return;
    const target = document.querySelector(location.hash);
    target?.closest("details")?.setAttribute("open", "");
  };
  openHashTarget();
  window.addEventListener("hashchange", openHashTarget);

  const syncHash = () => {
    const phase = /^#workflow-(.+)$/.exec(location.hash)?.[1];
    if (phase && phaseButtons.some((button) => button.dataset.phase === phase)) {
      activatePhase(phase, false);
    } else {
      activatePhase(phaseButtons[0]?.dataset.phase, false);
    }
  };
  window.addEventListener("popstate", syncHash);
  window.addEventListener("hashchange", syncHash);
  syncHash();

  const tocToggle = document.querySelector("[data-toc-toggle]");
  const appShell = document.querySelector(".app-shell");
  tocToggle?.addEventListener("click", () => {
    appShell?.classList.toggle("show-right");
  });
})();
