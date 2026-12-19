(function () {
  const slug = decodeURIComponent((location.pathname.split("/").filter(Boolean)[1] || ""));
  const tbody = document.getElementById("participants");
  const poster = document.querySelector(".poster");
  const printButton = document.getElementById("print-button");
  const heroBg = document.getElementById("hero-bg");
  const participantsEmpty = document.getElementById("participants-empty");
  const filterButtons = Array.from(document.querySelectorAll(".summary-filter"));

  const placeSection = document.getElementById("place");
  const carousel = document.getElementById("carousel");
  const carouselTrack = document.getElementById("carousel-track");
  const carouselThumbs = document.getElementById("carousel-thumbs");
  const placeInfo = document.getElementById("place-info");
  const placeAddressText = document.getElementById("place-address-text");
  const placeRoute = document.getElementById("place-route");
  const placeMap = document.getElementById("place-map");
  const lightbox = document.getElementById("lightbox");
  const lightboxImg = document.getElementById("lightbox-img");

  const buffetSection = document.getElementById("buffet");
  const buffetGroups = document.getElementById("buffet-groups");
  const buffetProgress = document.getElementById("buffet-progress");
  const buffetOpen = document.getElementById("buffet-open");

  let table = null;
  let images = [];
  let slideIndex = 0;
  let slideTimer = null;
  let lightboxIndex = 0;
  let activeFilter = "all";

  function setText(id, value) {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  }

  function render() {
    const { installment_cents: cents, summary, participants } = table;
    // O alvo é a meta do evento (ou o valor original de todos os cadastrados,
    // em eventos antigos sem meta). Desistências não reduzem esse total.
    const totalCents = summary.goal_cents || participants.length * cents;
    const individualLabel = App.money(
      summary.has_active_pending ? summary.per_participant_cents : 0
    );

    document.title = `${table.title} — pagamentos`;
    setText("poster-title", table.title);
    setText("poster-subtitle", table.subtitle);

    heroBg.style.backgroundImage = table.header_image ? `url("${table.header_image}")` : "";
    setText("installment-label-th", table.installment_label);
    setText("installment-due-th", table.installment_due);
    setText("installment-label-card", table.installment_label);
    setText("installment-due", table.installment_due);
    setText("installment-total", App.money(totalCents));
    setText("person-amount", individualLabel);
    setText(
      "per-person-hint",
      summary.is_recalculated
        ? "Cota individual calculada após o recálculo"
        : "Valor fixo entre ativos pendentes, arredondado para cima"
    );
    setText("active-count", summary.active);
    setText("withdrawn-count", summary.withdrawn);
    setText("withdrawn-paid-count", summary.withdrawn_paid ?? 0);
    setText("paid-count", summary.paid);
    setText("paid-all-count", summary.paid_all ?? 0);
    setText("pending-count", summary.pending);
    setText("total-count", summary.total);
    setText("received-total", App.money(summary.received_cents));
    setText("pending-total", App.money(summary.pending_cents));
    setText("pix-name", table.pix_name || "—");
    setText("pix-key", table.pix_key || "—");

    const progress = totalCents > 0
      ? Math.min(100, Math.max(0, Math.round((summary.received_cents / totalCents) * 100)))
      : 0;
    const progressFill = document.getElementById("progress-fill");
    const progressTrack = document.getElementById("progress-track");
    const progressWrap = document.getElementById("progress-wrap");
    if (progressFill) progressFill.style.width = `${progress}%`;
    if (progressTrack) progressTrack.setAttribute("aria-valuenow", String(progress));
    if (progressWrap) progressWrap.classList.toggle("is-complete", progress >= 100);
    setText("progress-percent", `${progress}%`);
    setText("progress-caption", `${App.money(summary.received_cents)} de ${App.money(totalCents)}`);

    renderTable();
  }

  /*
   * Filtro ativo somente na interface. A lista original em `table.participants`
   * nunca é alterada; `filterParticipants` devolve um novo array com os
   * registros que correspondem ao indicador selecionado.
   */
  function getVisibleParticipants() {
    if (!window.ContribuaPosterFilters) return table?.participants || [];
    return window.ContribuaPosterFilters.filterParticipants(table?.participants, activeFilter);
  }

  function updateFilterButtons() {
    filterButtons.forEach((button) => {
      const selected = button.dataset.filter === activeFilter;
      button.setAttribute("aria-pressed", String(selected));
    });
  }

  function setFilter(filter) {
    activeFilter = window.ContribuaPosterFilters
      ? window.ContribuaPosterFilters.normalizeFilter(filter)
      : "all";
    updateFilterButtons();
    if (table) renderTable();
  }

  function renderTable() {
    if (!table) return;
    const { installment_cents: cents, participants } = table;
    const recalculated = Boolean(table.summary && table.summary.is_recalculated);
    const visible = getVisibleParticipants();
    const hasNotes = participants.some((p) => Boolean(p.note && p.note.trim()));
    const noteHeader = document.getElementById("note-th");
    if (noteHeader) noteHeader.hidden = !hasNotes;
    const remainingHeader = document.getElementById("remaining-th");
    if (remainingHeader) remainingHeader.hidden = !recalculated;
    const subtotalHeader = document.getElementById("subtotal-paid-th");
    if (subtotalHeader) subtotalHeader.hidden = !recalculated;

    // Mantém a numeração da listagem completa, mesmo com um filtro aplicado.
    const positionById = new Map(participants.map((p, index) => [p.id, index + 1]));

    tbody.innerHTML = "";
    visible.forEach((p) => {
      const withdrawn = p.participation_status === "withdrawn";
      const tr = document.createElement("tr");
      const classes = [];
      if (hasNotes && p.note && p.note.trim()) classes.push("has-note");
      if (withdrawn) classes.push("is-withdrawn");
      if (classes.length) tr.className = classes.join(" ");
      // A coluna original preserva o valor de referência de quem pagou.
      // Após o recálculo, quem ainda não pagou vê apenas o saldo na nova
      // coluna; sem recálculo, o valor previsto continua na coluna original.
      const hideOriginalAmount = !p.paid && (recalculated || withdrawn);
      const amount = hideOriginalAmount
        ? "—"
        : App.money(p.reference_cents ?? p.due_cents ?? cents);
      const remainingPaid = Boolean(p.remaining_paid);
      const extraPaidValue = Math.max(0, Number(p.extra_paid_cents) || 0);
      const remainingValue = p.remaining_cents ?? (withdrawn ? 0 : p.due_cents ?? 0);
      const shownRemainingValue = remainingPaid
        ? Math.max(Math.max(0, Number(remainingValue) || 0), extraPaidValue)
        : remainingValue;
      const remaining = withdrawn ? "—" : App.money(shownRemainingValue);
      const remainingClass = !withdrawn && (remainingPaid || shownRemainingValue === 0) ? " is-settled" : "";
      const totalPaidRaw = p.total_paid_cents;
      const subtotalPaidValue = totalPaidRaw !== undefined && totalPaidRaw !== null && Number.isFinite(Number(totalPaidRaw))
        ? Math.max(0, Number(totalPaidRaw))
        : Math.max(0, Number(p.paid_amount_cents) || 0) + Math.max(0, Number(p.extra_paid_cents) || 0);
      const subtotalPaid = withdrawn && subtotalPaidValue <= 0 ? "—" : App.money(subtotalPaidValue);
      const subtotalClass = subtotalPaidValue > 0 ? " is-paid" : "";
      const remainingSettled = Boolean(
        !withdrawn && (remainingPaid || Math.max(0, Number(remainingValue) || 0) === 0)
      );
      const canToggleRemaining = Boolean(
        recalculated && !withdrawn &&
        (p.can_unmark_remaining || p.can_mark_remaining)
      );
      const remainingInteractive = canToggleRemaining && Boolean(table.allow_public_edit);
      const remainingLabel = remainingSettled ? "Pago" : "Não pago";
      // A coluna "Falta pagar" sempre mostra a tag financeira (Pago/Não pago),
      // mesmo quando a página pública está em modo somente leitura. O botão só
      // alterna o pagamento quando a edição pública está liberada.
      const remainingButton = !recalculated || withdrawn
        ? ""
        : canToggleRemaining
          ? `<button type="button" class="remaining-toggle ${remainingSettled ? "paid" : "pending"}"
               aria-pressed="${remainingSettled}"
               aria-label="${remainingSettled ? "Desmarcar pagamento do restante" : "Marcar pagamento do restante"}"
               title="${remainingSettled ? "Desmarcar pagamento do restante" : `Marcar ${remaining} como pago do restante`}"
               ${remainingInteractive ? "" : "disabled"}>
               ${remainingLabel}
             </button>`
          : `<span class="remaining-toggle remaining-tag ${remainingSettled ? "paid" : "pending"}">${remainingLabel}</span>`;
      tr.innerHTML = `
        <td data-label="#">${positionById.get(p.id) ?? ""}</td>
        <td class="participant-name" data-label="Participante"></td>
        <td class="participant-amount" data-label="${App.escape(table.installment_label || "Parcela")}">
          <div class="amount-cell">
            <span class="amount-value">${amount}</span>
            <button type="button" class="status-toggle ${p.paid ? "paid" : "pending"}"
              aria-pressed="${p.paid}" ${table.allow_public_edit ? "" : "disabled"}>
              ${p.paid ? "Pago" : "Não pago"}
            </button>
          </div>
        </td>
        <td class="participant-remaining${remainingClass}" data-label="Falta pagar" ${recalculated ? "" : "hidden"}>
          <div class="remaining-cell">
            <span class="remaining-amount">${remaining}</span>
            ${remainingButton}
          </div>
        </td>
        <td class="participant-subtotal${subtotalClass}" data-label="Subtotal pago" ${recalculated ? "" : "hidden"}>${subtotalPaid}</td>
        <td data-label="Status">
          <div class="participant-status">
            <span class="participation-badge ${withdrawn ? "withdrawn" : "active"}">
              ${withdrawn ? "Desistente" : "Participando"}
            </span>
          </div>
        </td>
        <td class="participant-note" data-label="Observação" ${hasNotes ? "" : "hidden"}></td>`;
      tr.querySelector(".participant-name").textContent = p.name;
      tr.querySelector(".participant-note").textContent = p.note || "";
      tr.querySelector(".status-toggle").addEventListener("click", () => toggle(p.id));
      const remainingToggle = tr.querySelector("button.remaining-toggle");
      if (remainingToggle) {
        remainingToggle.addEventListener("click", () => toggleRemaining(p.id, !remainingPaid));
      }
      tbody.appendChild(tr);
    });

    if (participantsEmpty) {
      participantsEmpty.hidden = visible.length !== 0;
    }
  }

  filterButtons.forEach((button) => {
    button.addEventListener("click", () => setFilter(button.dataset.filter));
  });

  function mapEmbedUrl(link, address) {
    if (link) {
      const coord = link.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) || link.match(/[?&]ll=(-?\d+\.\d+),(-?\d+\.\d+)/);
      if (coord) return `https://www.google.com/maps?q=${coord[1]},${coord[2]}&z=15&output=embed`;
      const query = link.match(/[?&]q=([^&]+)/);
      if (query) return `https://www.google.com/maps?q=${query[1]}&output=embed`;
      const place = link.match(/\/maps\/place\/([^/@?]+)/);
      if (place) return `https://www.google.com/maps?q=${place[1]}&output=embed`;
    }
    if (address) return `https://www.google.com/maps?q=${encodeURIComponent(address)}&output=embed`;
    return "";
  }

  function renderPlace() {
    images = Array.isArray(table.images) ? table.images : [];
    const address = table.location_address || "";
    const link = table.location_url || "";
    const embed = mapEmbedUrl(link, address);

    if (!images.length && !address && !link) {
      placeSection.hidden = true;
      return;
    }
    placeSection.hidden = false;

    if (images.length) {
      renderCarousel();
      carousel.hidden = false;
      carouselThumbs.hidden = images.length < 2;
    } else {
      carousel.hidden = true;
      carouselThumbs.hidden = true;
    }

    if (address || link) {
      placeInfo.hidden = false;
      placeAddressText.textContent = address || "Ver localização no mapa";
      let route = link;
      if (!route && address) route = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`;
      if (route) {
        placeRoute.href = route;
        placeRoute.hidden = false;
      } else {
        placeRoute.hidden = true;
      }
    } else {
      placeInfo.hidden = true;
    }

    if (embed) {
      placeMap.hidden = false;
      placeMap.innerHTML = `<iframe src="${App.escape(embed)}" loading="lazy" referrerpolicy="no-referrer-when-downgrade" title="Mapa do local" allowfullscreen></iframe>`;
    } else {
      placeMap.hidden = true;
    }
  }

  /* ---------- Buffet ---------- */

  function buffetCategory(item) {
    if (!window.BuffetImages) return item.category || "outros";
    const category = item.category || window.BuffetImages.suggestCategory(item.name);
    return window.BuffetImages.groupFor(category).id;
  }

  function renderBuffet() {
    const items = Array.isArray(table.buffet) ? table.buffet : [];
    if (!items.length) {
      buffetSection.hidden = true;
      return;
    }
    buffetSection.hidden = false;

    const covered = items.filter((item) => (item.claimants || 0) > 0).length;
    buffetProgress.textContent = `${covered} de ${items.length} reservados`;

    const href = `/t/${encodeURIComponent(slug)}/buffet`;
    buffetOpen.href = href;

    const groups = window.BuffetImages
      ? window.BuffetImages.groups
      : [{ id: "outros", label: "Outros itens", icon: "🍽️" }];
    const counts = new Map();
    items.forEach((item) => {
      const id = buffetCategory(item);
      counts.set(id, (counts.get(id) || 0) + 1);
    });
    buffetGroups.innerHTML = groups
      .filter((group) => counts.get(group.id))
      .map((group) => {
        const count = counts.get(group.id);
        return `
        <a class="buffet-group-tile" href="${App.escape(href)}#grupo-${group.id}">
          <span class="buffet-tile-icon" aria-hidden="true">${group.icon}</span>
          <span class="buffet-tile-copy">
            <span class="buffet-tile-label">${App.escape(group.label)}</span>
            <span class="buffet-tile-meta">${count} ${count === 1 ? "item" : "itens"}</span>
          </span>
          <span class="buffet-tile-arrow" aria-hidden="true">→</span>
        </a>`;
      })
      .join("");
  }

  buffetSection.addEventListener("click", (event) => {
    if (event.target.closest("a")) return;
    if (buffetOpen.href) location.href = buffetOpen.href;
  });

  function renderCarousel() {
    carouselTrack.innerHTML = "";
    carouselThumbs.innerHTML = "";
    images.forEach((image, index) => {
      const slide = document.createElement("img");
      slide.className = `slide${index === 0 ? " active" : ""}`;
      slide.src = image.url;
      slide.alt = "";
      slide.loading = index === 0 ? "eager" : "lazy";
      slide.addEventListener("click", () => openLightbox(index));
      carouselTrack.appendChild(slide);

      const thumb = document.createElement("button");
      thumb.type = "button";
      thumb.className = index === 0 ? "active" : "";
      thumb.setAttribute("aria-label", `Foto ${index + 1}`);
      thumb.innerHTML = `<img src="${image.url}" alt="" loading="lazy">`;
      thumb.addEventListener("click", () => { goTo(index); startAuto(); });
      carouselThumbs.appendChild(thumb);
    });
    slideIndex = 0;
    if (images.length > 1) startAuto();
  }

  function goTo(index) {
    if (!images.length) return;
    slideIndex = (index + images.length) % images.length;
    carouselTrack.querySelectorAll(".slide").forEach((el, i) => el.classList.toggle("active", i === slideIndex));
    carouselThumbs.querySelectorAll("button").forEach((el, i) => el.classList.toggle("active", i === slideIndex));
  }

  function startAuto() {
    stopAuto();
    if (images.length > 1) slideTimer = setInterval(() => goTo(slideIndex + 1), 5000);
  }
  function stopAuto() {
    if (slideTimer) clearInterval(slideTimer);
    slideTimer = null;
  }

  document.getElementById("carousel-prev").addEventListener("click", () => { goTo(slideIndex - 1); startAuto(); });
  document.getElementById("carousel-next").addEventListener("click", () => { goTo(slideIndex + 1); startAuto(); });
  carousel.addEventListener("mouseenter", stopAuto);
  carousel.addEventListener("mouseleave", startAuto);

  function openLightbox(index) {
    if (!images.length) return;
    lightboxIndex = index;
    updateLightbox();
    lightbox.hidden = false;
    document.body.style.overflow = "hidden";
  }
  function updateLightbox() { lightboxImg.src = images[lightboxIndex].url; }
  function closeLightbox() {
    lightbox.hidden = true;
    document.body.style.overflow = "";
  }
  function lightboxNext() { lightboxIndex = (lightboxIndex + 1) % images.length; updateLightbox(); }
  function lightboxPrev() { lightboxIndex = (lightboxIndex - 1 + images.length) % images.length; updateLightbox(); }

  document.getElementById("lightbox-close").addEventListener("click", closeLightbox);
  document.getElementById("lightbox-next").addEventListener("click", lightboxNext);
  document.getElementById("lightbox-prev").addEventListener("click", lightboxPrev);
  lightbox.addEventListener("click", (event) => { if (event.target === lightbox) closeLightbox(); });
  document.addEventListener("keydown", (event) => {
    if (lightbox.hidden) return;
    if (event.key === "Escape") closeLightbox();
    else if (event.key === "ArrowRight") lightboxNext();
    else if (event.key === "ArrowLeft") lightboxPrev();
  });

  async function toggle(participantId) {
    try {
      const { table: updated } = await App.api(`/api/public/${slug}/toggle`, {
        method: "POST",
        body: { participantId }
      });
      table = updated;
      render();
    } catch (error) {
      App.toast(error.message);
    }
  }

  async function toggleRemaining(participantId, paid) {
    try {
      const { table: updated } = await App.api(`/api/public/${slug}/remaining`, {
        method: "POST",
        body: { participantId, paid }
      });
      table = updated;
      render();
    } catch (error) {
      App.toast(error.message);
    }
  }

  function fitPoster() {
    const stage = document.querySelector(".poster-stage");
    if (window.innerWidth <= 820 || poster.classList.contains("poster-hero")) {
      stage.style.height = "";
      return;
    }
    const margin = 24;
    const base = 1400;
    const scale = Math.min(
      (window.innerWidth - margin) / base,
      (window.innerHeight - margin) / poster.offsetHeight,
      1
    );
    document.documentElement.style.setProperty("--poster-scale", String(scale));
    stage.style.height = `${poster.offsetHeight * scale}px`;
  }
  window.addEventListener("resize", fitPoster);
  window.addEventListener("load", fitPoster);

  document.getElementById("copy-pix").addEventListener("click", async () => {
    const key = table?.pix_key || "";
    try {
      await navigator.clipboard.writeText(key);
      App.toast("Chave Pix copiada!");
    } catch {
      App.toast("Chave Pix: " + key);
    }
  });

  async function shareOrDownload(blob) {
    const fileName = `${slug}.png`;
    const file = new File([blob], fileName, { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: table?.title || "Pagamentos" });
        return;
      } catch (error) {
        if (error && error.name === "AbortError") return;
      }
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    App.toast("Imagem salva! Compartilhe no WhatsApp.");
  }

  printButton.addEventListener("click", async () => {
    if (typeof html2canvas !== "function") return App.toast("Não foi possível gerar a imagem.");
    const previousTransform = poster.style.transform;
    const previousPosition = poster.style.position;
    const wasHeroOnly = poster.classList.contains("poster-hero");
    const paymentSlot = document.getElementById("payment-dashboard-slot");
    const dashboard = document.querySelector(".dashboard");
    const previousFilter = activeFilter;
    let blob = null;

    printButton.disabled = true;
    if (dashboard && paymentSlot) {
      poster.classList.remove("poster-hero");
      poster.appendChild(dashboard);
    }
    try {
      // A imagem do pôster sempre mostra todos os participantes.
      if (previousFilter !== "all") setFilter("all");
      poster.style.transform = "none";
      poster.style.position = "static";
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const canvas = await html2canvas(poster, {
        backgroundColor: null,
        scale: 2,
        useCORS: true,
        windowWidth: 1400,
        windowHeight: Math.max(poster.scrollHeight, 1200)
      });
      blob = await new Promise((r) => canvas.toBlob(r, "image/png"));
      if (!blob) throw new Error("falha");
    } catch {
      App.toast("Não foi possível gerar a imagem.");
    } finally {
      if (dashboard && paymentSlot) paymentSlot.appendChild(dashboard);
      if (wasHeroOnly) poster.classList.add("poster-hero");
      if (previousFilter !== "all") setFilter(previousFilter);
      poster.style.transform = previousTransform;
      poster.style.position = previousPosition;
      fitPoster();
    }

    if (blob) {
      try {
        await shareOrDownload(blob);
      } catch {
        App.toast("Não foi possível compartilhar a imagem.");
      }
    }
    printButton.disabled = false;
  });

  async function init() {
    try {
      const data = await App.api(`/api/public/${slug}`);
      table = data.table;
      render();
      renderPlace();
      renderBuffet();
      fitPoster();
    } catch (error) {
      document.querySelector(".toolbar").hidden = true;
      poster.innerHTML = `<div style="padding:80px 40px;text-align:center;font-family:Inter,Arial,sans-serif">
        <h1 style="font-size:28px;color:#063b2c;margin-bottom:10px">Tabela não encontrada</h1>
        <p style="color:#5e6875">${App.escape(error.message)}</p>
      </div>`;
      poster.style.position = "static";
      poster.style.transform = "none";
      poster.style.width = "auto";
    }
  }

  init();
})();
