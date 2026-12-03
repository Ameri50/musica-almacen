import { useEffect, useState } from 'react';
import Login from './components/Login.jsx';
import Warehouse from './components/Warehouse.jsx';
import { authErrorMessage, completeGoogleRedirect, signOutUser, watchAuth } from './lib/cloud.js';

export default function App() {
  const [user, setUser] = useState(undefined);
  const [redirectError, setRedirectError] = useState('');

  useEffect(() => {
    completeGoogleRedirect().catch((err) => {
      setRedirectError(authErrorMessage(err));
    });
    return watchAuth((nextUser) => setUser(nextUser || null));
  }, []);

  if (user === undefined) {
    return (
      <div className="splash">
        <div className="splash-wave" aria-hidden="true">
          <span />
          <span />
          <span />
          <span />
        </div>
        <p>Abriendo el almacén…</p>
      </div>
    );
  }

  if (!user) {
    return <Login initialError={redirectError} />;
  }

  return <Warehouse user={user} onSignOut={signOutUser} />;
}
