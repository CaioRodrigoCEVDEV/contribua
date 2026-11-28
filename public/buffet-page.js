(function () {
  "use strict";

  const parts = location.pathname.split("/").filter(Boolean);
  const slug = decodeURIComponent(parts[1] || "");
  const contributionUrl = `/t/${encodeURIComponent(slug)}`;
  const buffetKey = `contribua-buffet:${slug}`;

  const groupsEl = document.getElementById("buffet-groups");
  const indexEl = document.getElementById("buffet-index");
  const progressEl = document.getElementById("buffet-progress");
  const titleEl = document.getElementById("buffet-title");
  const subtitleEl = document.getElementById("buffet-subtitle");
  const backLink = document.getElementById("buffet-back");
  const contributionLink = document.getElementById("buffet-contribution-link");

  backLink.href = contributionUrl;
  contributionLink.href = contributionUrl;

  let table = null;
  let openForm = "";
  let busy = false;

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

  function registeredParticipants() {
    return table && Array.isArray(table.participants) ? table.participants : [];
  }

  function participantIsLinked(item, participant) {
    const claims = Array.isArray(item.claims) ? item.claims : [];
    const name = String(participant.name || "").trim().toLowerCase();
    return claims.some((claim) => {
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
        ${item.quantity > 1 ? `
          <div class="buffet-claim-qty">
            <span>Quantas unidades?</span>
            <input name="quantity" type="number" min="1" max="99" step="1" value="1" inputmode="numeric" aria-label="Quantidade de unidades">
          </div>` : ""}
        <div class="buffet-claim-form-actions">
          <button type="button" class="buffet-secondary" data-action="close">Cancelar</button>
          <button type="submit" class="buffet-primary" ${busy ? "disabled" : ""}>Confirmar</button>
        </div>
      </form>`;
  }

  function action(item) {
    if (!table.allow_public_edit) return "";
    if (openForm === item.id) return claimForm(item);
    const claims = Array.isArray(item.claims) ? item.claims : [];
    return `<button class="buffet-claim-button" type="button" data-action="open">${claims.length ? "Reservar também" : "Vou levar"}</button>`;
  }

  function card(item, mineIds) {
    const el = document.createElement("article");
    el.className = "buffet-card";
    el.dataset.item = item.id;

    const pct = item.quantity > 0 ? Math.min(100, Math.round((item.claimed / item.quantity) * 100)) : 0;
    const claims = Array.isArray(item.claims) ? item.claims : [];
    const media = item.image_url
      ? `<img src="${App.escape(item.image_url)}" alt="" loading="lazy">`
      : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"></rect><circle cx="9" cy="10" r="1.6"></circle><path d="m4 17 5-4 4 3 3-2 4 3"></path></svg>`;

    const claimsHtml = claims.length
      ? `<ul class="buffet-claims">${claims.map((claim) => {
          const isMine = mineIds.has(claim.id);
          return `<li class="${isMine ? "is-mine" : ""}">
            <span>${App.escape(claim.name)}</span>${claim.quantity > 1 ? `<b>×${claim.quantity}</b>` : ""}
            ${isMine && table.allow_public_edit ? `<button type="button" data-action="remove-claim" data-claim="${claim.id}"
              aria-label="Cancelar reserva de ${App.escape(claim.name)}" title="Cancelar reserva">×</button>` : ""}
          </li>`;
        }).join("")}</ul>`
      : `<span class="buffet-note">Ninguém reservou ainda.</span>`;

    el.innerHTML = `
      <div class="buffet-media">${media}</div>
      <div class="buffet-body">
        <div class="buffet-title-row">
          <h3>${App.escape(item.name)}</h3>
          <span class="buffet-badge${item.remaining === 0 ? " is-full" : ""}">${item.claimed} de ${item.quantity}</span>
        </div>
        ${item.description ? `<p class="buffet-desc">${App.escape(item.description)}</p>` : ""}
        <div class="buffet-bar" role="progressbar" aria-label="${App.escape(item.name)} reservado" aria-valuemin="0" aria-valuemax="${item.quantity}" aria-valuenow="${item.claimed}"><span style="width:${pct}%"></span></div>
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

  function render() {
    const items = Array.isArray(table.buffet) ? table.buffet : [];
    const units = items.reduce((sum, item) => sum + item.quantity, 0);
    const claimed = items.reduce((sum, item) => sum + item.claimed, 0);
    progressEl.textContent = `${claimed} de ${units}`;

    const mineIds = new Set(readMemory().claims.map((claim) => claim.id));
    const groups = buffetGroups();
    const counts = new Map();
    items.forEach((item) => {
      const id = categoryOf(item);
      counts.set(id, (counts.get(id) || 0) + 1);
    });

    indexEl.innerHTML = groups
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

    groups.forEach((group) => {
      const groupItems = items.filter((item) => categoryOf(item) === group.id);
      if (groupItems.length) groupsEl.appendChild(groupSection(group, groupItems, mineIds));
    });

    if (openForm) {
      const field = groupsEl.querySelector(
        `[data-item="${openForm}"] select[name="participant"], [data-item="${openForm}"] input[name="name"]`
      );
      if (field) field.focus();
    }
  }

  groupsEl.addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const cardEl = button.closest(".buffet-card");
    const item = cardEl ? (table.buffet || []).find((entry) => entry.id === cardEl.dataset.item) : null;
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
      const claim = (item.claims || []).find((entry) => entry.id === claimId);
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

    const item = (table.buffet || []).find((entry) => entry.id === form.dataset.item);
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
    const quantityInput = form.querySelector('input[name="quantity"]');
    const quantity = quantityInput
      ? Math.min(99, Math.max(1, Math.round(Number(quantityInput.value) || 1)))
      : 1;

    const submit = form.querySelector('button[type="submit"]');
    busy = true;
    submit.disabled = true;
    submit.textContent = "Reservando...";
    try {
      const { claim, table: updated } = await App.api(`/api/public/${slug}/buffet/${item.id}/claim`, {
        method: "POST",
        body: { participantId: participantId || undefined, name, quantity }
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
    }
  }

  init();
})();
