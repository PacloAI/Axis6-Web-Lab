import React from 'react';
import { getAuthMode, type UserProfile, type UserSession } from '../data/platformStore';
import { AuthForm } from './AuthModal';
import { Logo, THEME_KEY } from './LandingPage';
import './landing/landing.css';

interface LoginPageProps {
  session: UserSession | null;
  profile: UserProfile | null;
  onBack: () => void;
  onEnterSimulator: () => void;
  onAuthSuccess: (session: UserSession, profile: UserProfile) => void;
}

const BENEFITS = [
  'save demonstrations and trained policies',
  'export datasets (JSON / CSV) and train with RL',
  'keep simulator preferences across devices',
];

const PRIVACY = [
  'no passwords: Google or a one-time email link',
  'your email stays with the sign-in provider, never in app tables',
  'profiles and saved work are visible only to you',
  'delete your account and data any time',
];

const List: React.FC<{ items: string[] }> = ({ items }) => (
  <ul className="pl-list">
    {items.map((item) => (
      <li key={item}>{item}</li>
    ))}
  </ul>
);

/** Full-page sign-in at /login, in the landing page's paclo design (same gradient, nav and glass panels). */
export const LoginPage: React.FC<LoginPageProps> = ({ session, profile, onBack, onEnterSimulator, onAuthSuccess }) => {
  const cloud = getAuthMode() === 'cloud';
  const theme = typeof window !== 'undefined' && window.localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark';

  return (
    <div className="pl" data-theme={theme}>
      <div className="pl-content pl-login">
        <nav className="pl-nav" aria-label="Login">
          <button type="button" className="pl-brand" onClick={onBack} aria-label="AxisLab home">
            <Logo />
            axislab <small>by paclo</small>
          </button>
          <span />
          <div className="pl-act">
            <button type="button" className="pl-textbtn" onClick={onBack}>
              ← back to home
            </button>
          </div>
        </nav>

        <main className="pl-wrap pl-login-main">
          <section className="pl-glass pl-login-card">
            {session && profile ? (
              <>
                <span className="pl-tag">signed in</span>
                <h1>you're in, {profile.displayName}</h1>
                <p className="pl-login-sub">
                  {session.provider === 'local'
                    ? 'guest session: your work stays in this browser'
                    : session.email
                      ? `signed in as ${session.email}`
                      : 'signed in'}
                </p>
                <div className="pl-cta">
                  <button type="button" className="pl-btn solid" onClick={onEnterSimulator}>
                    open the lab <i>→</i>
                  </button>
                  <button type="button" className="pl-btn ghost" onClick={onBack}>
                    back to home
                  </button>
                </div>
              </>
            ) : (
              <>
                <span className="pl-tag">log in</span>
                <h1>log in to axislab</h1>
                <p className="pl-login-sub">
                  {cloud
                    ? 'use Google or get a one-time link by email'
                    : 'use Google or email once accounts are switched on, or start now as a guest'}
                </p>
                <div className="pl-auth">
                  <AuthForm onAuthSuccess={onAuthSuccess} />
                </div>
              </>
            )}
          </section>

          <aside className="pl-login-side">
            <section className="pl-glass pl-login-panel">
              <span className="pl-tag">what you get</span>
              <List items={BENEFITS} />
            </section>
            <section className="pl-glass pl-login-panel">
              <span className="pl-tag">privacy</span>
              <List items={PRIVACY} />
            </section>
            <p className="pl-note">
              or try the lab without an account.{' '}
              <button type="button" className="pl-link" onClick={onEnterSimulator}>
                open it now <i>→</i>
              </button>
            </p>
          </aside>
        </main>
      </div>
    </div>
  );
};
