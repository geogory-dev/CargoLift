import {
  Injectable,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { Request } from 'express';
import { argon2Verify, argon2id } from 'hash-wasm';
import jwt from 'jsonwebtoken';
import { DatabaseService } from '../database.service';

export interface SessionUser {
  id: string;
  email: string;
  role: 'viewer' | 'admin';
}

const COOKIE = 'cargolift_session';

export function jwtSecret(): string {
  const secret = process.env.JWT_SECRET?.trim() ?? '';
  if (secret.length >= 16) return secret;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET must be at least 16 characters in production.');
  }
  return 'dev-only-change-me-please';
}

async function hashPassword(password: string): Promise<string> {
  return argon2id({
    password,
    salt: randomBytes(16),
    parallelism: 1,
    iterations: 2,
    memorySize: 8192,
    hashLength: 32,
    outputType: 'encoded',
  });
}

@Injectable()
export class AuthService implements OnModuleInit {
  constructor(private readonly db: DatabaseService) {}

  async onModuleInit() {
    await this.seed(
      process.env.ADMIN_EMAIL,
      process.env.ADMIN_PASSWORD,
      'admin',
    );
    await this.seed(
      process.env.VIEWER_EMAIL,
      process.env.VIEWER_PASSWORD,
      'viewer',
    );
  }

  private async seed(
    email: string | undefined,
    password: string | undefined,
    role: SessionUser['role'],
  ) {
    if (!email || !password) return;
    const existing = await this.db.query(
      'SELECT id FROM users WHERE lower(email) = lower($1)',
      [email],
    );
    if (existing.rows[0]) return;
    const passwordHash = await hashPassword(password);
    await this.db.query(
      'INSERT INTO users (email, password_hash, role) VALUES ($1, $2, $3)',
      [email.toLowerCase(), passwordHash, role],
    );
  }

  async login(
    email: string,
    password: string,
  ): Promise<{ token: string; user: SessionUser }> {
    const found = await this.db.query<{
      id: string;
      email: string;
      role: SessionUser['role'];
      password_hash: string;
    }>(
      'SELECT id::text, email, role, password_hash FROM users WHERE lower(email) = lower($1)',
      [email],
    );
    const row = found.rows[0];
    const valid = row
      ? await argon2Verify({ password, hash: row.password_hash })
      : false;
    if (!row || !valid) {
      throw new UnauthorizedException('Invalid email or password.');
    }
    const user = { id: row.id, email: row.email, role: row.role };
    const token = jwt.sign(user, jwtSecret(), {
      expiresIn: '7d',
      subject: user.id,
    });
    return { token, user };
  }

  async currentUser(req: Request): Promise<SessionUser | null> {
    const session = this.readSession(req);
    if (!session) return null;
    const found = await this.db.query<{
      id: string;
      email: string;
      role: SessionUser['role'];
    }>('SELECT id::text, email, role FROM users WHERE id = $1', [session.id]);
    const row = found.rows[0];
    if (!row || (row.role !== 'admin' && row.role !== 'viewer')) return null;
    return { id: row.id, email: row.email, role: row.role };
  }

  readSession(req: Request): SessionUser | null {
    const token = req.cookies?.[COOKIE] as string | undefined;
    if (!token) return null;
    try {
      const payload = jwt.verify(token, jwtSecret()) as jwt.JwtPayload &
        SessionUser;
      if (
        !payload.id ||
        !payload.email ||
        (payload.role !== 'admin' && payload.role !== 'viewer')
      ) {
        return null;
      }
      return { id: payload.id, email: payload.email, role: payload.role };
    } catch {
      return null;
    }
  }

  cookieName() {
    return COOKIE;
  }
}
