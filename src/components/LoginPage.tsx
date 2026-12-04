import React from 'react';
import { ArrowLeft, ArrowRight, Check, ShieldCheck } from 'lucide-react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Heading, Text } from '@astryxdesign/core/Text';
import { getAuthMode, type UserProfile, type UserSession } from '../data/platformStore';
import { AuthForm } from './AuthModal';

interface LoginPageProps {
  session: UserSession | null;
  profile: UserProfile | null;
  onBack: () => void;
  onEnterSimulator: () => void;
  onAuthSuccess: (session: UserSession, profile: UserProfile) => void;
  /** Hosted site: the simulator needs a real account (guest sessions don't count). */
  loginRequired?: boolean;
}

const BENEFITS = [
  'Save demonstrations and trained policies',
  'Keep simulator preferences across devices',
  'Pick up training where you left off',
];

const PRIVACY = [
  'No passwords: Google or a one-time email link',
  'Your email stays with the sign-in provider, never in app tables',
  'Profiles and saved work are visible only to you',
  'Delete your account and data any time',
];

const CheckList: React.FC<{ items: string[] }> = ({ items }) => (
  <VStack gap={2}>
    {items.map((item) => (
      <HStack key={item} gap={2} align="start">
        <Check size={16} className="mt-0.5 shrink-0 text-[var(--color-text-accent)]" />
        <Text color="secondary">{item}</Text>
      </HStack>
    ))}
  </VStack>
);

/** Full-page sign-in at /login (two columns: form, then what you get and the privacy promises). */
export const LoginPage: React.FC<LoginPageProps> = ({
  session,
  profile,
  onBack,
  onEnterSimulator,
  onAuthSuccess,
  loginRequired = false,
}) => {
  const cloud = getAuthMode() === 'cloud';
  const signedIn = Boolean(session && profile) && (!loginRequired || session?.provider === 'supabase');

  return (
    <div
      className="flex min-h-screen flex-col bg-[var(--color-background-body)] text-[var(--color-text-primary)]"
      style={{
        backgroundImage:
          'linear-gradient(var(--color-border) 1px, transparent 1px), linear-gradient(90deg, var(--color-border) 1px, transparent 1px)',
        backgroundSize: '48px 48px',
        backgroundPosition: '-1px -1px',
      }}
    >
      <header className="border-b border-[var(--color-border)] bg-[var(--color-background-body)]/90 backdrop-blur">
        <nav aria-label="Login" className="flex w-full items-center justify-between gap-4 px-6 py-4 lg:px-12">
          <span className="font-mono-tabular text-sm font-semibold tracking-wide">AxisLab 6</span>
          <Button label="Back to home" variant="ghost" icon={<ArrowLeft size={14} />} onClick={onBack} />
        </nav>
      </header>

      <main className="flex flex-1 items-center justify-center px-6 py-12">
        <div className="grid w-full max-w-4xl gap-6 md:grid-cols-[1.1fr_1fr]">
          <Card padding={6}>
            {signedIn && session && profile ? (
              <VStack gap={4}>
                <Heading level={1}>You're signed in</Heading>
                <Text color="secondary">
                  Signed in as <strong className="text-[var(--color-text-primary)]">{profile.displayName}</strong>
                  {session.provider === 'local'
                    ? ' (guest, data stays in this browser).'
                    : session.email
                      ? ` (${session.email}).`
                      : '.'}
                </Text>
                <HStack gap={2} wrap="wrap">
                  <Button label="Open simulator" variant="primary" icon={<ArrowRight size={14} />} onClick={onEnterSimulator} />
                  <Button label="Back to home" variant="ghost" onClick={onBack} />
                </HStack>
              </VStack>
            ) : (
              <VStack gap={5}>
                <VStack gap={1}>
                  <span className="font-mono-tabular text-xs tracking-widest text-[var(--color-text-accent)]">
                    LOG IN
                  </span>
                  <Heading level={1}>Log in to AxisLab</Heading>
                  <Text color="secondary">
                    {cloud
                      ? 'Use Google or get a one-time link by email.'
                      : 'Use Google or email once accounts are switched on, or start now as a guest.'}
                  </Text>
                </VStack>
                <AuthForm onAuthSuccess={onAuthSuccess} />
              </VStack>
            )}
          </Card>

          <VStack gap={4}>
            <Card padding={5}>
              <VStack gap={3}>
                <Heading level={3}>What you get</Heading>
                <CheckList items={BENEFITS} />
              </VStack>
            </Card>
            <Card padding={5}>
              <VStack gap={3}>
                <HStack gap={2} align="center">
                  <ShieldCheck size={16} className="text-[var(--color-text-accent)]" />
                  <Heading level={3}>Privacy</Heading>
                </HStack>
                <CheckList items={PRIVACY} />
              </VStack>
            </Card>
            {!loginRequired && (
              <Text type="supporting" color="secondary">
                You can also use the simulator without signing in.{' '}
                <button
                  type="button"
                  onClick={onEnterSimulator}
                  className="cursor-pointer text-[var(--color-text-accent)] underline underline-offset-2"
                >
                  Open it now
                </button>
                .
              </Text>
            )}
          </VStack>
        </div>
      </main>
    </div>
  );
};
