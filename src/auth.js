import jwt from "jsonwebtoken";

const SECRET = process.env.JWT_SECRET || "dev-secret-change-me";
const COOKIE = "token";
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export function signToken(userId) {
  return jwt.sign({ uid: userId }, SECRET, { expiresIn: "7d" });
}

export function setAuthCookie(res, token) {
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: MAX_AGE_MS
  });
}

export function clearAuthCookie(res) {
  res.clearCookie(COOKIE);
}

function readToken(req) {
  if (req.cookies && req.cookies[COOKIE]) return req.cookies[COOKIE];
  const header = req.get("authorization") || "";
  if (header.startsWith("Bearer ")) return header.slice(7);
  return null;
}

export function requireAuth(req, res, next) {
  const token = readToken(req);
  if (!token) return res.status(401).json({ error: "Não autenticado." });
  try {
    const payload = jwt.verify(token, SECRET);
    req.userId = payload.uid;
    next();
  } catch {
    return res.status(401).json({ error: "Sessão inválida ou expirada." });
  }
}

/*
 * Colaboradores (role "buffet") podem entrar, mas só gerenciam o buffet das
 * tabelas liberadas. O papel vem do banco a cada requisição para que revogar
 * um acesso valha imediatamente, sem esperar o token expirar.
 */
export function accountLoader(query) {
  return async (req, res, next) => {
    try {
      const { rows } = await query(
        "SELECT id, role, owner_id FROM users WHERE id = $1",
        [req.userId]
      );
      const user = rows[0];
      if (!user) return res.status(401).json({ error: "Usuário não encontrado." });
      const collaborator = user.role === "buffet";
      req.account = {
        id: user.id,
        role: collaborator ? "buffet" : "owner",
        ownerId: collaborator && user.owner_id ? user.owner_id : user.id
      };
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function requireOwner(req, res, next) {
  if (!req.account || req.account.role !== "owner") {
    return res.status(403).json({ error: "Apenas o organizador da campanha pode fazer isso." });
  }
  next();
}
