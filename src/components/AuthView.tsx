import React, { useState } from 'react';
import { ArrowRight, Lock, ShieldCheck } from 'lucide-react';
import { useFinance } from '../context/FinanceContext';

export function AuthView() {
  const { signIn, register, enterDemoMode } = useFinance();
  const [mode, setMode] = useState<'signin' | 'register'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [includeStarterData, setIncludeStarterData] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'signin') {
        const res = await signIn(email, password);
        if (!res.ok) setError(res.error ?? 'Unable to sign in.');
      } else {
        const res = await register({ name, email, password, includeStarterData });
        if (!res.ok) setError(res.error ?? 'Unable to create account.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemo = async () => {
    setError(null);
    setSubmitting(true);
    try {
      await enterDemoMode();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F8F6] dark:bg-[#111110] text-[#1C1917] dark:text-[#F5F5F0] flex flex-col lg:flex-row">
      {/* Left Editorial Brand Canvas */}
      <div className="lg:w-1/2 flex flex-col justify-between p-8 sm:p-12 lg:p-16 border-b lg:border-b-0 lg:border-r border-[#E7E5E0] dark:border-[#2A2A27] bg-white dark:bg-[#161614]">
        <div>
          <span className="font-display text-xl font-semibold tracking-tight">Alder</span>
        </div>

        <div className="my-12 lg:my-0 max-w-md space-y-6">
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight leading-[1.15] text-[#1C1917] dark:text-[#F5F5F0]">
            Clarity for every dollar, bill, and long-term goal.
          </h1>
          <p className="text-[15px] leading-relaxed text-[#57534E] dark:text-[#A8A29E]">
            An all-in-one personal finance workspace designed for calm daily money management.
            Track expenses, forecast budgets, monitor subscriptions, log financial reflections, and
            export clean statements in seconds.
          </p>

          <div className="pt-4 border-t border-[#E7E5E0] dark:border-[#2A2A27] grid grid-cols-2 gap-6">
            <div>
              <p className="font-mono text-lg font-medium tabular-nums text-[#1C1917] dark:text-[#F5F5F0]">
                100% Local
              </p>
              <p className="text-xs text-[#78716C] dark:text-[#A8A29E] mt-1">
                Salted PBKDF2 sign-in & private browser vault
              </p>
            </div>
            <div>
              <p className="font-mono text-lg font-medium tabular-nums text-[#1C1917] dark:text-[#F5F5F0]">
                CSV & PDF
              </p>
              <p className="text-xs text-[#78716C] dark:text-[#A8A29E] mt-1">
                Instant monthly and annual financial reports
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs text-[#78716C] dark:text-[#A8A29E]">
          <ShieldCheck className="w-4 h-4 shrink-0 text-[#15803D]" aria-hidden="true" />
          <span>Your financial records remain strictly on this device with full JSON backup.</span>
        </div>
      </div>

      {/* Right Authentication Form */}
      <div className="lg:w-1/2 flex items-center justify-center p-6 sm:p-12 lg:p-16">
        <div className="w-full max-w-md space-y-8">
          <div className="space-y-2">
            <h2 className="text-2xl font-semibold tracking-tight">
              {mode === 'signin' ? 'Sign in to your ledger' : 'Create your workspace'}
            </h2>
            <p className="text-sm text-[#78716C] dark:text-[#A8A29E]">
              {mode === 'signin'
                ? 'Enter your local account credentials or jump straight into the seeded demo.'
                : 'Set up a private account secured with client-side PBKDF2 password hashing.'}
            </p>
          </div>

          {/* Segmented Mode Selector */}
          <div
            role="tablist"
            aria-label="Authentication mode"
            className="grid grid-cols-2 p-1 rounded-lg bg-[#ECEAE4] dark:bg-[#1F1F1C]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signin'}
              onClick={() => {
                setMode('signin');
                setError(null);
              }}
              className={`py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'signin'
                  ? 'bg-white dark:bg-[#2A2A27] text-[#1C1917] dark:text-[#F5F5F0] shadow-xs'
                  : 'text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'register'
                  ? 'bg-white dark:bg-[#2A2A27] text-[#1C1917] dark:text-[#F5F5F0] shadow-xs'
                  : 'text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]'
              }`}
            >
              Create Account
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {mode === 'register' && (
              <div>
                <label
                  htmlFor="auth-name"
                  className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1.5"
                >
                  Full Name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Alex Rivera"
                  autoComplete="name"
                  required
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#1A1A18] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] focus:outline-none focus:ring-2 focus:ring-[#1C1917] dark:focus:ring-[#F5F5F0]"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="auth-email"
                className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1.5"
              >
                Email Address
              </label>
              <input
                id="auth-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                required
                className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#1A1A18] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] focus:outline-none focus:ring-2 focus:ring-[#1C1917] dark:focus:ring-[#F5F5F0]"
              />
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1.5"
              >
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'register' ? 'Minimum 6 characters' : 'Enter your password'}
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                required
                className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#1A1A18] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] focus:outline-none focus:ring-2 focus:ring-[#1C1917] dark:focus:ring-[#F5F5F0]"
              />
            </div>

            {mode === 'register' && (
              <label className="flex items-start gap-2.5 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeStarterData}
                  onChange={(e) => setIncludeStarterData(e.target.checked)}
                  className="mt-0.5 rounded border-[#D6D3D1] text-[#1C1917] focus:ring-[#1C1917]"
                />
                <span className="text-xs text-[#57534E] dark:text-[#A8A29E] leading-relaxed">
                  Include sample transactions, budgets, and goals so I can explore right away
                </span>
              </label>
            )}

            {error && (
              <div
                role="alert"
                className="p-3 rounded-lg bg-[#FEF2F2] dark:bg-[#2B1717] border border-[#FECACA] dark:border-[#5C2626] text-xs text-[#B91C1C] dark:text-[#FCA5A5]"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110] text-sm font-medium hover:bg-[#292524] dark:hover:bg-[#E7E5E0] transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <Lock className="w-4 h-4" aria-hidden="true" />
              <span>
                {submitting
                  ? 'Verifying...'
                  : mode === 'signin'
                  ? 'Sign In'
                  : 'Create Workspace'}
              </span>
            </button>
          </form>

          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-[#E7E5E0] dark:border-[#2A2A27]" />
            <span className="mx-3 text-xs text-[#78716C] dark:text-[#A8A29E]">or</span>
            <div className="flex-grow border-t border-[#E7E5E0] dark:border-[#2A2A27]" />
          </div>

          <button
            type="button"
            onClick={handleDemo}
            disabled={submitting}
            className="w-full py-2.5 px-4 rounded-lg bg-white dark:bg-[#1A1A18] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] text-sm font-medium hover:bg-[#F5F5F4] dark:hover:bg-[#242420] transition-colors flex items-center justify-center gap-2"
          >
            <span>Explore Demo Workspace</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
