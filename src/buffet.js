import { query } from "./db.js";

export function toQuantity(value, fallback = 1) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(99, n);
}

/*
 * Monta o buffet a partir das linhas do banco. A imagem fica armazenada como
 * data URL e é exposta por uma rota pública, para não trafegar a imagem
 * inteira em cada listagem. O token da reserva nunca sai daqui: só é devolvido
 * no momento em que a reserva é criada, para o mesmo navegador poder cancelar.
 */
export function buildBuffet(items, claims, slug) {
  const claimsByItem = new Map();
  for (const claim of claims) {
    if (!claimsByItem.has(claim.item_id)) claimsByItem.set(claim.item_id, []);
    claimsByItem.get(claim.item_id).push({
      id: claim.id,
      name: claim.name,
      quantity: claim.quantity
    });
  }

  return items.map((item) => {
    const itemClaims = claimsByItem.get(item.id) || [];
    const claimed = itemClaims.reduce((sum, claim) => sum + claim.quantity, 0);
    return {
      id: item.id,
      name: item.name,
      description: item.description,
      quantity: item.quantity,
      has_image: Boolean(item.has_image),
      image_url: item.has_image && slug ? `/api/public/${slug}/buffet/${item.id}/image` : "",
      claims: itemClaims,
      claimed,
      remaining: Math.max(0, item.quantity - claimed)
    };
  });
}

export async function loadBuffet(table) {
  const { rows: items } = await query(
    `SELECT id, name, description, quantity, (image <> '') AS has_image
       FROM buffet_items
      WHERE table_id = $1
      ORDER BY position, created_at`,
    [table.id]
  );
  if (!items.length) return [];

  const { rows: claims } = await query(
    `SELECT c.id, c.item_id, c.name, c.quantity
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
