(function () {
  "use strict";

  const parts = location.pathname.split("/").filter(Boolean);
  const slug = decodeURIComponent(parts[1] || "");
  const contributionUrl = `/t/${encodeURIComponent(slug)}`;
  const buffetKey = `contribua-buffet:${slug}`;
  const filterKey = `contribua-buffet-filter:${slug}`;

  const groupsEl = document.getElementById("buffet-groups");
  const indexEl = document.getElementById("buffet-index");
  const filtersEl = document.getElementById("buffet-filters");
  const progressEl = document.getElementById("buffet-progress");
  const titleEl = document.getElementById("buffet-title");
  const subtitleEl = document.getElementById("buffet-subtitle");
  const backLink = document.getElementById("buffet-back");
  const contributionLink = document.getElementById("buffet-contribution-link");
  const printButton = document.getElementById("buffet-print");
  const shareModal = document.getElementById("buffet-share-modal");

  backLink.href = contributionUrl;
  contributionLink.href = contributionUrl;

  const FILTERS = [
    { id: "all", label: "Todos" },
    { id: "missing", label: "Faltando" },
    { id: "claimed", label: "Com alguém" }
  ];

  let table = null;
  let openForm = "";
  let busy = false;
  let activeFilter = readFilter();
  let shareBusy = false;
  let shareOrigin = null;

  function readMemory() {
    try {
      const raw = JSON.parse(localStorage.getItem(buffetKey) || "{}");
      return {
        name: typeof raw.name === "string" ? raw.name : "",
        participantId: typeof raw.participantId === "string" ? raw.participantId : "",
        claims: Array.isArray(raw.claims)
          ? raw.claims.filter((claim) => claim && typeof claim.id === "string" && typeof claim.token === "string")
          : []
      };
    } catch {
      return { name: "", participantId: "", claims: [] };
    }
  }

  function writeMemory(patch) {
    const memory = { ...readMemory(), ...patch };
    try {
      localStorage.setItem(buffetKey, JSON.stringify(memory));
    } catch {
      /* sem localStorage: a reserva continua válida, só não fica lembrada */
    }
  }

  function readFilter() {
    try {
      const value = sessionStorage.getItem(filterKey);
      return FILTERS.some((filter) => filter.id === value) ? value : "all";
    } catch {
      return "all";
    }
  }

  function writeFilter(value) {
    try {
      sessionStorage.setItem(filterKey, value);
    } catch {
      /* sem sessionStorage: o filtro vale só enquanto a página está aberta */
    }
  }

  function buffetGroups() {
    return window.BuffetImages
      ? window.BuffetImages.groups
      : [{ id: "outros", label: "Outros itens", icon: "🍽️" }];
  }

  function categoryOf(item) {
    if (!window.BuffetImages) return item.category || "outros";
    const category = item.category || window.BuffetImages.suggestCategory(item.name);
    return window.BuffetImages.groupFor(category).id;
  }

  function tableItems() {
    return table && Array.isArray(table.buffet) ? table.buffet : [];
  }

  function claimsOf(item) {
    return Array.isArray(item.claims) ? item.claims : [];
  }

  function hasContributor(item) {
    return claimsOf(item).length > 0;
  }

  function filteredItems(items) {
    if (activeFilter === "missing") return items.filter((item) => !hasContributor(item));
    if (activeFilter === "claimed") return items.filter(hasContributor);
    return items;
  }

  function groupedItems(items) {
    return buffetGroups()
      .map((group) => ({ group, items: items.filter((item) => categoryOf(item) === group.id) }))
      .filter((entry) => entry.items.length);
  }

  function registeredParticipants() {
    return table && Array.isArray(table.participants) ? table.participants : [];
  }

  function participantIsLinked(item, participant) {
    const name = String(participant.name || "").trim().toLowerCase();
    return claimsOf(item).some((claim) => {
      if (claim.participant_id) return claim.participant_id === participant.id;
      return name && String(claim.name || "").trim().toLowerCase() === name;
    });
  }

  function claimForm(item) {
    const memory = readMemory();
    const participants = registeredParticipants();
    const remembered = participants.find((participant) => participant.id === memory.participantId);
    const options = participants
      .map((participant) => {
        const linked = participantIsLinked(item, participant);
        const selected = !linked && (
          (remembered && remembered.id === participant.id)
          || (!remembered && memory.name && participant.name === memory.name)
        );
        return `<option value="${App.escape(participant.id)}"${selected ? " selected" : ""}${linked ? " disabled" : ""}>${App.escape(participant.name)}${linked ? " — já vai levar" : ""}</option>`;
      })
      .join("");
    const usePicker = participants.length > 0;
    return `
      <form class="buffet-claim-form" data-item="${item.id}">
        ${usePicker ? `
          <label class="buffet-claim-field">
            <span>Quem vai levar?</span>
            <select name="participant" aria-label="Participante que vai levar">
              <option value="">Selecione o participante</option>
              ${options}
              <option value="__guest__">Outra pessoa (digitar nome)</option>
            </select>
          </label>` : ""}
        <input name="name" type="text" maxlength="80" placeholder="Seu nome" autocomplete="name" value="${remembered ? "" : App.escape(memory.name)}" aria-label="Seu nome"${usePicker ? " hidden" : ""}>
        <div class="buffet-claim-form-actions">
          <button type="button" class="buffet-secondary" data-action="close">Cancelar</button>
          <button type="submit" class="buffet-primary" ${busy ? "disabled" : ""}>Confirmar</button>
        </div>
      </form>`;
  }

  function action(item) {
    if (!table.allow_public_edit) return "";
    if (openForm === item.id) return claimForm(item);
    return `<button class="buffet-claim-button" type="button" data-action="open">${hasContributor(item) ? "Reservar também" : "Vou levar"}</button>`;
  }

  function card(item, mineIds) {
    const el = document.createElement("article");
    el.className = "buffet-card";
    el.dataset.item = item.id;

    const claims = claimsOf(item);
    const media = item.image_url
      ? `<img src="${App.escape(item.image_url)}" alt="" loading="lazy">`
      : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"></rect><circle cx="9" cy="10" r="1.6"></circle><path d="m4 17 5-4 4 3 3-2 4 3"></path></svg>`;

    const claimsHtml = claims.length
      ? `<ul class="buffet-claims">${claims.map((claim) => {
          const isMine = mineIds.has(claim.id);
          return `<li class="${isMine ? "is-mine" : ""}">
            <span>${App.escape(claim.name)}</span>
            ${isMine && table.allow_public_edit ? `<button type="button" data-action="remove-claim" data-claim="${claim.id}"
              aria-label="Cancelar reserva de ${App.escape(claim.name)}" title="Cancelar reserva">×</button>` : ""}
          </li>`;
        }).join("")}</ul>`
      : `<span class="buffet-note">Ainda está sem contribuinte.</span>`;

    el.innerHTML = `
      <div class="buffet-media">${media}</div>
      <div class="buffet-body">
        <div class="buffet-title-row">
          <h3>${App.escape(item.name)}</h3>
          <span class="buffet-badge${claims.length ? " is-full" : ""}">${claims.length ? `${claims.length} ${claims.length === 1 ? "pessoa" : "pessoas"}` : "Faltando"}</span>
        </div>
        ${item.description ? `<p class="buffet-desc">${App.escape(item.description)}</p>` : ""}
        ${claimsHtml}
        ${action(item)}
      </div>`;
    return el;
  }

  function groupSection(group, items, mineIds) {
    const section = document.createElement("section");
    section.className = "buffet-group";
    section.id = `grupo-${group.id}`;
    section.innerHTML = `
      <div class="buffet-group-head">
        <h2><span aria-hidden="true">${group.icon}</span> ${App.escape(group.label)}</h2>
        <span>${items.length} ${items.length === 1 ? "item" : "itens"}</span>
      </div>
      <div class="buffet-grid"></div>`;
    const grid = section.querySelector(".buffet-grid");
    items.forEach((item) => grid.appendChild(card(item, mineIds)));
    return section;
  }

  function renderFilters(items) {
    if (!filtersEl) return;
    const counts = {
      all: items.length,
      missing: items.filter((item) => !hasContributor(item)).length,
      claimed: items.filter(hasContributor).length
    };
    filtersEl.innerHTML = FILTERS
      .map((filter) => `
        <button type="button" class="buffet-filter${activeFilter === filter.id ? " is-active" : ""}"
          data-filter="${filter.id}" aria-pressed="${activeFilter === filter.id}">
          ${App.escape(filter.label)} <b>${counts[filter.id]}</b>
        </button>`)
      .join("");
    filtersEl.hidden = !items.length;
  }

  function setFilter(value) {
    if (!FILTERS.some((filter) => filter.id === value)) return;
    activeFilter = value;
    writeFilter(value);
    if (openForm && !filteredItems(tableItems()).some((item) => item.id === openForm)) {
      openForm = "";
    }
    render();
  }

  function render() {
    const items = tableItems();
    renderFilters(items);
    if (printButton) printButton.hidden = !items.length;

    const covered = items.filter(hasContributor).length;
    progressEl.textContent = `${covered} de ${items.length}`;

    const visible = filteredItems(items);
    const mineIds = new Set(readMemory().claims.map((claim) => claim.id));
    const counts = new Map();
    visible.forEach((item) => {
      const id = categoryOf(item);
      counts.set(id, (counts.get(id) || 0) + 1);
    });

    indexEl.innerHTML = buffetGroups()
      .filter((group) => counts.get(group.id))
      .map((group) => {
        const count = counts.get(group.id);
        return `
        <a class="buffet-group-tile" href="#grupo-${group.id}">
          <span class="buffet-tile-icon" aria-hidden="true">${group.icon}</span>
          <span class="buffet-tile-copy">
            <span class="buffet-tile-label">${App.escape(group.label)}</span>
            <span class="buffet-tile-meta">${count} ${count === 1 ? "item" : "itens"}</span>
          </span>
          <span class="buffet-tile-arrow" aria-hidden="true">→</span>
        </a>`;
      })
      .join("");
    indexEl.hidden = !indexEl.innerHTML;

    groupsEl.innerHTML = "";
    if (!items.length) {
      groupsEl.innerHTML = `
        <div class="buffet-empty">
          <p>O buffet ainda não tem itens cadastrados.</p>
          <a href="${App.escape(contributionUrl)}">Voltar para a contribuição</a>
        </div>`;
      return;
    }

    if (!visible.length) {
      const message = activeFilter === "missing"
        ? "Todos os itens já têm alguém para levar. 🎉"
        : "Nenhum item tem contribuinte ainda.";
      groupsEl.innerHTML = `
        <div class="buffet-empty">
          <p>${message}</p>
          <button type="button" class="buffet-clear-filter" data-action="clear-filter">Ver todos os itens</button>
        </div>`;
      return;
    }

    buffetGroups().forEach((group) => {
      const groupItems = visible.filter((item) => categoryOf(item) === group.id);
      if (groupItems.length) groupsEl.appendChild(groupSection(group, groupItems, mineIds));
    });

    if (openForm) {
      const field = groupsEl.querySelector(
        `[data-item="${openForm}"] select[name="participant"], [data-item="${openForm}"] input[name="name"]`
      );
      if (field) field.focus();
    }
  }

  filtersEl.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-filter]");
    if (!button) return;
    setFilter(button.dataset.filter);
  });

  groupsEl.addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;

    if (button.dataset.action === "clear-filter") {
      setFilter("all");
      return;
    }

    const cardEl = button.closest(".buffet-card");
    const item = cardEl ? tableItems().find((entry) => entry.id === cardEl.dataset.item) : null;
    if (!item) return;

    if (button.dataset.action === "open") {
      openForm = item.id;
      render();
      return;
    }

    if (button.dataset.action === "close") {
      openForm = "";
      render();
      return;
    }

    if (button.dataset.action === "remove-claim") {
      const claimId = button.dataset.claim;
      const claim = claimsOf(item).find((entry) => entry.id === claimId);
      if (!claim) return;
      const ok = await App.confirm("A reserva será removida e outra pessoa poderá levar este item.", {
        title: "Cancelar reserva?",
        confirmLabel: "Cancelar reserva",
        danger: true
      });
      if (!ok) return;
      const memory = readMemory();
      const stored = memory.claims.find((entry) => entry.id === claimId);
      if (!stored) {
        App.toast("Só é possível cancelar reservas feitas neste navegador.");
        return;
      }
      button.disabled = true;
      try {
        const { table: updated } = await App.api(`/api/public/${slug}/buffet/claims/${claimId}`, {
          method: "DELETE",
          body: { token: stored.token }
        });
        writeMemory({ claims: memory.claims.filter((entry) => entry.id !== claimId) });
        table = updated;
        render();
        App.toast("Reserva cancelada.");
      } catch (error) {
        App.toast(error.message);
        button.disabled = false;
      }
    }
  });

  groupsEl.addEventListener("change", (event) => {
    const select = event.target.closest('select[name="participant"]');
    if (!select) return;
    const form = select.closest(".buffet-claim-form");
    const input = form ? form.querySelector('input[name="name"]') : null;
    if (!input) return;
    const guest = select.value === "__guest__";
    input.hidden = !guest;
    if (guest) input.focus();
  });

  groupsEl.addEventListener("submit", async (event) => {
    const form = event.target.closest(".buffet-claim-form");
    if (!form) return;
    event.preventDefault();
    if (busy) return;

    const item = tableItems().find((entry) => entry.id === form.dataset.item);
    if (!item) return;

    const participantSelect = form.querySelector('select[name="participant"]');
    const nameInput = form.querySelector('input[name="name"]');
    let participantId = "";
    let name = "";
    if (participantSelect && participantSelect.value !== "__guest__") {
      if (!participantSelect.value) {
        App.toast("Escolha quem vai levar.");
        participantSelect.focus();
        return;
      }
      const participant = registeredParticipants().find((entry) => entry.id === participantSelect.value);
      if (!participant) {
        App.toast("Escolha quem vai levar.");
        return;
      }
      participantId = participant.id;
      name = participant.name;
    } else {
      name = nameInput.value.trim();
      if (!name) {
        App.toast("Escreva seu nome para reservar.");
        nameInput.focus();
        return;
      }
    }

    const submit = form.querySelector('button[type="submit"]');
    busy = true;
    submit.disabled = true;
    submit.textContent = "Reservando...";
    try {
      const { claim, table: updated } = await App.api(`/api/public/${slug}/buffet/${item.id}/claim`, {
        method: "POST",
        body: { participantId: participantId || undefined, name }
      });
      const memory = readMemory();
      writeMemory({
        name: participantId ? "" : name,
        participantId,
        claims: [...memory.claims, { id: claim.id, token: claim.token }]
      });
      table = updated;
      openForm = "";
      render();
      App.toast("Reserva feita! Obrigado.");
    } catch (error) {
      App.toast(error.message);
      submit.disabled = false;
      submit.textContent = "Confirmar";
    } finally {
      busy = false;
    }
  });

  /* ---------- Lista para compartilhar ---------- */

  /* Linhas curtas para o texto não quebrar em telas estreitas: um item por
     linha, sem sufixo repetido e com blocos de "confirmado" e "falta". */
  function listText() {
    const items = tableItems();
    const claimed = items.filter(hasContributor);
    const missing = items.filter((item) => !hasContributor(item));
    const lines = [`🍽️ ${table.title || "Buffet"}`];
    if (table.subtitle) lines.push(table.subtitle);
    lines.push("");

    if (claimed.length) {
      lines.push("*✅ Já confirmado*");
      groupedItems(claimed).forEach(({ items: groupItems }) => {
        groupItems.forEach((item) => {
          const names = claimsOf(item).map((claim) => claim.name).join(", ");
          lines.push(`• ${item.name} · ${names}`);
        });
      });
      lines.push("");
    }

    if (missing.length) {
      lines.push(`*⭕ Falta preencher (${missing.length})*`);
      groupedItems(missing).forEach(({ items: groupItems }) => {
        groupItems.forEach((item) => lines.push(`• ${item.name}`));
      });
      lines.push("");
    } else if (items.length) {
      lines.push("🎉 Todos os itens já têm alguém para levar.");
      lines.push("");
    }

    lines.push(items.length
      ? `${claimed.length} de ${items.length} ${items.length === 1 ? "item" : "itens"} com alguém`
      : "Nenhum item cadastrado ainda.");
    lines.push(`Gerado em ${new Date().toLocaleDateString("pt-BR")} · Contribua`);
    return lines.join("\n");
  }

  function buildPrintNode() {
    const items = tableItems();
    const node = document.createElement("div");
    node.className = "buffet-print";
    node.innerHTML = `
      <header class="buffet-print-head">
        <span class="buffet-print-eyebrow">Lista do buffet</span>
        <h1>${App.escape(table.title || "Buffet")}</h1>
        ${table.subtitle ? `<p>${App.escape(table.subtitle)}</p>` : ""}
      </header>
      <div class="buffet-print-groups">
        ${groupedItems(items).map(({ group, items: groupItems }) => `
          <section class="buffet-print-group">
            <h2><span aria-hidden="true">${group.icon}</span> ${App.escape(group.label)}</h2>
            <ul>
              ${groupItems.map((item) => {
                const names = claimsOf(item).map((claim) => claim.name);
                return `<li class="buffet-print-item${names.length ? "" : " is-missing"}">
                  <strong>${App.escape(item.name)}</strong>
                  <span>${names.length ? App.escape(names.join(", ")) : "Sem contribuinte"}</span>
                </li>`;
              }).join("")}
            </ul>
          </section>`).join("")}
      </div>
      <footer class="buffet-print-foot">
        <span>${items.filter(hasContributor).length} de ${items.length} ${items.length === 1 ? "item" : "itens"} com alguém</span>
        <span>Gerado em ${App.escape(new Date().toLocaleDateString("pt-BR"))} · Contribua</span>
      </footer>`;
    document.body.appendChild(node);
    return node;
  }

  function downloadBlob(blob, fileName) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function generateImage() {
    if (typeof window.html2canvas !== "function") {
      App.toast("Não foi possível gerar a imagem.");
      return;
    }
    const node = buildPrintNode();
    try {
      const canvas = await window.html2canvas(node, {
        backgroundColor: "#ffffff",
        scale: 2,
        useCORS: true,
        logging: false
      });
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("sem imagem");
      const file = new File([blob], `buffet-${slug}.png`, { type: "image/png" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          /* Só o arquivo: o texto junto vira legenda e o WhatsApp corta em ~1024 caracteres. */
          await navigator.share({ files: [file], title: `Buffet — ${table.title || ""}` });
          return;
        } catch (error) {
          if (error && error.name === "AbortError") return;
        }
      }
      downloadBlob(blob, `buffet-${slug}.png`);
      App.toast("Imagem gerada!");
    } catch {
      App.toast("Não foi possível gerar a imagem.");
    } finally {
      node.remove();
    }
  }

  async function copyList() {
    const text = listText();
    try {
      await navigator.clipboard.writeText(text);
      App.toast("Lista copiada!");
      return;
    } catch {
      /* fallback para navegadores sem clipboard */
    }
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    let copied = false;
    try {
      copied = document.execCommand("copy");
    } catch {
      /* sem suporte a execCommand */
    }
    area.remove();
    App.toast(copied ? "Lista copiada!" : "Não foi possível copiar.");
  }

  async function sendTextToWhatsApp() {
    const text = listText();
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
  }

  function openShare() {
    if (!shareModal) return;
    shareOrigin = document.activeElement;
    shareModal.hidden = false;
    document.body.style.overflow = "hidden";
    const primary = shareModal.querySelector('[data-share="text"]');
    if (primary) primary.focus();
  }

  function closeShare() {
    if (!shareModal || shareModal.hidden) return;
    shareModal.hidden = true;
    document.body.style.overflow = "";
    if (shareOrigin && shareOrigin.focus) shareOrigin.focus();
    shareOrigin = null;
  }

  printButton.addEventListener("click", openShare);

  shareModal.addEventListener("click", async (event) => {
    if (event.target === shareModal) {
      closeShare();
      return;
    }
    const button = event.target.closest("button[data-share]");
    if (!button) return;
    const action = button.dataset.share;
    if (action === "close") {
      closeShare();
      return;
    }
    if (shareBusy) return;

    shareBusy = true;
    const actions = shareModal.querySelectorAll("button[data-share]");
    actions.forEach((entry) => { entry.disabled = true; });
    try {
      if (action === "copy") {
        await copyList();
        closeShare();
      } else if (action === "text") {
        await sendTextToWhatsApp();
        closeShare();
      } else if (action === "image") {
        await generateImage();
        closeShare();
      }
    } finally {
      shareBusy = false;
      actions.forEach((entry) => { entry.disabled = false; });
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && shareModal && !shareModal.hidden) closeShare();
  });

  async function init() {
    try {
      const data = await App.api(`/api/public/${slug}`);
      table = data.table;
      const hero = document.querySelector(".buffet-hero");
      if (hero && table.header_image) {
        hero.style.setProperty("--buffet-hero-image", `url("${table.header_image}")`);
      }
      document.title = `${table.title || "Buffet"} — Buffet`;
      titleEl.textContent = table.title || "Buffet";
      subtitleEl.textContent = table.subtitle
        ? `${table.subtitle} — escolha o que você vai levar.`
        : "Escolha o que você vai levar e veja o que ainda falta.";
      render();
      if (location.hash) {
        try {
          const target = document.querySelector(location.hash);
          if (target) target.scrollIntoView();
        } catch {
          /* hash inválido: mantém no topo */
        }
      }
    } catch (error) {
      groupsEl.innerHTML = `
        <div class="buffet-empty">
          <p>${App.escape(error.message)}</p>
          <a href="/">Voltar para o início</a>
        </div>`;
      indexEl.hidden = true;
      if (filtersEl) filtersEl.hidden = true;
      if (printButton) printButton.hidden = true;
    }
  }

  init();
})();
