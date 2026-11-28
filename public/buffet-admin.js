(function () {
  "use strict";

  const whoEl = document.getElementById("who");
  const avatarEl = document.getElementById("who-avatar");
  const eventsEl = document.getElementById("admin-events");
  const bodyEl = document.getElementById("admin-body");
  const emptyEl = document.getElementById("admin-empty");
  const emptyTextEl = document.getElementById("admin-empty-text");
  const titleEl = document.getElementById("admin-title");
  const metaEl = document.getElementById("admin-meta");
  const hintEl = document.getElementById("admin-hint");
  const listEl = document.getElementById("admin-list");
  const form = document.getElementById("admin-form");
  const itemIdInput = document.getElementById("admin-item-id");
  const nameInput = document.getElementById("admin-name");
  const descriptionInput = document.getElementById("admin-description");
  const categorySelect = document.getElementById("admin-category");
  const saveButton = document.getElementById("admin-save");
  const cancelEditButton = document.getElementById("admin-cancel-edit");
  const imageInput = document.getElementById("admin-image-input");
  const imageThumb = document.getElementById("admin-image-thumb");
  const imagePreview = document.getElementById("admin-image-preview");
  const imageAutoButton = document.getElementById("admin-image-auto");
  const imageRemoveButton = document.getElementById("admin-image-remove");
  const publicLink = document.getElementById("admin-public");
  const formHost = document.getElementById("form-host");
  const fab = document.getElementById("admin-fab");
  const itemModal = document.getElementById("item-modal");
  const itemModalSlot = document.getElementById("item-modal-slot");
  const itemModalTitle = document.getElementById("item-modal-title");

  const mobileQuery = window.matchMedia("(max-width: 640px)");

  const themeToggle = document.getElementById("theme-toggle");

  let user = null;
  let tables = [];
  let currentId = "";
  let items = [];
  let editingId = "";
  let imageData = "";
  let imageDirty = false;
  let imageShown = "";
  let categoryDirty = false;
  let busy = false;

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

  document.getElementById("logout").addEventListener("click", async () => {
    await App.api("/api/auth/logout", { method: "POST" });
    window.location.replace("/");
  });

  /* ---------- Categorias / fotos automáticas ---------- */

  function populateCategories() {
    if (!window.BuffetImages) return;
    categorySelect.innerHTML = window.BuffetImages.groups
      .map((group) => `<option value="${group.id}">${group.icon} ${App.escape(group.label)}</option>`)
      .join("");
  }

  function categoryOf(item) {
    if (!window.BuffetImages) return item.category || "outros";
    const category = item.category || window.BuffetImages.suggestCategory(item.name);
    return window.BuffetImages.groupFor(category).id;
  }

  function groupMeta(category) {
    return window.BuffetImages
      ? window.BuffetImages.groupFor(category)
      : { icon: "🍽️", label: "Outros itens" };
  }

  function suggestion(name) {
    return window.BuffetImages ? window.BuffetImages.suggest(name) : "";
  }

  function isAutoImage(url) {
    return String(url || "").startsWith("/buffet/");
  }

  function renderImage(url) {
    imageShown = url || "";
    const has = Boolean(url);
    imageThumb.classList.toggle("has-image", has);
    imagePreview.hidden = !has;
    imageRemoveButton.hidden = !has;
    if (has) imagePreview.src = url;
    else imagePreview.removeAttribute("src");
    updateAutoButton();
  }

  function updateAutoButton() {
    const auto = suggestion(nameInput.value);
    imageAutoButton.hidden = !auto || auto === imageShown;
  }

  function applyAutoImage(force = false) {
    const auto = suggestion(nameInput.value);
    if (!auto) {
      if (force) {
        App.toast("Escreva o nome do item para escolher a foto.");
        nameInput.focus();
      }
      updateAutoButton();
      return;
    }
    const canApply = force || (!imageDirty && (!imageShown || isAutoImage(imageShown)));
    if (!canApply) {
      updateAutoButton();
      return;
    }
    imageData = auto;
    imageDirty = false;
    renderImage(auto);
  }

  /* ---------- Lista ---------- */

  function renderItems() {
    listEl.innerHTML = "";
    if (!items.length) {
      const empty = document.createElement("p");
      empty.className = "buffet-admin-empty";
      empty.textContent = "Nenhum item ainda. Adicione o primeiro abaixo.";
      listEl.appendChild(empty);
    } else if (window.BuffetImages) {
      window.BuffetImages.groups.forEach((group) => {
        const groupItems = items.filter((item) => categoryOf(item) === group.id);
        if (!groupItems.length) return;
        const heading = document.createElement("h4");
        heading.className = "buffet-admin-group";
        heading.innerHTML = `<span>${group.icon} ${App.escape(group.label)}</span><b>${groupItems.length}</b>`;
        listEl.appendChild(heading);
        groupItems.forEach((item) => listEl.appendChild(itemCard(item)));
      });
    } else {
      items.forEach((item) => listEl.appendChild(itemCard(item)));
    }
    const people = items.reduce((sum, item) => sum + (item.claimants || 0), 0);
    metaEl.textContent = items.length
      ? `${items.length} ${items.length === 1 ? "item" : "itens"} · ${people === 0 ? "nenhuma reserva" : `${people} ${people === 1 ? "pessoa" : "pessoas"}`}`
      : "Nenhum item";
  }

  function itemCard(item) {
    const el = document.createElement("article");
    el.className = "buffet-admin-item";
    el.dataset.id = item.id;
    const people = item.claimants || 0;
    const group = groupMeta(categoryOf(item));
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

  /* ---------- Formulário ---------- */

  function resetForm() {
    editingId = "";
    itemIdInput.value = "";
    nameInput.value = "";
    descriptionInput.value = "";
    categorySelect.value = "outros";
    categoryDirty = false;
    saveButton.textContent = "Adicionar item";
    cancelEditButton.hidden = true;
    imageData = "";
    imageDirty = false;
    imageInput.value = "";
    renderImage("");
  }

  function startEdit(item) {
    editingId = item.id;
    itemIdInput.value = item.id;
    nameInput.value = item.name;
    descriptionInput.value = item.description || "";
    categorySelect.value = categoryOf(item);
    categoryDirty = false;
    saveButton.textContent = "Salvar item";
    cancelEditButton.hidden = false;
    imageData = "";
    imageDirty = false;
    renderImage(item.image_url || "");
    applyAutoImage();
    if (mobileQuery.matches) {
      openItemModal(true);
      return;
    }
    nameInput.focus();
    form.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  async function saveItem() {
    if (busy) return;
    const name = nameInput.value.trim();
    if (!name) {
      App.toast("Informe o nome do item.");
      nameInput.focus();
      return;
    }
    const description = descriptionInput.value.trim();
    const category = categorySelect.value
      || (window.BuffetImages ? window.BuffetImages.suggestCategory(name) : "outros");
    const editing = Boolean(editingId);
    const body = { name, description, category };

    const auto = suggestion(name);
    if (imageDirty) body.image = imageData;
    else if (imageData) body.image = imageData;
    else if (!editing || !imageShown) body.image = auto;

    busy = true;
    saveButton.disabled = true;
    saveButton.textContent = "Salvando...";
    try {
      const response = editing
        ? await App.api(`/api/tables/${currentId}/buffet/${editingId}`, { method: "PUT", body })
        : await App.api(`/api/tables/${currentId}/buffet`, { method: "POST", body });
      items = response.buffet || [];
      renderItems();
      syncEventCount();
      resetForm();
      closeItemModal();
      App.toast(editing ? "Item atualizado!" : "Item adicionado!");
    } catch (error) {
      App.toast(error.message);
    } finally {
      busy = false;
      saveButton.disabled = false;
      saveButton.textContent = editingId ? "Salvar item" : "Adicionar item";
    }
  }

  saveButton.addEventListener("click", saveItem);
  cancelEditButton.addEventListener("click", resetForm);

  /* ---------- Modal de item (celular) ---------- */

  function openItemModal(editing) {
    itemModalTitle.textContent = editing ? "Editar item" : "Novo item";
    if (!itemModalSlot.contains(form)) itemModalSlot.appendChild(form);
    itemModal.hidden = false;
    document.body.style.overflow = "hidden";
    nameInput.focus({ preventScroll: true });
  }

  function closeItemModal() {
    if (itemModal.hidden) return;
    itemModal.hidden = true;
    document.body.style.overflow = "";
    if (form.parentElement === itemModalSlot) formHost.appendChild(form);
  }

  fab.addEventListener("click", () => {
    resetForm();
    openItemModal(false);
  });

  document.getElementById("item-modal-close").addEventListener("click", () => {
    resetForm();
    closeItemModal();
  });

  itemModal.addEventListener("click", (event) => {
    if (event.target !== itemModal) return;
    resetForm();
    closeItemModal();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || itemModal.hidden) return;
    resetForm();
    closeItemModal();
  });

  if (mobileQuery.addEventListener) {
    mobileQuery.addEventListener("change", (event) => {
      if (!event.matches) closeItemModal();
    });
  }

  nameInput.addEventListener("input", () => {
    if (!categoryDirty && window.BuffetImages) {
      categorySelect.value = window.BuffetImages.suggestCategory(nameInput.value);
    }
    applyAutoImage();
  });
  categorySelect.addEventListener("change", () => { categoryDirty = true; });
  imageAutoButton.addEventListener("click", () => applyAutoImage(true));

  form.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || !event.target.matches('input:not([type="file"])')) return;
    event.preventDefault();
    saveItem();
  });

  imageInput.addEventListener("change", async (event) => {
    const file = event.target.files && event.target.files[0];
    event.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      App.toast("Selecione um arquivo de imagem.");
      return;
    }
    try {
      imageData = await App.imageToDataUrl(file, 800);
      imageDirty = true;
      renderImage(imageData);
    } catch (error) {
      App.toast(error.message);
    }
  });

  imageRemoveButton.addEventListener("click", () => {
    imageData = "";
    imageDirty = true;
    renderImage("");
  });

  listEl.addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-role]");
    if (!button) return;
    const card = button.closest(".buffet-admin-item");
    if (!card) return;
    const item = items.find((entry) => entry.id === card.dataset.id);
    if (!item) return;

    if (button.dataset.role === "edit") {
      startEdit(item);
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
        const { buffet } = await App.api(`/api/tables/${currentId}/buffet/${item.id}`, { method: "DELETE" });
        items = buffet || [];
        renderItems();
        syncEventCount();
        if (editingId === item.id) resetForm();
        App.toast("Item removido.");
      } catch (error) {
        App.toast(error.message);
      }
      return;
    }

    if (button.dataset.role === "del-claim") {
      const claim = (item.claims || []).find((entry) => entry.id === button.dataset.claimId);
      if (!claim) return;
      const ok = await App.confirm(`A reserva de ${claim.name} será removida.`, {
        title: "Remover reserva?",
        confirmLabel: "Remover",
        danger: true
      });
      if (!ok) return;
      try {
        const { buffet } = await App.api(`/api/tables/${currentId}/buffet/claims/${claim.id}`, { method: "DELETE" });
        items = buffet || [];
        renderItems();
        App.toast("Reserva removida.");
      } catch (error) {
        App.toast(error.message);
      }
    }
  });

  /* ---------- Eventos ---------- */

  function syncEventCount() {
    const entry = tables.find((row) => row.id === currentId);
    if (!entry) return;
    entry.buffet_items = items.length;
    renderEvents();
  }

  function renderEvents() {
    eventsEl.innerHTML = tables.map((table) => {
      const count = Number(table.buffet_items);
      const meta = Number.isFinite(count) ? `<small>${count} ${count === 1 ? "item" : "itens"}</small>` : "";
      return `
        <button type="button" class="event-chip${table.id === currentId ? " is-active" : ""}"
          data-id="${table.id}" aria-pressed="${table.id === currentId}">
          ${App.escape(table.title)}
          ${meta}
        </button>`;
    }).join("");
  }

  async function selectTable(id) {
    closeItemModal();
    currentId = id;
    editingId = "";
    publicLink.hidden = true;
    resetForm();
    renderEvents();
    bodyEl.hidden = false;
    emptyEl.hidden = true;
    try {
      const { table, buffet } = await App.api(`/api/tables/${id}/buffet`);
      items = buffet || [];
      publicLink.href = `/t/${encodeURIComponent(table.slug)}/buffet`;
      publicLink.hidden = false;
      titleEl.textContent = "Itens do buffet";
      hintEl.textContent = table.subtitle
        ? `${table.subtitle} — cadastre abaixo o que cada pessoa pode levar.`
        : "Cadastre abaixo o que cada pessoa pode levar. No link público, o convidado escolhe seu nome.";
      renderItems();
      syncEventCount();
    } catch (error) {
      items = [];
      renderItems();
      App.toast(error.message);
    }
  }

  eventsEl.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-id]");
    if (!button || button.dataset.id === currentId) return;
    selectTable(button.dataset.id);
  });

  /* ---------- Início ---------- */

  async function boot() {
    user = await App.currentUser();
    if (!user) {
      window.location.replace("/");
      return;
    }
    whoEl.textContent = user.name;
    avatarEl.textContent = user.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();

    populateCategories();
    try {
      const { tables: list } = await App.api("/api/tables");
      tables = Array.isArray(list) ? list : [];
    } catch (error) {
      App.toast(error.message);
      return;
    }

    if (!tables.length) {
      bodyEl.hidden = true;
      eventsEl.hidden = true;
      publicLink.hidden = true;
      fab.hidden = true;
      emptyEl.hidden = false;
      emptyTextEl.textContent = user.role === "buffet"
        ? "Nenhum evento foi liberado para o seu acesso. Peça ao organizador para marcar os eventos em Equipe do buffet."
        : "Você ainda não criou nenhuma tabela. Crie uma no painel para cadastrar o buffet.";
      return;
    }

    eventsEl.hidden = false;
    fab.hidden = false;
    await selectTable(tables[0].id);
  }

  boot();
})();
