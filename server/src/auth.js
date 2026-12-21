import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10); // equalises timing for unknown emails

export const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, role: u.role });

export function createAuth({ store, config }) {
  const sign = (user) =>
    jwt.sign({ sub: user.id }, config.jwtSecret, { algorithm: 'HS256', expiresIn: '7d' });

  async function userFromRequest(req) {
    const h = req.headers.authorization || '';
    const m = /^Bearer\s+(.+)$/i.exec(h);
    if (!m) return null;
    try {
      const payload = jwt.verify(m[1], config.jwtSecret, { algorithms: ['HS256'] });
      // Role is read from storage on every request, never trusted from the token.
      return await store.getUserById(payload.sub);
    } catch {
      return null;
    }
  }

  const requireAuth = async (req, res, next) => {
    const user = await userFromRequest(req);
    if (!user) return res.status(401).json({ error: 'Authentication required' });
    req.user = user;
    next();
  };

  const requireAdmin = async (req, res, next) => {
    const user = await userFromRequest(req);
    if (!user) return res.status(401).json({ error: 'Authentication required' });
    if (user.role !== 'admin') return res.status(403).json({ error: 'Admin only' });
    req.user = user;
    next();
  };

  return {
    sign,
    requireAuth,
    requireAdmin,
    hashPassword: (pw) => bcrypt.hash(pw, 10),
    async verifyPassword(user, pw) {
      return bcrypt.compare(pw, user ? user.passwordHash : DUMMY_HASH).then((ok) => Boolean(user) && ok);
    },
  };
}
