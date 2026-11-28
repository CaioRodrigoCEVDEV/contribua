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
  { image: "/buffet/panetone.jpg", words: ["panetone", "panettone", "chocotone"] }
];

const LEGACY_AUTO_IMAGES = new Set([
  "/buffet/salada.jpg",
  "/buffet/arroz.jpg",
  "/buffet/doces.jpg",
  "/buffet/buffet.jpg"
]);

function normalizeText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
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

export function toQuantity(value, fallback = 1) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(99, n);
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
      name: claim.name,
      quantity: claim.quantity
    });
  }

  return items.map((item) => {
    const itemClaims = claimsByItem.get(item.id) || [];
    const claimed = itemClaims.reduce((sum, claim) => sum + claim.quantity, 0);
    const storedImage = typeof item.image === "string" ? item.image : "";
    const image = correctLegacyAutoImage(storedImage, item.name);
    const hasImage = image ? true : item.image === undefined && Boolean(item.has_image);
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
      quantity: item.quantity,
      category: item.category || "",
      has_image: hasImage,
      image_url: imageUrl,
      claims: itemClaims,
      claimed,
      remaining: Math.max(0, item.quantity - claimed)
    };
  });
}

export async function loadBuffet(table) {
  const { rows: items } = await query(
    `SELECT id, name, description, quantity, category, image
       FROM buffet_items
      WHERE table_id = $1
      ORDER BY position, created_at`,
    [table.id]
  );
  if (!items.length) return [];

  const { rows: claims } = await query(
    `SELECT c.id, c.item_id, c.participant_id, c.name, c.quantity
       FROM buffet_claims c
       JOIN buffet_items i ON i.id = c.item_id
      WHERE i.table_id = $1
      ORDER BY c.created_at, c.id`,
    [table.id]
  );

  return buildBuffet(items, claims, table.slug);
}

export function buffetSummary(buffet) {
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
