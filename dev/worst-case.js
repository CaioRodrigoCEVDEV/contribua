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
    const list = table.participants;
    const total = list.length;
    const activeList = list.filter((p) => (p.participation_status || "active") === "active");
    const active = activeList.length;
    const withdrawn = total - active;
    const paidAll = list.filter((p) => p.paid).length;
    const activePaid = activeList.filter((p) => p.paid).length;
    const activePendingList = activeList.filter((p) => !p.paid);
    const activePending = activePendingList.length;
    const installment = table.installment_cents;
    const goal = table.total_goal_cents > 0 ? table.total_goal_cents : total * installment;
    const received = list.reduce((sum, participant) => {
      if (!participant.paid) return sum;
      const stored = participant.paid_cents;
      return sum + (stored === null || stored === undefined ? installment : stored);
    }, 0);
    const pendingCents = Math.max(0, goal - received);
    const perParticipant = activePending > 0 ? Math.ceil(pendingCents / activePending) : 0;
    return {
      total,
      active,
      withdrawn,
      paid: activePaid,
      pending: activePending,
      paid_all: paidAll,
      active_paid: activePaid,
      active_pending: activePending,
      withdrawn_paid: list.filter((p) => !((p.participation_status || "active") === "active") && p.paid).length,
      withdrawn_pending: list.filter((p) => !((p.participation_status || "active") === "active") && !p.paid).length,
      installment_cents: installment,
      goal_cents: goal,
      total_goal_cents: table.total_goal_cents,
      received_cents: received,
      pending_cents: pendingCents,
      surplus_cents: Math.max(0, received - goal),
      has_active_pending: activePending > 0,
      is_complete: total > 0 && activePending === 0 && pendingCents === 0,
      share_base_cents: perParticipant,
      share_remainder_cents: 0,
      per_participant_cents: perParticipant,
      distribution_total_cents: perParticipant * activePending,
      rounding_cents: perParticipant * activePending - pendingCents,
      distribution: activePendingList.map((p) => ({
        id: p.id,
        amount_cents: perParticipant
      }))
    };
  }

  function buffetItem(id, name, claims, extra = {}) {
    return {
      id,
      name,
      description: extra.description || "",
      category: extra.category || "",
      has_image: Boolean(extra.image_url),
      image_url: extra.image_url || "",
      claims: claims.map((claim) => ({
        id: claim.id,
        participant_id: claim.participant_id || null,
        name: claim.name
      })),
      claimants: claims.length
    };
  }

  function summarizeBuffet(buffet) {
    return buffet.reduce(
      (acc, item) => {
        acc.items += 1;
        acc.claimants += item.claimants || 0;
        if (item.claimants) acc.covered += 1;
        return acc;
      },
      { items: 0, covered: 0, claimants: 0 }
    );
  }

  function demoBuffet() {
    return [
      buffetItem("b1", "Peru de Natal", [{ id: "c1", name: "Ana Souza" }], {
        description: "Assado de 4 kg, já temperado.",
        image_url: "/buffet/peru.jpg",
        category: "principais"
      }),
      buffetItem("b2", "Refrigerante 2L", [
        { id: "c2", name: "Bruno Lima" },
        { id: "c3", name: "Carla Dias" }
      ], { description: "Guaraná, Coca e afins.", image_url: "/buffet/bebidas.jpg", category: "bebidas" }),
      buffetItem("b3", "Salada de frutas", [], {
        description: "Com mamão, banana e uva.",
        image_url: "/buffet/frutas.jpg",
        category: "sobremesas"
      }),
      buffetItem("b4", "Guardanapos", [{ id: "c4", name: "Diego Alves" }], {
        image_url: "/buffet/descartaveis.jpg",
        category: "outros"
      }),
      buffetItem("b5", "Arroz branco", [], {
        description: "Serve umas 10 pessoas.",
        image_url: "/buffet/arroz.jpg",
        category: "acompanhamentos"
      }),
      buffetItem("b6", "Salpicão", [], {
        description: "Com frango, milho e passas.",
        image_url: "/buffet/salpicao.jpg",
        category: "acompanhamentos"
      }),
      buffetItem("b7", "Salada de maionese", [], {
        description: "Batata, cenoura e ovos.",
        image_url: "/buffet/maionese.jpg",
        category: "acompanhamentos"
      }),
      buffetItem("b8", "Farofa", [], {
        description: "Com bacon e cebola.",
        image_url: "/buffet/farofa.jpg",
        category: "acompanhamentos"
      }),
      buffetItem("b9", "Mousse de maracujá", [], {
        description: "Bem gelada, com sementes.",
        image_url: "/buffet/mousse-maracuja.jpg",
        category: "sobremesas"
      })
    ];
  }

  function worstBuffet() {
    const longClaim = {
      id: "c9",
      name: "Maria Aparecida dos Santos Oliveira de Albuquerque Nascimento e Silva Pereira da Costa"
    };
    return [
      buffetItem(
        "b1",
        "Peru de Natal recheado com farofa de castanhas e frutas secas — receita da vó da organizadora",
        [longClaim],
        {
          description:
            "Assado de 12 kg, já temperado e pronto para servir. Precisa de uma assadeira grande e alguém para buscar na padaria do bairro antes das 18h.",
          image_url: "/buffet/peru.jpg",
          category: "principais"
        }
      ),
      buffetItem("b2", "Refrigerante", [], { description: "Qualquer sabor.", image_url: "/buffet/bebidas.jpg", category: "bebidas" }),
      buffetItem("b3", "Gelo", [{ id: "c10", name: "🦊 Fox" }], { image_url: "/buffet/gelo.jpg", category: "outros" }),
      buffetItem("b4", "Copo descartável", [
        { id: "c11", name: "Đặng Thị Ngọc Hân" },
        { id: "c12", name: "J" }
      ], { image_url: "/buffet/descartaveis.jpg", category: "outros" }),
      buffetItem("b5", "Arroz com feijão", [], {
        description: "Panela grande, por favor.",
        image_url: "/buffet/arroz.jpg",
        category: "acompanhamentos"
      }),
      buffetItem("b6", "Pudim de leite", [{ id: "c13", name: "Ana Souza" }], {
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
      buffet = [buffetItem("b1", "Gelo", [], { description: "Um saco de 5 kg.", image_url: "/buffet/gelo.jpg", category: "outros" })];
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
          i % 3 === 0 ? [{ id: `c${i}`, name: pool[(i + 2) % pool.length] }] : [],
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

  function notificationSettings() {
    const reminderDays = state === "one" ? [3] : [7, 5, 3, 2, 1, 0];
    return {
      enabled: state !== "empty",
      paused: false,
      status: state === "empty" ? "disabled" : "active",
      schedule_mode: "rotation",
      frequency: "daily",
      weekdays: [0, 1, 2, 3, 4, 5, 6],
      fixed_periods: ["manha", "tarde", "noite"],
      times: { manha: "09:00", tarde: "14:00", noite: "19:00" },
      reminder_days: reminderDays,
      timezone: "America/Sao_Paulo",
      rotation_anchor_date: null,
      last_run_at: "2026-12-01T12:00:00.000Z"
    };
  }

  function notificationSummary() {
    const summary = poster.summary || {};
    return {
      total: summary.total || 0,
      active: summary.active || 0,
      withdrawn: summary.withdrawn || 0,
      paid: summary.active_paid || 0,
      pending: summary.active_pending || 0,
      received_cents: summary.received_cents || 0,
      pending_cents: summary.pending_cents || 0,
      per_participant_cents: summary.per_participant_cents || 0,
      is_complete: Boolean(summary.is_complete)
    };
  }

  function notificationPreviewMessage(stageLabel) {
    const title = poster.title || "nosso evento";
    const message = [
      "🌞 Bom dia, pessoal!",
      "",
      `${stageLabel}: faltam poucos dias para o vencimento das contribuições de ${title}. Quem ainda não acertou, já pode se organizar! 😁`,
      "",
      `💰 PIX: ${poster.pix_key || "chave@exemplo.com"}`,
      `👤 Recebedor: ${poster.pix_name || "Recebedor"}`,
      "",
      "🔗 Acompanhe o evento:",
      `https://contribua.example.com/t/${poster.slug}`
    ].join("\n");
    if (state === "worst") {
      return `${message}\n\nMensagem de pior caso com um complemento longo para verificar a quebra de linha em telas pequenas, com URL longa e texto em outra língua: Đặng Thị Ngọc Hân — bartholomew.fitzgerald@northwind-industries-holdings.example.com`;
    }
    return message;
  }

  function notificationPreview() {
    const days = notificationSettings().reminder_days;
    const labels = days.map((day) => (day === 0 ? "No dia do vencimento" : `${day} ${day === 1 ? "dia" : "dias"} antes`));
    const previews = labels.map((label, index) => ({
      stage: days[index] === 0 ? "due" : `${days[index]}d`,
      stage_label: label,
      days_until: days[index],
      period: ["manha", "tarde", "noite"][index % 3],
      period_label: ["Manhã", "Tarde", "Noite"][index % 3],
      message: notificationPreviewMessage(label),
      message_source: "preview"
    }));
    previews.push({
      stage: "overdue",
      stage_label: "Após o vencimento",
      days_until: -1,
      period: "manha",
      period_label: "Manhã",
      message: notificationPreviewMessage("Após o vencimento"),
      message_source: "preview"
    });
    return {
      previews,
      unavailable_reason: state === "empty"
        ? "Não há participantes ativos pendentes. Nenhuma cobrança será enviada."
        : ""
    };
  }

  function notificationState() {
    const summary = notificationSummary();
    return {
      settings: notificationSettings(),
      table: {
        id: poster.id,
        slug: poster.slug,
        title: poster.title,
        subtitle: poster.subtitle,
        event_status: "active"
      },
      due: {
        valid: true,
        date: "2026-12-12",
        date_br: "12/12/2026",
        days_until: 7,
        countdown: "Faltam 7 dias",
        stage: "7d",
        stage_label: "7 dias antes"
      },
      summary,
      next_run: {
        date: "2026-12-05",
        date_br: "05/12/2026",
        time: "09:00",
        period: "manha",
        period_label: "Manhã",
        stage: "7d",
        stage_label: "7 dias antes",
        days_until: 7
      },
      crm: { enabled: true, configured: true, status: "ready" },
      last_delivery: {
        id: "d1",
        scheduled_date: "2026-12-04",
        period: "manha",
        period_label: "Manhã",
        stage: "7d",
        stage_label: "7 dias antes",
        status: state === "worst" ? "failed" : "sent",
        message: notificationPreviewMessage("7 dias antes"),
        message_source: "ai",
        ai_error: state === "worst" ? "Falha simulada da IA com um texto longo para testar a quebra de linha no resumo." : "",
        participants_active: summary.active,
        participants_paid: summary.paid,
        participants_pending: summary.pending,
        received_cents: summary.received_cents,
        pending_cents: summary.pending_cents,
        attempt_count: 1,
        unknown_result: false,
        error: state === "worst" ? "CRM_UNAVAILABLE: texto de erro longo para testar o layout do histórico." : "",
        crm_execution_id: "exec-dev",
        crm_message_id: "wamid-dev",
        created_at: "2026-12-04T12:00:00.000Z",
        finished_at: "2026-12-04T12:00:05.000Z"
      },
      weekdays: ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"],
      periods: [
        { key: "manha", label: "Manhã" },
        { key: "tarde", label: "Tarde" },
        { key: "noite", label: "Noite" }
      ]
    };
  }

  function notificationHistory() {
    const base = notificationState().last_delivery;
    return {
      deliveries: state === "worst"
        ? [
            base,
            { ...base, id: "d2", status: "sent", period: "tarde", period_label: "Tarde", stage: "5d", stage_label: "5 dias antes" },
            { ...base, id: "d3", status: "processing", period: "noite", period_label: "Noite", stage: "due", stage_label: "No dia do vencimento" },
            { ...base, id: "d4", status: "pending", period: "manha", period_label: "Manhã", stage: "overdue", stage_label: "Após o vencimento", message: "" }
          ]
        : [base],
      filters: { status: "", from: "", to: "" }
    };
  }

  window.fetch = function (input, init) {
    const raw = typeof input === "string" ? input : input && input.url;
    let path = raw || "";
    try { path = new URL(raw, location.origin).pathname; } catch { /* mantém */ }
    const method = (init && init.method) || "GET";

    if (/^\/api\/notifications\/[^/]+\/preview$/.test(path) && method === "POST") {
      return json(notificationPreview());
    }
    if (/^\/api\/notifications\/[^/]+\/history$/.test(path)) {
      return json(notificationHistory());
    }
    if (/^\/api\/notifications\/[^/]+\/status$/.test(path) && method === "POST") {
      return json({ notifications: notificationState() });
    }
    if (/^\/api\/notifications\/[^/]+$/.test(path)) {
      return json({ notifications: notificationState() });
    }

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
        if (item) {
          const name = body.name || "Convidado";
          claim = { id: `c${Date.now()}`, participant_id: body.participantId || null, name, token: "dev-token" };
          item.claims.push({ id: claim.id, participant_id: claim.participant_id, name });
          item.claimants = item.claims.length;
          poster.buffet_summary = summarizeBuffet(poster.buffet);
        }
      } else if (method === "DELETE" && /\/buffet\/claims\/[^/]+$/.test(path)) {
        const claimId = path.split("/").pop();
        for (const item of poster.buffet || []) {
          const index = item.claims.findIndex((entry) => entry.id === claimId);
          if (index < 0) continue;
          item.claims.splice(index, 1);
          item.claimants = item.claims.length;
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
        item.claims.splice(index, 1);
        item.claimants = item.claims.length;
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
        const item = buffetItem(`b${Date.now()}`, body.name || "Novo item", [], {
          description: body.description || "",
          image_url: body.image || "",
          category: body.category || ""
        });
        poster.buffet.push(item);
        poster.buffet_summary = summarizeBuffet(poster.buffet);
      }
      return json({ buffet: poster.buffet });
    }
    if (path === "/api/collaborators") {
      const collaborators = state === "worst"
        ? [
            {
              id: "c1",
              name: "Aleksandra Wiśniewska-Kowalczyk",
              email: "bartholomew.fitzgerald@northwind-industries-holdings.example.com",
              table_ids: ["t1", "t2", "t3", "t4"]
            },
            { id: "c2", name: "J", email: "j@x.co", table_ids: [] },
            {
              id: "c3",
              name: "🦊 Fox",
              email: "dang.thi.ngoc.han@northwind-industries-holdings.example.com",
              table_ids: ["t1"]
            }
          ]
        : [
            {
              id: "c1",
              name: "Maria",
              email: "maria@email.com",
              table_ids: ["t1"]
            }
          ];
      return json({ collaborators });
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
      : target === "team" ? "#team-button"
      : target === "message" ? '[data-action="message"]'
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
