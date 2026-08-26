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
    document.body.classList.remove("has-nav-open");
    if (restoreFocus) navToggle?.focus();
  };
  navToggle?.addEventListener("click", () => {
    const open = !nav?.classList.contains("is-open");
    nav?.classList.toggle("is-open", open);
    navToggle.setAttribute("aria-expanded", String(open));
    if (navBackdrop) navBackdrop.hidden = !open;
    document.body.classList.toggle("has-nav-open", open);
    if (open) nav?.querySelector("a")?.focus();
  });
  navBackdrop?.addEventListener("click", () => closeNav(true));
  nav?.addEventListener("click", (event) => { if (event.target.closest("a")) closeNav(); });
  nav?.addEventListener("keydown", (event) => {
    if (event.key !== "Tab" || !nav.classList.contains("is-open")) return;
    const focusable = [...nav.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])')];
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  });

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
    document.querySelectorAll("[data-namespace-branch]").forEach((node) => {
      node.textContent = `${namespace}-${node.dataset.namespaceBranch}`;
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

  const setupDialog = document.querySelector("[data-setup-simulator]");
  const setupLauncher = document.querySelector("[data-setup-simulator-open]");
  const setupPrompt = document.querySelector("[data-setup-prompt]");
  const setupOutput = document.querySelector("[data-setup-output]");
  const setupProgress = document.querySelector("[data-setup-progress]");
  const setupProgressList = document.querySelector("[data-setup-progress-list]");
  const setupHelp = document.querySelector("[data-setup-help]");
  const setupStatus = document.querySelector("[data-setup-status]");
  const setupBack = document.querySelector("[data-setup-back]");
  const setupContract = data.setupSimulator;
  const identifierError = "Use lower-case kebab-case (2–32 characters).";
  let setupState;

  const initialSetupState = () => ({
    step: "namespace-default",
    choiceIndex: 0,
    completed: false,
    answers: {
      namespace: setupContract?.command ? data.product.defaultNamespace : "poimen",
      mode: "standalone",
      workspaceRole: "root",
      repoId: "demo-repo",
      workspaceId: "demo-workspace",
      agents: [],
      addRepo: false,
      repoPath: "../api-service",
      registeredRepoId: "api-service",
      repoDisplayName: "API Service",
      repoType: "service",
      knowledgePlacement: "target-repo",
      repoEnabled: true,
      baseBranch: "master",
      integrations: [],
      prepareIntegrations: false,
    },
  });

  const setupStageIndex = (step) => {
    if (["namespace-default", "namespace"].includes(step)) return 0;
    if (["mode", "workspace-role", "repo-id", "workspace-id"].includes(step)) return 1;
    if (step === "agents") return 2;
    if (["repos", "repo-path", "registered-repo-id", "repo-display-name", "repo-type", "knowledge-placement", "routing-confirm", "repo-enabled", "base-branch"].includes(step)) return 3;
    if (["integrations", "integration-options"].includes(step)) return 4;
    return 5;
  };

  const setupPreviousStage = () => {
    const stage = setupStageIndex(setupState.step);
    if (stage === 0) return closeSetup();
    if (stage === 1) setupState.step = "namespace-default";
    if (stage === 2) setupState.step = "mode";
    if (stage === 3) setupState.step = "agents";
    if (stage === 4) setupState.step = "repos";
    if (stage === 5) setupState.step = "integrations";
    setupState.choiceIndex = 0;
    renderSetup();
    if (setupStatus) setupStatus.textContent = `Returned to ${setupContract.stages[setupStageIndex(setupState.step)].title}.`;
  };

  const setupStep = () => {
    const answers = setupState.answers;
    const detectedAgents = setupContract.agents.filter((agent) => agent.demoStatus === "beta-detected");
    const definitions = {
      "namespace-default": { kind: "single", label: `Use the default namespace “${data.product.defaultNamespace}”?`, options: [{ value: "yes", label: "Yes — recommended" }, { value: "no", label: "No, customize it" }], value: "yes", next: (value) => value === "yes" ? "mode" : "namespace" },
      namespace: { kind: "input", label: "Custom namespace", value: answers.namespace, validate: (value) => {
        if (!new RegExp(setupContract.validators.namespacePattern).test(value)) return "Use lower-case kebab-case (2–32 characters, starting with a letter).";
        if (setupContract.validators.reservedNamespaces.includes(value)) return `Namespace “${value}” is reserved.`;
        return "";
      }, next: "mode", assign: "namespace" },
      mode: { kind: "single", label: "How is your project organized?", options: setupContract.modes, value: answers.mode, next: (value) => {
        if (value !== answers.mode) {
          answers.workspaceRole = "root";
          answers.workspaceId = "demo-workspace";
          answers.addRepo = false;
          answers.registeredRepoId = "api-service";
        }
        answers.mode = value;
        return "repo-id";
      } },
      "workspace-role": { kind: "single", label: "Select the workspace role", options: setupContract.workspaceRoles, value: answers.workspaceRole, next: (value) => {
        answers.workspaceRole = value;
        if (value !== "root") answers.addRepo = false;
        return "repo-id";
      } },
      "repo-id": { kind: "input", label: "Repo ID", value: answers.repoId, validate: validateIdentifier, next: answers.mode === "workspace" ? "workspace-id" : "agents", assign: "repoId" },
      "workspace-id": { kind: "input", label: "Workspace ID", value: answers.workspaceId, validate: validateIdentifier, next: "agents", assign: "workspaceId" },
      agents: { kind: "multi", label: "Select beta AI coding agents to configure", options: setupContract.agents.map((agent) => ({ value: agent.id, label: agent.product, disabled: agent.demoStatus !== "beta-detected", status: agent.demoStatus === "beta-detected" ? "Beta · detected in demo" : "Not selectable" })), value: answers.agents, requireOne: true, next: "repos", assign: "agents", detectedCount: detectedAgents.length },
      repos: answers.mode === "workspace" && answers.workspaceRole === "root"
        ? { kind: "single", label: "Add source repos to this workspace now", options: [{ value: "yes", label: "Yes — prepare one demo registration" }, { value: "no", label: "No — add repos later" }], value: answers.addRepo ? "yes" : "no", next: (value) => { answers.addRepo = value === "yes"; return answers.addRepo ? "repo-path" : "integrations"; } }
        : { kind: "single", label: "Repository registration", options: [{ value: "continue", label: answers.mode === "workspace" ? "Managed by the workspace control repo — continue" : "Not used for a standalone repo — continue" }], value: "continue", next: "integrations" },
      "repo-path": { kind: "input", label: "Repo path (demo value; not inspected)", value: answers.repoPath, validate: requireDemoValue, next: "registered-repo-id", assign: "repoPath" },
      "registered-repo-id": { kind: "input", label: "Repo ID", value: answers.registeredRepoId, validate: validateIdentifier, next: "repo-display-name", assign: "registeredRepoId" },
      "repo-display-name": { kind: "input", label: "Display name", value: answers.repoDisplayName, validate: requireDemoValue, next: "repo-type", assign: "repoDisplayName" },
      "repo-type": { kind: "single", label: "Select the repo type", options: setupContract.repoTypes, value: answers.repoType, next: (value) => { answers.repoType = value; return "knowledge-placement"; } },
      "knowledge-placement": { kind: "single", label: "Select the knowledge placement", options: setupContract.knowledgePlacements, value: answers.knowledgePlacement, next: (value) => { answers.knowledgePlacement = value; return value === "reference-only" ? "routing-confirm" : "repo-enabled"; } },
      "routing-confirm": { kind: "single", label: "Continue with reference-only registration", options: [{ value: "yes", label: "Yes — task-scoped read-only inspection" }, { value: "no", label: "No — choose placement again" }], value: "no", next: (value) => { if (value === "yes") return "repo-enabled"; answers.knowledgePlacement = "target-repo"; return "knowledge-placement"; } },
      "repo-enabled": { kind: "single", label: "Enable this repo", options: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }], value: answers.repoEnabled ? "yes" : "no", next: (value) => { answers.repoEnabled = value === "yes"; return "base-branch"; } },
      "base-branch": { kind: "input", label: "Base branch", value: answers.baseBranch, validate: requireDemoValue, next: "integrations", assign: "baseBranch" },
      integrations: { kind: "single", label: "Prepare integrations for this workspace", options: [{ value: "yes", label: "Yes — choose optional integration intent" }, { value: "no", label: "No — configure later" }], value: answers.prepareIntegrations ? "yes" : "no", next: (value) => { answers.prepareIntegrations = value === "yes"; if (!answers.prepareIntegrations) answers.integrations = []; return answers.prepareIntegrations ? "integration-options" : "review"; } },
      "integration-options": { kind: "multi", label: "Select optional integrations to prepare", options: setupContract.integrations.map((item) => ({ value: item.id, label: `${item.displayName} · ${item.capabilities.join(", ")}` })), value: answers.integrations, next: "review", assign: "integrations" },
      review: { kind: "review", label: "Review and apply" },
    };
    return definitions[setupState.step];
  };

  function validateIdentifier(value) {
    return new RegExp(setupContract.validators.identifierPattern).test(value) ? "" : identifierError;
  }

  function requireDemoValue(value) {
    return value ? "" : "A value is required for this demo prompt.";
  }

  const setupBaseOutput = () => {
    setupOutput.replaceChildren();
    const command = document.createElement("p");
    command.textContent = "$ poimen setup";
    const demo = document.createElement("p");
    demo.className = "demo-environment";
    demo.textContent = "DEMO ENVIRONMENT";
    const boundary = document.createElement("p");
    boundary.textContent = "Deterministic sample data only. No machine, repository, agent, or integration was detected or verified.";
    setupOutput.append(command, demo, boundary);
  };

  const renderSetupProgress = () => {
    const stage = setupStageIndex(setupState.step);
    if (setupProgress) setupProgress.textContent = `${stage + 1} of ${setupContract.stages.length}`;
    setupProgressList.replaceChildren();
    setupContract.stages.forEach((item, index) => {
      const li = document.createElement("li");
      li.textContent = item.title;
      if (index < stage) li.className = "is-complete";
      if (index === stage) {
        li.className = "is-current";
        li.setAttribute("aria-current", "step");
      }
      setupProgressList.append(li);
    });
  };

  const appendSetupQuestion = (definition) => {
    const title = document.createElement("h3");
    title.id = "setup-question";
    title.textContent = definition.label;
    setupPrompt.append(title);
    if (definition.kind === "input") {
      const input = document.createElement("input");
      input.type = "text";
      input.value = definition.value;
      input.setAttribute("aria-labelledby", title.id);
      input.autocomplete = "off";
      input.spellcheck = false;
      const error = document.createElement("p");
      error.className = "setup-validation";
      error.setAttribute("aria-live", "polite");
      input.addEventListener("keydown", (event) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        const value = input.value.trim();
        const message = definition.validate(value);
        input.setAttribute("aria-invalid", String(Boolean(message)));
        error.textContent = message;
        if (message) return;
        setupState.answers[definition.assign] = value;
        advanceSetup(definition.next);
      });
      setupPrompt.append(input, error);
      input.focus();
      setupHelp.textContent = "Enter to confirm · Esc to return to the previous stage · Ctrl+C to exit";
      return;
    }
    const list = document.createElement("div");
    list.className = "setup-choice-list";
    list.setAttribute("role", "listbox");
    list.setAttribute("aria-labelledby", title.id);
    if (definition.kind === "multi") list.setAttribute("aria-multiselectable", "true");
    definition.options.forEach((option, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.setupChoice = option.value;
      button.setAttribute("role", "option");
      button.disabled = Boolean(option.disabled);
      const selected = definition.kind === "multi" ? definition.value.includes(option.value) : definition.value === option.value;
      button.setAttribute("aria-selected", String(selected));
      button.tabIndex = index === setupState.choiceIndex && !option.disabled ? 0 : -1;
      const marker = definition.kind === "multi" ? (selected ? "[×]" : "[ ]") : (selected ? "›" : " ");
      button.textContent = `${marker} ${option.label}${option.status ? ` — ${option.status}` : ""}`;
      button.addEventListener("click", () => selectSetupChoice(index, definition, option));
      list.append(button);
    });
    list.addEventListener("keydown", (event) => handleSetupChoiceKey(event, definition));
    setupPrompt.append(list);
    if (definition.kind === "multi") {
      const confirm = document.createElement("button");
      confirm.type = "button";
      confirm.className = "button setup-confirm-selection";
      confirm.textContent = "Confirm selection";
      confirm.addEventListener("click", () => confirmSetupMulti(definition));
      setupPrompt.append(confirm);
      setupHelp.textContent = "Arrow keys navigate · Space toggles · Enter confirms · Esc goes back · Ctrl+C exits";
    } else setupHelp.textContent = "Arrow keys navigate · Enter confirms · Esc goes back · Ctrl+C exits";
    list.querySelector('[tabindex="0"]')?.focus();
  };

  const renderSetupReview = () => {
    const answers = setupState.answers;
    const summary = document.createElement("div");
    summary.className = "setup-review";
    const selectedProducts = setupContract.agents.filter((agent) => answers.agents.includes(agent.id)).map((agent) => agent.product).join(", ");
    const selectedIntegrations = setupContract.integrations.filter((item) => answers.integrations.includes(item.id)).map((item) => item.displayName).join(", ") || "None";
    const pairs = [
      ["Namespace", answers.namespace], ["Mode", answers.mode === "workspace" ? `Workspace · ${answers.workspaceRole}` : "Standalone"],
      ["Repo ID", answers.repoId], ["AI coding agents", selectedProducts], ["Integrations", selectedIntegrations],
    ];
    if (answers.mode === "workspace") pairs.splice(2, 0, ["Workspace ID", answers.workspaceId]);
    if (answers.addRepo) pairs.push(["Demo registration", `${answers.registeredRepoId} · ${answers.repoType} · ${answers.knowledgePlacement} · base ${answers.baseBranch}`]);
    const dl = document.createElement("dl");
    pairs.forEach(([term, value]) => { const dt = document.createElement("dt"); const dd = document.createElement("dd"); dt.textContent = term; dd.textContent = value; dl.append(dt, dd); });
    const preview = document.createElement("pre");
    preview.textContent = [
      "SIMULATED MUTATION PREVIEW",
      `CREATE .${answers.namespace}/`,
      `CREATE .${answers.namespace}-project/project.yaml`,
      `CREATE .${answers.namespace}-local/config.yaml`,
      ...answers.agents.map((id) => `GENERATE native adapter surfaces for ${id}`),
      ...(answers.addRepo ? [`RECORD demo workspace repo ${answers.registeredRepoId}`] : []),
      ...(answers.integrations.length ? [`RECORD integration intent: ${answers.integrations.join(", ")}`] : []),
      "",
      "Preview only. No files are written.",
    ].join("\n");
    const complete = document.createElement("button");
    complete.type = "button";
    complete.className = "button primary";
    complete.textContent = "Yes — apply simulated plan";
    complete.addEventListener("click", completeSetup);
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "button";
    cancel.textContent = "No — cancel";
    cancel.addEventListener("click", closeSetup);
    summary.append(dl, preview, complete, cancel);
    setupPrompt.append(summary);
    complete.focus();
    setupHelp.textContent = "Review the simulated plan · Esc goes back · Ctrl+C exits";
  };

  const renderSetupCompletion = () => {
    setupPrompt.replaceChildren();
    const completion = document.createElement("div");
    completion.className = "setup-completion";
    const heading = document.createElement("h3");
    heading.textContent = "✓ Setup simulation completed";
    const message = document.createElement("p");
    message.textContent = "No project files were written. Run the following inside your repository:";
    const command = document.createElement("code");
    command.textContent = "poimen setup";
    const actions = document.createElement("div");
    actions.className = "setup-completion-actions";
    const copy = document.createElement("button"); copy.type = "button"; copy.className = "button"; copy.textContent = "Copy command"; copy.dataset.copy = "poimen setup";
    const restart = document.createElement("button"); restart.type = "button"; restart.className = "button"; restart.textContent = "Restart simulation"; restart.addEventListener("click", restartSetup);
    const close = document.createElement("button"); close.type = "button"; close.className = "button"; close.textContent = "Close"; close.addEventListener("click", closeSetup);
    actions.append(copy, restart, close);
    completion.append(heading, message, command, actions);
    setupPrompt.append(completion);
    setupProgress.textContent = "6 of 6 · Complete";
    setupBack.hidden = true;
    setupHelp.textContent = "Simulation complete. No files were written.";
    copy.focus();
    if (setupStatus) setupStatus.textContent = "Setup simulation completed. No project files were written.";
  };

  function renderSetup() {
    if (!setupContract || !setupPrompt || !setupOutput) return;
    if (setupState.completed) return renderSetupCompletion();
    setupBack.hidden = false;
    setupPrompt.replaceChildren();
    setupBaseOutput();
    renderSetupProgress();
    const definition = setupStep();
    if (definition.kind === "review") renderSetupReview();
    else appendSetupQuestion(definition);
  }

  function advanceSetup(next) {
    setupState.step = typeof next === "function" ? next() : next;
    setupState.choiceIndex = 0;
    renderSetup();
    if (setupStatus) setupStatus.textContent = `${setupContract.stages[setupStageIndex(setupState.step)].title}, stage ${setupStageIndex(setupState.step) + 1} of 6.`;
  }

  function selectSetupChoice(index, definition, option) {
    if (option.disabled) return;
    setupState.choiceIndex = index;
    if (definition.kind === "multi") {
      const selected = new Set(definition.value);
      selected.has(option.value) ? selected.delete(option.value) : selected.add(option.value);
      setupState.answers[definition.assign] = [...selected];
      renderSetup();
      return;
    }
    advanceSetup(typeof definition.next === "function" ? definition.next(option.value) : definition.next);
  }

  function confirmSetupMulti(definition) {
    if (definition.requireOne && definition.value.length === 0) {
      if (setupStatus) setupStatus.textContent = "Select at least one detected AI coding agent.";
      setupPrompt.querySelector(".setup-validation")?.remove();
      const error = document.createElement("p"); error.className = "setup-validation"; error.textContent = "Select at least one detected AI coding agent."; setupPrompt.append(error);
      return;
    }
    advanceSetup(definition.next);
  }

  function handleSetupChoiceKey(event, definition) {
    const options = definition.options;
    if (!["ArrowDown", "ArrowUp", " ", "Enter"].includes(event.key)) return;
    event.preventDefault();
    if (event.key === " " && definition.kind === "multi") {
      const option = options[setupState.choiceIndex];
      if (option && !option.disabled) selectSetupChoice(setupState.choiceIndex, definition, option);
      return;
    }
    if (event.key === "Enter") {
      if (definition.kind === "multi") return confirmSetupMulti(definition);
      const option = options[setupState.choiceIndex];
      if (option && !option.disabled) selectSetupChoice(setupState.choiceIndex, definition, option);
      return;
    }
    const direction = event.key === "ArrowDown" ? 1 : -1;
    let next = setupState.choiceIndex;
    do { next = (next + direction + options.length) % options.length; } while (options[next]?.disabled && next !== setupState.choiceIndex);
    setupState.choiceIndex = next;
    const buttons = setupPrompt.querySelectorAll("[data-setup-choice]");
    buttons.forEach((button, index) => { button.tabIndex = index === next ? 0 : -1; });
    buttons[next]?.focus();
  }

  function completeSetup() {
    setupState.completed = true;
    renderSetup();
  }

  function restartSetup() {
    setupState = initialSetupState();
    renderSetup();
    if (setupStatus) setupStatus.textContent = "Setup simulation restarted.";
  }

  function openSetup() {
    if (!setupDialog || !setupContract) return;
    setupState = initialSetupState();
    document.body.classList.add("has-modal-open");
    setupDialog.showModal();
    renderSetup();
    if (setupStatus) setupStatus.textContent = "Setup simulation opened. Namespace, stage 1 of 6.";
  }

  function closeSetup() {
    if (!setupDialog?.open) return;
    setupDialog.close();
    document.body.classList.remove("has-modal-open");
    setupLauncher?.focus();
    announce("Setup simulation closed.");
  }

  setupLauncher?.addEventListener("click", openSetup);
  document.querySelector("[data-setup-simulator-close]")?.addEventListener("click", closeSetup);
  setupBack?.addEventListener("click", setupPreviousStage);
  setupDialog?.addEventListener("cancel", (event) => { event.preventDefault(); setupPreviousStage(); });
  setupDialog?.addEventListener("keydown", (event) => {
    if (event.ctrlKey && event.key.toLocaleLowerCase("en-US") === "c") { event.preventDefault(); closeSetup(); return; }
    if (event.key === "Escape") { event.preventDefault(); setupPreviousStage(); return; }
    if (event.key !== "Tab") return;
    const focusable = [...setupDialog.querySelectorAll('button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])')].filter((item) => !item.hidden);
    if (!focusable.length) return;
    const first = focusable[0]; const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  });
})();
