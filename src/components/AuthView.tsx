import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';

type AuthMode = 'login' | 'register' | 'reset';

const PRESET_QUESTIONS = [
  'What city were you born in?',
  'What was the name of your first school?',
  'What is your favorite childhood memory?',
  'What is the name of your first pet?',
  'Custom security question...',
];

export function AuthView() {
  const {
    signIn,
    completeDeferredSignIn,
    registerAccount,
    fetchRecoveryOptions,
    resetPassword,
  } = useFinance();

  const [mode, setMode] = useState<AuthMode>('login');

  // Shared / Login state managed via React useState hooks
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ username?: string; password?: string }>({});
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const unlockTimerRef = useRef<number | null>(null);

  // Registration state
  const [displayName, setDisplayName] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [selectedQuestion, setSelectedQuestion] = useState(PRESET_QUESTIONS[0]);
  const [customQuestion, setCustomQuestion] = useState('');
  const [recoveryAnswer, setRecoveryAnswer] = useState('');

  // Reset Password state
  const [resetStep, setResetStep] = useState<'lookup' | 'verify'>('lookup');
  const [resetMethod, setResetMethod] = useState<'question' | 'code'>('question');
  const [loadedQuestion, setLoadedQuestion] = useState<string | null>(null);
  const [hasSecurityQuestion, setHasSecurityQuestion] = useState(false);
  const [hasRecoveryCode, setHasRecoveryCode] = useState(true);
  const [resetAnswer, setResetAnswer] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    return () => {
      if (unlockTimerRef.current !== null) {
        window.clearTimeout(unlockTimerRef.current);
      }
    };
  }, []);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
    setInfo(null);
    setFieldErrors({});
    setSuccessMessage(null);
    if (next === 'reset') {
      setResetStep('lookup');
      setLoadedQuestion(null);
      setResetAnswer('');
      setResetCode('');
      setNewPassword('');
      setConfirmNewPassword('');
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setSuccessMessage(null);

    const nextFieldErrors: { username?: string; password?: string } = {};
    const cleanUser = username.trim();
    if (!cleanUser) {
      nextFieldErrors.username = 'Please enter your User ID or username.';
    } else if (cleanUser.length < 3) {
      nextFieldErrors.username = 'User ID must be at least 3 characters.';
    }
    if (!password) {
      nextFieldErrors.password = 'Please enter your password.';
    }

    if (nextFieldErrors.username || nextFieldErrors.password) {
      setFieldErrors(nextFieldErrors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const res = await signIn(cleanUser, password, { deferUnlock: true });
      if (!res.ok) {
        setError(res.error ?? 'Invalid User ID or password. Please check your credentials and try again.');
        return;
      }
      const signedInName = res.displayName || res.username || cleanUser;
      setSuccessMessage(`Login successful! Welcome back, ${signedInName}. Opening your workspace...`);
      unlockTimerRef.current = window.setTimeout(() => {
        completeDeferredSignIn();
      }, 750);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);

    const cleanUser = username.trim();
    if (cleanUser.length < 3 || cleanUser.length > 50 || !/^[a-zA-Z0-9._@-]+$/.test(cleanUser)) {
      setError(
        'Username must be 3–50 characters (letters, numbers, dot, underscore, hyphen, or @).'
      );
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

    const activeQuestion =
      selectedQuestion === 'Custom security question...'
        ? customQuestion.trim()
        : selectedQuestion;

    if (activeQuestion.length < 5) {
      setError('Enter a security question (at least 5 characters) for password recovery.');
      return;
    }
    if (recoveryAnswer.trim().length < 2) {
      setError('Enter a recovery answer (at least 2 characters) so you can reset your password if forgotten.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await registerAccount({
        username: cleanUser,
        password,
        displayName: displayName.trim() || cleanUser,
        recoveryQuestion: activeQuestion,
        recoveryAnswer: recoveryAnswer.trim(),
      });
      if (!res.ok) {
        setError(res.error ?? 'Unable to create your account.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleLookupRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);

    const cleanUser = username.trim();
    if (!cleanUser) {
      setError('Enter your username first.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetchRecoveryOptions(cleanUser);
      if (!res.ok) {
        setError(res.error ?? 'Unable to look up recovery options.');
        return;
      }
      if (!res.found) {
        setError(
          'No recovery question or code is saved for that username yet. If you haven’t created an account, switch to Create Account.'
        );
        return;
      }
      setHasSecurityQuestion(Boolean(res.hasSecurityQuestion));
      setHasRecoveryCode(Boolean(res.hasRecoveryCode));
      setLoadedQuestion(res.recoveryQuestion ?? null);
      setResetMethod(res.hasSecurityQuestion ? 'question' : 'code');
      setResetStep('verify');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);

    if (resetMethod === 'question' && !resetAnswer.trim()) {
      setError('Enter your recovery answer.');
      return;
    }
    if (resetMethod === 'code' && !resetCode.trim()) {
      setError('Enter your recovery code.');
      return;
    }
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('New passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await resetPassword({
        username: username.trim(),
        method: resetMethod,
        recoveryAnswer: resetMethod === 'question' ? resetAnswer.trim() : undefined,
        recoveryCode: resetMethod === 'code' ? resetCode.trim() : undefined,
        newPassword,
      });
      if (!res.ok) {
        setError(res.error ?? 'Unable to reset password.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F8F6] dark:bg-[#111110] text-[#1C1917] dark:text-[#F5F5F0] flex flex-col lg:flex-row">
      {/* Left Minimal Editorial Panel */}
      <div className="lg:w-1/2 flex flex-col justify-between p-8 sm:p-12 lg:p-16 border-b lg:border-b-0 lg:border-r border-[#E7E5E0] dark:border-[#2A2A27] bg-white dark:bg-[#161614]">
        <div className="flex items-center gap-2.5">
          <img
            src="/favicon.svg"
            alt=""
            aria-hidden="true"
            className="w-7 h-7 rounded-md shrink-0"
          />
          <span className="font-display text-xl font-semibold tracking-tight">Alder</span>
        </div>

        <div className="my-10 lg:my-0 max-w-md space-y-6">
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight leading-[1.15] text-[#1C1917] dark:text-[#F5F5F0]">
            Private personal finance built for everyday clarity.
          </h1>
          <p className="text-[15px] leading-relaxed text-[#57534E] dark:text-[#A8A29E]">
            Track daily UPI, card, cash, and bank transactions in INR, manage monthly salary, loans,
            budgets, and Indian financial years (April–March) with your own private account.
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
                Private Ledger
              </p>
              <p className="text-xs text-[#78716C] dark:text-[#A8A29E] mt-1">
                Salted scrypt credential security &amp; isolated account storage
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs text-[#78716C] dark:text-[#A8A29E]">
          <ShieldCheck className="w-4 h-4 shrink-0 text-[#15803D]" aria-hidden="true" />
          <span>Credentials are hashed securely on the server and never stored in plain text.</span>
        </div>
      </div>

      {/* Right Authentication Panel */}
      <div className="lg:w-1/2 flex items-center justify-center p-6 sm:p-12 lg:p-16">
        <div className="w-full max-w-md space-y-6">
          {/* Mode Switcher Tabs (Sign In / Create Account) */}
          {mode !== 'reset' ? (
            <div
              role="tablist"
              aria-label="Account access"
              className="grid grid-cols-2 p-1 rounded-lg bg-[#ECEAE4] dark:bg-[#1E1E1B] border border-[#E2DFD7] dark:border-[#2C2C28]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                data-testid="tab-signin"
                onClick={() => switchMode('login')}
                className={`py-2 px-3 rounded-md text-xs font-medium transition-colors ${
                  mode === 'login'
                    ? 'bg-white dark:bg-[#2A2A26] text-[#1C1917] dark:text-[#F5F5F0] shadow-xs'
                    : 'text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'register'}
                data-testid="tab-register"
                onClick={() => switchMode('register')}
                className={`py-2 px-3 rounded-md text-xs font-medium transition-colors ${
                  mode === 'register'
                    ? 'bg-white dark:bg-[#2A2A26] text-[#1C1917] dark:text-[#F5F5F0] shadow-xs'
                    : 'text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]'
                }`}
              >
                Create Account
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              Back to Sign In
            </button>
          )}

          {/* Heading */}
          <div className="space-y-1.5">
            <h2 className="text-2xl font-semibold tracking-tight">
              {mode === 'login'
                ? 'Sign in to Alder'
                : mode === 'register'
                ? 'Create your Alder account'
                : 'Reset your password'}
            </h2>
            <p className="text-sm text-[#78716C] dark:text-[#A8A29E]">
              {mode === 'login'
                ? 'Enter your username and password to open your personal financial ledger.'
                : mode === 'register'
                ? 'Choose your own username, password, and recovery question for reliable permanent access.'
                : resetStep === 'lookup'
                ? 'Enter your username to verify with your security question or recovery code.'
                : 'Verify your recovery details and set a new password.'}
            </p>
          </div>

          {/* SIGN IN FORM */}
          {mode === 'login' && (
            <form onSubmit={handleLoginSubmit} className="space-y-4" noValidate>
              <div>
                <label
                  htmlFor="auth-username"
                  className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1.5"
                >
                  User ID / Username
                </label>
                <input
                  id="auth-username"
                  type="text"
                  value={username}
                  disabled={Boolean(successMessage)}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    if (fieldErrors.username) {
                      setFieldErrors((prev) => ({ ...prev, username: undefined }));
                    }
                    if (error) setError(null);
                  }}
                  placeholder="Enter your User ID"
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  aria-invalid={Boolean(fieldErrors.username)}
                  aria-describedby={fieldErrors.username ? 'auth-username-error' : undefined}
                  required
                  className={`w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#1A1A18] border text-[#1C1917] dark:text-[#F5F5F0] focus:outline-none focus:ring-2 transition-colors disabled:opacity-60 ${
                    fieldErrors.username
                      ? 'border-[#DC2626] dark:border-[#EF4444] focus:ring-[#DC2626]'
                      : 'border-[#D6D3D1] dark:border-[#333330] focus:ring-[#1C1917] dark:focus:ring-[#F5F5F0]'
                  }`}
                />
                {fieldErrors.username && (
                  <p
                    id="auth-username-error"
                    className="mt-1.5 text-xs text-[#B91C1C] dark:text-[#FCA5A5] flex items-center gap-1"
                  >
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{fieldErrors.username}</span>
                  </p>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="auth-password"
                    className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1]"
                  >
                    Password
                  </label>
                  <button
                    type="button"
                    data-testid="link-forgot-password"
                    onClick={() => switchMode('reset')}
                    className="text-xs font-medium text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] underline underline-offset-2"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    disabled={Boolean(successMessage)}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (fieldErrors.password) {
                        setFieldErrors((prev) => ({ ...prev, password: undefined }));
                      }
                      if (error) setError(null);
                    }}
                    placeholder="Enter password"
                    autoComplete="current-password"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    aria-invalid={Boolean(fieldErrors.password)}
                    aria-describedby={fieldErrors.password ? 'auth-password-error' : undefined}
                    required
                    className={`w-full pl-3.5 pr-10 py-2.5 text-sm rounded-lg bg-white dark:bg-[#1A1A18] border text-[#1C1917] dark:text-[#F5F5F0] focus:outline-none focus:ring-2 transition-colors disabled:opacity-60 ${
                      fieldErrors.password
                        ? 'border-[#DC2626] dark:border-[#EF4444] focus:ring-[#DC2626]'
                        : 'border-[#D6D3D1] dark:border-[#333330] focus:ring-[#1C1917] dark:focus:ring-[#F5F5F0]'
                    }`}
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
                {fieldErrors.password && (
                  <p
                    id="auth-password-error"
                    className="mt-1.5 text-xs text-[#B91C1C] dark:text-[#FCA5A5] flex items-center gap-1"
                  >
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{fieldErrors.password}</span>
                  </p>
                )}
              </div>

              {error && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-[#FEF2F2] dark:bg-[#2B1717] border border-[#FECACA] dark:border-[#5C2626] text-xs text-[#B91C1C] dark:text-[#FCA5A5] flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              {successMessage && (
                <div
                  role="status"
                  data-testid="login-success-banner"
                  className="p-3.5 rounded-lg bg-[#F0FDF4] dark:bg-[#122619] border border-[#BBF7D0] dark:border-[#1E4D2B] text-xs text-[#15803D] dark:text-[#86EFAC] space-y-2.5"
                >
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span className="font-medium leading-relaxed">{successMessage}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (unlockTimerRef.current !== null) {
                        window.clearTimeout(unlockTimerRef.current);
                      }
                      completeDeferredSignIn();
                    }}
                    className="inline-flex items-center gap-1.5 font-medium underline underline-offset-2 hover:opacity-80"
                  >
                    <span>Continue to Dashboard</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}

              {info && !successMessage && (
                <div className="p-3 rounded-lg bg-[#F0FDF4] dark:bg-[#122619] border border-[#BBF7D0] dark:border-[#1E4D2B] text-xs text-[#15803D] dark:text-[#86EFAC]">
                  {info}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || Boolean(successMessage)}
                className="w-full py-2.5 px-4 rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110] text-sm font-medium hover:bg-[#292524] dark:hover:bg-[#E7E5E0] transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {successMessage ? (
                  <>
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    <span>Signed In</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-4 h-4" aria-hidden="true" />
                    <span>{submitting ? 'Verifying...' : 'Unlock Ledger'}</span>
                  </>
                )}
              </button>

              <p className="text-xs text-center text-[#78716C] dark:text-[#A8A29E] pt-1">
                New here or want your own credentials?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="font-medium text-[#1C1917] dark:text-[#F5F5F0] underline underline-offset-2"
                >
                  Create Username &amp; Password
                </button>
              </p>
            </form>
          )}

          {/* CREATE ACCOUNT FORM */}
          {mode === 'register' && (
            <form onSubmit={handleRegisterSubmit} className="space-y-3.5" noValidate>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="reg-username"
                    className="block text-xs font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1"
                  >
                    Username *
                  </label>
                  <input
                    id="reg-username"
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="e.g., charan.k"
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    required
                    className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-[#1A1A18] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] focus:outline-none focus:ring-2 focus:ring-[#1C1917] dark:focus:ring-[#F5F5F0]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="reg-display-name"
                    className="block text-xs font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1"
                  >
                    Display Name
                  </label>
                  <input
                    id="reg-display-name"
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="e.g., Charan"
                    autoComplete="name"
                    className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-[#1A1A18] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] focus:outline-none focus:ring-2 focus:ring-[#1C1917] dark:focus:ring-[#F5F5F0]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="reg-password"
                  className="block text-xs font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1"
                >
                  Password (minimum 8 characters) *
                </label>
                <div className="relative">
                  <input
                    id="reg-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Create a strong password"
                    autoComplete="new-password"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    required
                    className="w-full pl-3 pr-10 py-2 text-sm rounded-lg bg-white dark:bg-[#1A1A18] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] focus:outline-none focus:ring-2 focus:ring-[#1C1917] dark:focus:ring-[#F5F5F0]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Eye className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="reg-confirm-password"
                  className="block text-xs font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1"
                >
                  Confirm Password *
                </label>
                <input
                  id="reg-confirm-password"
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  autoComplete="new-password"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  required
                  className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-[#1A1A18] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] focus:outline-none focus:ring-2 focus:ring-[#1C1917] dark:focus:ring-[#F5F5F0]"
                />
              </div>

              <div className="pt-2 border-t border-[#E7E5E0] dark:border-[#2A2A27] space-y-2.5">
                <p className="text-xs font-medium text-[#57534E] dark:text-[#A8A29E]">
                  Password Recovery (in case you forget your password)
                </p>
                <div>
                  <label
                    htmlFor="reg-recovery-question"
                    className="block text-xs font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1"
                  >
                    Security Question *
                  </label>
                  <select
                    id="reg-recovery-question"
                    value={selectedQuestion}
                    onChange={(e) => setSelectedQuestion(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-[#1A1A18] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] focus:outline-none focus:ring-2 focus:ring-[#1C1917] dark:focus:ring-[#F5F5F0]"
                  >
                    {PRESET_QUESTIONS.map((q) => (
                      <option key={q} value={q}>
                        {q}
                      </option>
                    ))}
                  </select>
                </div>

                {selectedQuestion === 'Custom security question...' && (
                  <div>
                    <label
                      htmlFor="reg-custom-question"
                      className="block text-xs font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1"
                    >
                      Your Custom Question *
                    </label>
                    <input
                      id="reg-custom-question"
                      type="text"
                      value={customQuestion}
                      onChange={(e) => setCustomQuestion(e.target.value)}
                      placeholder="Write a question only you know"
                      required
                      className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-[#1A1A18] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] focus:outline-none focus:ring-2 focus:ring-[#1C1917] dark:focus:ring-[#F5F5F0]"
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="reg-recovery-answer"
                    className="block text-xs font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1"
                  >
                    Recovery Answer *
                  </label>
                  <input
                    id="reg-recovery-answer"
                    type="text"
                    value={recoveryAnswer}
                    onChange={(e) => setRecoveryAnswer(e.target.value)}
                    placeholder="Answer (case-insensitive)"
                    autoComplete="off"
                    required
                    className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-[#1A1A18] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] focus:outline-none focus:ring-2 focus:ring-[#1C1917] dark:focus:ring-[#F5F5F0]"
                  />
                </div>
              </div>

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
                <UserPlus className="w-4 h-4" aria-hidden="true" />
                <span>{submitting ? 'Creating Account...' : 'Create Account & Sign In'}</span>
              </button>
            </form>
          )}

          {/* RESET PASSWORD FLOW */}
          {mode === 'reset' && resetStep === 'lookup' && (
            <form onSubmit={handleLookupRecovery} className="space-y-4" noValidate>
              <div>
                <label
                  htmlFor="reset-username"
                  className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1.5"
                >
                  Username
                </label>
                <input
                  id="reset-username"
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter your username"
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  required
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#1A1A18] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] focus:outline-none focus:ring-2 focus:ring-[#1C1917] dark:focus:ring-[#F5F5F0]"
                />
              </div>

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
                <KeyRound className="w-4 h-4" aria-hidden="true" />
                <span>{submitting ? 'Checking...' : 'Continue to Recovery'}</span>
              </button>
            </form>
          )}

          {mode === 'reset' && resetStep === 'verify' && (
            <form onSubmit={handleResetSubmit} className="space-y-4" noValidate>
              <div className="flex items-center justify-between text-xs text-[#57534E] dark:text-[#A8A29E] bg-[#F5F5F4] dark:bg-[#1D1D1A] px-3 py-2 rounded-lg border border-[#E7E5E0] dark:border-[#2A2A27]">
                <span>
                  Account: <strong className="font-mono text-[#1C1917] dark:text-[#F5F5F0]">@{username.trim()}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setResetStep('lookup');
                    setError(null);
                  }}
                  className="underline underline-offset-2 hover:text-[#1C1917] dark:hover:text-[#F5F5F0]"
                >
                  Change
                </button>
              </div>

              {hasSecurityQuestion && hasRecoveryCode && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setResetMethod('question');
                      setError(null);
                    }}
                    className={`py-1.5 px-2.5 rounded-lg text-xs font-medium border transition-colors ${
                      resetMethod === 'question'
                        ? 'bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110] border-[#1C1917] dark:border-[#F5F5F0]'
                        : 'bg-white dark:bg-[#1A1A18] text-[#57534E] dark:text-[#A8A29E] border-[#D6D3D1] dark:border-[#333330]'
                    }`}
                  >
                    Security Question
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setResetMethod('code');
                      setError(null);
                    }}
                    className={`py-1.5 px-2.5 rounded-lg text-xs font-medium border transition-colors ${
                      resetMethod === 'code'
                        ? 'bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110] border-[#1C1917] dark:border-[#F5F5F0]'
                        : 'bg-white dark:bg-[#1A1A18] text-[#57534E] dark:text-[#A8A29E] border-[#D6D3D1] dark:border-[#333330]'
                    }`}
                  >
                    Recovery Code
                  </button>
                </div>
              )}

              {resetMethod === 'question' ? (
                <div>
                  <label
                    htmlFor="reset-answer"
                    className="block text-xs font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1.5"
                  >
                    {loadedQuestion ?? 'Security Question Answer'}
                  </label>
                  <input
                    id="reset-answer"
                    type="text"
                    value={resetAnswer}
                    onChange={(e) => setResetAnswer(e.target.value)}
                    placeholder="Enter your recovery answer"
                    autoComplete="off"
                    required
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#1A1A18] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] focus:outline-none focus:ring-2 focus:ring-[#1C1917] dark:focus:ring-[#F5F5F0]"
                  />
                </div>
              ) : (
                <div>
                  <label
                    htmlFor="reset-code"
                    className="block text-xs font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1.5"
                  >
                    Recovery Code
                  </label>
                  <input
                    id="reset-code"
                    type="text"
                    value={resetCode}
                    onChange={(e) => setResetCode(e.target.value)}
                    placeholder="ALDER-XXXX-XXXX-XXXX"
                    autoCapitalize="characters"
                    autoCorrect="off"
                    spellCheck={false}
                    required
                    className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg bg-white dark:bg-[#1A1A18] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] focus:outline-none focus:ring-2 focus:ring-[#1C1917] dark:focus:ring-[#F5F5F0]"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="reset-new-password"
                  className="block text-xs font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1"
                >
                  New Password (minimum 8 characters)
                </label>
                <div className="relative">
                  <input
                    id="reset-new-password"
                    type={showNewPassword ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Enter new password"
                    autoComplete="new-password"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    required
                    className="w-full pl-3.5 pr-10 py-2.5 text-sm rounded-lg bg-white dark:bg-[#1A1A18] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] focus:outline-none focus:ring-2 focus:ring-[#1C1917] dark:focus:ring-[#F5F5F0]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((prev) => !prev)}
                    aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]"
                  >
                    {showNewPassword ? (
                      <EyeOff className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Eye className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="reset-confirm-password"
                  className="block text-xs font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1"
                >
                  Confirm New Password
                </label>
                <input
                  id="reset-confirm-password"
                  type={showNewPassword ? 'text' : 'password'}
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  autoComplete="new-password"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  required
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#1A1A18] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] focus:outline-none focus:ring-2 focus:ring-[#1C1917] dark:focus:ring-[#F5F5F0]"
                />
              </div>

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
                <KeyRound className="w-4 h-4" aria-hidden="true" />
                <span>{submitting ? 'Resetting...' : 'Reset Password & Sign In'}</span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
