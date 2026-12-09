export type UserRole = 'admin' | 'user';

export interface AuthSession {
  username: string;
  displayName: string;
  role: UserRole;
}

const SESSION_KEY = 'lakehouse_auth_session_v1';

// shortcut: client-side demo credentials; replace with backend JWT/session auth before production deployment.
const DEMO_USERS: Record<string, { password: string; displayName: string; role: UserRole }> = {
  admin: { password: 'admin123', displayName: 'Administrador', role: 'admin' },
  usuario: { password: 'user123', displayName: 'Usuario Analista', role: 'user' },
};

export function authenticate(username: string, password: string): AuthSession | null {
  const key = username.trim().toLowerCase();
  const record = DEMO_USERS[key];
  if (!record || record.password !== password) return null;
  return {
    username: key,
    displayName: record.displayName,
    role: record.role,
  };
}

export function loadSession(): AuthSession | null {
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSession;
    if (parsed && (parsed.role === 'admin' || parsed.role === 'user') && parsed.username) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveSession(session: AuthSession | null): void {
  try {
    if (session) {
      window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } else {
      window.sessionStorage.removeItem(SESSION_KEY);
    }
  } catch {
    // Ignore storage unavailability
  }
}
