/*
 * DEV ONLY — nunca é servido em produção (ver src/routes/dev.js).
 *
 * Injeta um dataset de pior caso na fronteira de dados (window.fetch), sem
 * tocar em markup nem CSS. O estado escolhido fica no ?data= da URL.
 */
(function () {
  "use strict";

  const STATES = [
    ["demo", "Demo data"],
    ["worst", "Worst case"],
    ["empty", "Empty"],
    ["one", "One"],
    ["many", "Many"]
  ];
  const state = new URLSearchParams(location.search).get("data") || "demo";
  const realFetch = window.fetch.bind(window);

  const DEMO_USER = {
    id: "00000000-0000-4000-8000-000000000000",
    name: "Aleksandra Wiśniewska-Kowalczyk",
    email: "bartholomew.fitzgerald@northwind-industries-holdings.example.com"
  };

  /* Limites reais do backend (src/routes/tables.js): título 80, subtítulo 80,
     parcela 60, vencimento 40, pix_name 80, pix_key 120, endereço 160,
     nome do participante 80 (mas o create em lote não aplica limite),
     observação 120. */
  const WORST = {
    title: "Churrasco de despedida do Gustavo — galera do escritório de São Paulo",
    subtitle: "Dezembro de 2026 — turma do terceirão e agregados",
    installment_label: "PARCELA ÚNICA DO CHURRASCO DE CONFRATERNIZAÇÃO DA EQUIPE",
    installment_due: "12/12/2026 até 23h59",
    pix_name: "Aleksandra Wiśniewska-Kowalczyk",
    pix_key: "bartholomew.fitzgerald@northwind-industries-holdings.example.com",
    location_address:
      "Rua Doutor Antônio Carlos de Abreu Sodré e Silva, 1284, bloco B, apartamento 121, Jardim Paulista, São Paulo — SP, 01415-002"
  };

  const NAMES = [
    "Aleksandra Wiśniewska-Kowalczyk",
    "bartholomew.fitzgerald@northwind-industries-holdings.example.com",
    "J",
    "🦊 Fox",
    "Đặng Thị Ngọc Hân",
    "Sam   Lee",
    "Konstantin Oberhauser-Wettstein",
    "Christopher Alexander Montgomery III",
    "Maria Aparecida dos Santos Oliveira de Albuquerque Nascimento e Silva Pereira da Costa"
  ];

  const NOTES = [
    "",
    "Vai levar 3 convidados e o cachorro. Chega depois das 20h.",
    "Pagou metade no pix do irmão, o resto semana que vem — combinado com a organizadora.",
    "Sem restrição alimentar.",
    ""
  ];

  function summarize(table) {
    const total = table.participants.length;
    const paid = table.participants.filter((p) => p.paid).length;
    return {
      total,
      paid,
      pending: total - paid,
      received_cents: paid * table.installment_cents,
      pending_cents: (total - paid) * table.installment_cents,
      goal_cents: table.total_goal_cents,
      received_goal_cents: paid * table.installment_cents
    };
  }

  function buffetItem(id, name, quantity, claims, extra = {}) {
    const claimed = claims.reduce((sum, claim) => sum + claim.quantity, 0);
    return {
      id,
      name,
      description: extra.description || "",
      quantity,
      category: extra.category || "",
      has_image: Boolean(extra.image_url),
      image_url: extra.image_url || "",
      claims,
      claimed,
      remaining: Math.max(0, quantity - claimed)
    };
  }

  function summarizeBuffet(buffet) {
    return buffet.reduce(
      (acc, item) => {
        acc.items += 1;
        acc.units += item.quantity;
        acc.claimed += item.claimed;
        return acc;
      },
      { items: 0, units: 0, claimed: 0 }
    );
  }

  function demoBuffet() {
    return [
      buffetItem("b1", "Peru de Natal", 1, [{ id: "c1", name: "Ana Souza", quantity: 1 }], {
        description: "Assado de 4 kg, já temperado.",
        image_url: "/buffet/peru.jpg",
        category: "principais"
      }),
      buffetItem("b2", "Refrigerante 2L", 4, [
        { id: "c2", name: "Bruno Lima", quantity: 2 },
        { id: "c3", name: "Carla Dias", quantity: 1 }
      ], { description: "Guaraná, Coca e afins.", image_url: "/buffet/bebidas.jpg", category: "bebidas" }),
      buffetItem("b3", "Salada de frutas", 2, [], {
        description: "Com mamão, banana e uva.",
        image_url: "/buffet/frutas.jpg",
        category: "sobremesas"
      }),
      buffetItem("b4", "Guardanapos", 1, [{ id: "c4", name: "Diego Alves", quantity: 1 }], {
        image_url: "/buffet/descartaveis.jpg",
        category: "outros"
      }),
      buffetItem("b5", "Arroz branco", 2, [], {
        description: "Serve umas 10 pessoas.",
        image_url: "/buffet/arroz.jpg",
        category: "acompanhamentos"
      }),
      buffetItem("b6", "Salpicão", 1, [], {
        description: "Com frango, milho e passas.",
        image_url: "/buffet/salpicao.jpg",
        category: "acompanhamentos"
      }),
      buffetItem("b7", "Salada de maionese", 1, [], {
        description: "Batata, cenoura e ovos.",
        image_url: "/buffet/maionese.jpg",
        category: "acompanhamentos"
      }),
      buffetItem("b8", "Farofa", 1, [], {
        description: "Com bacon e cebola.",
        image_url: "/buffet/farofa.jpg",
        category: "acompanhamentos"
      }),
      buffetItem("b9", "Mousse de maracujá", 1, [], {
        description: "Bem gelada, com sementes.",
        image_url: "/buffet/mousse-maracuja.jpg",
        category: "sobremesas"
      })
    ];
  }

  function worstBuffet() {
    const longClaim = {
      id: "c9",
      name: "Maria Aparecida dos Santos Oliveira de Albuquerque Nascimento e Silva Pereira da Costa",
      quantity: 97
    };
    return [
      buffetItem(
        "b1",
        "Peru de Natal recheado com farofa de castanhas e frutas secas — receita da vó da organizadora",
        99,
        [longClaim],
        {
          description:
            "Assado de 12 kg, já temperado e pronto para servir. Precisa de uma assadeira grande e alguém para buscar na padaria do bairro antes das 18h.",
          image_url: "/buffet/peru.jpg",
          category: "principais"
        }
      ),
      buffetItem("b2", "Refrigerante", 3, [], { description: "Qualquer sabor.", image_url: "/buffet/bebidas.jpg", category: "bebidas" }),
      buffetItem("b3", "Gelo", 1, [{ id: "c10", name: "🦊 Fox", quantity: 1 }], { image_url: "/buffet/gelo.jpg", category: "outros" }),
      buffetItem("b4", "Copo descartável", 10, [
        { id: "c11", name: "Đặng Thị Ngọc Hân", quantity: 4 },
        { id: "c12", name: "J", quantity: 6 }
      ], { image_url: "/buffet/descartaveis.jpg", category: "outros" }),
      buffetItem("b5", "Arroz com feijão", 4, [], {
        description: "Panela grande, por favor.",
        image_url: "/buffet/arroz.jpg",
        category: "acompanhamentos"
      }),
      buffetItem("b6", "Pudim de leite", 2, [{ id: "c13", name: "Ana Souza", quantity: 1 }], {
        image_url: "/buffet/doces.jpg",
        category: "sobremesas"
      })
    ];
  }

  function posterTable() {
    const base = {
      id: "00000000-0000-4000-8000-000000000001",
      slug: "churrasco-de-despedida-do-gustavo-galera-do-escritorio-de-sao-paulo",
      title: WORST.title,
      subtitle: WORST.subtitle,
      installment_label: WORST.installment_label,
      installment_due: WORST.installment_due,
      installment_cents: 123456789,
      total_goal_cents: 0,
      pix_name: WORST.pix_name,
      pix_key: WORST.pix_key,
      header_image: "",
      allow_public_edit: true,
      location_address: WORST.location_address,
      location_url: "https://www.google.com/maps/place/Parque+Ibirapuera/@-23.5874162,-46.6576341,15z",
      images: [
        { id: "i1", url: "/og-default.png", position: 0 },
        { id: "i2", url: "/icons/icon-512.png", position: 1 },
        { id: "i3", url: "/og-default.png", position: 2 }
      ]
    };

    let participants = [];
    let buffet = [];
    if (state === "worst") {
      participants = NAMES.map((name, i) => ({
        id: `p${i}`,
        name,
        paid: i % 3 === 0,
        note: NOTES[i % NOTES.length],
        position: i
      }));
      buffet = worstBuffet();
    } else if (state === "one") {
      participants = [{ id: "p0", name: "Jo", paid: false, note: "", position: 0 }];
      buffet = [buffetItem("b1", "Gelo", 1, [], { description: "Um saco de 5 kg.", image_url: "/buffet/gelo.jpg", category: "outros" })];
    } else if (state === "many") {
      const pool = [
        "Maria Silva", "João Pereira", "Ana Beatriz Souza", "Carlos Eduardo Lima",
        "Fernanda Rodrigues", "Rafael Almeida", "Juliana Costa", "Pedro Henrique Santos",
        "Camila Ferreira", "Lucas Martins", "Patrícia Nogueira", "Thiago Barbosa"
      ];
      participants = Array.from({ length: 120 }, (_, i) => ({
        id: `p${i}`,
        name: pool[i % pool.length],
        paid: i % 2 === 0,
        note: i % 7 === 0 ? "Vai levar um convidado." : "",
        position: i
      }));
      buffet = Array.from({ length: 18 }, (_, i) => {
        const images = [
          "/buffet/carne.jpg", "/buffet/linguica.jpg", "/buffet/frango.jpg", "/buffet/salada.jpg",
          "/buffet/arroz.jpg", "/buffet/massa.jpg", "/buffet/paes.jpg", "/buffet/doces.jpg",
          "/buffet/bebidas.jpg", "/buffet/cerveja.jpg", "/buffet/frutas.jpg", "/buffet/frios.jpg"
        ];
        const categories = ["principais", "acompanhamentos", "sobremesas", "bebidas", "outros"];
        return buffetItem(
          `b${i}`,
          `Item do buffet ${i + 1} — ${pool[i % pool.length]}`,
          4,
          i % 3 === 0 ? [{ id: `c${i}`, name: pool[(i + 2) % pool.length], quantity: 1 }] : [],
          {
            description: "Descrição curta do item para testar o card.",
            image_url: images[i % images.length],
            category: categories[i % categories.length]
          }
        );
      });
    } else if (state === "empty") {
      participants = [];
      base.title = "Vaquinha recém-criada";
      base.subtitle = "";
      base.installment_label = "1ª PARCELA";
      base.installment_due = "";
      base.installment_cents = 5000;
      base.pix_name = "";
      base.pix_key = "";
      base.location_address = "";
      base.location_url = "";
      base.images = [];
    } else if (state === "demo") {
      participants = [
        { id: "p0", name: "Ana Souza", paid: true, note: "", position: 0 },
        { id: "p1", name: "Bruno Lima", paid: true, note: "Sem lactose", position: 1 },
        { id: "p2", name: "Carla Dias", paid: false, note: "", position: 2 },
        { id: "p3", name: "Diego Alves", paid: false, note: "", position: 3 }
      ];
      buffet = demoBuffet();
      base.title = "Churrasco de fim de ano";
      base.subtitle = "Dezembro de 2026";
      base.installment_label = "1ª PARCELA";
      base.installment_due = "12/12/2026";
      base.installment_cents = 5000;
      base.pix_name = "Ana Souza";
      base.pix_key = "ana@example.com";
      base.header_image = "/og-default.png";
      base.location_address = "";
      base.location_url = "";
      base.images = [];
    }

    const table = { ...base, participants, buffet };
    table.summary = summarize(table);
    table.buffet_summary = summarizeBuffet(buffet);
    return table;
  }

  function dashboardTable(overrides) {
    const participants = overrides.total_participants || 0;
    const paid = overrides.paid_participants || 0;
    return {
      id: overrides.id,
      slug: overrides.slug || overrides.id,
      title: overrides.title,
      subtitle: overrides.subtitle || "",
      installment_label: overrides.installment_label || "1ª PARCELA",
      installment_due: overrides.installment_due || "",
      installment_cents: overrides.installment_cents || 5000,
      total_goal_cents: 0,
      pix_name: overrides.pix_name || "",
      pix_key: overrides.pix_key || "",
      header_image: overrides.header_image || "",
      location_address: "",
      location_url: "",
      allow_public_edit: true,
      total_participants: String(participants),
      paid_participants: String(paid),
      visits: overrides.visits || 0,
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z"
    };
  }

  function dashboardTables() {
    if (state === "empty") return [];
    if (state === "one") {
      return [dashboardTable({ id: "t1", title: "Churrasco de fim de ano", total_participants: 1, paid_participants: 0, visits: 1 })];
    }
    if (state === "many") {
      return Array.from({ length: 40 }, (_, i) =>
        dashboardTable({
          id: `t${i}`,
          slug: `vaquinha-${i + 1}`,
          title: `Vaquinha ${i + 1} — turma do ${i % 2 ? "terceirão" : "escritório"}`,
          subtitle: "Dezembro de 2026",
          total_participants: 30 + i,
          paid_participants: i % 30,
          visits: i * 137
        })
      );
    }
    if (state === "worst") {
      return [
        dashboardTable({
          id: "t1",
          slug: "churrasco-de-despedida-do-gustavo-galera-do-escritorio-de-sao-paulo",
          title: WORST.title,
          subtitle: WORST.subtitle,
          installment_label: WORST.installment_label,
          installment_due: WORST.installment_due,
          total_participants: 1,
          paid_participants: 0,
          visits: 1,
          header_image: "/og-default.png"
        }),
        dashboardTable({
          id: "t2",
          slug: "vaquinha-vazia",
          title: "Vaquinha recém-criada",
          subtitle: "",
          total_participants: 0,
          paid_participants: 0,
          visits: 0
        }),
        dashboardTable({
          id: "t3",
          slug: "vaquinha-gigante",
          title: "Vaquinha da família inteira",
          subtitle: "Natal 2026",
          total_participants: 1284,
          paid_participants: 1284,
          visits: 1234567
        }),
        dashboardTable({
          id: "t4",
          slug: "vaquinha-sem-titulo-curto",
          title: "Presente da equipe de plataforma e infraestrutura para a chefe",
          subtitle: "Vaquinha coletiva do time inteiro, com contribuição de todo mundo",
          installment_due: "31 de dezembro de 2026, até 23h59",
          total_participants: 7,
          paid_participants: 7,
          visits: 89
        })
      ];
    }
    return [
      dashboardTable({
        id: "t1",
        slug: "churrasco-de-fim-de-ano",
        title: "Churrasco de fim de ano",
        subtitle: "Dezembro de 2026",
        installment_due: "12/12/2026",
        total_participants: 12,
        paid_participants: 7,
        visits: 34
      }),
      dashboardTable({
        id: "t2",
        slug: "presente-da-equipe",
        title: "Presente da equipe",
        subtitle: "",
        total_participants: 6,
        paid_participants: 6,
        visits: 12
      })
    ];
  }

  function json(payload) {
    return Promise.resolve(
      new Response(JSON.stringify(payload), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      })
    );
  }

  const poster = posterTable();
  const tables = dashboardTables();

  window.fetch = function (input, init) {
    const raw = typeof input === "string" ? input : input && input.url;
    let path = raw || "";
    try { path = new URL(raw, location.origin).pathname; } catch { /* mantém */ }

    if (path.startsWith("/api/public/")) {
      const method = (init && init.method) || "GET";
      let body = {};
      try { body = init && init.body ? JSON.parse(init.body) : {}; } catch { /* ignora */ }
      let claim = null;

      if (path.endsWith("/toggle")) {
        const participant = poster.participants.find((p) => p.id === body.participantId);
        if (participant) participant.paid = !participant.paid;
        poster.summary = summarize(poster);
      } else if (method === "POST" && /\/buffet\/[^/]+\/claim$/.test(path)) {
        const itemId = path.split("/").slice(-2)[0];
        const item = (poster.buffet || []).find((entry) => entry.id === itemId);
        if (item && item.remaining > 0) {
          const quantity = Math.min(item.remaining, Math.max(1, Math.round(Number(body.quantity) || 1)));
          claim = { id: `c${Date.now()}`, name: body.name || "Convidado", quantity, token: "dev-token" };
          item.claims.push(claim);
          item.claimed += quantity;
          item.remaining = Math.max(0, item.quantity - item.claimed);
          poster.buffet_summary = summarizeBuffet(poster.buffet);
        }
      } else if (method === "DELETE" && /\/buffet\/claims\/[^/]+$/.test(path)) {
        const claimId = path.split("/").pop();
        for (const item of poster.buffet || []) {
          const index = item.claims.findIndex((entry) => entry.id === claimId);
          if (index < 0) continue;
          item.claimed -= item.claims[index].quantity;
          item.claims.splice(index, 1);
          item.remaining = Math.max(0, item.quantity - item.claimed);
          poster.buffet_summary = summarizeBuffet(poster.buffet);
          break;
        }
      }
      return json({ table: poster, claim });
    }
    if (path === "/api/auth/me") return json({ user: DEMO_USER });
    if (path === "/api/tables") return json({ tables });
    if (/^\/api\/tables\/[^/]+$/.test(path)) return json({ table: poster });
    if (/^\/api\/tables\/[^/]+\/participants/.test(path)) {
      const method = (init && init.method) || "GET";
      if (method === "POST") {
        let body = {};
        try { body = JSON.parse(init.body || "{}"); } catch { /* ignora */ }
        const participant = { id: `p${Date.now()}`, name: body.name || "", paid: false, note: "", position: poster.participants.length };
        poster.participants.push(participant);
        poster.summary = summarize(poster);
        return json({ participant });
      }
      if (method === "PUT") {
        let body = {};
        try { body = JSON.parse(init.body || "{}"); } catch { /* ignora */ }
        const id = path.split("/").pop();
        const participant = poster.participants.find((p) => p.id === id);
        if (participant) Object.assign(participant, body);
        poster.summary = summarize(poster);
        return json({ participant });
      }
      if (method === "DELETE") {
        const id = path.split("/").pop();
        poster.participants = poster.participants.filter((p) => p.id !== id);
        poster.summary = summarize(poster);
        return json({ ok: true });
      }
      return json({ participants: poster.participants });
    }
    if (/^\/api\/tables\/[^/]+\/buffet\/claims\/[^/]+$/.test(path)) {
      const claimId = path.split("/").pop();
      for (const item of poster.buffet || []) {
        const index = item.claims.findIndex((entry) => entry.id === claimId);
        if (index < 0) continue;
        item.claimed -= item.claims[index].quantity;
        item.claims.splice(index, 1);
        item.remaining = Math.max(0, item.quantity - item.claimed);
        break;
      }
      poster.buffet_summary = summarizeBuffet(poster.buffet);
      return json({ buffet: poster.buffet });
    }
    if (/^\/api\/tables\/[^/]+\/buffet\/[^/]+$/.test(path)) {
      const method = (init && init.method) || "GET";
      const itemId = path.split("/").pop();
      const index = (poster.buffet || []).findIndex((entry) => entry.id === itemId);
      if (method === "DELETE" && index >= 0) {
        poster.buffet.splice(index, 1);
        poster.buffet_summary = summarizeBuffet(poster.buffet);
      }
      if (method === "PUT" && index >= 0) {
        let body = {};
        try { body = JSON.parse(init.body || "{}"); } catch { /* ignora */ }
        const item = poster.buffet[index];
        if (body.name !== undefined) item.name = body.name;
        if (body.description !== undefined) item.description = body.description;
        if (body.quantity !== undefined) {
          item.quantity = Math.max(item.claimed, Math.round(Number(body.quantity) || 1));
          item.remaining = Math.max(0, item.quantity - item.claimed);
        }
        if (body.image !== undefined) {
          item.has_image = Boolean(body.image);
          item.image_url = body.image || "";
        }
        if (body.category !== undefined) item.category = body.category;
        poster.buffet_summary = summarizeBuffet(poster.buffet);
      }
      return json({ buffet: poster.buffet });
    }
    if (/^\/api\/tables\/[^/]+\/buffet$/.test(path)) {
      const method = (init && init.method) || "GET";
      if (method === "POST") {
        let body = {};
        try { body = JSON.parse(init.body || "{}"); } catch { /* ignora */ }
        const item = buffetItem(`b${Date.now()}`, body.name || "Novo item", Math.max(1, Math.round(Number(body.quantity) || 1)), [], {
          description: body.description || "",
          image_url: body.image || "",
          category: body.category || ""
        });
        poster.buffet.push(item);
        poster.buffet_summary = summarizeBuffet(poster.buffet);
      }
      return json({ buffet: poster.buffet });
    }
    if (path === "/api/settings") {
      return json({
        settings: {
          model: "",
          base_url: "",
          has_key: false,
          masked_key: "",
          crm: { enabled: false, status: "disabled", send_image: true, has_secret: false, masked_secret: "" }
        }
      });
    }
    return realFetch(input, init);
  };

  function mountToggle() {
    const bar = document.createElement("div");
    bar.setAttribute("data-dev-only", "break-ui");
    bar.style.cssText = [
      "position:fixed", "left:50%", "bottom:16px", "transform:translateX(-50%)",
      "z-index:9999", "display:flex", "gap:2px", "padding:4px",
      "background:#e5e7eb", "border-radius:10px", "box-shadow:0 6px 20px #0003",
      "font:600 12px/1 -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif"
    ].join(";");

    for (const [value, label] of STATES) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.style.cssText = [
        "border:0", "border-radius:7px", "padding:7px 10px", "cursor:pointer",
        value === state
          ? "background:#fff;color:#111;box-shadow:0 1px 3px #0002"
          : "background:transparent;color:#4b5563"
      ].join(";");
      button.addEventListener("click", () => {
        const url = new URL(location.href);
        url.searchParams.set("data", value);
        location.href = url.toString();
      });
      bar.appendChild(button);
    }
    document.body.appendChild(bar);
  }

  function autoOpen() {
    const target = new URLSearchParams(location.search).get("open");
    if (!target) return;
    const selector = target === "settings" ? "#settings-button"
      : target === "create" ? "#new-table"
      : '[data-action="edit"]';
    let tries = 0;
    const timer = setInterval(() => {
      const el = document.querySelector(selector);
      if (!el && tries++ < 100) return;
      clearInterval(timer);
      if (el) el.click();
    }, 50);
  }

  function boot() {
    mountToggle();
    autoOpen();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
