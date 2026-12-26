import React, { useState } from 'react';
import { 
  LogIn, 
  UserPlus, 
  Settings, 
  AlertCircle,
  PiggyBank,
  KeyRound
} from 'lucide-react';

export default function AuthModal({ onLogin, onGoogleLogin, error, loading, hasConfig }) {
  const [isRegister, setIsRegister] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showConfig, setShowConfig] = useState(!hasConfig);
  const [configJson, setConfigJson] = useState(() => {
    return localStorage.getItem('custom_firebase_config') || '';
  });

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!email || !password) return;
    onLogin(email, password, isRegister);
  };

  const handleSaveConfig = () => {
    try {
      if (!configJson.trim()) {
        localStorage.removeItem('custom_firebase_config');
        alert("Config removed. Reloading...");
        window.location.reload();
        return;
      }
      const parsed = JSON.parse(configJson);
      if (!parsed.apiKey || !parsed.projectId) {
        alert("Please ensure the pasted JSON contains 'apiKey' and 'projectId'.");
        return;
      }
      localStorage.setItem('custom_firebase_config', JSON.stringify(parsed));
      alert("Firebase credentials saved successfully! Reloading...");
      window.location.reload();
    } catch (err) {
      alert("Invalid JSON format. Please paste the valid firebaseConfig object from Firebase Console.");
    }
  };

  return (
    <div className="auth-overlay">
      <div className="auth-card">
        {/* Brand Header */}
        <div className="auth-header">
          <div className="auth-icon-badge">
            <PiggyBank size={24} color="#10b981" />
          </div>
          <h2 className="auth-title">Allotment Budget</h2>
          <p className="auth-subtitle">
            {!hasConfig 
              ? 'Connect your Firebase project to start' 
              : isRegister 
                ? 'Create an account to track your budget' 
                : 'Sign in to access your personal budget'}
          </p>
        </div>

        {/* Missing Config Notification */}
        {!hasConfig && (
          <div className="auth-warning-banner">
            <KeyRound size={16} />
            <div>
              <strong>Firebase Not Connected Yet</strong>
              <p>Ilagay ang iyong Firebase Web App credentials sa ibaba para makapag-login at mag-sync sa Firestore.</p>
            </div>
          </div>
        )}

        {error && (
          <div className="auth-error-banner">
            <AlertCircle size={15} />
            <span>{error}</span>
          </div>
        )}

        {/* Email & Password Form (Active when Firebase is configured) */}
        {hasConfig ? (
          <>
            <form onSubmit={handleSubmit} className="auth-form">
              <div className="auth-field">
                <label>Email Address</label>
                <input 
                  type="email"
                  required
                  placeholder="you@domain.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="auth-input"
                />
              </div>

              <div className="auth-field">
                <label>Password</label>
                <input 
                  type="password"
                  required
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="auth-input"
                />
              </div>

              <button 
                type="submit" 
                disabled={loading}
                className="auth-btn-primary"
              >
                {loading ? (
                  <span>Connecting...</span>
                ) : isRegister ? (
                  <>
                    <UserPlus size={15} /> Create Account
                  </>
                ) : (
                  <>
                    <LogIn size={15} /> Sign In
                  </>
                )}
              </button>
            </form>

            <div className="auth-divider">
              <span>or</span>
            </div>

            {/* Google Sign In */}
            <button 
              type="button" 
              onClick={onGoogleLogin} 
              disabled={loading}
              className="auth-btn-google"
            >
              <svg width="18" height="18" viewBox="0 0 24 24">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
              </svg>
              <span>Continue with Google</span>
            </button>

            {/* Toggle Mode */}
            <div className="auth-toggle-row">
              <span>{isRegister ? 'Already have an account?' : "Don't have an account yet?"}</span>
              <button 
                type="button" 
                className="auth-link-btn"
                onClick={() => setIsRegister(!isRegister)}
              >
                {isRegister ? 'Sign in' : 'Create one'}
              </button>
            </div>
          </>
        ) : null}

        {/* Firebase Config Drawer Toggle */}
        <div className="auth-config-toggle">
          <button 
            type="button" 
            className="btn-toggle-config"
            onClick={() => setShowConfig(!showConfig)}
          >
            <Settings size={13} />
            <span>{showConfig ? 'Hide Firebase Settings' : 'Configure Firebase Credentials'}</span>
          </button>
        </div>

        {showConfig && (
          <div className="auth-config-box">
            <p className="config-help">
              I-paste ang <code>firebaseConfig</code> mula sa Firebase Console (Project Settings &gt; General &gt; Your Apps):
            </p>
            <textarea
              rows="6"
              className="config-textarea"
              placeholder={`{\n  "apiKey": "AIzaSy...",\n  "authDomain": "your-app.firebaseapp.com",\n  "projectId": "your-app",\n  "storageBucket": "your-app.appspot.com",\n  "messagingSenderId": "...",\n  "appId": "..."\n}`}
              value={configJson}
              onChange={(e) => setConfigJson(e.target.value)}
            />
            <button 
              type="button" 
              className="btn-save-config"
              onClick={handleSaveConfig}
            >
              Save Credentials & Connect
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
