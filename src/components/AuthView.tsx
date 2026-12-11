import React, { useState } from 'react';
import { Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { useFinance } from '../context/FinanceContext';

export function AuthView() {
  const { authStatus, signIn, setupOwner } = useFinance();
  const needsSetup = Boolean(authStatus?.needsSetup);

  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (needsSetup) {
      if (username.trim().length < 3) {
        setError('Enter a username of at least 3 characters.');
        return;
      }
      if (password.length < 8) {
        setError('Use a strong password of at least 8 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
      setSubmitting(true);
      try {
        const res = await setupOwner({
          username: username.trim(),
          password,
          displayName: displayName.trim() || username.trim(),
        });
        if (!res.ok) setError(res.error ?? 'Unable to initialize private access.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!username.trim() || !password) {
      setError('Enter both your username and password.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await signIn(username.trim(), password);
      if (!res.ok) setError(res.error ?? 'Invalid username or password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F8F6] dark:bg-[#111110] text-[#1C1917] dark:text-[#F5F5F0] flex flex-col lg:flex-row">
      {/* Left Minimal Editorial Panel */}
      <div className="lg:w-1/2 flex flex-col justify-between p-8 sm:p-12 lg:p-16 border-b lg:border-b-0 lg:border-r border-[#E7E5E0] dark:border-[#2A2A27] bg-white dark:bg-[#161614]">
        <div>
          <span className="font-display text-xl font-semibold tracking-tight">Alder</span>
        </div>

        <div className="my-12 lg:my-0 max-w-md space-y-6">
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight leading-[1.15] text-[#1C1917] dark:text-[#F5F5F0]">
            Private personal finance built for everyday clarity.
          </h1>
          <p className="text-[15px] leading-relaxed text-[#57534E] dark:text-[#A8A29E]">
            Track daily UPI, card, cash, and bank transactions in INR, plan monthly budgets, follow
            Indian financial years (April–March), and export clean CSV and PDF statements.
          </p>

          <div className="pt-4 border-t border-[#E7E5E0] dark:border-[#2A2A27] grid grid-cols-2 gap-6">
            <div>
              <p className="font-mono text-lg font-medium tabular-nums text-[#1C1917] dark:text-[#F5F5F0]">
                INR ₹ · IST
              </p>
              <p className="text-xs text-[#78716C] dark:text-[#A8A29E] mt-1">
                Indian numbering (₹1,00,000), DD/MM/YYYY, FY Apr–Mar
              </p>
            </div>
            <div>
              <p className="font-mono text-lg font-medium tabular-nums text-[#1C1917] dark:text-[#F5F5F0]">
                Single-Owner
              </p>
              <p className="text-xs text-[#78716C] dark:text-[#A8A29E] mt-1">
                Private server-verified access with scrypt password hashing
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs text-[#78716C] dark:text-[#A8A29E]">
          <ShieldCheck className="w-4 h-4 shrink-0 text-[#15803D]" aria-hidden="true" />
          <span>All financial records stay private on the server behind authenticated sessions.</span>
        </div>
      </div>

      {/* Right Single-User Login / One-Time Setup Gate */}
      <div className="lg:w-1/2 flex items-center justify-center p-6 sm:p-12 lg:p-16">
        <div className="w-full max-w-md space-y-7">
          <div className="space-y-2">
            <h2 className="text-2xl font-semibold tracking-tight">
              {needsSetup ? 'Set Up Private Access' : 'Sign in to Alder'}
            </h2>
            <p className="text-sm text-[#78716C] dark:text-[#A8A29E]">
              {needsSetup
                ? 'First-time launch: create your single private username and password. Registration is permanently locked once configured.'
                : 'Private personal workspace. Enter your credentials to unlock your financial ledger.'}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {needsSetup && (
              <div>
                <label
                  htmlFor="auth-display-name"
                  className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1.5"
                >
                  Your Name
                </label>
                <input
                  id="auth-display-name"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="e.g., Charan"
                  autoComplete="name"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#1A1A18] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] focus:outline-none focus:ring-2 focus:ring-[#1C1917] dark:focus:ring-[#F5F5F0]"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="auth-username"
                className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1.5"
              >
                Username
              </label>
              <input
                id="auth-username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Enter username"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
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
              <div className="relative">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={needsSetup ? 'Minimum 8 characters' : 'Enter password'}
                  autoComplete={needsSetup ? 'new-password' : 'current-password'}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  required
                  className="w-full pl-3.5 pr-10 py-2.5 text-sm rounded-lg bg-white dark:bg-[#1A1A18] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] focus:outline-none focus:ring-2 focus:ring-[#1C1917] dark:focus:ring-[#F5F5F0]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  title={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] transition-colors"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            {needsSetup && (
              <div>
                <label
                  htmlFor="auth-confirm-password"
                  className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1.5"
                >
                  Confirm Password
                </label>
                <input
                  id="auth-confirm-password"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  autoComplete="new-password"
                  required
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#1A1A18] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] focus:outline-none focus:ring-2 focus:ring-[#1C1917] dark:focus:ring-[#F5F5F0]"
                />
              </div>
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
                  : needsSetup
                  ? 'Save Credentials & Unlock'
                  : 'Unlock Ledger'}
              </span>
            </button>
          </form>

          <p className="text-xs text-[#78716C] dark:text-[#A8A29E] leading-relaxed">
            {needsSetup
              ? 'You can also define OWNER_USERNAME and OWNER_PASSWORD in server environment secrets at any time.'
              : 'Access is restricted to the single configured owner account.'}
          </p>
        </div>
      </div>
    </div>
  );
}
