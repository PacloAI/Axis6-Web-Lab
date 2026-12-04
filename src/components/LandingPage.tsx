import React, { useEffect, useRef, useState } from 'react';
import type { UserProfile, UserSession } from '../data/platformStore';
import { mountAsciiBackground, mountPixelWord } from './landing/effects';
import './landing/landing.css';

const SIMULATOR_PREVIEW_SRC = '/media/axislab-simulator-preview.png';
const REPO_URL = 'https://github.com/madiwka1/Robot-ARM-Real-Physics-Based-Sim-';
const PACLO_URL = 'https://paclo.online/';
const THEME_KEY = 'axislab_landing_theme';
const WORD = 'axislab';

interface LandingPageProps {
  session: UserSession | null;
  profile: UserProfile | null;
  onEnterSimulator: () => void;
  onOpenAuth: () => void;
  onSignOut: () => void;
  onOpenProfileModal: () => void;
  onOpenFeedbackModal: () => void;
}

/* Every figure below is measured; see README §11 "Benchmarking" for method and hardware. */
const KEY_RESULTS = [
  { value: '120 Hz', label: 'fixed-step physics', note: 'identical replays at any frame rate' },
  { value: '0.53 mm', label: 'mean IK error', note: 'Axis-6R · 10³ targets · 100% converged' },
  { value: '≤ 11', label: 'ARS iterations', note: 'to 100% ball-balance success, 3 robots' },
  { value: '0.04 ms', label: 'physics step', note: '≈195× real-time headroom' },
];

const EXPERIMENTS = [
  {
    tag: 'exp. 1',
    kind: 'dynamic release',
    title: 'Bottle flip',
    method: 'Throw found by headless search within rated joint speeds; two-collider ballasted bottle.',
    result: 'Released at 0.55 m, 2.6 m/s up, 8.4 rad/s; ≈330° in flight, lands upright. 8/8 at ±0.3° joint noise.',
  },
  {
    tag: 'exp. 2',
    kind: 'closed-loop control',
    title: 'Ball balance',
    method: 'Plate end effector; wrist tilt rates as actions. ẍ = 5/7·g·θ, θ̇ = 1.05·a (third-order).',
    result: 'Linear ARS policy reaches 100% success in 6–11 iterations on Axis-6R, SO-101 and Koch v1.1.',
  },
  {
    tag: 'exp. 3',
    kind: 'reinforcement learning',
    title: 'Reach & pick',
    method: 'Gymnasium-style env, end-effector Δxyz actions via DLS IK, 5 cm Fetch success threshold.',
    result: 'Reach: best 62.5–100% success within 100 iterations. Pick & lift: not yet solvable by a linear policy.',
  },
  {
    tag: 'exp. 4',
    kind: 'imitation data',
    title: 'Demonstrations',
    method: 'Teleoperate by joints or IK gizmo; auto-sampled keyframes with object poses at every frame.',
    result: 'Exports axislab.demonstration.v1 JSON / 18-column CSV, ready for LeRobot-style training.',
  },
];

const ROBOTS = [
  ['Axis-6R', '6', '0.92 m', '48 V industrial drives', '0.53 mm'],
  ['SO-101 (LeRobot)', '5', '≈ 0.40 m', '12 V Feetech STS3215', '1.81 mm'],
  ['Koch v1.1', '5', '≈ 0.30 m', '12 V Dynamixel XL430/XL330', '0.89 mm'],
];

const EQUATIONS = [
  { name: 'eq. 1 · damped least-squares ik', eq: '(JᵀJ + λ²I) Δq = Jᵀe,   λ = 0.06 + min(0.12, 0.15‖eₚ‖)' },
  { name: 'eq. 2 · augmented random search update', eq: 'W ← W + α / (b·σ_R) · Σ_top-b (r⁺ₖ − r⁻ₖ) δₖ' },
  { name: 'eq. 3 · ball on a tilting plate (per axis)', eq: 'ẍ = (5/7) g θ,   θ̇ = ω_max · a,   ω_max = 60°/s' },
];

