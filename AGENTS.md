# Contribua — guia para agentes

Instruções permanentes para quem altera este projeto. Elas valem para qualquer
agente (OpenCode, Claude Code, Codex etc.) e têm prioridade sobre hábitos
genéricos.

## Comandos rápidos

```bash
npm test
node --test test/frontend-mobile-layout.test.js
npm run dev
```

`npm test` roda toda a suíte. O teste `frontend-mobile-layout.test.js` é a
regressão específica de layout mobile — ele precisa passar antes de qualquer
entrega que mexa em CSS/HTML do painel.

## Interface mobile — regra permanente

**Toda tela nova ou alterada deve ser conferida em 320px, 360px, 390px e no
desktop.** 320px é o piso: se cabe nele, cabe nos celulares maiores.

### 1. Nada pode alargar o viewport

O navegador móvel expande o *layout viewport* quando algum conteúdo fixo não
cabe, e aí `position: fixed` (modais, overlays, sheets) passa a medir contra
uma tela maior que a do aparelho. Foi exatamente isso que fazia Configurações,
Equipe do buffet e Mensagem abrirem “maiores que a tela”.

- Topbar: a marca pode encolher (`min-width: 0`), ícones não (`flex-shrink: 0`).
  Abaixo de 560px, esconda o texto `CONTRIBUA` (`.brand-name`) e reduza os gaps.
- Grids com `minmax(300px, 1fr)` precisam ser
  `minmax(min(100%, 300px), 1fr)`; senão estouram em telas de 320px.
- Qualquer linha flexível com texto: `min-width: 0` no filho que pode encolher
  e `overflow-wrap: anywhere` no texto que pode ser longo (nome, e-mail, URL).
- Se um elemento decorativo não for essencial no celular, esconda-o em vez de
  deixar a tela inteira encolher para caber.

### 2. Modais, popovers e sheets usam sempre o padrão do projeto

Não invente um overlay novo. Use `.modal-overlay` + `.modal` (ou
`.modal-wide`), que já têm:

- `position: fixed; inset: 0` no overlay, com `overflow-y: auto`,
  `overscroll-behavior: contain` e padding de safe-area;
- `max-height: calc(100dvh - 40px)` e `overflow-y: auto` no `.modal`;
- em `max-width: 520px`, o modal vira uma **folha presa na base**
  (`border-radius: 20px 20px 0 0`, `max-height: 88dvh`) e os botões empilham.

O `buildModal()` de `public/dashboard.js` e o `App.confirm()` de
`public/common.js` já usam esse padrão. Conteúdo grande (mensagem do WhatsApp,
histórico de notificações, configurações, equipe) **nunca** pode ter altura
fixa: deixe o `.modal` rolar por dentro.

### 3. Checklist antes de finalizar

- [ ] A página não tem rolagem horizontal em 320px
      (`document.documentElement.scrollWidth === innerWidth`).
- [ ] Topbar inteira visível, incluindo “Sair”, sem cortar botões.
- [ ] Cada modal abre dentro da tela, com todos os botões alcançáveis e
      rolagem interna quando o conteúdo é alto.
- [ ] Teclado aberto não cobre o campo focado (teste em aparelho real).
- [ ] Dados de pior caso: título/nome/e-mail/URL longos, lista vazia, 1 item,
      muitos itens, texto em outra língua/emoji.
- [ ] Tema claro e escuro.
- [ ] Zoom de 200% não quebra o layout.
- [ ] `node --test test/frontend-mobile-layout.test.js` passa.

Emulação de celular no desktop não pega tudo. Antes de dizer que está pronto,
valide no aparelho real (ou avise explicitamente o que só falta confirmar nele).

### 4. Use as skills do projeto

- `.agents/skills/mobile-native` — viewport, `dvh`, safe areas, teclado,
  touch, overscroll e demais comportamentos de celular.
- `.agents/skills/break-ui` — teste adversarial com dados de pior caso antes
  de considerar uma tela de UI concluída.

## Harness de pior caso (somente desenvolvimento)

O projeto já tem o harness do `break-ui` em `/dev` (não existe em produção).
Ele injeta dados longos/limites reais e permite abrir a tela direto no alvo:

- `/dev/dashboard?data=worst&open=team`
- `/dev/dashboard?data=worst&open=settings`
- `/dev/dashboard?data=worst&open=message`
- `/dev/dashboard?data=worst&open=create`
- `/dev/dashboard?data=worst&open=edit`

Use esses links no navegador (ou no aparelho pela rede local) para conferir
topbar, modais e sheets com o pior caso antes de finalizar uma alteração.

## Onde mexer

| Assunto | Arquivo |
| --- | --- |
| Estilos do painel e do buffet-admin | `public/platform.css` |
| Estilos da página pública do buffet | `public/buffet-page.css` |
| Markup do painel | `public/dashboard.html` |
| Markup do buffet-admin | `public/buffet-admin.html` |
| Modais dinâmicos do painel | `public/dashboard.js` (`buildModal`) |
| Modal de confirmação global | `public/common.js` (`App.confirm`) |
| Regressão de layout mobile | `test/frontend-mobile-layout.test.js` |

Ao alterar CSS de layout, acrescente ou ajuste um caso em
`test/frontend-mobile-layout.test.js` para que a mesma quebra não volte.
