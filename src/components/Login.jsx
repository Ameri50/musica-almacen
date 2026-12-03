import { useState } from 'react';
import { authErrorMessage, signInWithGoogle } from '../lib/cloud.js';

const ONDA_URL = 'https://ameri50.github.io/music/';

export default function Login({ initialError = '' }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initialError);

  const handleGoogle = async () => {
    setBusy(true);
    setError('');
    try {
      await signInWithGoogle();
    } catch (err) {
      const code = err?.code || '';
      if (!code.includes('popup-closed-by-user') && !code.includes('cancelled-popup-request')) {
        setError(authErrorMessage(err));
      }
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <div className="login-panel">
        <div className="brand brand-lg">
          <span className="brand-dot" aria-hidden="true" />
          ONDA <span className="brand-tag">almacén</span>
        </div>
        <h1>Sube tu música<br />y que suene en ONDA</h1>
        <p className="lede">
          Elige la carpeta con tus canciones. El almacén crea los álbumes, toma las
          portadas y lo deja todo en la biblioteca compartida: cualquier cuenta que
          abra ONDA lo verá al instante.
        </p>

        <ol className="login-steps">
          <li><span>1</span> Entra con Google</li>
          <li><span>2</span> Suelta la carpeta de música</li>
          <li><span>3</span> Pulsa Subir y abre ONDA</li>
        </ol>

        <button className="btn btn-google" type="button" onClick={handleGoogle} disabled={busy}>
          <GoogleGlyph />
          {busy ? 'Conectando…' : 'Entrar con Google'}
        </button>

        {error ? <p className="alert" role="alert">{error}</p> : null}

        <p className="hint">
          Usa la misma cuenta con la que entras a ONDA. La sesión queda guardada en
          este navegador, así que la próxima vez entras directo.
        </p>

        <a className="link-quiet" href={ONDA_URL}>
          Ir a ONDA sin subir nada →
        </a>
      </div>

      <aside className="login-side" aria-hidden="true">
        <div className="login-disc">
          <div className="login-disc-label">ONDA</div>
        </div>
        <div className="login-bars">
          {Array.from({ length: 22 }, (_, i) => (
            <span key={i} style={{ '--i': i }} />
          ))}
        </div>
        <p className="login-side-caption">Tu biblioteca, en todos los dispositivos.</p>
      </aside>
    </div>
  );
}

function GoogleGlyph() {
  return (
    <svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true" focusable="false">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.7 1.22 9.2 3.61l6.87-6.87C35.9 2.4 30.5 0 24 0 14.6 0 6.44 5.4 2.56 13.28l8 6.2C12.4 13.6 17.73 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.1 24.55c0-1.64-.15-3.22-.42-4.73H24v9.02h12.4c-.53 2.88-2.17 5.32-4.63 6.96l7.73 6c4.53-4.18 7.1-10.34 7.1-17.25z" />
      <path fill="#FBBC05" d="M10.56 28.52a14.5 14.5 0 0 1 0-9.04l-8-6.2a24 24 0 0 0 0 21.44l8-6.2z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.92-2.13 15.9-5.8l-7.73-6c-2.14 1.45-4.9 2.3-8.17 2.3-6.27 0-11.6-4.1-13.44-9.98l-8 6.2C6.44 42.6 14.6 48 24 48z" />
    </svg>
  );
}