const CITATION = `@software{axislab6,
  title  = {AxisLab 6: a browser-native physics lab for robot arms},
  author = {{paclo}},
  year   = {2026},
  url    = {${REPO_URL}},
  note   = {Rapier3D rigid-body physics, DLS inverse kinematics, ARS policies}
}`;

const NAV = [
  ['#abstract', 'abstract'],
  ['#results', 'results'],
  ['#experiments', 'experiments'],
  ['#methods', 'methods'],
  ['#robots', 'robots'],
  ['#cite', 'cite'],
];

/** paclo mark: rounded square with the "p" and the diamond, inked in the current theme. */
const Logo: React.FC = () => (
  <svg viewBox="0 0 512 512" aria-hidden="true">
    <rect width="512" height="512" rx="96" fill="currentColor" />
    <g transform="translate(-22 0)">
      <g fill="none" stroke="var(--bg)" strokeWidth="52">
        <path d="M212 150V362" />
        <circle cx="278" cy="216" r="66" />
      </g>
      <rect x="260" y="198" width="36" height="36" fill="var(--bg)" transform="rotate(45 278 216)" />
    </g>
  </svg>
);

const ThemeIcon: React.FC<{ dark: boolean }> = ({ dark }) =>
  dark ? (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
    </svg>
  );

/** One paper section: a narrow mono tag column ("01 / results") and the body. */
const Row: React.FC<{ id?: string; tag: string; children: React.ReactNode; className?: string }> = ({ id, tag, children, className }) => (
  <div id={id} className={`pl-row pl-rv ${className ?? ''}`}>
    <span className="pl-tag">{tag}</span>
    <div>{children}</div>
  </div>
);

