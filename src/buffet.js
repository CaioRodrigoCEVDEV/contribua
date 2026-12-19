import { query } from "./db.js";

export const BUFFET_CATEGORIES = [
  "principais",
  "acompanhamentos",
  "sobremesas",
  "bebidas",
  "outros"
];

export function normalizeCategory(value) {
  const category = String(value || "").trim().toLowerCase();
  return BUFFET_CATEGORIES.includes(category) ? category : "";
}

/*
 * Correção das fotos automáticas antigas. Itens criados antes do catálogo
 * específico guardaram uma foto genérica (salada, arroz ou doces). Quando o
 * nome tem uma foto própria, ela passa a ser usada tanto na leitura quanto na
 * migração que persiste a correção no banco.
 */
const SPECIFIC_AUTO_IMAGES = [
  { image: "/buffet/salpicao.jpg", words: ["salpicao"] },
  { image: "/buffet/maionese.jpg", words: ["maionese"] },
  { image: "/buffet/vinagrete.jpg", words: ["vinagrete"] },
  { image: "/buffet/farofa.jpg", words: ["farofa"] },
  { image: "/buffet/mousse-maracuja.jpg", words: ["mousse de maracuja", "mousse maracuja"] },
  { image: "/buffet/pudim.jpg", words: ["pudim"] },
  { image: "/buffet/panetone.jpg", words: ["panetone", "panettone", "chocotone"] },
  { image: "/buffet/pratos-descartaveis.jpg", words: ["prato", "pratos"] },
  { image: "/buffet/copos-descartaveis.jpg", words: ["copo", "copos"] },
  { image: "/buffet/talheres-descartaveis.jpg", words: ["talher", "talheres", "garfo", "garfos", "faca", "facas", "colher", "colheres"] },
  { image: "/buffet/carvao.jpg", words: ["carvao", "carvoes", "briquete", "briquetes"] },
  { image: "/buffet/sal-grosso.jpg", words: ["sal", "sal grosso", "sal marinho"] },
  { image: "/buffet/papel-toalha.jpg", words: ["papel toalha", "toalha de papel", "toalhas de papel"] },
  { image: "/buffet/sacos-de-lixo.jpg", words: ["saco de lixo", "sacos de lixo", "saco plastico", "sacos plasticos"] }
];

const LEGACY_AUTO_IMAGES = new Set([
  "/buffet/salada.jpg",
  "/buffet/arroz.jpg",
  "/buffet/doces.jpg",
  "/buffet/buffet.jpg",
  "/buffet/descartaveis.jpg"
]);

function normalizeText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[-_]+/g, " ")
    .toLowerCase();
}

function autoImageForName(name) {
  const text = normalizeText(name).trim();
  if (!text) return "";
  for (const category of SPECIFIC_AUTO_IMAGES) {
    for (const word of category.words) {
      if (new RegExp(`(^|[^a-z0-9])${word}([^a-z0-9]|$)`).test(text)) {
        return category.image;
      }
    }
  }
  return "";
}

export function correctLegacyAutoImage(image, name) {
  if (!LEGACY_AUTO_IMAGES.has(image)) return image;
  return autoImageForName(name) || image;
}

/*
 * Monta o buffet a partir das linhas do banco. Imagens de upload ficam como
 * data URL e são expostas por uma rota pública; as fotos automáticas são
 * arquivos locais em /buffet e entram direto no card. O token da reserva nunca
 * sai daqui: só é devolvido no momento em que a reserva é criada, para o mesmo
 * navegador poder cancelar.
 */
export function buildBuffet(items, claims, slug) {
  const claimsByItem = new Map();
  for (const claim of claims) {
    if (!claimsByItem.has(claim.item_id)) claimsByItem.set(claim.item_id, []);
    claimsByItem.get(claim.item_id).push({
      id: claim.id,
      participant_id: claim.participant_id || null,
      name: claim.name
    });
  }

  return items.map((item) => {
    const itemClaims = claimsByItem.get(item.id) || [];
    const storedImage = typeof item.image === "string" ? item.image : "";
    const image = correctLegacyAutoImage(storedImage, item.name);
    const hasImage = Boolean(image || item.has_image);
    const imageUrl = !hasImage
      ? ""
      : image.startsWith("/buffet/")
        ? image
        : slug
          ? `/api/public/${slug}/buffet/${item.id}/image`
          : "";
    return {
      id: item.id,
      name: item.name,
      description: item.description,
      category: item.category || "",
      has_image: hasImage,
      image_url: imageUrl,
      claims: itemClaims,
      claimants: itemClaims.length
    };
  });
}

export async function loadBuffet(table) {
  /*
   * Fotos enviadas são data URLs grandes; a listagem só precisa saber se o
   * item tem foto e do caminho das fotos automáticas (/buffet/...). O conteúdo
   * enviado continua sendo servido pela rota dedicada da imagem.
   */
  const [itemsResult, claimsResult] = await Promise.all([
    query(
      `SELECT id, name, description, category,
              CASE WHEN image LIKE '/buffet/%' THEN image ELSE '' END AS image,
              (image <> '') AS has_image
         FROM buffet_items
        WHERE table_id = $1
        ORDER BY position, created_at`,
      [table.id]
    ),
    query(
      `SELECT c.id, c.item_id, c.participant_id, c.name
         FROM buffet_claims c
         JOIN buffet_items i ON i.id = c.item_id
        WHERE i.table_id = $1
        ORDER BY c.created_at, c.id`,
      [table.id]
    )
  ]);
  if (!itemsResult.rows.length) return [];
  return buildBuffet(itemsResult.rows, claimsResult.rows, table.slug);
}

export function buffetSummary(buffet) {
  return buffet.reduce(
    (acc, item) => {
      acc.items += 1;
      acc.claimants += item.claimants;
      if (item.claimants > 0) acc.covered += 1;
      return acc;
    },
    { items: 0, covered: 0, claimants: 0 }
  );
}
