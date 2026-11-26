import { storage } from "@/src/utils/storage";

const BASE = `${process.env.EXPO_PUBLIC_BACKEND_URL}/api`;
let token: string | null = null;

export async function loadToken() {
  token = await storage.getItem<string | null>("auth_token", null);
  return token;
}
export async function setToken(t: string | null) {
  token = t;
  if (t) await storage.setItem("auth_token", t);
  else await storage.removeItem("auth_token");
}

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: any } = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`${BASE}${path}`, {
      method: opts.method ?? (opts.body ? "POST" : "GET"),
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new ApiError("Sem conexão. Verifique sua internet.", 0);
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const d = data?.detail;
    throw new ApiError(typeof d === "string" ? d : Array.isArray(d) ? "Verifique os dados informados." : "Algo deu errado.", r.status);
  }
  return data as T;
}

export const wsUrl = () => `${BASE.replace(/^http/, "ws")}/ws/duel?token=${token}`;
