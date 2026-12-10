import { ArrowRight, Lock, Moon, Shield, Sun, User } from 'lucide-react';
import { useState, type CSSProperties, type FormEvent } from 'react';
import { authenticate, type AuthSession } from '../auth/session';
import { AudioToggleButton } from './AmbientAudio';
import { BrandLogo } from './BrandLogo';

interface LoginScreenProps {
  theme?: 'dark' | 'light';
  onToggleTheme?: () => void;
  audioActive?: boolean;
  onToggleAudio?: () => void;
  onLogin: (session: AuthSession) => void;
}

export function LoginScreen({
  theme = 'dark',
  onToggleTheme,
  audioActive = false,
  onToggleAudio,
  onLogin,
}: LoginScreenProps) {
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
      {(onToggleTheme || onToggleAudio) && (
        <div className="login-top-controls">
          {onToggleTheme && (
            <button
              type="button"
              className="theme-toggle-btn"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
              title={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
            >
              {theme === 'dark' ? <Sun size={14} strokeWidth={1.9} /> : <Moon size={14} strokeWidth={1.9} />}
              <span>{theme === 'dark' ? 'Claro' : 'Oscuro'}</span>
            </button>
          )}
          {onToggleAudio && <AudioToggleButton isActive={audioActive} onToggle={onToggleAudio} />}
        </div>
      )}
      <div className="login-card fx-deep-item" style={{ '--fx-i': 0 } as CSSProperties}>
        <div className="login-head fx-deep-item" style={{ '--fx-i': 1 } as CSSProperties}>
          <BrandLogo size={44} variant={theme === 'dark' ? 'on-dark' : 'on-light'} />
          <h1 className="login-title">Lakehouse Analytics</h1>
          <p className="login-subtitle">
            Inicia sesión para consultar el modelo Gold en Neon
          </p>
        </div>

        <form className="login-form" onSubmit={handleSubmit}>
          <label className="login-field fx-deep-item" style={{ '--fx-i': 2 } as CSSProperties}>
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

          <label className="login-field fx-deep-item" style={{ '--fx-i': 3 } as CSSProperties}>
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

          <button
            type="submit"
            className="login-submit-btn fx-deep-item"
            style={{ '--fx-i': 4 } as CSSProperties}
          >
            <span>Ingresar</span>
            <ArrowRight size={15} strokeWidth={2} />
          </button>
        </form>

        <div className="login-demos fx-deep-item" style={{ '--fx-i': 5 } as CSSProperties}>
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
