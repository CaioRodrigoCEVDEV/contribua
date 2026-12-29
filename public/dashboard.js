(function () {
  const cardsEl = document.getElementById("cards");
  const emptyEl = document.getElementById("empty");
  const emptyTextEl = document.getElementById("empty-text");
  const emptyCreateBtn = document.getElementById("new-table-2");
  const tablesFilterEl = document.getElementById("tables-filter");
  const editorEl = document.getElementById("editor");
  const form = document.getElementById("editor-form");
  const editorTitle = document.getElementById("editor-title");
  const editorSub = document.getElementById("editor-sub");
  const blockBulk = document.getElementById("block-bulk");
  const blockManage = document.getElementById("block-manage");
  const blockLocation = document.getElementById("block-location");
  const participantsList = document.getElementById("participants-list");
  const participantsBox = participantsList.closest(".participants");
  const remainingHead = document.getElementById("remaining-head");
  const subtotalHead = document.getElementById("subtotal-head");
  const participantsMeta = document.getElementById("participants-meta");
  const financeTotal = document.getElementById("finance-total");
  const financeActive = document.getElementById("finance-active");
  const financeWithdrawn = document.getElementById("finance-withdrawn");
  const financeReceived = document.getElementById("finance-received");
  const financePending = document.getElementById("finance-pending");
  const financePerPerson = document.getElementById("finance-per-person");
  const financePerPersonLabel = document.getElementById("finance-per-person-label");
  const openRecalcBtn = document.getElementById("open-recalc");
  const deleteBtn = document.getElementById("delete-table");
  const saveBtn = document.getElementById("save-table");
  const editorClose = document.getElementById("editor-close");
  const editorBody = document.getElementById("editor-body");
  const headerImageInput = form.elements.header_image_file;
  const headerThumb = document.getElementById("header-image-thumb");
  const headerPreviewImg = document.getElementById("header-image-preview-img");
  const removeHeaderBtn = document.getElementById("remove-header-image");
  const galleryInput = document.getElementById("gallery-input");
  const galleryList = document.getElementById("gallery-list");
  const galleryCount = document.getElementById("gallery-count");
  const bulkCount = document.getElementById("bulk-count");

  const blockBuffet = document.getElementById("block-buffet");
  const buffetList = document.getElementById("buffet-list");
  const buffetMeta = document.getElementById("buffet-meta");
  const buffetForm = document.getElementById("buffet-form");
  const buffetItemId = document.getElementById("buffet-item-id");
  const buffetName = document.getElementById("buffet-name");
  const buffetDescription = document.getElementById("buffet-description");
  const buffetCategory = document.getElementById("buffet-category");
  const buffetSave = document.getElementById("buffet-save");
  const buffetCancelEdit = document.getElementById("buffet-cancel-edit");
  const buffetImageInput = document.getElementById("buffet-image-input");
  const buffetImageThumb = document.getElementById("buffet-image-thumb");
  const buffetImagePreview = document.getElementById("buffet-image-preview");
  const buffetImageRemove = document.getElementById("buffet-image-remove");
  const buffetImageAuto = document.getElementById("buffet-image-auto");

  const blockNotifications = document.getElementById("block-notifications");
  const notifEnabled = document.getElementById("notif-enabled");
  const notifMode = document.getElementById("notif-mode");
  const notifFrequency = document.getElementById("notif-frequency");
  const notifWeekdaysEl = document.getElementById("notif-weekdays");
  const notifPeriodsEl = document.getElementById("notif-periods");
  const notifWeekdaysField = document.getElementById("notif-weekdays-field");
  const notifPeriodsField = document.getElementById("notif-periods-field");
  const notifTimeManha = document.getElementById("notif-time-manha");
  const notifTimeTarde = document.getElementById("notif-time-tarde");
  const notifTimeNoite = document.getElementById("notif-time-noite");
  const notifStagesEl = document.getElementById("notif-stages");
  const notifStagesHint = document.getElementById("notif-stages-hint");
  const notifPreviewList = document.getElementById("notif-preview-list");
  const notifPreviewRefresh = document.getElementById("notif-preview-refresh");
  const notifStatusPill = document.getElementById("notif-status-pill");
  const notifSummaryEl = document.getElementById("notif-summary");
  const notifSaveBtn = document.getElementById("notif-save");
  const notifPauseBtn = document.getElementById("notif-toggle-pause");
  const notifDisableBtn = document.getElementById("notif-disable");
  const notifHistoryBtn = document.getElementById("notif-history");
  const notifFeedback = document.getElementById("notif-feedback");

  let mode = "create";
  let current = null;
  let headerImage = "";
  let lastFocused = null;
  let formSnapshot = "";
  let buffetEditingId = "";
  let buffetImageData = "";
  let buffetImageDirty = false;
  let buffetImageShown = "";
  let buffetCategoryDirty = false;
  let tablesCache = [];
  let tablesFilter = tablesFilterEl ? tablesFilterEl.value : "active";
  let notificationsState = null;
  let notifWeekdaySelection = new Set([0, 1, 2, 3, 4, 5, 6]);
  let notifPeriodSelection = new Set(["manha", "tarde", "noite"]);
  let notifStageSelection = new Set([7, 5, 3, 2, 1, 0]);
  let notifFeedbackTimer = null;
  let notifPreviewTimer = null;
  let notifPreviewRequest = 0;

  const themeToggle = document.getElementById("theme-toggle");

  function applyTheme(theme, persist) {
    document.documentElement.dataset.theme = theme;
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) themeMeta.setAttribute("content", theme === "dark" ? "#06120e" : "#063b2c");
    if (persist) {
      try { localStorage.setItem("contribua-theme", theme); } catch (error) { /* ignora */ }
    }
    themeToggle.setAttribute("aria-pressed", theme === "dark");
  }

  themeToggle.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    applyTheme(next, true);
  });

  applyTheme(document.documentElement.dataset.theme || "light", false);

  const darkMedia = window.matchMedia("(prefers-color-scheme: dark)");
  if (darkMedia.addEventListener) {
    darkMedia.addEventListener("change", (event) => {
      let stored = null;
      try { stored = localStorage.getItem("contribua-theme"); } catch (error) { /* ignora */ }
      if (!stored) applyTheme(event.matches ? "dark" : "light", false);
    });
  }

  const settingsModal = document.getElementById("settings-modal");
  const settingsForm = document.getElementById("settings-form");
  const settingsKeyHint = document.getElementById("settings-key-hint");
  const settingsRemoveKey = document.getElementById("settings-remove-key");
  const settingsCrmStatus = document.getElementById("settings-crm-status");
  const settingsCrmSecretHint = document.getElementById("settings-crm-secret-hint");

  function crmSettingsStatus(crm) {
    if (!crm || !crm.enabled) return "Integração desativada.";
    if (crm.status === "ready") return "Integração ativa e configurada.";
    return "Integração ativa, mas incompleta. Informe a URL e o segredo.";
  }

  async function openSettings() {
    try {
      const { settings } = await App.api("/api/settings");
      settingsForm.elements.model.value = settings.model || "";
      settingsForm.elements.base_url.value = settings.base_url || "";
      settingsForm.elements.api_key.value = "";
      settingsForm.elements.api_key.placeholder = settings.has_key ? settings.masked_key : "sk-...";
      settingsKeyHint.textContent = settings.has_key
        ? "Chave configurada. Deixe em branco para manter."
        : "Nenhuma chave configurada.";
      settingsRemoveKey.hidden = !settings.has_key;

      const crm = settings.crm || {};
      settingsForm.elements.crm_enabled.checked = Boolean(crm.enabled);
      settingsForm.elements.crm_send_image.checked = crm.send_image !== false;
      settingsForm.elements.crm_endpoint_url.value = crm.endpoint_url || "";
      settingsForm.elements.crm_secret.value = "";
      settingsForm.elements.crm_secret.placeholder = crm.has_secret ? crm.masked_secret : "whk_...";
      settingsCrmSecretHint.textContent = crm.has_secret
        ? "Segredo configurado. Deixe em branco para manter."
        : "Nenhum segredo configurado.";
      settingsCrmStatus.textContent = crmSettingsStatus(crm);
      settingsCrmStatus.classList.toggle("is-ready", crm.status === "ready");
      settingsModal.hidden = false;
    } catch (error) {
      App.toast(error.message);
    }
  }

  function closeSettings() { settingsModal.hidden = true; }

  document.getElementById("settings-button").addEventListener("click", openSettings);
  document.getElementById("settings-cancel").addEventListener("click", closeSettings);
  settingsModal.addEventListener("click", (event) => { if (event.target === settingsModal) closeSettings(); });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (!settingsModal.hidden) { closeSettings(); return; }
    if (!teamModal.hidden) { closeTeam(); return; }
    if (editorEl.classList.contains("open") && !document.querySelector(".modal-overlay")) {
      event.preventDefault();
      requestClose();
    }
  });

  settingsForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const body = {
      model: settingsForm.elements.model.value.trim(),
      base_url: settingsForm.elements.base_url.value.trim(),
      crm_enabled: settingsForm.elements.crm_enabled.checked,
      crm_send_image: settingsForm.elements.crm_send_image.checked,
      crm_endpoint_url: settingsForm.elements.crm_endpoint_url.value.trim()
    };
    const apiKey = settingsForm.elements.api_key.value.trim();
    if (apiKey) body.api_key = apiKey;
    const crmSecret = settingsForm.elements.crm_secret.value.trim();
    if (crmSecret) body.crm_secret = crmSecret;
    try {
      await App.api("/api/settings", { method: "PUT", body });
      App.toast("Configurações salvas!");
      closeSettings();
    } catch (error) {
      App.toast(error.message);
    }
  });

  settingsRemoveKey.addEventListener("click", async () => {
    const ok = await App.confirm("A chave de IA será removida da sua conta.", {
      title: "Remover chave?",
      confirmLabel: "Remover",
      danger: true
    });
    if (!ok) return;
    try {
      await App.api("/api/settings", { method: "PUT", body: { api_key: "" } });
      App.toast("Chave removida.");
      closeSettings();
    } catch (error) {
      App.toast(error.message);
    }
  });

  /* ---------- Equipe do buffet (acessos restritos) ---------- */

  const teamModal = document.getElementById("team-modal");
  const teamForm = document.getElementById("team-form");
  const teamList = document.getElementById("team-list");
  const teamTablesEl = document.getElementById("team-tables");
  const teamFormTitle = document.getElementById("team-form-title");
  const teamSave = document.getElementById("team-save");
  const teamReset = document.getElementById("team-reset");
  const teamPasswordHint = document.getElementById("team-password-hint");

  let teamEditingId = "";
  let teamCollaborators = [];

  function teamEventName(id) {
    const table = tablesCache.find((entry) => entry.id === id);
    return table ? table.title : "Evento removido da conta";
  }

  function renderTeamTables(selected) {
    if (!tablesCache.length) {
      teamTablesEl.innerHTML = `<p class="team-empty">Você ainda não tem eventos. Crie uma tabela primeiro.</p>`;
      return;
    }
    teamTablesEl.innerHTML = tablesCache.map((table) => `
      <label class="team-table-option">
        <input type="checkbox" name="table_ids" value="${table.id}" ${selected.includes(table.id) ? "checked" : ""}>
        <span>${App.escape(table.title)}</span>
      </label>`).join("");
  }

  function renderTeamList(collaborators) {
    if (!collaborators.length) {
      teamList.innerHTML = `<p class="team-empty">Nenhum colaborador ainda. Crie o primeiro abaixo.</p>`;
      return;
    }
    teamList.innerHTML = collaborators.map((collaborator) => {
      const ids = Array.isArray(collaborator.table_ids) ? collaborator.table_ids : [];
      const events = ids.length
        ? ids.map((id) => `<span class="pill gray">${App.escape(teamEventName(id))}</span>`).join("")
        : `<span class="pill red">Sem evento liberado</span>`;
      return `
        <article class="team-item" data-id="${collaborator.id}">
          <div class="team-item-body">
            <strong>${App.escape(collaborator.name)}</strong>
            <span>${App.escape(collaborator.email)}</span>
            <div class="team-item-tables">${events}</div>
          </div>
          <div class="team-item-actions">
            <button class="btn btn-sm" type="button" data-role="edit">Editar</button>
            <button class="btn btn-sm btn-ghost" type="button" data-role="remove">Remover</button>
          </div>
        </article>`;
    }).join("");
  }

  function resetTeamForm() {
    teamEditingId = "";
    teamForm.reset();
    teamForm.elements.email.disabled = false;
    teamFormTitle.textContent = "Novo colaborador";
    teamSave.textContent = "Criar acesso";
    teamReset.hidden = true;
    teamPasswordHint.textContent = "Defina a senha e repasse junto com o e-mail. Ao editar, deixe em branco para manter.";
    renderTeamTables([]);
  }

  function startTeamEdit(collaborator) {
    teamEditingId = collaborator.id;
    teamForm.elements.name.value = collaborator.name;
    teamForm.elements.email.value = collaborator.email;
    teamForm.elements.email.disabled = true;
    teamForm.elements.password.value = "";
    teamForm.elements.password.placeholder = "Deixe em branco para manter";
    teamPasswordHint.textContent = "Deixe a senha em branco para manter a atual.";
    teamFormTitle.textContent = `Editando ${collaborator.name}`;
    teamSave.textContent = "Salvar alterações";
    teamReset.hidden = false;
    renderTeamTables(Array.isArray(collaborator.table_ids) ? collaborator.table_ids : []);
    teamForm.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  async function refreshTeam() {
    const { collaborators } = await App.api("/api/collaborators");
    teamCollaborators = collaborators;
    renderTeamList(collaborators);
  }

  async function openTeam() {
    try {
      const { tables } = await App.api("/api/tables");
      tablesCache = tables;
      await refreshTeam();
      resetTeamForm();
      teamModal.hidden = false;
      teamForm.elements.name.focus();
    } catch (error) {
      App.toast(error.message);
    }
  }

  function closeTeam() {
    teamModal.hidden = true;
  }

  document.getElementById("team-button").addEventListener("click", openTeam);
  document.getElementById("team-cancel").addEventListener("click", closeTeam);
  teamReset.addEventListener("click", resetTeamForm);
  teamModal.addEventListener("click", (event) => { if (event.target === teamModal) closeTeam(); });

  teamForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const selected = Array.from(teamForm.querySelectorAll('input[name="table_ids"]:checked')).map((el) => el.value);
    if (!selected.length) {
      App.toast("Marque ao menos um evento para o colaborador.");
      return;
    }
    const body = {
      name: teamForm.elements.name.value.trim(),
      table_ids: selected
    };
    const password = teamForm.elements.password.value;
    if (password) body.password = password;

    teamSave.disabled = true;
    try {
      if (teamEditingId) {
        await App.api(`/api/collaborators/${teamEditingId}`, { method: "PUT", body });
        App.toast("Acesso atualizado!");
      } else {
        body.email = teamForm.elements.email.value.trim();
        await App.api("/api/collaborators", { method: "POST", body });
        App.toast("Acesso criado! Repasse o e-mail e a senha.");
      }
      resetTeamForm();
      await refreshTeam();
    } catch (error) {
      App.toast(error.message);
    } finally {
      teamSave.disabled = false;
    }
  });

  teamList.addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-role]");
    if (!button) return;
    const item = button.closest(".team-item");
    const collaborator = item && teamCollaborators.find((entry) => entry.id === item.dataset.id);
    if (!collaborator) return;

    if (button.dataset.role === "edit") {
      startTeamEdit(collaborator);
      return;
    }

    const ok = await App.confirm(
      `O acesso de ${collaborator.name} será removido e a senha deixará de funcionar imediatamente. Os itens que essa pessoa cadastrou continuam na lista.`,
      { title: "Remover acesso?", confirmLabel: "Remover", danger: true }
    );
    if (!ok) return;
    try {
      await App.api(`/api/collaborators/${collaborator.id}`, { method: "DELETE" });
      App.toast("Acesso removido.");
      if (teamEditingId === collaborator.id) resetTeamForm();
      await refreshTeam();
    } catch (error) {
      App.toast(error.message);
    }
  });

  App.currentUser().then((user) => {
    if (!user) {
      window.location.replace("/");
      return;
    }
    if (user.role === "buffet") {
      window.location.replace("/buffet-admin");
      return;
    }
    document.getElementById("who").textContent = user.name;
    const initials = user.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
    document.getElementById("who-avatar").textContent = initials;
    loadTables();
  });

  document.getElementById("logout").addEventListener("click", async () => {
    await App.api("/api/auth/logout", { method: "POST" });
    window.location.replace("/");
  });

  async function loadTables() {
    try {
      const { tables } = await App.api("/api/tables");
      tablesCache = tables;
      renderCards(tables);
    } catch (error) {
      App.toast(error.message);
    }
  }

  function shareLink(slug) {
    return `${window.location.origin}/t/${slug}`;
  }

  function filterTables(tables) {
    if (tablesFilter === "all") return tables;
    return tables.filter((table) => (table.event_status || "active") === "active");
  }

  function renderCards(tables) {
    const visibleTables = filterTables(tables);
    cardsEl.innerHTML = "";
    emptyEl.hidden = visibleTables.length > 0;
    if (tables.length === 0) {
      emptyTextEl.textContent = "Você ainda não criou nenhuma tabela.";
      emptyCreateBtn.hidden = false;
    } else {
      emptyTextEl.textContent = "Nenhuma tabela em andamento. Use o filtro para ver todas.";
      emptyCreateBtn.hidden = true;
    }
    for (const table of visibleTables) {
      const totalCount = Number(table.total_participants);
      const activeCount = Number(table.active_participants ?? totalCount);
      const withdrawnCount = Number(table.withdrawn_participants ?? 0);
      const activePaid = Number(table.active_paid_participants ?? table.paid_participants);
      const activePending = Number(table.active_pending_participants ?? Math.max(0, activeCount - activePaid));
      const stats = totalCount === 0
        ? `<span class="pill gray">Nenhum participante</span>`
        : `<span class="pill${activePaid === 0 ? " gray" : ""}">${activePaid} pagos</span>
           <span class="pill${activePending === 0 ? " gray" : " red"}">${activePending} pendentes</span>
           <span class="pill gray">${activeCount} ativos</span>
           ${withdrawnCount ? `<span class="pill gray">${withdrawnCount} ${withdrawnCount === 1 ? "desistente" : "desistentes"}</span>` : ""}
           ${table.event_status === "completed" ? `<span class="pill gray">Concluída</span>` : ""}
           ${table.event_status === "cancelled" ? `<span class="pill red">Cancelado</span>` : ""}`;
      const isActive = (table.event_status || "active") === "active";
      const card = document.createElement("article");
      card.className = "table-card";
      const banner = table.header_image
        ? `<img class="card-banner" src="${table.header_image}" alt="" loading="lazy">`
        : "";
      const due = table.installment_due
        ? `<div class="card-due"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="3"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg><span>Vence ${App.escape(table.installment_due)}</span></div>`
        : "";
      card.innerHTML = `
        ${banner}
        <div>
          <h3>${App.escape(table.title)}</h3>
          <div class="sub">${App.escape(table.subtitle || table.installment_label)}</div>
          ${due}
        </div>
        <div class="stats">
          ${stats}
          <span class="pill gray with-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>${table.visits} ${table.visits === 1 ? "visita" : "visitas"}</span>
        </div>
        <div class="share">
          <input type="text" readonly value="${App.escape(shareLink(table.slug))}">
          <button type="button" data-action="copy" data-slug="${App.escape(table.slug)}">Copiar</button>
        </div>
        <div class="actions">
          <button class="btn" type="button" data-action="open" data-slug="${App.escape(table.slug)}">Abrir link</button>
          <button class="btn" type="button" data-action="message" data-id="${table.id}">Mensagem</button>
          <button class="btn" type="button" data-action="duplicate" data-id="${table.id}" data-title="${App.escape(table.title)}">Duplicar</button>
          <button class="btn btn-primary" type="button" data-action="edit" data-id="${table.id}">Gerenciar</button>
          ${isActive
            ? `<button class="btn btn-wide" type="button" data-action="complete" data-id="${table.id}" data-title="${App.escape(table.title)}">Concluir tabela</button>`
            : `<button class="btn btn-wide" type="button" data-action="reopen" data-id="${table.id}" data-title="${App.escape(table.title)}">Reabrir tabela</button>`}
        </div>`;
      cardsEl.appendChild(card);
    }
  }

  if (tablesFilterEl) {
    tablesFilterEl.addEventListener("change", () => {
      tablesFilter = tablesFilterEl.value;
      renderCards(tablesCache);
    });
  }

  cardsEl.addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const action = button.dataset.action;
    if (action === "open") window.open(shareLink(button.dataset.slug), "_blank");
    if (action === "copy") {
      await navigator.clipboard.writeText(shareLink(button.dataset.slug)).catch(() => {});
      App.toast("Link copiado!");
    }
    if (action === "edit") openEdit(button.dataset.id);
    if (action === "duplicate") duplicateTable(button.dataset.id, button.dataset.title);
    if (action === "message") openMessageModal(button.dataset.id);
    if (action === "complete") setTableStatus(button.dataset.id, button.dataset.title, "completed");
    if (action === "reopen") setTableStatus(button.dataset.id, button.dataset.title, "active");
  });

  async function setTableStatus(id, title, status) {
    const completing = status === "completed";
    const ok = await App.confirm(
      completing
        ? "Ela deixará de aparecer em Em andamento e não receberá notificações automáticas."
        : "Ela voltará para Em andamento e poderá receber notificações automáticas.",
      {
        title: completing ? `Concluir "${title}"?` : `Reabrir "${title}"?`,
        confirmLabel: completing ? "Concluir" : "Reabrir"
      }
    );
    if (!ok) return;
    try {
      await App.api(`/api/tables/${id}`, { method: "PUT", body: { event_status: status } });
      App.toast(completing ? "Tabela concluída!" : "Tabela reaberta!");
      loadTables();
    } catch (error) {
      App.toast(error.message);
    }
  }

  function buildModal(html) {
    const overlay = document.createElement("div");
    overlay.className = "modal-overlay";
    overlay.innerHTML = `<div class="modal modal-wide" role="dialog" aria-modal="true">${html}</div>`;
    document.body.appendChild(overlay);
    return overlay;
  }

  const MESSAGE_PERIODS = [
    { key: "auto", label: "Automático" },
    { key: "manha", label: "Manhã" },
    { key: "tarde", label: "Tarde" },
    { key: "noite", label: "Noite" }
  ];

  const MESSAGE_TYPES = [
    { key: "padrao", label: "Padrão" },
    { key: "aviso", label: "Aviso" },
    { key: "atualizacao", label: "Atualização" },
    { key: "curta", label: "Curta" },
    { key: "participantes", label: "Participantes" }
  ];

  function presetChips(group, options, selected) {
    return options.map((option) => `
      <button class="preset-chip${option.key === selected ? " is-active" : ""}" type="button"
        data-preset="${group}" data-value="${option.key}" aria-pressed="${option.key === selected}">
        ${option.label}
      </button>`).join("");
  }

  /*
   * A mensagem de participantes não usa período. Ao escolher esse tipo,
   * deixamos as opções de período desabilitadas e voltamos para "Automático".
   */
  function syncParticipantsPeriod(modal, state) {
    const disabled = state.type === "participantes";
    if (disabled) state.period = "auto";
    modal.querySelectorAll('[data-preset="period"]').forEach((chip) => {
      chip.disabled = disabled;
      chip.classList.toggle("is-disabled", disabled);
      if (disabled) {
        const active = chip.dataset.value === "auto";
        chip.classList.toggle("is-active", active);
        chip.setAttribute("aria-pressed", String(active));
      }
    });
  }

  function openMessageModal(id) {
    const state = { period: "auto", type: "padrao", variant: Math.floor(Math.random() * 5) };
    const overlay = buildModal(`
      <h3 class="modal-title">Mensagem para o WhatsApp</h3>
      <p class="modal-message">Escolha uma sugestão, ajuste o contexto se quiser e clique em gerar.</p>
      <div class="message-presets">
        <div class="preset-group">
          <span class="preset-label">Período</span>
          <div class="preset-chips" role="group" aria-label="Período da mensagem">
            ${presetChips("period", MESSAGE_PERIODS, state.period)}
          </div>
        </div>
        <div class="preset-group">
          <span class="preset-label">Tipo</span>
          <div class="preset-chips" role="group" aria-label="Tipo da mensagem">
            ${presetChips("type", MESSAGE_TYPES, state.type)}
          </div>
        </div>
      </div>
      <label class="field message-context">
        <span>Contexto para a IA (opcional)</span>
        <textarea class="modal-context" id="message-context" maxlength="500" rows="2" placeholder="Ex.: lembrar que o prazo é sexta-feira e agradecer a quem já pagou."></textarea>
        <small>Use este campo para dar uma referência e gerar uma versão personalizada.</small>
      </label>
      <p class="message-status" data-role="message-status" role="status" aria-live="polite" hidden></p>
      <div class="modal-actions">
        <button class="btn" type="button" data-role="close">Fechar</button>
        <button class="btn btn-primary" type="button" data-role="generate">Gerar mensagem</button>
      </div>`);
    const modal = overlay.querySelector(".modal");
    modal.querySelectorAll("[data-preset]").forEach((chip) => {
      chip.addEventListener("click", () => {
        const group = chip.dataset.preset;
        state[group] = chip.dataset.value;
        modal.querySelectorAll(`[data-preset="${group}"]`).forEach((item) => {
          const active = item === chip;
          item.classList.toggle("is-active", active);
          item.setAttribute("aria-pressed", String(active));
        });
        if (group === "type") syncParticipantsPeriod(modal, state);
      });
    });
    syncParticipantsPeriod(modal, state);
    modal.querySelector('[data-role="close"]').addEventListener("click", () => overlay.remove());
    const generateButton = modal.querySelector('[data-role="generate"]');
    generateButton.addEventListener("click", async () => {
      const status = modal.querySelector('[data-role="message-status"]');
      status.hidden = true;
      status.classList.remove("is-error");
      generateButton.disabled = true;
      generateButton.textContent = "Gerando...";
      try {
        const [messageResponse, settingsResponse] = await Promise.all([
          App.api(`/api/tables/${id}/message`, {
            method: "POST",
            body: {
              origin: window.location.origin,
              variant: state.variant,
              context: modal.querySelector("#message-context").value.trim(),
              period: state.period,
              type: state.type
            }
          }),
          App.api("/api/settings").catch(() => null)
        ]);
        renderMessageResult(overlay, id, messageResponse, settingsResponse, state);
      } catch (error) {
        status.hidden = false;
        status.classList.add("is-error");
        status.textContent = error.message;
        generateButton.disabled = false;
        generateButton.textContent = "Gerar mensagem";
      }
    });
  }

  function renderMessageResult(overlay, id, messageResponse, settingsResponse, state) {
    const message = messageResponse.message;
    let variant = state.variant;
    const imageUrl = messageResponse.image_url || "";
    const crm = settingsResponse && settingsResponse.settings && settingsResponse.settings.crm;
    const crmConfigured = Boolean(crm && crm.configured);
    const crmSendImage = crm ? crm.send_image !== false : true;
    const modal = overlay.querySelector(".modal");
    const modalTitle = messageResponse.complete
      ? "Mensagem de contribuição concluída"
      : "Mensagem para o WhatsApp";
    modal.innerHTML = `
      <h3 class="modal-title">${modalTitle}</h3>
      <label class="field message-context">
        <span>Contexto para a IA (opcional)</span>
        <textarea class="modal-context" id="message-context" maxlength="500" rows="2" placeholder="Ex.: lembrar que o prazo é sexta-feira e agradecer a quem já pagou."></textarea>
        <small>Use este campo para dar uma referência e gerar uma nova versão da mensagem.</small>
      </label>
      <textarea class="modal-textarea" id="generated-message"></textarea>
      <p class="crm-status" data-role="crm-status" role="status" aria-live="polite" hidden></p>
      <div class="modal-actions modal-actions-wrap">
        <button class="btn" type="button" data-role="regenerate">Gerar outra versão</button>
        <button class="btn" type="button" data-role="close">Fechar</button>
        <button class="btn" type="button" data-role="copy">Copiar</button>
        <button class="btn btn-dark" type="button" data-role="crm" ${crmConfigured ? "" : "disabled"}>Enviar ao CRM</button>
        <button class="btn btn-primary" type="button" data-role="whatsapp">Abrir no WhatsApp</button>
      </div>`;
    const textarea = modal.querySelector("#generated-message");
    const contextInput = modal.querySelector("#message-context");
    textarea.value = message;
    let lastGenerated = message;
    let regenerating = false;
    const regenerateButton = modal.querySelector('[data-role="regenerate"]');
    regenerateButton.addEventListener("click", async () => {
      if (regenerating) return;
      if (textarea.value !== lastGenerated) {
        const ok = await App.confirm("O texto editado será substituído pela nova versão.", {
          title: "Gerar nova versão?",
          confirmLabel: "Gerar"
        });
        if (!ok) return;
      }
      regenerating = true;
      regenerateButton.disabled = true;
      regenerateButton.textContent = "Gerando...";
      variant += 1;
      try {
        const response = await App.api(`/api/tables/${id}/message`, {
          method: "POST",
          body: {
            origin: window.location.origin,
            variant,
            context: contextInput.value.trim(),
            period: state.period,
            type: state.type
          }
        });
        textarea.value = response.message;
        lastGenerated = response.message;
        modal.querySelector(".modal-title").textContent = response.complete
          ? "Mensagem de contribuição concluída"
          : "Mensagem para o WhatsApp";
        App.toast("Nova versão gerada!");
      } catch (error) {
        App.toast(error.message);
      } finally {
        regenerating = false;
        regenerateButton.disabled = false;
        regenerateButton.textContent = "Gerar outra versão";
      }
    });
    modal.querySelector('[data-role="close"]').addEventListener("click", () => overlay.remove());
    modal.querySelector('[data-role="copy"]').addEventListener("click", async () => {
      await navigator.clipboard.writeText(textarea.value).catch(() => {});
      App.toast("Mensagem copiada!");
    });
    modal.querySelector('[data-role="whatsapp"]').addEventListener("click", async () => {
      const text = textarea.value;
      const isMobile = /android|iphone|ipad|ipod/i.test(navigator.userAgent);
      if (isMobile && navigator.share) {
        try {
          await navigator.share({ text });
          return;
        } catch (error) {
          if (error && error.name === "AbortError") return;
        }
      }
      const base = isMobile ? "https://wa.me/" : "https://web.whatsapp.com/send";
      window.open(`${base}?text=${encodeURIComponent(text)}`, "_blank", "noopener");
    });

    const crmButton = modal.querySelector('[data-role="crm"]');
    const crmStatus = modal.querySelector('[data-role="crm-status"]');
    if (crmConfigured && window.ContribuaCrm) {
      window.ContribuaCrm.createSender({
        api: App.api,
        button: crmButton,
        status: crmStatus,
        getMessage: () => textarea.value,
        getImageUrl: () => (crmSendImage ? imageUrl : ""),
        confirmSend: () => App.confirm("Deseja realmente enviar esta mensagem ao CRM?", {
          title: "Enviar ao CRM?",
          confirmLabel: "Sim, enviar",
          cancelLabel: "Não"
        })
      });
    } else {
      crmButton.disabled = true;
      crmStatus.hidden = false;
      crmStatus.classList.add("is-info");
      crmStatus.textContent = "Integração com o CRM não configurada. Acesse Configurações → Integração com CRM.";
    }
  }

  async function duplicateTable(id, title) {
    const ok = await App.confirm("Os participantes serão copiados, mas o status de pagamento será reiniciado.", {
      title: `Duplicar "${title}"?`,
      confirmLabel: "Duplicar"
    });
    if (!ok) return;
    try {
      await App.api(`/api/tables/${id}/duplicate`, { method: "POST" });
      App.toast("Tabela duplicada!");
      loadTables();
    } catch (error) {
      App.toast(error.message);
    }
  }

  document.getElementById("new-table").addEventListener("click", openCreate);
  document.getElementById("new-table-2").addEventListener("click", openCreate);
  document.getElementById("cancel").addEventListener("click", requestClose);
  editorClose.addEventListener("click", requestClose);
  editorEl.addEventListener("click", (event) => { if (event.target === editorEl) requestClose(); });

  editorEl.addEventListener("keydown", (event) => {
    if (event.key !== "Tab") return;
    const nodes = Array.from(editorEl.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )).filter((el) => el.offsetParent !== null);
    if (!nodes.length) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  function snapshotForm() {
    const data = { header_image: headerImage };
    for (const el of form.elements) {
      if (!el.name || el.type === "file") continue;
      data[el.name] = el.type === "checkbox" ? el.checked : el.value;
    }
    return JSON.stringify(data);
  }

  function openEditor() {
    lastFocused = document.activeElement;
    editorEl.classList.add("open");
    document.body.style.overflow = "hidden";
    editorBody.scrollTop = 0;
    formSnapshot = snapshotForm();
    requestAnimationFrame(() => {
      if (form.elements.title) form.elements.title.focus({ preventScroll: true });
    });
  }

  async function requestClose() {
    if (snapshotForm() !== formSnapshot) {
      const ok = await App.confirm("As alterações que você fez nos campos serão perdidas.", {
        title: "Fechar sem salvar?",
        confirmLabel: "Descartar",
        cancelLabel: "Continuar editando",
        danger: true
      });
      if (!ok) return;
    }
    closeEditor();
  }

  function closeEditor() {
    editorEl.classList.remove("open");
    document.body.style.overflow = "";
    if (lastFocused && lastFocused.focus) lastFocused.focus({ preventScroll: true });
    lastFocused = null;
  }

  function fillForm(table) {
    const f = form.elements;
    f.title.value = table?.title || "";
    f.subtitle.value = table?.subtitle || "";
    f.event_status.value = table?.event_status || "active";
    f.installment_label.value = table?.installment_label || "1ª PARCELA";
    f.installment_due.value = table?.installment_due || "";
    f.installment_reais.value = table ? (table.installment_cents / 100).toFixed(2) : "50.00";
    f.goal_reais.value = table && table.total_goal_cents ? (table.total_goal_cents / 100).toFixed(2) : "";
    f.pix_name.value = table?.pix_name || "";
    f.pix_key.value = table?.pix_key || "";
    f.allow_public_edit.checked = table ? table.allow_public_edit : true;
    f.location_address.value = table?.location_address || "";
    f.location_url.value = table?.location_url || "";
    f.participants_bulk.value = "";
    headerImage = table?.header_image || "";
    headerImageInput.value = "";
    renderHeaderPreview();
    updateBulkCount();
  }

  function renderHeaderPreview() {
    const has = Boolean(headerImage);
    headerThumb.classList.toggle("has-image", has);
    headerPreviewImg.hidden = !has;
    removeHeaderBtn.hidden = !has;
    if (has) headerPreviewImg.src = headerImage;
    else headerPreviewImg.removeAttribute("src");
  }

  const fileToDataUrl = (file, startDim = 900) => App.imageToDataUrl(file, startDim);

  headerImageInput.addEventListener("change", async (event) => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      App.toast("Selecione um arquivo de imagem.");
      event.target.value = "";
      return;
    }
    try {
      headerImage = await fileToDataUrl(file);
      renderHeaderPreview();
    } catch (error) {
      App.toast(error.message);
    } finally {
      event.target.value = "";
    }
  });

  document.getElementById("remove-header-image").addEventListener("click", () => {
    headerImage = "";
    renderHeaderPreview();
  });

  function galleryThumb(image) {
    const item = document.createElement("div");
    item.className = "gallery-item";
    item.dataset.id = image.id;
    item.innerHTML = `
      <img src="${image.url}" alt="" loading="lazy">
      <button class="del" type="button" data-role="del" title="Remover">×</button>`;
    return item;
  }

  function renderGallery(images) {
    galleryList.innerHTML = "";
    (images || []).forEach((image) => galleryList.appendChild(galleryThumb(image)));
    updateGalleryCount();
  }

  function updateGalleryCount() {
    galleryCount.textContent = `${galleryList.children.length} de 12`;
  }

  galleryInput.addEventListener("change", async (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (!files.length) return;
    if (galleryList.children.length + files.length > 12) {
      App.toast("Limite de 12 fotos.");
      return;
    }
    for (const file of files) {
      if (!file.type.startsWith("image/")) continue;
      try {
        const dataUrl = await fileToDataUrl(file, 1600);
        const { image } = await App.api(`/api/tables/${current.id}/images`, { method: "POST", body: { image: dataUrl } });
        galleryList.appendChild(galleryThumb(image));
        updateGalleryCount();
      } catch (error) {
        App.toast(error.message);
      }
    }
  });

  galleryList.addEventListener("click", async (event) => {
    if (event.target.dataset.role !== "del") return;
    const item = event.target.closest(".gallery-item");
    try {
      await App.api(`/api/tables/${current.id}/images/${item.dataset.id}`, { method: "DELETE" });
      item.remove();
      updateGalleryCount();
    } catch (error) {
      App.toast(error.message);
    }
  });

  /* ---------- Buffet ---------- */

  function setBuffet(buffet) {
    if (current) current.buffet = buffet;
    renderBuffet(buffet);
    if (buffetEditingId && !buffet.some((item) => item.id === buffetEditingId)) {
      resetBuffetForm();
    }
  }

  function renderBuffet(items) {
    const list = items || [];
    buffetList.innerHTML = "";
    if (!list.length) {
      const empty = document.createElement("p");
      empty.className = "buffet-admin-empty";
      empty.textContent = "Nenhum item ainda. Adicione o primeiro abaixo.";
      buffetList.appendChild(empty);
    } else if (window.BuffetImages) {
      window.BuffetImages.groups.forEach((group) => {
        const groupItems = list.filter((item) => buffetItemCategory(item) === group.id);
        if (!groupItems.length) return;
        const heading = document.createElement("h4");
        heading.className = "buffet-admin-group";
        heading.innerHTML = `<span>${group.icon} ${App.escape(group.label)}</span><b>${groupItems.length}</b>`;
        buffetList.appendChild(heading);
        groupItems.forEach((item) => buffetList.appendChild(buffetAdminItem(item)));
      });
    } else {
      list.forEach((item) => buffetList.appendChild(buffetAdminItem(item)));
    }
    const people = list.reduce((sum, item) => sum + (item.claimants || 0), 0);
    buffetMeta.textContent = list.length
      ? `${list.length} ${list.length === 1 ? "item" : "itens"} · ${people === 0 ? "nenhuma reserva" : `${people} ${people === 1 ? "pessoa" : "pessoas"}`}`
      : "Nenhum item";
  }

  function buffetItemCategory(item) {
    if (!window.BuffetImages) return item.category || "outros";
    const category = item.category || window.BuffetImages.suggestCategory(item.name);
    return window.BuffetImages.groupFor(category).id;
  }

  function buffetGroupMeta(category) {
    return window.BuffetImages
      ? window.BuffetImages.groupFor(category)
      : { icon: "🍽️", label: "Outros itens" };
  }

  function populateBuffetCategories() {
    if (!window.BuffetImages || buffetCategory.options.length) return;
    buffetCategory.innerHTML = window.BuffetImages.groups
      .map((group) => `<option value="${group.id}">${group.icon} ${App.escape(group.label)}</option>`)
      .join("");
  }

  populateBuffetCategories();

  function buffetAdminItem(item) {
    const el = document.createElement("article");
    el.className = "buffet-admin-item";
    el.dataset.id = item.id;
    const people = item.claimants || 0;
    const group = buffetGroupMeta(buffetItemCategory(item));
    const media = item.image_url
      ? `<img src="${App.escape(item.image_url)}" alt="" loading="lazy">`
      : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"></rect><circle cx="9" cy="10" r="1.6"></circle><path d="m4 17 5-4 4 3 3-2 4 3"></path></svg>`;
    const claims = item.claims.map((claim) => `
      <span class="buffet-claim-chip">${App.escape(claim.name)}
        <button type="button" data-role="del-claim" data-claim-id="${claim.id}"
          aria-label="Remover reserva de ${App.escape(claim.name)}" title="Remover reserva">×</button>
      </span>`).join("");
    el.innerHTML = `
      <div class="buffet-admin-media">${media}</div>
      <div class="buffet-admin-body">
        <div class="buffet-admin-head">
          <strong>${App.escape(item.name)}</strong>
          <span class="buffet-admin-category">${group.icon} ${App.escape(group.label)}</span>
          <span class="pill${people ? "" : " gray"}">${people ? `${people} ${people === 1 ? "pessoa" : "pessoas"}` : "Sem reserva"}</span>
        </div>
        ${item.description ? `<p class="buffet-admin-desc">${App.escape(item.description)}</p>` : ""}
        ${claims ? `<div class="buffet-admin-claims">${claims}</div>` : `<span class="buffet-admin-none">Nenhuma reserva ainda</span>`}
      </div>
      <div class="buffet-admin-actions">
        <button class="btn btn-sm" type="button" data-role="edit">Editar</button>
        <button class="btn btn-sm btn-ghost" type="button" data-role="del">Excluir</button>
      </div>`;
    return el;
  }

  function buffetSuggestion(name) {
    return window.BuffetImages ? window.BuffetImages.suggest(name) : "";
  }

  function isAutoBuffetImage(url) {
    return String(url || "").startsWith("/buffet/");
  }

  function renderBuffetImagePreview(url) {
    buffetImageShown = url || "";
    const has = Boolean(url);
    buffetImageThumb.classList.toggle("has-image", has);
    buffetImagePreview.hidden = !has;
    buffetImageRemove.hidden = !has;
    if (has) buffetImagePreview.src = url;
    else buffetImagePreview.removeAttribute("src");
    updateBuffetAutoButton();
  }

  function updateBuffetAutoButton() {
    const suggestion = buffetSuggestion(buffetName.value);
    buffetImageAuto.hidden = !suggestion || suggestion === buffetImageShown;
  }

  function applyBuffetAutoImage(force = false) {
    const suggestion = buffetSuggestion(buffetName.value);
    if (!suggestion) {
      if (force) {
        App.toast("Escreva o nome do item para escolher a foto.");
        buffetName.focus();
      }
      updateBuffetAutoButton();
      return;
    }
    const canApply = force || (!buffetImageDirty && (!buffetImageShown || isAutoBuffetImage(buffetImageShown)));
    if (!canApply) {
      updateBuffetAutoButton();
      return;
    }
    buffetImageData = suggestion;
    buffetImageDirty = false;
    renderBuffetImagePreview(suggestion);
  }

  function resetBuffetForm() {
    buffetEditingId = "";
    buffetItemId.value = "";
    buffetName.value = "";
    buffetDescription.value = "";
    buffetCategory.value = "outros";
    buffetCategoryDirty = false;
    buffetSave.textContent = "Adicionar item";
    buffetCancelEdit.hidden = true;
    buffetImageData = "";
    buffetImageDirty = false;
    buffetImageInput.value = "";
    renderBuffetImagePreview("");
  }

  function startBuffetEdit(item) {
    buffetEditingId = item.id;
    buffetItemId.value = item.id;
    buffetName.value = item.name;
    buffetDescription.value = item.description || "";
    buffetCategory.value = buffetItemCategory(item);
    buffetCategoryDirty = false;
    buffetSave.textContent = "Salvar item";
    buffetCancelEdit.hidden = false;
    buffetImageData = "";
    buffetImageDirty = false;
    renderBuffetImagePreview(item.image_url || "");
    applyBuffetAutoImage();
    buffetName.focus();
    buffetForm.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  async function saveBuffetItem() {
    if (mode !== "edit" || !current) return;
    const name = buffetName.value.trim();
    if (!name) {
      App.toast("Informe o nome do item.");
      buffetName.focus();
      return;
    }
    const description = buffetDescription.value.trim();
    const category = buffetCategory.value
      || (window.BuffetImages ? window.BuffetImages.suggestCategory(name) : "outros");
    const editing = Boolean(buffetEditingId);
    const body = { name, description, category };

    const suggestion = buffetSuggestion(name);
    if (buffetImageDirty) body.image = buffetImageData;
    else if (buffetImageData) body.image = buffetImageData;
    else if (!editing || !buffetImageShown) body.image = suggestion;

    buffetSave.disabled = true;
    buffetSave.textContent = "Salvando...";
    try {
      const response = editing
        ? await App.api(`/api/tables/${current.id}/buffet/${buffetEditingId}`, { method: "PUT", body })
        : await App.api(`/api/tables/${current.id}/buffet`, { method: "POST", body });
      setBuffet(response.buffet);
      resetBuffetForm();
      App.toast(editing ? "Item atualizado!" : "Item adicionado!");
    } catch (error) {
      App.toast(error.message);
    } finally {
      buffetSave.disabled = false;
      buffetSave.textContent = buffetEditingId ? "Salvar item" : "Adicionar item";
    }
  }

  buffetSave.addEventListener("click", saveBuffetItem);
  buffetCancelEdit.addEventListener("click", resetBuffetForm);
  buffetName.addEventListener("input", () => {
    if (!buffetCategoryDirty && window.BuffetImages) {
      buffetCategory.value = window.BuffetImages.suggestCategory(buffetName.value);
    }
    applyBuffetAutoImage();
  });
  buffetCategory.addEventListener("change", () => { buffetCategoryDirty = true; });
  buffetImageAuto.addEventListener("click", () => applyBuffetAutoImage(true));

  buffetForm.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || !event.target.matches('input:not([type="file"])')) return;
    event.preventDefault();
    saveBuffetItem();
  });

  buffetImageInput.addEventListener("change", async (event) => {
    const file = event.target.files && event.target.files[0];
    event.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      App.toast("Selecione um arquivo de imagem.");
      return;
    }
    try {
      buffetImageData = await fileToDataUrl(file, 800);
      buffetImageDirty = true;
      renderBuffetImagePreview(buffetImageData);
    } catch (error) {
      App.toast(error.message);
    }
  });

  buffetImageRemove.addEventListener("click", () => {
    buffetImageData = "";
    buffetImageDirty = true;
    renderBuffetImagePreview("");
  });

  buffetList.addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-role]");
    if (!button) return;
    const card = button.closest(".buffet-admin-item");
    if (!card || !current) return;
    const item = (current.buffet || []).find((entry) => entry.id === card.dataset.id);
    if (!item) return;

    if (button.dataset.role === "edit") {
      startBuffetEdit(item);
      return;
    }

    if (button.dataset.role === "del") {
      const ok = await App.confirm(`O item "${item.name}" e as reservas dele serão removidos.`, {
        title: "Excluir item?",
        confirmLabel: "Excluir",
        danger: true
      });
      if (!ok) return;
      try {
        const { buffet } = await App.api(`/api/tables/${current.id}/buffet/${item.id}`, { method: "DELETE" });
        setBuffet(buffet);
        App.toast("Item removido.");
      } catch (error) {
        App.toast(error.message);
      }
      return;
    }

    if (button.dataset.role === "del-claim") {
      const claim = item.claims.find((entry) => entry.id === button.dataset.claimId);
      if (!claim) return;
      const ok = await App.confirm(`A reserva de ${claim.name} será removida.`, {
        title: "Remover reserva?",
        confirmLabel: "Remover",
        danger: true
      });
      if (!ok) return;
      try {
        const { buffet } = await App.api(`/api/tables/${current.id}/buffet/claims/${claim.id}`, { method: "DELETE" });
        setBuffet(buffet);
        App.toast("Reserva removida.");
      } catch (error) {
        App.toast(error.message);
      }
    }
  });

  /* ---------- Notificações automáticas ---------- */

  const NOTIF_WEEKDAYS = [
    { value: 0, label: "Dom" },
    { value: 1, label: "Seg" },
    { value: 2, label: "Ter" },
    { value: 3, label: "Qua" },
    { value: 4, label: "Qui" },
    { value: 5, label: "Sex" },
    { value: 6, label: "Sáb" }
  ];

  const NOTIF_PERIODS = [
    { value: "manha", label: "Manhã" },
    { value: "tarde", label: "Tarde" },
    { value: "noite", label: "Noite" }
  ];

  const NOTIF_STAGES = [
    { value: 7, label: "7 dias" },
    { value: 5, label: "5 dias" },
    { value: 3, label: "3 dias" },
    { value: 2, label: "2 dias" },
    { value: 1, label: "1 dia" },
    { value: 0, label: "No dia" }
  ];

  function formatDateTime(value) {
    if (!value) return "—";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    return date.toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "America/Sao_Paulo"
    });
  }

  function notifFeedbackMessage(text, kind) {
    clearTimeout(notifFeedbackTimer);
    notifFeedback.textContent = text || "";
    notifFeedback.hidden = !text;
    notifFeedback.classList.toggle("is-error", kind === "error");
    notifFeedback.classList.toggle("is-success", kind === "success");
    if (text) {
      notifFeedbackTimer = setTimeout(() => {
        notifFeedback.hidden = true;
      }, 4000);
    }
  }

  function renderNotifChips(container, options, selected, type) {
    container.innerHTML = options.map((option) => {
      const active = selected.has(option.value);
      return `<button class="preset-chip${active ? " is-active" : ""}" type="button"
        data-notif-type="${type}" data-value="${option.value}" aria-pressed="${active}">${option.label}</button>`;
    }).join("");
  }

  function syncNotifVisibility() {
    const weekdays = notifFrequency.value === "weekdays";
    notifWeekdaysField.hidden = !weekdays;
    notifPeriodsField.hidden = notifMode.value !== "fixed";
    document.getElementById("notif-mode-hint").textContent = notifMode.value === "fixed"
      ? "Envia nos períodos marcados, respeitando os horários abaixo."
      : "Um envio por dia, alternando manhã, tarde e noite.";
    notifStagesHint.textContent = notifStageSelection.size
      ? "Marque os dias em que deseja lembrar antes do vencimento. Após o vencimento, o envio continua diário enquanto houver pendentes."
      : "Nenhuma etapa marcada: os lembretes antes do vencimento ficam desligados. Após o vencimento, o envio continua diário enquanto houver pendentes.";
    const enabled = Boolean(notificationsState?.settings?.enabled);
    const paused = Boolean(notificationsState?.settings?.paused);
    notifPauseBtn.textContent = paused ? "Retomar" : "Pausar";
    notifPauseBtn.disabled = !enabled;
    notifDisableBtn.disabled = !enabled;
  }

  function renderNotifStatus(settings) {
    const status = !settings.enabled ? "disabled" : settings.paused ? "paused" : "active";
    notifStatusPill.textContent = status === "disabled"
      ? "Desativadas"
      : status === "paused" ? "Pausadas" : "Ativadas";
    notifStatusPill.classList.toggle("gray", status !== "active");
    notifStatusPill.classList.toggle("red", status === "paused");
  }

  function renderNotifSummary(data) {
    const due = data.due || {};
    const summary = data.summary || {};
    const crm = data.crm || {};
    const last = data.last_delivery;
    const next = data.next_run;

    const crmLabel = crm.status === "ready"
      ? "Integração pronta"
      : crm.status === "incomplete" ? "Configuração incompleta" : "Integração desativada";
    const crmHint = crm.status === "ready" ? "Envio liberado" : "Ajuste em Configurações";

    const eventStatus = data.table?.event_status || "active";
    const eventStatusLabel = eventStatus === "cancelled"
      ? "Cancelado"
      : eventStatus === "completed" ? "Encerrado" : "Ativo";
    const eventStatusHint = eventStatus === "active"
      ? "Notificações permitidas"
      : "O agendador não envia para eventos encerrados ou cancelados";

    const lastStatus = last
      ? last.status === "sent" ? "Enviada"
        : last.status === "failed" ? "Falhou"
          : last.status === "processing" ? "Processando"
            : last.status === "cancelled" ? "Cancelada" : "Pendente"
      : "Nenhuma ainda";
    const lastDetail = last
      ? `${formatDateTime(last.finished_at || last.created_at)} · ${last.stage_label || last.stage}`
      : "O histórico aparece aqui após o primeiro envio";

    const nextLabel = next ? `${next.date_br} às ${next.time}` : "Nenhum previsto";
    const nextDetail = next
      ? `${next.period_label} · ${next.stage_label}`
      : summary.pending > 0
        ? (due.valid ? "Fora das etapas ou horários configurados" : "Informe o vencimento")
        : "Sem participantes pendentes";

    const metrics = [
      ["Vencimento", due.valid ? due.date_br : "Não informado", due.countdown || ""],
      ["Próximo envio", nextLabel, nextDetail],
      ["Participantes pendentes", String(summary.pending ?? 0), `${App.money(summary.pending_cents || 0)} em aberto`],
      ["Recebido", App.money(summary.received_cents || 0), `${summary.paid || 0} pagamento(s) confirmado(s)`],
      ["Última mensagem", lastStatus, lastDetail],
      ["Integração com CRM", crmLabel, crmHint],
      ["Situação do evento", eventStatusLabel, eventStatusHint]
    ];

    notifSummaryEl.innerHTML = metrics.map(([label, value, hint]) => `
      <div class="notif-metric">
        <span>${App.escape(label)}</span>
        <strong>${App.escape(value)}</strong>
        <small>${App.escape(hint)}</small>
      </div>`).join("");
  }

  function scheduleNotifPreview(delay = 350) {
    clearTimeout(notifPreviewTimer);
    if (!current || !notificationsState) return;
    notifPreviewTimer = setTimeout(() => {
      loadNotifPreview();
    }, delay);
  }

  async function loadNotifPreview() {
    if (!current || !notificationsState) return;
    const requestId = ++notifPreviewRequest;
    notifPreviewList.innerHTML = `<p class="notif-loading">Gerando prévia...</p>`;
    try {
      const data = await App.api(`/api/notifications/${current.id}/preview`, {
        method: "POST",
        body: {
          ...collectNotifications(),
          origin: window.location.origin
        }
      });
      if (requestId !== notifPreviewRequest) return;
      renderNotifPreview(data);
    } catch (error) {
      if (requestId !== notifPreviewRequest) return;
      notifPreviewList.innerHTML = `<p class="notif-loading is-error">${App.escape(error.message)}</p>`;
    }
  }

  function renderNotifPreview(data) {
    if (data.unavailable_reason) {
      notifPreviewList.innerHTML = `<p class="notif-loading">${App.escape(data.unavailable_reason)}</p>`;
      return;
    }
    const previews = Array.isArray(data.previews) ? data.previews : [];
    if (!previews.length) {
      notifPreviewList.innerHTML = `<p class="notif-loading">Nenhuma prévia disponível.</p>`;
      return;
    }
    notifPreviewList.innerHTML = previews.map((item, index) => `
      <details class="preview-item" ${index === 0 ? "open" : ""}>
        <summary>
          <span>${App.escape(item.stage_label || item.stage)}</span>
          <span class="pill gray">${App.escape(item.period_label || item.period)}</span>
        </summary>
        <pre>${App.escape(item.message)}</pre>
      </details>`).join("");
  }

  function applyNotifications(data) {
    notificationsState = data;
    const settings = data.settings || {};
    notifEnabled.checked = Boolean(settings.enabled);
    notifMode.value = settings.schedule_mode === "fixed" ? "fixed" : "rotation";
    notifFrequency.value = settings.frequency === "weekdays" ? "weekdays" : "daily";
    notifWeekdaySelection = new Set(settings.weekdays || []);
    notifPeriodSelection = new Set(settings.fixed_periods || []);
    notifStageSelection = new Set((settings.reminder_days || []).map(Number));
    notifTimeManha.value = settings.times?.manha || "09:00";
    notifTimeTarde.value = settings.times?.tarde || "14:00";
    notifTimeNoite.value = settings.times?.noite || "19:00";
    renderNotifChips(notifWeekdaysEl, NOTIF_WEEKDAYS, notifWeekdaySelection, "weekday");
    renderNotifChips(notifPeriodsEl, NOTIF_PERIODS, notifPeriodSelection, "period");
    renderNotifChips(notifStagesEl, NOTIF_STAGES, notifStageSelection, "stage");
    renderNotifStatus(settings);
    renderNotifSummary(data);
    syncNotifVisibility();
    notifFeedback.hidden = true;
    scheduleNotifPreview(0);
  }

  async function loadNotifications(tableId) {
    if (!tableId) return;
    blockNotifications.hidden = false;
    notifSummaryEl.innerHTML = `<p class="notif-loading">Carregando notificações...</p>`;
    try {
      const { notifications } = await App.api(`/api/notifications/${tableId}`);
      applyNotifications(notifications);
    } catch (error) {
      notifSummaryEl.innerHTML = `<p class="notif-loading is-error">${App.escape(error.message)}</p>`;
    }
  }

  function collectNotifications() {
    return {
      enabled: notifEnabled.checked,
      schedule_mode: notifMode.value,
      frequency: notifFrequency.value,
      weekdays: [...notifWeekdaySelection],
      fixed_periods: [...notifPeriodSelection],
      reminder_days: [...notifStageSelection].sort((a, b) => b - a),
      morning_time: notifTimeManha.value || "09:00",
      afternoon_time: notifTimeTarde.value || "14:00",
      evening_time: notifTimeNoite.value || "19:00"
    };
  }

  async function saveNotifications() {
    if (!current || !notificationsState) return;
    const body = collectNotifications();
    if (body.frequency === "weekdays" && !body.weekdays.length) {
      notifFeedbackMessage("Selecione ao menos um dia da semana.", "error");
      return;
    }
    if (body.schedule_mode === "fixed" && !body.fixed_periods.length) {
      notifFeedbackMessage("Selecione ao menos um período para os horários fixos.", "error");
      return;
    }
    notifSaveBtn.disabled = true;
    notifSaveBtn.textContent = "Salvando...";
    try {
      const { notifications } = await App.api(`/api/notifications/${current.id}`, { method: "PUT", body });
      applyNotifications(notifications);
      notifFeedbackMessage("Configuração salva.", "success");
      App.toast("Notificações atualizadas!");
    } catch (error) {
      notifFeedbackMessage(error.message, "error");
    } finally {
      notifSaveBtn.disabled = false;
      notifSaveBtn.textContent = "Salvar configuração";
    }
  }

  async function notificationAction(action) {
    if (!current) return;
    try {
      const { notifications } = await App.api(`/api/notifications/${current.id}/status`, {
        method: "POST",
        body: { action }
      });
      applyNotifications(notifications);
      if (action === "pause") App.toast("Notificações pausadas.");
      if (action === "resume") App.toast("Notificações retomadas.");
      if (action === "disable") App.toast("Notificações desativadas.");
    } catch (error) {
      notifFeedbackMessage(error.message, "error");
    }
  }

  function historyStatusPill(status) {
    const label = status === "sent" ? "Enviada"
      : status === "failed" ? "Falhou"
        : status === "processing" ? "Processando"
          : status === "cancelled" ? "Cancelada" : "Pendente";
    const kind = status === "sent" ? "" : status === "failed" ? " red" : " gray";
    return `<span class="pill${kind}">${label}</span>`;
  }

  function renderHistoryItems(items) {
    if (!items.length) {
      return `<p class="notif-loading">Nenhum envio encontrado para os filtros escolhidos.</p>`;
    }
    return items.map((item) => `
      <article class="history-item">
        <div class="history-head">
          <strong>${App.escape(item.stage_label || item.stage)}</strong>
          ${historyStatusPill(item.status)}
        </div>
        <div class="history-meta">
          ${App.escape(formatDateTime(item.created_at))} · ${App.escape(item.period_label || item.period)}
          · ${item.attempt_count} tentativa(s)
          ${item.message_source === "ai" ? " · texto por IA" : " · texto padrão"}
        </div>
        ${item.error ? `<p class="history-error">${App.escape(item.error)}${item.unknown_result ? " · resultado desconhecido, sem reenvio automático" : ""}</p>` : ""}
        ${item.message ? `<details class="history-details"><summary>Ver mensagem</summary><pre>${App.escape(item.message)}</pre></details>` : ""}
      </article>`).join("");
  }

  function openNotificationHistory() {
    if (!current) return;
    const overlay = buildModal(`
      <h3 class="modal-title">Histórico de notificações</h3>
      <p class="modal-message">Acompanhe as tentativas dos envios automáticos deste evento.</p>
      <div class="history-filters">
        <label class="field"><span>Situação</span>
          <select id="history-status">
            <option value="">Todas</option>
            <option value="sent">Enviadas</option>
            <option value="failed">Falhas</option>
            <option value="processing">Processando</option>
            <option value="pending">Pendentes</option>
            <option value="cancelled">Canceladas</option>
          </select>
        </label>
        <label class="field"><span>De</span><input type="date" id="history-from"></label>
        <label class="field"><span>Até</span><input type="date" id="history-to"></label>
      </div>
      <div class="history-list" id="history-list"><p class="notif-loading">Carregando histórico...</p></div>
      <div class="modal-actions">
        <button class="btn" type="button" data-role="close">Fechar</button>
        <button class="btn btn-primary" type="button" data-role="filter">Filtrar</button>
      </div>`);
    const modal = overlay.querySelector(".modal");
    const list = modal.querySelector("#history-list");

    async function loadHistory() {
      const params = new URLSearchParams();
      const status = modal.querySelector("#history-status").value;
      const from = modal.querySelector("#history-from").value;
      const to = modal.querySelector("#history-to").value;
      if (status) params.set("status", status);
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      list.innerHTML = `<p class="notif-loading">Carregando histórico...</p>`;
      try {
        const { deliveries } = await App.api(`/api/notifications/${current.id}/history?${params.toString()}`);
        list.innerHTML = renderHistoryItems(deliveries);
      } catch (error) {
        list.innerHTML = `<p class="notif-loading is-error">${App.escape(error.message)}</p>`;
      }
    }

    modal.querySelector('[data-role="filter"]').addEventListener("click", loadHistory);
    modal.querySelector('[data-role="close"]').addEventListener("click", () => overlay.remove());
    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) {
        overlay.remove();
      }
    });
    loadHistory();
  }

  notifWeekdaysEl.addEventListener("click", (event) => {
    const chip = event.target.closest("[data-notif-type]");
    if (!chip) return;
    const value = Number(chip.dataset.value);
    if (notifWeekdaySelection.has(value)) notifWeekdaySelection.delete(value);
    else notifWeekdaySelection.add(value);
    renderNotifChips(notifWeekdaysEl, NOTIF_WEEKDAYS, notifWeekdaySelection, "weekday");
    scheduleNotifPreview();
  });

  notifPeriodsEl.addEventListener("click", (event) => {
    const chip = event.target.closest("[data-notif-type]");
    if (!chip) return;
    const value = chip.dataset.value;
    if (notifPeriodSelection.has(value)) notifPeriodSelection.delete(value);
    else notifPeriodSelection.add(value);
    renderNotifChips(notifPeriodsEl, NOTIF_PERIODS, notifPeriodSelection, "period");
    scheduleNotifPreview();
  });

  notifStagesEl.addEventListener("click", (event) => {
    const chip = event.target.closest("[data-notif-type]");
    if (!chip) return;
    const value = Number(chip.dataset.value);
    if (notifStageSelection.has(value)) notifStageSelection.delete(value);
    else notifStageSelection.add(value);
    renderNotifChips(notifStagesEl, NOTIF_STAGES, notifStageSelection, "stage");
    syncNotifVisibility();
    scheduleNotifPreview();
  });

  notifMode.addEventListener("change", () => {
    syncNotifVisibility();
    scheduleNotifPreview();
  });
  notifFrequency.addEventListener("change", () => {
    syncNotifVisibility();
    scheduleNotifPreview();
  });
  for (const input of [notifTimeManha, notifTimeTarde, notifTimeNoite]) {
    input.addEventListener("input", () => scheduleNotifPreview());
  }
  notifPreviewRefresh.addEventListener("click", () => loadNotifPreview());
  notifSaveBtn.addEventListener("click", saveNotifications);
  notifPauseBtn.addEventListener("click", () => {
    notificationAction(notificationsState?.settings?.paused ? "resume" : "pause");
  });
  notifDisableBtn.addEventListener("click", async () => {
    const ok = await App.confirm("As notificações deste evento deixarão de ser enviadas até você ativá-las novamente.", {
      title: "Desativar notificações?",
      confirmLabel: "Desativar",
      danger: true
    });
    if (!ok) return;
    notificationAction("disable");
  });
  notifHistoryBtn.addEventListener("click", openNotificationHistory);

  function updateBulkCount() {
    const names = form.elements.participants_bulk.value.split("\n").map((name) => name.trim()).filter(Boolean);
    bulkCount.textContent = "Um nome por linha.";
    if (mode === "create") {
      participantsMeta.textContent = names.length
        ? `${names.length} ${names.length === 1 ? "nome" : "nomes"}`
        : "Nenhum ainda";
    }
  }

  form.elements.participants_bulk.addEventListener("input", updateBulkCount);

  function openCreate() {
    mode = "create";
    current = null;
    editorTitle.textContent = "Nova tabela";
    editorSub.textContent = "Defina os dados e adicione os participantes, um por linha. O buffet pode ser configurado depois de salvar.";
    blockBulk.hidden = false;
    blockManage.hidden = true;
    blockLocation.hidden = true;
    blockBuffet.hidden = true;
    blockNotifications.hidden = true;
    notificationsState = null;
    participantsMeta.hidden = false;
    deleteBtn.hidden = true;
    fillForm(null);
    resetBuffetForm();
    openEditor();
  }

  async function openEdit(id) {
    try {
      const { table } = await App.api(`/api/tables/${id}`);
      mode = "edit";
      current = table;
      editorTitle.textContent = "Gerenciar tabela";
      editorSub.textContent = "Edite os dados, os participantes e o buffet. As mudanças nos participantes e no buffet são salvas na hora.";
      blockBulk.hidden = true;
      blockManage.hidden = false;
      blockLocation.hidden = false;
      blockBuffet.hidden = false;
      blockNotifications.hidden = false;
      participantsMeta.hidden = false;
      deleteBtn.hidden = false;
      fillForm(table);
      renderParticipants(table.participants);
      renderFinanceSummary(table.summary);
      renderRecalcStatus();
      renderGallery(table.images);
      resetBuffetForm();
      renderBuffet(table.buffet || []);
      loadNotifications(table.id);
      openEditor();
    } catch (error) {
      App.toast(error.message);
    }
  }

  function applyParticipantsRecalcLayout() {
    const recalculated = Boolean(current && current.summary && current.summary.is_recalculated);
    if (participantsBox) participantsBox.classList.toggle("has-recalc", recalculated);
    if (remainingHead) remainingHead.hidden = !recalculated;
    if (subtotalHead) subtotalHead.hidden = !recalculated;
  }

  function renderParticipants(participants) {
    const scrollTop = participantsList.scrollTop;
    participantsList.innerHTML = "";
    applyParticipantsRecalcLayout();
    if (!participants.length) {
      const empty = document.createElement("p");
      empty.className = "participants-empty";
      empty.textContent = "Nenhum participante ainda. Adicione o primeiro abaixo.";
      participantsList.appendChild(empty);
    } else {
      participants.forEach((p, index) => participantsList.appendChild(participantRow(p, index)));
    }
    participantsList.scrollTop = scrollTop;
    updateParticipantsMeta();
  }

  function renderFinanceSummary(summary) {
    if (!summary) return;
    financeTotal.textContent = summary.total;
    financeActive.textContent = summary.active;
    financeWithdrawn.textContent = summary.withdrawn;
    financeReceived.textContent = App.money(summary.received_cents);
    financePending.textContent = App.money(summary.pending_cents);
    if (financePerPersonLabel) {
      financePerPersonLabel.textContent = summary.is_recalculated
        ? "Cota individual recalculada"
        : "Valor fixo por ativo pendente";
    }
    financePerPerson.textContent = summary.has_active_pending
      ? App.money(summary.per_participant_cents)
      : "—";
  }

  function updateParticipantsMeta() {
    const rows = participantsList.querySelectorAll(".participant-row");
    const paid = participantsList.querySelectorAll('.participant-row input[data-role="paid"]:checked').length;
    if (!rows.length) {
      participantsMeta.textContent = "Nenhum ainda";
      return;
    }
    const withdrawn = participantsList.querySelectorAll(".participant-row.is-withdrawn").length;
    const active = rows.length - withdrawn;
    participantsMeta.textContent = [
      `${rows.length} ${rows.length === 1 ? "participante" : "participantes"}`,
      `${active} ${active === 1 ? "ativo" : "ativos"}`,
      `${paid} ${paid === 1 ? "pago" : "pagos"}`,
      withdrawn ? `${withdrawn} ${withdrawn === 1 ? "desistente" : "desistentes"}` : ""
    ].filter(Boolean).join(" · ");
  }

  /* ---------- Recálculo de contribuições ---------- */

  function latestActiveRecalculation() {
    const items = current && Array.isArray(current.recalculations) ? current.recalculations : [];
    return items.find((item) => !item.reverted_at) || null;
  }

  function recalcStatusText() {
    const latest = latestActiveRecalculation();
    if (!latest) return "Nenhum recálculo aplicado. Os valores seguem a configuração original.";
    const parts = [
      `Último recálculo em ${formatDateTime(latest.created_at)}`,
      `novo total ${App.money(latest.new_total_cents)}`,
      `${latest.active_count} ${Number(latest.active_count) === 1 ? "ativo" : "ativos"}`,
      `cota ${App.money(latest.per_participant_cents)}`
    ];
    if (Number(latest.estorno_cents) > 0) {
      parts.push(`estornos ${App.money(latest.estorno_cents)}`);
    }
    return `${parts.join(" · ")}.`;
  }

  function renderRecalcStatus() {
    const el = document.getElementById("recalc-status");
    if (el) el.textContent = recalcStatusText();
  }

  function recalcMoneyToCents(value) {
    let text = String(value == null ? "" : value).trim().replace(/^R\$\s*/i, "").replace(/\s+/g, "");
    if (!text) return null;
    if (text.includes(",")) {
      text = text.replace(/\./g, "").replace(",", ".");
    } else if (/^\d{1,3}(\.\d{3})+$/.test(text)) {
      text = text.replace(/\./g, "");
    }
    if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
    const cents = Math.round(Number(text) * 100);
    return Number.isSafeInteger(cents) && cents >= 0 ? cents : null;
  }

  function recalcCentsToInput(cents) {
    const value = Number.isFinite(Number(cents)) ? Number(cents) : 0;
    return (value / 100).toFixed(2).replace(".", ",");
  }

  function recalcDistribution(value) {
    if (Array.isArray(value)) return value;
    if (typeof value === "string") {
      try {
        const parsed = JSON.parse(value);
        return Array.isArray(parsed) ? parsed : [];
      } catch (error) {
        return [];
      }
    }
    return [];
  }

  function recalcDistributionRows(distribution) {
    return distribution.map((entry) => `
      <tr>
        <td>${App.escape(entry.name || "Participante")}</td>
        <td>${App.money(entry.paid_cents)}</td>
        <td>${App.money(entry.due_cents)}</td>
      </tr>`).join("");
  }

  function recalcDistributionTable(distribution) {
    if (!distribution.length) return "";
    return `
      <div class="recalc-table-wrap">
        <table class="recalc-table">
          <thead>
            <tr><th scope="col">Participante</th><th scope="col">Já pagou</th><th scope="col">Falta pagar</th></tr>
          </thead>
          <tbody>${recalcDistributionRows(distribution)}</tbody>
        </table>
      </div>`;
  }

  function openRecalcModal() {
    if (!current) return;
    const latest = latestActiveRecalculation();
    const activeCount = participantsList.querySelectorAll(".participant-row:not(.is-withdrawn)").length;
    const originalCents = latest
      ? Number(latest.original_total_cents) || 0
      : Number(current.total_goal_cents) > 0
        ? Number(current.total_goal_cents)
        : current.participants.length * Number(current.installment_cents || 0);
    const overlay = buildModal(`
      <h3 class="modal-title">Recalcular contribuições</h3>
      <p class="modal-message">Informe o novo total e os estornos. A prévia mostra quanto cada participante ativo já pagou e quanto falta. Pagamentos anteriores e desistentes são preservados; desistentes não entram nas novas cobranças.</p>
      <form id="recalc-form" class="recalc-form" novalidate>
        <div class="row recalc-fields">
          <label class="field"><span>Valor original da contribuição</span>
            <input id="recalc-original" type="text" inputmode="decimal" autocomplete="off" value="${App.escape(recalcCentsToInput(originalCents))}">
          </label>
          <label class="field"><span>Novo valor total que precisa ser arrecadado</span>
            <input id="recalc-new-total" type="text" inputmode="decimal" autocomplete="off" placeholder="Ex.: 1000,00">
          </label>
        </div>
        <div class="row recalc-fields">
          <label class="field"><span>Quantidade de participantes ativos</span>
            <input id="recalc-active" type="text" value="${activeCount}" readonly aria-readonly="true">
            <small>Calculada automaticamente sem contar desistentes.</small>
          </label>
          <label class="field"><span>Valores adicionais de estorno ou despesas</span>
            <input id="recalc-estorno" type="text" inputmode="decimal" autocomplete="off" placeholder="0,00">
            <small>Registrados para recuperação; não são somados aos pagamentos dos ativos.</small>
          </label>
        </div>
        <label class="field"><span>Observações sobre o motivo do recálculo</span>
          <textarea id="recalc-notes" maxlength="500" rows="2" placeholder="Ex.: segundo lote com desistências e estornos a recompor."></textarea>
        </label>
        <div class="recalc-actions">
          <button class="btn" type="button" data-role="preview">Ver prévia</button>
          <button class="btn btn-primary" type="submit" data-role="confirm" disabled>Confirmar recálculo</button>
        </div>
      </form>
      <p class="recalc-feedback" id="recalc-feedback" role="status" aria-live="polite" hidden></p>
      <section class="recalc-result" id="recalc-result" hidden></section>
      <section class="recalc-history-section">
        <h4 class="recalc-history-title">Recálculos anteriores</h4>
        <div class="recalc-history-list" id="recalc-history-list"></div>
      </section>
      <div class="modal-actions">
        <button class="btn" type="button" data-role="close">Fechar</button>
      </div>`);
    const modal = overlay.querySelector(".modal");
    modal.classList.add("modal-recalc");
    const form = modal.querySelector("#recalc-form");
    const originalInput = modal.querySelector("#recalc-original");
    const newTotalInput = modal.querySelector("#recalc-new-total");
    const activeInput = modal.querySelector("#recalc-active");
    const estornoInput = modal.querySelector("#recalc-estorno");
    const notesInput = modal.querySelector("#recalc-notes");
    const previewBtn = modal.querySelector('[data-role="preview"]');
    const confirmBtn = modal.querySelector('[data-role="confirm"]');
    const feedback = modal.querySelector("#recalc-feedback");
    const resultEl = modal.querySelector("#recalc-result");
    const historyEl = modal.querySelector("#recalc-history-list");

    let preview = null;
    let previewSignature = "";
    let submitting = false;
    let saved = false;

    function setFeedback(text, kind) {
      feedback.textContent = text || "";
      feedback.hidden = !text;
      feedback.classList.toggle("is-error", kind === "error");
      feedback.classList.toggle("is-success", kind === "success");
    }

    function collectBody() {
      const original = recalcMoneyToCents(originalInput.value);
      if (original === null) return { error: "Informe um valor original válido." };
      const newTotal = recalcMoneyToCents(newTotalInput.value);
      if (newTotal === null || newTotal <= 0) return { error: "Informe um novo valor total maior que zero." };
      const estornoText = estornoInput.value.trim();
      const estorno = estornoText === "" ? 0 : recalcMoneyToCents(estornoText);
      if (estorno === null) return { error: "Informe um valor de estorno ou despesa válido." };
      return {
        body: {
          original_total_cents: original,
          new_total_cents: newTotal,
          estorno_cents: estorno,
          notes: notesInput.value.trim().slice(0, 500)
        }
      };
    }

    function clearPreview() {
      if (saved) return;
      preview = null;
      previewSignature = "";
      confirmBtn.disabled = true;
      resultEl.hidden = true;
      resultEl.innerHTML = "";
      if (!submitting) setFeedback("");
    }

    function renderResult(data, isSaved) {
      const distribution = recalcDistribution(data.distribution);
      const activeCount = Number(data.active_count || distribution.length);
      const base = Number(data.quota_base_cents || 0);
      const remainder = Number(data.quota_remainder_cents || 0);
      let quotaNote = "";
      if (activeCount > 0) {
        quotaNote = remainder > 0
          ? `Divisão exata em centavos: ${activeCount - remainder} ${activeCount - remainder === 1 ? "pessoa paga" : "pessoas pagam"} ${App.money(base)} e ${remainder} ${remainder === 1 ? "paga" : "pagam"} ${App.money(base + 1)}.`
          : `Todos os ${activeCount} ativos pagam exatamente ${App.money(base)}.`;
      }
      const extraNotes = [];
      if (Number(data.estorno_cents) > 0) {
        extraNotes.push(`Estornos de ${App.money(data.estorno_cents)} ficam registrados à parte e não são contados como pagamento dos participantes ativos.`);
      } else {
        extraNotes.push("Nenhum valor adicional de estorno foi incluído.");
      }
      if (Number(data.withdrawn_count) > 0) {
        extraNotes.push(`${data.withdrawn_count} ${Number(data.withdrawn_count) === 1 ? "desistente permanece" : "desistentes permanecem"} fora das novas cobranças.`);
      }
      if (Number(data.surplus_cents) > 0) {
        extraNotes.push(`Há ${App.money(data.surplus_cents)} pagos acima das novas cotas; o excedente não reduz a cobrança dos demais.`);
      }
      resultEl.innerHTML = `
        <h4 class="recalc-result-title">${isSaved ? "Recálculo aplicado" : "Prévia do recálculo"}</h4>
        <p class="recalc-result-note">${isSaved ? `Registrado em ${App.escape(formatDateTime(data.created_at))}. ` : ""}${App.escape(quotaNote)}</p>
        <div class="finance-summary recalc-summary">
          <div class="finance-metric"><span>Novo total a arrecadar</span><strong>${App.money(data.new_total_cents)}</strong></div>
          <div class="finance-metric"><span>Participantes ativos</span><strong>${activeCount}</strong></div>
          <div class="finance-metric"><span>Nova cota individual</span><strong>${App.money(data.per_participant_cents)}</strong></div>
          <div class="finance-metric"><span>Total já recebido</span><strong>${App.money(data.paid_total_cents)}</strong></div>
          <div class="finance-metric"><span>Total restante a receber</span><strong>${App.money(data.remaining_total_cents)}</strong></div>
          <div class="finance-metric"><span>Estornos a recuperar</span><strong>${App.money(data.estorno_cents)}</strong></div>
        </div>
        <p class="recalc-result-note recalc-estorno-note">${App.escape(extraNotes.join(" "))}</p>
        ${distribution.length
          ? recalcDistributionTable(distribution)
          : `<p class="recalc-empty">Nenhum participante ativo para distribuir.</p>`}`;
      resultEl.hidden = false;
    }

    function renderHistory() {
      const items = current && Array.isArray(current.recalculations) ? current.recalculations : [];
      if (!items.length) {
        historyEl.innerHTML = `<p class="recalc-empty">Nenhum recálculo registrado.</p>`;
        return;
      }
      const latestActive = latestActiveRecalculation();
      const latestActiveId = latestActive ? latestActive.id : null;
      historyEl.innerHTML = items.map((item) => {
        const distribution = recalcDistribution(item.distribution);
        const reverted = Boolean(item.reverted_at);
        const canRollback = !reverted && item.id === latestActiveId;
        return `
          <article class="recalc-history-item${reverted ? " is-reverted" : ""}" data-recalc-id="${App.escape(item.id)}">
            <div class="recalc-history-head">
              <strong>${App.escape(formatDateTime(item.created_at))}</strong>
              <div class="recalc-history-tags">
                <span class="pill gray">${item.active_count} ${Number(item.active_count) === 1 ? "ativo" : "ativos"}</span>
                ${reverted ? `<span class="pill gray">Desfeito em ${App.escape(formatDateTime(item.reverted_at))}</span>` : ""}
                ${canRollback ? `<button class="btn recalc-rollback-btn" type="button" data-role="rollback" data-id="${App.escape(item.id)}">Desfazer recálculo</button>` : ""}
              </div>
            </div>
            <div class="recalc-history-metrics">
              <div><span>Valor anterior</span><strong>${App.money(item.previous_total_cents)}</strong></div>
              <div><span>Novo valor total</span><strong>${App.money(item.new_total_cents)}</strong></div>
              <div><span>Estornos adicionais</span><strong>${App.money(item.estorno_cents)}</strong></div>
              <div><span>Valor original</span><strong>${App.money(item.original_total_cents)}</strong></div>
              <div><span>Cota individual</span><strong>${App.money(item.per_participant_cents)}</strong></div>
              <div><span>Recebido / restante</span><strong>${App.money(item.paid_total_cents)} / ${App.money(item.remaining_total_cents)}</strong></div>
            </div>
            ${reverted ? `<p class="recalc-history-notes">Recálculo desfeito. O estado anterior voltou a valer e os pagamentos foram preservados.</p>` : ""}
            ${item.notes ? `<p class="recalc-history-notes">${App.escape(item.notes)}</p>` : ""}
            ${distribution.length
              ? `<details class="recalc-history-details"><summary>Ver distribuição individual</summary>${recalcDistributionTable(distribution)}</details>`
              : ""}
          </article>`;
      }).join("");
    }

    let rollingBack = false;
    async function handleRollback(id) {
      if (!current || rollingBack || submitting) return;
      const item = (Array.isArray(current.recalculations) ? current.recalculations : []).find((entry) => entry.id === id);
      if (!item) return;
      const ok = await App.confirm(
        `Desfazer o recálculo de ${formatDateTime(item.created_at)}? A tabela volta ao estado anterior e o recálculo fica registrado no histórico como desfeito. Pagamentos anteriores não são alterados.`,
        { title: "Desfazer recálculo?", confirmLabel: "Desfazer", danger: true }
      );
      if (!ok) return;
      rollingBack = true;
      const button = Array.from(historyEl.querySelectorAll('[data-role="rollback"]')).find((el) => el.dataset.id === id);
      if (button) button.disabled = true;
      try {
        const response = await App.api(`/api/tables/${current.id}/recalculations/${id}/rollback`, {
          method: "POST"
        });
        const table = response.table;
        current.summary = table.summary;
        if (table.participants) current.participants = table.participants;
        if (Array.isArray(response.recalculations)) current.recalculations = response.recalculations;
        renderParticipants(current.participants || []);
        renderFinanceSummary(table.summary);
        renderRecalcStatus();
        overlay.remove();
        rollingBack = false;
        App.toast("Recálculo desfeito. A tabela voltou ao estado anterior.");
        openRecalcModal();
      } catch (error) {
        if (button) button.disabled = false;
        setFeedback(error.message, "error");
        App.toast(error.message);
      } finally {
        rollingBack = false;
      }
    }

    historyEl.addEventListener("click", (event) => {
      const button = event.target.closest('[data-role="rollback"]');
      if (!button) return;
      handleRollback(button.dataset.id);
    });

    function close() {
      overlay.remove();
    }

    renderHistory();

    originalInput.addEventListener("input", clearPreview);
    newTotalInput.addEventListener("input", clearPreview);
    estornoInput.addEventListener("input", clearPreview);
    notesInput.addEventListener("input", clearPreview);

    previewBtn.addEventListener("click", async () => {
      if (submitting || saved) return;
      const parsed = collectBody();
      if (parsed.error) {
        clearPreview();
        setFeedback(parsed.error, "error");
        return;
      }
      previewBtn.disabled = true;
      confirmBtn.disabled = true;
      previewBtn.textContent = "Calculando...";
      setFeedback("");
      const requestSignature = JSON.stringify(parsed.body);
      try {
        const { preview: plan } = await App.api(`/api/tables/${current.id}/recalculations/preview`, {
          method: "POST",
          body: parsed.body
        });
        // Se o formulário mudou durante a requisição, a prévia antiga não vale.
        const latestBody = collectBody();
        if (latestBody.error || JSON.stringify(latestBody.body) !== requestSignature) return;
        preview = plan;
        previewSignature = requestSignature;
        activeInput.value = plan.active_count;
        renderResult(plan, false);
        confirmBtn.disabled = false;
        setFeedback("Prévia atualizada. Confira os valores e confirme para registrar o recálculo.");
      } catch (error) {
        preview = null;
        previewSignature = "";
        resultEl.hidden = true;
        resultEl.innerHTML = "";
        confirmBtn.disabled = true;
        setFeedback(error.message, "error");
      } finally {
        previewBtn.disabled = false;
        previewBtn.textContent = "Ver prévia";
      }
    });

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (submitting || saved) return;
      const parsed = collectBody();
      if (parsed.error) {
        setFeedback(parsed.error, "error");
        return;
      }
      if (!preview || previewSignature !== JSON.stringify(parsed.body)) {
        confirmBtn.disabled = true;
        setFeedback("Gere uma nova prévia antes de confirmar.", "error");
        return;
      }
      submitting = true;
      previewBtn.disabled = true;
      confirmBtn.disabled = true;
      confirmBtn.textContent = "Registrando...";
      setFeedback("");
      try {
        const { recalculation, table } = await App.api(`/api/tables/${current.id}/recalculations`, {
          method: "POST",
          body: parsed.body
        });
        saved = true;
        current.summary = table.summary;
        if (table.participants) current.participants = table.participants;
        current.recalculations = [
          recalculation,
          ...(Array.isArray(current.recalculations) ? current.recalculations.filter((item) => item.id !== recalculation.id) : [])
        ];
        renderParticipants(current.participants || []);
        renderFinanceSummary(table.summary);
        renderRecalcStatus();
        renderResult(recalculation, true);
        renderHistory();
        activeInput.value = recalculation.active_count;
        originalInput.disabled = true;
        newTotalInput.disabled = true;
        estornoInput.disabled = true;
        notesInput.disabled = true;
        previewBtn.disabled = true;
        confirmBtn.disabled = true;
        confirmBtn.textContent = "Recálculo aplicado";
        setFeedback("Recálculo registrado. Os pagamentos anteriores e o histórico foram preservados.", "success");
        App.toast("Contribuições recalculadas!");
      } catch (error) {
        submitting = false;
        previewBtn.disabled = false;
        confirmBtn.disabled = false;
        confirmBtn.textContent = "Confirmar recálculo";
        setFeedback(error.message, "error");
      }
    });

    modal.querySelector('[data-role="close"]').addEventListener("click", close);
    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) close();
    });
  }

  if (openRecalcBtn) openRecalcBtn.addEventListener("click", openRecalcModal);

  function applyParticipationStatus(row, status) {
    const withdrawn = status === "withdrawn";
    row.classList.toggle("is-withdrawn", withdrawn);
    row.dataset.participation = withdrawn ? "withdrawn" : "active";
    const button = row.querySelector('[data-role="participation"]');
    if (!button) return;
    button.classList.toggle("active", !withdrawn);
    button.classList.toggle("withdrawn", withdrawn);
    button.textContent = withdrawn ? "Desistente" : "Participando";
    button.setAttribute("aria-pressed", String(withdrawn));
    button.title = withdrawn ? "Reativar participante" : "Marcar como desistente";
  }

  function remainingCellHtml(p, withdrawn) {
    const recalculated = Boolean(current && current.summary && current.summary.is_recalculated);
    if (!recalculated) return `<span class="remaining-cell" hidden>—</span>`;
    if (withdrawn) return `<span class="remaining-cell remaining-static">—</span>`;
    const paid = Boolean(p.remaining_paid);
    const remainingCents = Math.max(0, Number(p.remaining_cents) || 0);
    const extraPaidCents = Math.max(0, Number(p.extra_paid_cents) || 0);
    const shownCents = paid ? Math.max(remainingCents, extraPaidCents) : remainingCents;
    if (p.can_unmark_remaining || p.can_mark_remaining) {
      const title = paid
        ? "Desmarcar pagamento do restante"
        : `Marcar ${App.money(remainingCents)} do restante como pago`;
      return `<span class="remaining-cell${paid ? " is-paid" : ""}">
        <span class="remaining-amount">${App.money(shownCents)}</span>
        <button class="remaining-toggle ${paid ? "paid" : "pending"}" type="button"
          data-role="remaining" aria-pressed="${paid}" title="${App.escape(title)}">
          ${paid ? "Restante pago" : "Marcar pago"}
        </button>
      </span>`;
    }
    const label = remainingCents > 0 ? App.money(remainingCents) : "Quitado";
    return `<span class="remaining-cell remaining-static">${label}</span>`;
  }

  function subtotalCellHtml(p, withdrawn) {
    const recalculated = Boolean(current && current.summary && current.summary.is_recalculated);
    if (!recalculated) return `<span class="subtotal-cell" hidden>—</span>`;
    const totalPaidRaw = p.total_paid_cents;
    const subtotalPaidValue = totalPaidRaw !== undefined && totalPaidRaw !== null && Number.isFinite(Number(totalPaidRaw))
      ? Math.max(0, Number(totalPaidRaw))
      : Math.max(0, Number(p.paid_amount_cents) || 0) + Math.max(0, Number(p.extra_paid_cents) || 0);
    const label = withdrawn && subtotalPaidValue <= 0 ? "—" : App.money(subtotalPaidValue);
    return `<span class="subtotal-cell${subtotalPaidValue > 0 ? " is-paid" : ""}">${label}</span>`;
  }

  function participantRow(p, index) {
    const row = document.createElement("div");
    row.className = "participant-row";
    if (p.note && p.note.trim()) row.classList.add("has-note");
    row.dataset.id = p.id;
    row.dataset.note = p.note || "";
    row.dataset.position = String(p.position ?? index);
    const withdrawn = p.participation_status === "withdrawn";
    row.innerHTML = `
      <span class="idx">${index + 1}</span>
      <input type="text" value="${App.escape(p.name)}" data-role="name" aria-label="Nome do participante">
      <input type="text" value="${App.escape(p.note || "")}" data-role="note" class="note-input"
        placeholder="Observação" maxlength="120" aria-label="Observação do participante">
      <label class="paid-toggle" title="Marcar como pago">
        <input type="checkbox" data-role="paid" ${p.paid ? "checked" : ""}>
        <span>Pago</span>
      </label>
      ${remainingCellHtml(p, withdrawn)}
      ${subtotalCellHtml(p, withdrawn)}
      <button class="participation-toggle ${withdrawn ? "withdrawn" : "active"}" type="button"
        data-role="participation" aria-pressed="${withdrawn}"
        title="${withdrawn ? "Reativar participante" : "Marcar como desistente"}">
        ${withdrawn ? "Desistente" : "Participando"}
      </button>
      <button class="del" type="button" data-role="del" aria-label="Excluir participante" title="Excluir">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"></path></svg>
      </button>`;
    applyParticipationStatus(row, withdrawn ? "withdrawn" : "active");
    return row;
  }

  participantsList.addEventListener("change", async (event) => {
    const row = event.target.closest(".participant-row");
    if (!row) return;
    const pid = row.dataset.id;
    try {
      if (event.target.dataset.role === "paid") {
        const { summary, table } = await App.api(`/api/tables/${current.id}/participants/${pid}`, {
          method: "PUT",
          body: { paid: event.target.checked }
        });
        if (table) {
          current.summary = table.summary || summary;
          if (Array.isArray(table.participants)) current.participants = table.participants;
          renderParticipants(current.participants || []);
          renderFinanceSummary(current.summary);
        } else {
          renderFinanceSummary(summary);
          updateParticipantsMeta();
        }
        App.toast("Status atualizado");
      }
    } catch (error) { App.toast(error.message); }
  });

  participantsList.addEventListener("input", (event) => {
    if (event.target.dataset.role !== "note") return;
    const row = event.target.closest(".participant-row");
    row.classList.toggle("has-note", Boolean(event.target.value.trim()));
  });

  participantsList.addEventListener("focusout", async (event) => {
    const role = event.target.dataset.role;
    if (role !== "name" && role !== "note") return;
    const row = event.target.closest(".participant-row");
    if (role === "name") {
      const name = event.target.value.trim();
      if (!name) { App.toast("O nome não pode ficar vazio."); return; }
      try {
        const { table } = await App.api(`/api/tables/${current.id}/participants/${row.dataset.id}`, { method: "PUT", body: { name } });
        if (table) {
          if (table.summary) current.summary = table.summary;
          if (Array.isArray(table.participants)) current.participants = table.participants;
        }
      } catch (error) { App.toast(error.message); }
      return;
    }
    const note = event.target.value.trim().slice(0, 120);
    if (note === row.dataset.note) return;
    try {
      const { table } = await App.api(`/api/tables/${current.id}/participants/${row.dataset.id}`, { method: "PUT", body: { note } });
      if (table) {
        if (table.summary) current.summary = table.summary;
        if (Array.isArray(table.participants)) current.participants = table.participants;
      }
      row.dataset.note = note;
      row.classList.toggle("has-note", Boolean(note));
      App.toast("Observação salva");
    } catch (error) {
      row.classList.toggle("has-note", Boolean(row.dataset.note));
      App.toast(error.message);
    }
  });

  participantsList.addEventListener("click", async (event) => {
    const row = event.target.closest(".participant-row");
    if (!row) return;

    const remainingButton = event.target.closest('[data-role="remaining"]');
    if (remainingButton) {
      if (remainingButton.disabled) return;
      const paid = remainingButton.getAttribute("aria-pressed") !== "true";
      remainingButton.disabled = true;
      try {
        const { summary, table } = await App.api(`/api/tables/${current.id}/participants/${row.dataset.id}/remaining`, {
          method: "POST",
          body: { paid }
        });
        if (table) {
          current.summary = table.summary || summary;
          if (Array.isArray(table.participants)) current.participants = table.participants;
          renderParticipants(current.participants || []);
          renderFinanceSummary(current.summary);
        } else {
          renderFinanceSummary(summary);
          updateParticipantsMeta();
        }
        App.toast(paid ? "Restante marcado como pago." : "Pagamento do restante desmarcado.");
      } catch (error) {
        remainingButton.disabled = false;
        App.toast(error.message);
      }
      return;
    }

    if (event.target.dataset.role === "participation") {
      const button = event.target;
      const withdrawn = row.dataset.participation === "withdrawn";
      const name = row.querySelector('input[data-role="name"]').value.trim() || "Este participante";

      if (!withdrawn) {
        const ok = await App.confirm(
          `${name} deixará de participar do evento. O pagamento já registrado continua contabilizado e o saldo restante será redistribuído entre os participantes ativos pendentes. O cadastro e o histórico são preservados.`,
          { title: "Marcar como desistente?", confirmLabel: "Marcar desistente", danger: true }
        );
        if (!ok) return;
      }

      button.disabled = true;
      try {
        const { participant, summary, table } = await App.api(
          `/api/tables/${current.id}/participants/${row.dataset.id}`,
          { method: "PUT", body: { participation_status: withdrawn ? "active" : "withdrawn" } }
        );
        if (table) {
          current.summary = table.summary || summary;
          if (Array.isArray(table.participants)) current.participants = table.participants;
          renderParticipants(current.participants || []);
        } else {
          applyParticipationStatus(row, participant.participation_status);
          updateParticipantsMeta();
        }
        sortParticipantRows();
        renderFinanceSummary(current.summary || summary);
        App.toast(withdrawn ? "Participante reativado." : "Participante marcado como desistente.");
      } catch (error) {
        App.toast(error.message);
      } finally {
        button.disabled = false;
      }
      return;
    }

    const deleteButton = event.target.closest('[data-role="del"]');
    if (!deleteButton) return;
    if (deleteButton.dataset.confirming === "true") return;
    deleteButton.dataset.confirming = "true";
    let ok = false;
    try {
      ok = await App.confirm("O participante será removido desta tabela. Os valores dos demais participantes pendentes não serão recalculados.", {
        title: "Excluir participante?",
        confirmLabel: "Excluir",
        danger: true
      });
    } finally {
      deleteButton.dataset.confirming = "false";
    }
    if (!ok) return;
    if (!ok) return;
    try {
      const { summary, table } = await App.api(`/api/tables/${current.id}/participants/${row.dataset.id}`, { method: "DELETE" });
      if (table) {
        current.summary = table.summary || summary;
        if (table.total_goal_cents !== undefined) current.total_goal_cents = table.total_goal_cents;
        if (Array.isArray(table.participants)) current.participants = table.participants;
        renderParticipants(current.participants || []);
      } else {
        row.remove();
        renumber();
        if (!participantsList.querySelector(".participant-row")) {
          const empty = document.createElement("p");
          empty.className = "participants-empty";
          empty.textContent = "Nenhum participante ainda. Adicione o primeiro abaixo.";
          participantsList.appendChild(empty);
        }
        updateParticipantsMeta();
      }
      renderFinanceSummary(current.summary || summary);
    } catch (error) { App.toast(error.message); }
  });

  function renumber() {
    participantsList.querySelectorAll(".participant-row .idx").forEach((el, i) => { el.textContent = i + 1; });
  }

  /*
   * Desistentes ficam no topo, mantendo a ordem original dentro de cada grupo.
   * Reordena na hora para não exigir recarregar o painel.
   */
  function sortParticipantRows() {
    const rows = Array.from(participantsList.querySelectorAll(".participant-row"));
    rows.sort((a, b) => {
      const rankA = a.dataset.participation === "withdrawn" ? 0 : 1;
      const rankB = b.dataset.participation === "withdrawn" ? 0 : 1;
      if (rankA !== rankB) return rankA - rankB;
      const positionA = Number(a.dataset.position || 0);
      const positionB = Number(b.dataset.position || 0);
      if (positionA !== positionB) return positionA - positionB;
      const nameA = a.querySelector('input[data-role="name"]').value;
      const nameB = b.querySelector('input[data-role="name"]').value;
      return nameA.localeCompare(nameB, "pt-BR");
    });
    rows.forEach((row) => participantsList.appendChild(row));
    renumber();
  }

  document.getElementById("add-participant").addEventListener("click", addParticipant);
  document.getElementById("new-participant").addEventListener("keydown", (event) => {
    if (event.key === "Enter") { event.preventDefault(); addParticipant(); }
  });

  async function addParticipant() {
    const input = document.getElementById("new-participant");
    const name = input.value.trim();
    if (!name) return;
    try {
      const { participant, summary, table } = await App.api(`/api/tables/${current.id}/participants`, { method: "POST", body: { name } });
      if (table) {
        current.summary = table.summary || summary;
        if (Array.isArray(table.participants)) current.participants = table.participants;
        renderParticipants(current.participants || []);
      } else {
        const empty = participantsList.querySelector(".participants-empty");
        if (empty) empty.remove();
        participantsList.appendChild(participantRow(participant, participantsList.children.length));
        updateParticipantsMeta();
      }
      renderFinanceSummary(current.summary || summary);
      input.value = "";
      input.focus();
    } catch (error) { App.toast(error.message); }
  }

  function collectFields() {
    const f = form.elements;
    const reais = (value, fallback) => {
      const n = Math.round(parseFloat(String(value).replace(",", ".")) * 100);
      return Number.isFinite(n) && n >= 0 ? n : fallback;
    };
    return {
      title: f.title.value.trim(),
      subtitle: f.subtitle.value.trim(),
      event_status: f.event_status.value,
      installment_label: f.installment_label.value.trim() || "1ª PARCELA",
      installment_due: f.installment_due.value.trim(),
      installment_cents: reais(f.installment_reais.value, 5000),
      total_goal_cents: reais(f.goal_reais.value, 0),
      pix_name: f.pix_name.value.trim(),
      pix_key: f.pix_key.value.trim(),
      header_image: headerImage,
      location_address: f.location_address.value.trim(),
      location_url: f.location_url.value.trim(),
      allow_public_edit: f.allow_public_edit.checked,
      participants_bulk: f.participants_bulk.value
    };
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const fields = collectFields();
    if (!fields.title) { App.toast("Informe o título."); return; }
    saveBtn.disabled = true;
    saveBtn.textContent = "Salvando...";
    try {
      if (mode === "create") {
        const participants = fields.participants_bulk.split("\n").map((n) => n.trim()).filter(Boolean);
        delete fields.participants_bulk;
        await App.api("/api/tables", { method: "POST", body: { ...fields, participants } });
        App.toast("Tabela criada!");
        closeEditor();
        loadTables();
      } else {
        delete fields.participants_bulk;
        await App.api(`/api/tables/${current.id}`, { method: "PUT", body: fields });
        App.toast("Tabela atualizada!");
        closeEditor();
        loadTables();
      }
    } catch (error) {
      App.toast(error.message);
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = "Salvar";
    }
  });

  deleteBtn.addEventListener("click", async () => {
    const ok = await App.confirm(`A tabela "${current.title}" e todos os participantes serão removidos. Esta ação não pode ser desfeita.`, {
      title: "Excluir tabela?",
      confirmLabel: "Excluir",
      danger: true
    });
    if (!ok) return;
    try {
      await App.api(`/api/tables/${current.id}`, { method: "DELETE" });
      App.toast("Tabela excluída.");
      closeEditor();
      loadTables();
    } catch (error) { App.toast(error.message); }
  });
})();
