(function () {
  const slug = decodeURIComponent((location.pathname.split("/").filter(Boolean)[1] || ""));
  const tbody = document.getElementById("participants");
  const poster = document.querySelector(".poster");
  const printButton = document.getElementById("print-button");
  const heroBg = document.getElementById("hero-bg");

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
  const buffetGrid = document.getElementById("buffet-grid");
  const buffetProgress = document.getElementById("buffet-progress");
  const buffetKey = `contribua-buffet:${slug}`;

  let table = null;
  let images = [];
  let slideIndex = 0;
  let slideTimer = null;
  let lightboxIndex = 0;
  let buffetOpenForm = "";
  let buffetBusy = false;

  function setText(id, value) {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  }

  function render() {
    const { installment_cents: cents, summary, participants } = table;
    const totalCents = participants.length * cents;

    document.title = `${table.title} — pagamentos`;
    setText("poster-title", table.title);
    setText("poster-subtitle", table.subtitle);

    heroBg.style.backgroundImage = table.header_image ? `url("${table.header_image}")` : "";
    setText("installment-label-th", table.installment_label);
    setText("installment-due-th", table.installment_due);
    setText("installment-label-card", table.installment_label);
    setText("installment-due", table.installment_due);
    setText("installment-total", App.money(totalCents));
    setText("person-amount", App.money(cents));
    setText("paid-count", summary.paid);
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

    const hasNotes = participants.some((p) => Boolean(p.note && p.note.trim()));
    const noteHeader = document.getElementById("note-th");
    if (noteHeader) noteHeader.hidden = !hasNotes;

    tbody.innerHTML = "";
    participants.forEach((p, index) => {
      const tr = document.createElement("tr");
      if (hasNotes && p.note && p.note.trim()) tr.className = "has-note";
      tr.innerHTML = `
        <td data-label="#">${index + 1}</td>
        <td class="participant-name" data-label="Participante"></td>
        <td data-label="${App.escape(table.installment_label || "Parcela")}">${App.money(cents)}</td>
        <td data-label="Status">
          <button type="button" class="status-toggle ${p.paid ? "paid" : "pending"}"
            aria-pressed="${p.paid}" ${table.allow_public_edit ? "" : "disabled"}>
            ${p.paid ? "Pago" : "Não pago"}
          </button>
        </td>
        <td class="participant-note" data-label="Observação" ${hasNotes ? "" : "hidden"}></td>`;
      tr.querySelector(".participant-name").textContent = p.name;
      tr.querySelector(".participant-note").textContent = p.note || "";
      tr.querySelector("button").addEventListener("click", () => toggle(p.id));
      tbody.appendChild(tr);
    });
  }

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
      document.body.classList.remove("has-place");
      return;
    }
    placeSection.hidden = false;
    document.body.classList.add("has-place");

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

  function readBuffetMemory() {
    try {
      const raw = JSON.parse(localStorage.getItem(buffetKey) || "{}");
      return {
        name: typeof raw.name === "string" ? raw.name : "",
        claims: Array.isArray(raw.claims)
          ? raw.claims.filter((claim) => claim && typeof claim.id === "string" && typeof claim.token === "string")
          : []
      };
    } catch {
      return { name: "", claims: [] };
    }
  }

  function writeBuffetMemory(patch) {
    const memory = { ...readBuffetMemory(), ...patch };
    try {
      localStorage.setItem(buffetKey, JSON.stringify(memory));
    } catch {
      /* sem localStorage: a reserva continua válida, só não fica lembrada */
    }
  }

  function buffetAction(item, mineClaims) {
    if (!table.allow_public_edit) return "";
    if (buffetOpenForm === item.id) {
      const remembered = App.escape(readBuffetMemory().name);
      return `
        <form class="buffet-claim-form" data-item="${item.id}">
          <input name="name" type="text" maxlength="80" placeholder="Seu nome" autocomplete="name" value="${remembered}" aria-label="Seu nome">
          ${item.quantity > 1 ? `
            <div class="buffet-claim-qty">
              <span>Quantas unidades?</span>
              <input name="quantity" type="number" min="1" max="${item.remaining}" step="1" value="1" inputmode="numeric" aria-label="Quantidade de unidades">
            </div>` : ""}
          <div class="buffet-claim-form-actions">
            <button type="button" class="buffet-secondary" data-action="close">Cancelar</button>
            <button type="submit" class="buffet-primary" ${buffetBusy ? "disabled" : ""}>Confirmar</button>
          </div>
        </form>`;
    }
    if (item.remaining > 0) {
      return `<button class="buffet-claim-button" type="button" data-action="open">${mineClaims.length ? "Reservar mais" : "Vou levar"}</button>`;
    }
    return `<button class="buffet-claim-button" type="button" disabled>Já reservado</button>`;
  }

  function buffetCard(item, mineIds) {
    const card = document.createElement("article");
    card.className = "buffet-card";
    card.dataset.item = item.id;

    const pct = item.quantity > 0 ? Math.min(100, Math.round((item.claimed / item.quantity) * 100)) : 0;
    const mineClaims = item.claims.filter((claim) => mineIds.has(claim.id));
    const media = item.image_url
      ? `<img src="${App.escape(item.image_url)}" alt="" loading="lazy">`
      : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"></rect><circle cx="9" cy="10" r="1.6"></circle><path d="m4 17 5-4 4 3 3-2 4 3"></path></svg>`;

    const claims = item.claims.length
      ? `<ul class="buffet-claims">${item.claims.map((claim) => {
          const isMine = mineIds.has(claim.id);
          return `<li class="${isMine ? "is-mine" : ""}">
            <span>${App.escape(claim.name)}</span>${claim.quantity > 1 ? `<b>×${claim.quantity}</b>` : ""}
            ${isMine && table.allow_public_edit ? `<button type="button" data-action="remove-claim" data-claim="${claim.id}"
              aria-label="Cancelar reserva de ${App.escape(claim.name)}" title="Cancelar reserva">×</button>` : ""}
          </li>`;
        }).join("")}</ul>`
      : `<span class="buffet-note">Ninguém reservou ainda.</span>`;

    card.innerHTML = `
      <div class="buffet-media">${media}</div>
      <div class="buffet-body">
        <div class="buffet-title-row">
          <h3>${App.escape(item.name)}</h3>
          <span class="buffet-badge${item.remaining === 0 ? " is-full" : ""}">${item.claimed} de ${item.quantity}</span>
        </div>
        ${item.description ? `<p class="buffet-desc">${App.escape(item.description)}</p>` : ""}
        <div class="buffet-bar" role="progressbar" aria-label="${App.escape(item.name)} reservado" aria-valuemin="0" aria-valuemax="${item.quantity}" aria-valuenow="${item.claimed}"><span style="width:${pct}%"></span></div>
        ${claims}
        ${buffetAction(item, mineClaims)}
      </div>`;
    return card;
  }

  function renderBuffet() {
    const items = Array.isArray(table.buffet) ? table.buffet : [];
    if (!items.length) {
      buffetSection.hidden = true;
      return;
    }
    buffetSection.hidden = false;

    const units = items.reduce((sum, item) => sum + item.quantity, 0);
    const claimed = items.reduce((sum, item) => sum + item.claimed, 0);
    buffetProgress.textContent = `${claimed} de ${units} reservados`;

    const mineIds = new Set(readBuffetMemory().claims.map((claim) => claim.id));
    buffetGrid.innerHTML = "";
    items.forEach((item) => buffetGrid.appendChild(buffetCard(item, mineIds)));

    if (buffetOpenForm) {
      const input = buffetGrid.querySelector(`[data-item="${buffetOpenForm}"] input[name="name"]`);
      if (input) input.focus();
    }
  }

  buffetGrid.addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const card = button.closest(".buffet-card");
    const item = card ? (table.buffet || []).find((entry) => entry.id === card.dataset.item) : null;
    if (!item) return;

    if (button.dataset.action === "open") {
      buffetOpenForm = item.id;
      renderBuffet();
      return;
    }

    if (button.dataset.action === "close") {
      buffetOpenForm = "";
      renderBuffet();
      return;
    }

    if (button.dataset.action === "remove-claim") {
      const claimId = button.dataset.claim;
      const claim = item.claims.find((entry) => entry.id === claimId);
      if (!claim) return;
      const ok = await App.confirm("A reserva será removida e outra pessoa poderá levar este item.", {
        title: "Cancelar reserva?",
        confirmLabel: "Cancelar reserva",
        danger: true
      });
      if (!ok) return;
      const memory = readBuffetMemory();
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
        writeBuffetMemory({ claims: memory.claims.filter((entry) => entry.id !== claimId) });
        table = updated;
        renderBuffet();
        App.toast("Reserva cancelada.");
      } catch (error) {
        App.toast(error.message);
        button.disabled = false;
      }
    }
  });

  buffetGrid.addEventListener("submit", async (event) => {
    const form = event.target.closest(".buffet-claim-form");
    if (!form) return;
    event.preventDefault();
    if (buffetBusy) return;

    const item = (table.buffet || []).find((entry) => entry.id === form.dataset.item);
    if (!item) return;

    const nameInput = form.querySelector('input[name="name"]');
    const name = nameInput.value.trim();
    if (!name) {
      App.toast("Escreva seu nome para reservar.");
      nameInput.focus();
      return;
    }
    const quantityInput = form.querySelector('input[name="quantity"]');
    const quantity = quantityInput
      ? Math.min(item.remaining, Math.max(1, Math.round(Number(quantityInput.value) || 1)))
      : 1;

    const submit = form.querySelector('button[type="submit"]');
    buffetBusy = true;
    submit.disabled = true;
    submit.textContent = "Reservando...";
    try {
      const { claim, table: updated } = await App.api(`/api/public/${slug}/buffet/${item.id}/claim`, {
        method: "POST",
        body: { name, quantity }
      });
      const memory = readBuffetMemory();
      writeBuffetMemory({ name, claims: [...memory.claims, { id: claim.id, token: claim.token }] });
      table = updated;
      buffetOpenForm = "";
      renderBuffet();
      App.toast("Reserva feita! Obrigado.");
    } catch (error) {
      App.toast(error.message);
      submit.disabled = false;
      submit.textContent = "Confirmar";
    } finally {
      buffetBusy = false;
    }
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

  function fitPoster() {
    const stage = document.querySelector(".poster-stage");
    if (window.innerWidth <= 820) {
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
    printButton.disabled = true;
    try {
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
      const blob = await new Promise((r) => canvas.toBlob(r, "image/png"));
      if (!blob) throw new Error("falha");
      await shareOrDownload(blob);
    } catch {
      App.toast("Não foi possível gerar a imagem.");
    } finally {
      poster.style.transform = previousTransform;
      poster.style.position = previousPosition;
      printButton.disabled = false;
    }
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
