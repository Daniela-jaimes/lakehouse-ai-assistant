import { ArrowRight, Lock, Shield, User } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { authenticate, type AuthSession } from '../auth/session';
import { BrandLogo } from './BrandLogo';

interface LoginScreenProps {
  onLogin: (session: AuthSession) => void;
}

export function LoginScreen({ onLogin }: LoginScreenProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const session = authenticate(username, password);
    if (!session) {
      setError('Credenciales inválidas. Usa admin / admin123 o usuario / user123.');
      return;
    }
    setError(null);
    onLogin(session);
  };

  const quickFill = (u: string, p: string) => {
    setUsername(u);
    setPassword(p);
    setError(null);
  };

  return (
    <div className="login-shell">
      <div className="login-card">
        <div className="login-head">
          <BrandLogo size={44} variant="on-dark" />
          <h1 className="login-title">Lakehouse Analytics</h1>
          <p className="login-subtitle">
            Inicia sesión para consultar el modelo Gold en Neon
          </p>
        </div>

        <form className="login-form" onSubmit={handleSubmit}>
          <label className="login-field">
            <span>Usuario</span>
            <div className="login-input-wrap">
              <User size={15} strokeWidth={1.85} />
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin o usuario"
                autoComplete="username"
                required
              />
            </div>
          </label>

          <label className="login-field">
            <span>Contraseña</span>
            <div className="login-input-wrap">
              <Lock size={15} strokeWidth={1.85} />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                autoComplete="current-password"
                required
              />
            </div>
          </label>

          {error && (
            <div className="login-error" role="alert">
              {error}
            </div>
          )}

          <button type="submit" className="login-submit-btn">
            <span>Ingresar</span>
            <ArrowRight size={15} strokeWidth={2} />
          </button>
        </form>

        <div className="login-demos">
          <span className="login-demos-label">Accesos rápidos de demostración</span>
          <div className="login-demos-grid">
            <button
              type="button"
              className="login-demo-btn"
              onClick={() => quickFill('admin', 'admin123')}
            >
              <Shield size={14} strokeWidth={1.9} />
              <div>
                <strong>Admin</strong>
                <span>Caché · traza · recalcular</span>
              </div>
            </button>
            <button
              type="button"
              className="login-demo-btn"
              onClick={() => quickFill('usuario', 'user123')}
            >
              <User size={14} strokeWidth={1.9} />
              <div>
                <strong>Usuario</strong>
                <span>Consultas · gráficas · CSV</span>
              </div>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