export const LandingPage: React.FC<LandingPageProps> = ({
  session,
  profile,
  onEnterSimulator,
  onOpenAuth,
  onSignOut,
  onOpenProfileModal,
  onOpenFeedbackModal,
}) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const bgRef = useRef<HTMLCanvasElement>(null);
  const wordRef = useRef<HTMLHeadingElement>(null);
  const [theme, setTheme] = useState<'dark' | 'light'>(() =>
    typeof window !== 'undefined' && window.localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark',
  );
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    window.localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  // Canvas effects (ASCII robot background, pixel wordmark) and scroll reveal
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !bgRef.current || !wordRef.current) return;
    const stopBg = mountAsciiBackground(bgRef.current, root);
    const stopWord = mountPixelWord(wordRef.current, root);
    const items = root.querySelectorAll('.pl-rv');
    const io =
      'IntersectionObserver' in window
        ? new IntersectionObserver(
            (entries) =>
              entries.forEach((e) => {
                if (e.isIntersecting) {
                  e.target.classList.add('in');
                  io?.unobserve(e.target);
                }
              }),
            { threshold: 0.12, rootMargin: '0px 0px -6% 0px' },
          )
        : null;
    items.forEach((el) => (io ? io.observe(el) : el.classList.add('in')));
    return () => {
      stopBg();
      stopWord();
      io?.disconnect();
    };
  }, []);

  const copyCitation = () => {
    void navigator.clipboard?.writeText(CITATION).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    });
  };

  return (
    <div ref={rootRef} className="pl" data-theme={theme}>
      <canvas ref={bgRef} className="pl-bg" aria-hidden="true" />

      <div className="pl-content">
        <nav className="pl-nav" aria-label="Main">
          <a className="pl-brand" href="#top" aria-label="AxisLab home">
            <Logo />
            axislab <small>by paclo</small>
          </a>
          <div className="pl-links">
            {NAV.map(([href, label]) => (
              <a key={href} href={href}>
                {label}
              </a>
            ))}
          </div>
          <div className="pl-act">
            {session && profile ? (
              <>
                <button type="button" className="pl-textbtn" onClick={onOpenProfileModal}>
                  {profile.displayName}
                </button>
                <button type="button" className="pl-textbtn" onClick={onSignOut}>
                  sign out
                </button>
              </>
            ) : (
              <button type="button" className="pl-textbtn" onClick={onOpenAuth}>
                log in
              </button>
            )}
            <button
              type="button"
              className="pl-icon"
              aria-label={theme === 'dark' ? 'switch to light theme' : 'switch to dark theme'}
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            >
              <ThemeIcon dark={theme === 'dark'} />
            </button>
            <button type="button" className="pl-btn solid sm" onClick={onEnterSimulator}>
              open the lab
            </button>
          </div>
        </nav>

        <header id="top" className="pl-hero">
          <span className="pl-status">
            <span className="pl-dot" />
            research preview · v6 · open source
          </span>
          <h1 ref={wordRef} className="pl-word" aria-label="AxisLab" title="click to reassemble">
            {WORD.split('').map((ch, i) => (
              <span key={i} aria-hidden="true">
                {ch}
              </span>
            ))}
          </h1>
          <p className="pl-by">by paclo</p>
          <p className="pl-sub">a physics lab for robot arms, running in your browser</p>
          <p className="pl-lead">
            teleoperate real open-source arms, record demonstrations and train policies with reinforcement learning:
            deterministic 120 Hz rigid-body physics, measured kinematics, no install
          </p>
          <div className="pl-cta">
            <button type="button" className="pl-btn solid" onClick={onEnterSimulator}>
              open the lab <i>→</i>
            </button>
            <a className="pl-btn ghost" href="#abstract">
              read the paper
            </a>
          </div>
          <div className="pl-cue" aria-hidden="true">
            scroll
            <i />
          </div>
        </header>

        <main className="pl-wrap">
          <article className="pl-paper pl-glass">
            <Row id="abstract" tag="abstract" className="pl-abstract">
              <p>
                AxisLab is a browser-native laboratory for robot-arm research. Three arms, an industrial 6-DOF Axis-6R
                and the open-source SO-101 and Koch v1.1, run on a fixed-step Rapier3D world at 120 Hz with damped
                least-squares inverse kinematics. We report four experiments on one workbench, from a dynamic bottle
                flip to closed-loop ball balancing learned with Augmented Random Search, and release every
                demonstration in an open, training-ready format.
              </p>
            </Row>

            <Row id="results" tag="01 / key results">
              <h2>measured, not claimed</h2>
              <div className="pl-stats">
                {KEY_RESULTS.map((r) => (
                  <div key={r.label} className="pl-stat">
                    <b>{r.value}</b>
                    <span>{r.label}</span>
                    <small>{r.note}</small>
                  </div>
                ))}
              </div>
              <p className="pl-note">node 24 · ryzen 7 7730u · method in README §11</p>
            </Row>

            <Row id="experiments" tag="02 / experiments">
              <h2>four experiments, one workbench</h2>
              <div className="pl-exps">
                {EXPERIMENTS.map((e) => (
                  <section key={e.title} className="pl-exp">
                    <header>
                      <span>{e.tag}</span>
                      <em>{e.kind}</em>
                    </header>
                    <h3>{e.title}</h3>
                    <p>
                      <strong>method.</strong> {e.method}
                    </p>
                    <p>
                      <strong>result.</strong> {e.result}
                    </p>
                  </section>
                ))}
              </div>
              <figure className="pl-fig">
                <img
                  src={SIMULATOR_PREVIEW_SRC}
                  alt="Simulator workbench with joint sliders, demonstration timeline, and power telemetry graph"
                  loading="lazy"
                />
                <figcaption>
                  <span>fig. 1 · the live workbench</span>
                  <span>joint control, demonstration timeline, per-joint power</span>
                </figcaption>
              </figure>
            </Row>

            <Row id="methods" tag="03 / methods">
              <h2>models and update rules</h2>
              <div className="pl-eqs">
                {EQUATIONS.map((q) => (
                  <div key={q.name} className="pl-eq">
                    <span>{q.name}</span>
                    <code>{q.eq}</code>
                  </div>
                ))}
              </div>
            </Row>

            <Row id="robots" tag="04 / robot models">
              <h2>three arms, published geometry</h2>
              <div className="pl-table-wrap">
                <table className="pl-table">
                  <thead>
                    <tr>
                      {['robot', 'dof', 'reach', 'actuators', 'ik error (mean)'].map((h) => (
                        <th key={h} scope="col">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {ROBOTS.map((r) => (
                      <tr key={r[0]}>
                        {r.map((cell, i) => (
                          <td key={i}>{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="pl-note">link lengths from the published SO-ARM100 and Koch v1.1 URDFs</p>
            </Row>

            <Row id="privacy" tag="05 / data & privacy">
              <h2>what we store, and what we don't</h2>
              <div className="pl-cols3">
                <div>
                  <h3>sign-in</h3>
                  <p>
                    Google or a one-time email link, no passwords. Your email stays with the sign-in provider and is
                    never copied into app tables or used for marketing.
                  </p>
                </div>
                <div>
                  <h3>your data</h3>
                  <p>
                    A display name, preferences and the work you choose to save. Row-level security means only you
                    can read your rows; guests store nothing outside the browser.
                  </p>
                </div>
                <div>
                  <h3>your control</h3>
                  <p>
                    Delete your account any time from your profile: profile and demonstrations are erased, feedback
                    is anonymized.
                  </p>
                </div>
              </div>
            </Row>

            <Row id="cite" tag="06 / cite">
              <h2>cite this work</h2>
              <div className="pl-cite">
                <pre>{CITATION}</pre>
                <button type="button" className="pl-copy-btn" onClick={copyCitation}>
                  {copied ? 'copied' : 'copy bibtex'}
                </button>
              </div>
            </Row>
          </article>

          <section className="pl-band pl-glass pl-rv">
            <h2>run the experiments yourself</h2>
            <p>
              everything above runs live in your browser. open the lab as a guest, or sign in to export datasets and
              train policies
            </p>
            <div className="pl-cta">
              <button type="button" className="pl-btn solid" onClick={onEnterSimulator}>
                open the lab <i>→</i>
              </button>
              <a className="pl-btn ghost" href={REPO_URL} target="_blank" rel="noopener noreferrer">
                source on github
              </a>
            </div>
          </section>
        </main>

        <footer className="pl-foot">
          <div className="pl-ft">
            <div className="pl-fgrid">
              <div>
                <a className="pl-brand" href="#top">
                  <Logo />
                  axislab <small>by paclo</small>
                </a>
                <p className="pl-about">a browser-native physics lab for robot arms</p>
              </div>
              <div className="pl-fcol">
                <h4>lab</h4>
                <button type="button" onClick={onEnterSimulator}>
                  open the lab
                </button>
                {!session && (
                  <button type="button" onClick={onOpenAuth}>
                    log in
                  </button>
                )}
                <button type="button" onClick={onOpenFeedbackModal}>
                  send feedback
                </button>
              </div>
              <div className="pl-fcol">
                <h4>research</h4>
                <a href="#experiments">experiments</a>
                <a href="#methods">methods</a>
                <a href="#cite">cite</a>
              </div>
              <div className="pl-fcol">
                <h4>project</h4>
                <a href={REPO_URL} target="_blank" rel="noopener noreferrer">
                  github
                </a>
                <a href={PACLO_URL} target="_blank" rel="noopener noreferrer">
                  paclo.online
                </a>
                <a href="#privacy">privacy</a>
              </div>
            </div>
            <div className="pl-copyline">
              <span>© paclo · axislab 6</span>
              <span>rapier3d · three.js · react 19</span>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
};
