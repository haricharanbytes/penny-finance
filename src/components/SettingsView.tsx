import React, { useEffect, useRef, useState } from 'react';
import { Check, CheckCircle2, Copy, Download, GitMerge, HardDrive, Pencil, Plus, RefreshCw, Trash2, Upload, Shield, LogOut, X } from 'lucide-react';
import type { TransactionType } from '../types/finance';
import { useFinance } from '../context/FinanceContext';
import { getTodayIstIso, validateWorkspaceImport } from '../utils/finance';
import { decodeTransferSnapshot, encodeTransferSnapshot } from '../utils/localPersistence';

const SWATCH_COLORS = ['#44403C', '#15803D', '#0F766E', '#0369A1', '#4F46E5', '#6D28D9', '#B45309', '#BE185D'];

export function SettingsView() {
  const {
    authStatus,
    workspace,
    updateProfile,
    updateSettings,
    addCategory,
    updateCategory,
    deleteCategory,
    importWorkspace,
    clearAllWorkspaceData,
    changePassword,
    updateRecoverySettings,
    signOut,
    syncNow,
  } = useFinance();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mergeFileInputRef = useRef<HTMLInputElement | null>(null);

  const [name, setName] = useState(workspace?.profile.name ?? '');
  const [email, setEmail] = useState(workspace?.profile.email ?? '');
  const [incomeTarget, setIncomeTarget] = useState(
    String(workspace?.profile.monthlyIncomeTarget ?? 0)
  );
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Custom Category state
  const [catName, setCatName] = useState('');
  const [catType, setCatType] = useState<TransactionType>('expense');
  const [catColor, setCatColor] = useState(SWATCH_COLORS[0]);
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editingCatName, setEditingCatName] = useState('');

  // Password change & Account Recovery
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [pwSubmitting, setPwSubmitting] = useState(false);
  const [recCurrentPw, setRecCurrentPw] = useState('');
  const [recQuestion, setRecQuestion] = useState(
    authStatus?.recoveryQuestion || 'What city were you born in?'
  );
  const [recAnswer, setRecAnswer] = useState('');
  const [recSubmitting, setRecSubmitting] = useState(false);
  const [generatedRecCode, setGeneratedRecCode] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [showTransferPanel, setShowTransferPanel] = useState(false);
  const [transferInput, setTransferInput] = useState('');

  // Keep local profile form inputs in sync when updated from another device
  const profileSaveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!workspace) return;
    setName(workspace.profile.name);
    setEmail(workspace.profile.email);
    setIncomeTarget(String(workspace.profile.monthlyIncomeTarget));
  }, [
    workspace?.profile.name,
    workspace?.profile.email,
    workspace?.profile.monthlyIncomeTarget,
  ]);

  useEffect(() => {
    return () => {
      if (profileSaveTimerRef.current !== null) {
        window.clearTimeout(profileSaveTimerRef.current);
      }
    };
  }, []);

  if (!workspace || !authStatus) return null;

  const showNotice = (msg: string) => {
    setErrorMsg(null);
    setStatusMsg(msg);
    window.setTimeout(() => setStatusMsg(null), 4000);
  };

  const commitProfileIfChanged = (
    nextName: string,
    nextEmail: string,
    nextTargetStr: string
  ) => {
    const cleanName = nextName.trim();
    const cleanEmail = nextEmail.trim();
    const cleanTarget = Math.max(0, Number(nextTargetStr) || 0);
    if (cleanName.length < 2) return;
    if (
      cleanName === workspace.profile.name &&
      cleanEmail === workspace.profile.email &&
      cleanTarget === workspace.profile.monthlyIncomeTarget
    ) {
      return;
    }
    setErrorMsg(null);
    updateProfile({
      name: cleanName,
      email: cleanEmail,
      monthlyIncomeTarget: cleanTarget,
    });
  };

  const scheduleProfileAutoSave = (
    nextName: string,
    nextEmail: string,
    nextTargetStr: string
  ) => {
    if (profileSaveTimerRef.current !== null) {
      window.clearTimeout(profileSaveTimerRef.current);
    }
    profileSaveTimerRef.current = window.setTimeout(() => {
      commitProfileIfChanged(nextName, nextEmail, nextTargetStr);
    }, 500);
  };

  const handleProfileSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (profileSaveTimerRef.current !== null) {
      window.clearTimeout(profileSaveTimerRef.current);
    }
    if (name.trim().length < 2) {
      setErrorMsg('Display name must be at least 2 characters.');
      return;
    }
    commitProfileIfChanged(name, email, incomeTarget);
  };

  const handleAddCategory = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = catName.trim();
    if (clean.length < 2) {
      setErrorMsg('Category name must be at least 2 characters.');
      return;
    }
    if (
      workspace.categories.some(
        (c) => c.name.toLowerCase() === clean.toLowerCase() && c.type === catType
      )
    ) {
      setErrorMsg('A category with this name already exists.');
      return;
    }
    addCategory({ name: clean, type: catType, color: catColor });
    setCatName('');
    showNotice(`Added custom category "${clean}".`);
  };

  const handleExportBackup = () => {
    const json = JSON.stringify(workspace, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `alder-backup-${getTodayIstIso()}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showNotice('Downloaded complete JSON workspace backup.');
  };

  const handleImportBackup = async (
    e: React.ChangeEvent<HTMLInputElement>,
    mode: 'replace' | 'merge'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = validateWorkspaceImport(JSON.parse(text));
      if (!parsed) {
        setErrorMsg('Invalid backup file format. Please select a valid Alder JSON export.');
        return;
      }
      const ok = await importWorkspace(parsed, mode);
      if (!ok) {
        setErrorMsg('Could not restore backup. Please try again.');
        return;
      }
      if (mode === 'replace') {
        setName(parsed.profile.name);
        setEmail(parsed.profile.email);
        setIncomeTarget(String(parsed.profile.monthlyIncomeTarget));
        showNotice('Workspace replaced from backup and saved locally across devices.');
      } else {
        showNotice('Device backup merged cleanly without duplicating existing records.');
      }
    } catch {
      setErrorMsg('Could not read the selected JSON file.');
    } finally {
      e.target.value = '';
    }
  };

  const handleCopyTransferCode = async () => {
    try {
      const code = encodeTransferSnapshot(workspace);
      await navigator.clipboard.writeText(code);
      showNotice('Copied portable device transfer code to clipboard.');
    } catch {
      setErrorMsg('Unable to copy automatically. Use Export JSON Backup instead.');
    }
  };

  const handleApplyTransferCode = async (mode: 'merge' | 'replace') => {
    const decoded = decodeTransferSnapshot(transferInput);
    if (!decoded) {
      setErrorMsg('Invalid transfer code or JSON snapshot. Paste an ALDER1 code or JSON backup.');
      return;
    }
    const ok = await importWorkspace(decoded, mode);
    if (!ok) {
      setErrorMsg('Could not apply device snapshot.');
      return;
    }
    setTransferInput('');
    setShowTransferPanel(false);
    showNotice(
      mode === 'merge'
        ? 'Merged records from device transfer snapshot cleanly.'
        : 'Replaced ledger from device transfer snapshot.'
    );
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setPwSubmitting(true);
    const res = await changePassword(currentPw, newPw);
    setPwSubmitting(false);
    if (!res.ok) {
      setErrorMsg(res.error ?? 'Failed to update password.');
      return;
    }
    setCurrentPw('');
    setNewPw('');
    showNotice('Password updated and hashed securely on the server.');
  };

  const handleRecoveryUpdate = async (e: React.FormEvent, regenerateOnly = false) => {
    e.preventDefault();
    setErrorMsg(null);
    setRecSubmitting(true);
    const res = await updateRecoverySettings({
      currentPassword: recCurrentPw,
      recoveryQuestion: regenerateOnly ? undefined : recQuestion.trim(),
      recoveryAnswer: regenerateOnly ? undefined : recAnswer.trim(),
      regenerateRecoveryCode: regenerateOnly,
    });
    setRecSubmitting(false);
    if (!res.ok) {
      setErrorMsg(res.error ?? 'Failed to update recovery settings.');
      return;
    }
    setRecCurrentPw('');
    setRecAnswer('');
    if (res.recoveryCode) {
      setGeneratedRecCode(res.recoveryCode);
    }
    showNotice(
      regenerateOnly
        ? 'Generated a new Recovery Code. Save it in a safe place.'
        : 'Account recovery settings saved securely.'
    );
  };

  const customCategories = workspace.categories.filter((c) => c.isCustom);

  return (
    <div className="space-y-8 max-w-4xl">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight text-[#1C1917] dark:text-[#F5F5F0]">
          Settings & Preferences
        </h2>
        <p className="text-sm text-[#78716C] dark:text-[#A8A29E] mt-1">
          Configure your personal profile, appearance, custom categories, backups, and private access controls.
        </p>
      </div>

      {statusMsg && (
        <div
          role="status"
          className="px-4 py-3 rounded-xl bg-[#F0FDF4] dark:bg-[#13261A] border border-[#BBF7D0] dark:border-[#214D30] text-xs text-[#15803D] dark:text-[#4ADE80] flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{statusMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="px-4 py-3 rounded-xl bg-[#FEF2F2] dark:bg-[#2B1717] border border-[#FECACA] dark:border-[#5C2626] text-xs text-[#B91C1C] dark:text-[#FCA5A5]"
        >
          {errorMsg}
        </div>
      )}

      {/* Profile */}
      <section className="p-6 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">Profile</h3>
          {authStatus.username && (
            <span className="font-mono text-xs text-[#78716C] dark:text-[#A8A29E]">
              Owner login: @{authStatus.username}
            </span>
          )}
        </div>
        <form onSubmit={handleProfileSave} className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="set-name" className="block text-xs font-medium text-[#57534E] dark:text-[#A8A29E] mb-1">
              Display Name
            </label>
            <input
              id="set-name"
              type="text"
              value={name}
              onChange={(e) => {
                const v = e.target.value;
                setName(v);
                scheduleProfileAutoSave(v, email, incomeTarget);
              }}
              onBlur={() => commitProfileIfChanged(name, email, incomeTarget)}
              className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
            />
          </div>
          <div>
            <label htmlFor="set-email" className="block text-xs font-medium text-[#57534E] dark:text-[#A8A29E] mb-1">
              Email (for statements)
            </label>
            <input
              id="set-email"
              type="email"
              value={email}
              onChange={(e) => {
                const v = e.target.value;
                setEmail(v);
                scheduleProfileAutoSave(name, v, incomeTarget);
              }}
              onBlur={() => commitProfileIfChanged(name, email, incomeTarget)}
              className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
            />
          </div>
          <div>
            <label htmlFor="set-target" className="block text-xs font-medium text-[#57534E] dark:text-[#A8A29E] mb-1">
              Monthly Income Target (₹ INR)
            </label>
            <input
              id="set-target"
              type="number"
              min="0"
              value={incomeTarget}
              onChange={(e) => {
                const v = e.target.value;
                setIncomeTarget(v);
                scheduleProfileAutoSave(name, email, v);
              }}
              onBlur={() => commitProfileIfChanged(name, email, incomeTarget)}
              className="w-full px-3.5 py-2 text-sm font-mono tabular-nums rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
            />
          </div>
          <div className="sm:col-span-3 flex items-center justify-between text-xs text-[#78716C] dark:text-[#A8A29E]">
            <span>Changes save automatically to the database and sync across your devices.</span>
          </div>
        </form>
      </section>

      {/* Appearance & India Localization */}
      <section className="p-6 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] space-y-5">
        <h3 className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
          Display & India Localization
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <div>
            <p className="text-xs font-medium text-[#57534E] dark:text-[#A8A29E] mb-2">Theme</p>
            <div className="grid grid-cols-2 p-1 rounded-lg bg-[#ECEAE4] dark:bg-[#242420]">
              <button
                type="button"
                onClick={() => updateSettings({ theme: 'light' })}
                aria-pressed={workspace.settings.theme === 'light'}
                className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                  workspace.settings.theme === 'light'
                    ? 'bg-white dark:bg-[#1A1A18] text-[#1C1917] dark:text-[#F5F5F0] shadow-xs'
                    : 'text-[#57534E] dark:text-[#A8A29E]'
                }`}
              >
                Light
              </button>
              <button
                type="button"
                onClick={() => updateSettings({ theme: 'dark' })}
                aria-pressed={workspace.settings.theme === 'dark'}
                className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                  workspace.settings.theme === 'dark'
                    ? 'bg-white dark:bg-[#1A1A18] text-[#1C1917] dark:text-[#F5F5F0] shadow-xs'
                    : 'text-[#57534E] dark:text-[#A8A29E]'
                }`}
              >
                Dark
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="set-week" className="block text-xs font-medium text-[#57534E] dark:text-[#A8A29E] mb-2">
              Calendar Week Starts On
            </label>
            <select
              id="set-week"
              value={workspace.settings.startOfWeek}
              onChange={(e) =>
                updateSettings({ startOfWeek: e.target.value as 'sunday' | 'monday' })
              }
              className="w-full px-3 py-2 text-sm rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
            >
              <option value="monday">Monday</option>
              <option value="sunday">Sunday</option>
            </select>
          </div>
        </div>

        <div className="pt-4 border-t border-[#ECEAE4] dark:border-[#262623] grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
          <div>
            <p className="text-[#78716C] dark:text-[#A8A29E]">Currency</p>
            <p className="mt-0.5 font-mono font-medium text-[#1C1917] dark:text-[#F5F5F0]">
              INR (₹)
            </p>
          </div>
          <div>
            <p className="text-[#78716C] dark:text-[#A8A29E]">Number Format</p>
            <p className="mt-0.5 font-mono font-medium text-[#1C1917] dark:text-[#F5F5F0]">
              ₹1,00,000.00
            </p>
          </div>
          <div>
            <p className="text-[#78716C] dark:text-[#A8A29E]">Date & Timezone</p>
            <p className="mt-0.5 font-mono font-medium text-[#1C1917] dark:text-[#F5F5F0]">
              DD/MM/YYYY · IST
            </p>
          </div>
          <div>
            <p className="text-[#78716C] dark:text-[#A8A29E]">Financial Year</p>
            <p className="mt-0.5 font-mono font-medium text-[#1C1917] dark:text-[#F5F5F0]">
              April – March
            </p>
          </div>
        </div>
      </section>

      {/* Custom Categories */}
      <section className="p-6 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] space-y-4">
        <div>
          <h3 className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
            Custom Categories
          </h3>
          <p className="text-xs text-[#78716C] dark:text-[#A8A29E] mt-0.5">
            Create personal categories that also participate in automatic transaction matching.
          </p>
        </div>

        <form onSubmit={handleAddCategory} className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[180px]">
            <label htmlFor="cat-name" className="block text-xs font-medium text-[#57534E] dark:text-[#A8A29E] mb-1">
              Category Name
            </label>
            <input
              id="cat-name"
              type="text"
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder="e.g., Domestic Help, Society Maintenance, Tax Saving"
              className="w-full px-3 py-2 text-sm rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
            />
          </div>
          <div>
            <label htmlFor="cat-type" className="block text-xs font-medium text-[#57534E] dark:text-[#A8A29E] mb-1">
              Type
            </label>
            <select
              id="cat-type"
              value={catType}
              onChange={(e) => setCatType(e.target.value as TransactionType)}
              className="px-3 py-2 text-sm rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
            >
              <option value="expense">Expense</option>
              <option value="income">Income</option>
            </select>
          </div>
          <div>
            <p className="text-xs font-medium text-[#57534E] dark:text-[#A8A29E] mb-1.5">Color</p>
            <div className="flex items-center gap-1.5">
              {SWATCH_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setCatColor(hex)}
                  aria-label={`Select color ${hex}`}
                  className={`w-6 h-6 rounded-md transition-transform ${
                    catColor === hex ? 'ring-2 ring-offset-2 ring-[#1C1917] dark:ring-[#F5F5F0]' : ''
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          </div>
          <button
            type="submit"
            className="px-3.5 py-2 text-xs font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110] flex items-center gap-1 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Add Category</span>
          </button>
        </form>

        {customCategories.length > 0 && (
          <div className="pt-3 border-t border-[#ECEAE4] dark:border-[#262623] divide-y divide-[#ECEAE4] dark:divide-[#262623]">
            {customCategories.map((cat) => (
              <div key={cat.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                {editingCatId === cat.id ? (
                  <div className="flex items-center gap-2 flex-1">
                    <input
                      type="text"
                      value={editingCatName}
                      onChange={(e) => setEditingCatName(e.target.value)}
                      className="flex-1 px-2.5 py-1 text-sm rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const trimmed = editingCatName.trim();
                        if (trimmed.length < 2) {
                          setErrorMsg('Category name must be at least 2 characters.');
                          return;
                        }
                        updateCategory(cat.id, { name: trimmed });
                        setEditingCatId(null);
                        showNotice(`Renamed category to "${trimmed}".`);
                      }}
                      aria-label="Save category name"
                      className="p-1.5 rounded-lg text-[#15803D] dark:text-[#4ADE80] hover:bg-[#F0FDF4] dark:hover:bg-[#13261A]"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingCatId(null)}
                      aria-label="Cancel rename"
                      className="p-1.5 rounded-lg text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <>
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: cat.color }}
                        aria-hidden="true"
                      />
                      <span className="font-medium text-[#1C1917] dark:text-[#F5F5F0] truncate">
                        {cat.icon ? `${cat.icon} ` : ''}
                        {cat.name}
                      </span>
                      <span className="text-xs text-[#78716C] dark:text-[#A8A29E] shrink-0">
                        · {cat.type}
                      </span>
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCatId(cat.id);
                          setEditingCatName(cat.name);
                        }}
                        aria-label={`Edit custom category '${cat.name}'`}
                        className="p-1.5 rounded-lg text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteCategory(cat.id)}
                        aria-label={`Delete custom category '${cat.name}'`}
                        className="p-1.5 rounded-lg text-[#78716C] hover:text-[#B91C1C] dark:hover:text-[#FCA5A5]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Privacy & Security */}
      <section className="p-6 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] space-y-5">
        <div className="flex items-center gap-2">
          <Shield className="w-4 h-4 text-[#57534E] dark:text-[#A8A29E]" aria-hidden="true" />
          <h3 className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
            Privacy & Private Access
          </h3>
        </div>

        <label className="flex items-center justify-between gap-4 cursor-pointer">
          <div>
            <p className="text-sm font-medium text-[#1C1917] dark:text-[#F5F5F0]">
              Privacy Mode (Hide Rupee Balances)
            </p>
            <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">
              Mask INR amounts across dashboards and tables when sharing your screen.
            </p>
          </div>
          <input
            type="checkbox"
            checked={workspace.settings.hideBalances}
            onChange={(e) => updateSettings({ hideBalances: e.target.checked })}
            className="w-4 h-4 rounded border-[#D6D3D1]"
          />
        </label>

        {authStatus.usesEnvCredentials ? (
          <div className="pt-4 border-t border-[#ECEAE4] dark:border-[#262623]">
            <p className="text-xs text-[#57534E] dark:text-[#A8A29E]">
              Credentials are managed via server environment secrets (<code className="font-mono">OWNER_USERNAME</code> and <code className="font-mono">OWNER_PASSWORD</code>). Update them in your environment configuration to rotate your password.
            </p>
          </div>
        ) : (
          <form
            onSubmit={handlePasswordChange}
            className="pt-4 border-t border-[#ECEAE4] dark:border-[#262623] grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
          >
            <div>
              <label htmlFor="pw-curr" className="block text-xs font-medium text-[#57534E] dark:text-[#A8A29E] mb-1">
                Current Password
              </label>
              <input
                id="pw-curr"
                type="password"
                autoComplete="current-password"
                required
                value={currentPw}
                onChange={(e) => setCurrentPw(e.target.value)}
                placeholder="Enter current password"
                className="w-full px-3 py-2 text-sm rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
              />
            </div>
            <div>
              <label htmlFor="pw-new" className="block text-xs font-medium text-[#57534E] dark:text-[#A8A29E] mb-1">
                New Password
              </label>
              <input
                id="pw-new"
                type="password"
                autoComplete="new-password"
                required
                value={newPw}
                onChange={(e) => setNewPw(e.target.value)}
                placeholder="Minimum 8 characters"
                className="w-full px-3 py-2 text-sm rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
              />
            </div>
            <button
              type="submit"
              disabled={pwSubmitting}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420] disabled:opacity-50"
            >
              {pwSubmitting ? 'Updating...' : 'Update Password'}
            </button>
          </form>
        )}

        {!authStatus.usesEnvCredentials && (
          <form
            onSubmit={(e) => void handleRecoveryUpdate(e, false)}
            className="pt-4 border-t border-[#ECEAE4] dark:border-[#262623] space-y-3"
          >
            <div>
              <p className="text-sm font-medium text-[#1C1917] dark:text-[#F5F5F0]">
                Account Recovery (Forgot Password Protection)
              </p>
              <p className="text-xs text-[#78716C] dark:text-[#A8A29E] mt-0.5">
                {authStatus.hasRecoverySetup
                  ? 'Recovery is active on this account. You can update your security question or generate a new backup recovery code below.'
                  : 'Set a security question and backup recovery code so you can reset your password anytime if forgotten.'}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label
                  htmlFor="rec-curr-pw"
                  className="block text-xs font-medium text-[#57534E] dark:text-[#A8A29E] mb-1"
                >
                  Current Password
                </label>
                <input
                  id="rec-curr-pw"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={recCurrentPw}
                  onChange={(e) => setRecCurrentPw(e.target.value)}
                  placeholder="Verify current password"
                  className="w-full px-3 py-2 text-sm rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
                />
              </div>
              <div>
                <label
                  htmlFor="rec-question"
                  className="block text-xs font-medium text-[#57534E] dark:text-[#A8A29E] mb-1"
                >
                  Security Question
                </label>
                <input
                  id="rec-question"
                  type="text"
                  value={recQuestion}
                  onChange={(e) => setRecQuestion(e.target.value)}
                  placeholder="e.g., What city were you born in?"
                  className="w-full px-3 py-2 text-sm rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
                />
              </div>
              <div>
                <label
                  htmlFor="rec-answer"
                  className="block text-xs font-medium text-[#57534E] dark:text-[#A8A29E] mb-1"
                >
                  Recovery Answer
                </label>
                <input
                  id="rec-answer"
                  type="text"
                  autoComplete="off"
                  value={recAnswer}
                  onChange={(e) => setRecAnswer(e.target.value)}
                  placeholder="Enter new answer"
                  className="w-full px-3 py-2 text-sm rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="submit"
                disabled={recSubmitting}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110] hover:bg-[#292524] dark:hover:bg-[#E7E5E0] disabled:opacity-50"
              >
                {recSubmitting ? 'Saving...' : 'Save Recovery Question'}
              </button>
              <button
                type="button"
                disabled={recSubmitting || !recCurrentPw}
                onClick={(e) => void handleRecoveryUpdate(e, true)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420] disabled:opacity-50"
              >
                Generate New Recovery Code
              </button>
            </div>

            {generatedRecCode && (
              <div className="p-3 rounded-lg bg-[#F0FDF4] dark:bg-[#122619] border border-[#BBF7D0] dark:border-[#1E4D2B] flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-[#15803D] dark:text-[#86EFAC]">
                  <span className="font-medium">New Recovery Code (save now): </span>
                  <code className="font-mono font-semibold select-all">{generatedRecCode}</code>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(generatedRecCode);
                    showNotice('Recovery code copied to clipboard.');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium bg-white dark:bg-[#1A2E20] border border-[#BBF7D0] dark:border-[#245A34] text-[#15803D] dark:text-[#86EFAC]"
                >
                  <Copy className="w-3 h-3" aria-hidden="true" />
                  Copy
                </button>
              </div>
            )}
          </form>
        )}
      </section>

      {/* Local Storage & Cross-Device Backup */}
      <section className="p-6 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-[#57534E] dark:text-[#A8A29E]" aria-hidden="true" />
              <h3 className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
                Local Storage & Cross-Device Persistence
              </h3>
            </div>
            <p className="text-xs text-[#78716C] dark:text-[#A8A29E] mt-1">
              Your ledger is saved locally on this device (IndexedDB) and automatically synced with your other signed-in devices. Use Merge Backup or Transfer Code to move data directly between devices without any cloud account.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={syncing}
            onClick={async () => {
              setSyncing(true);
              const ok = await syncNow();
              setSyncing(false);
              if (ok) {
                showNotice('Ledger synced with the latest data across your devices.');
              } else {
                setErrorMsg('Unable to reach server right now. Data remains saved locally on this device.');
              }
            }}
            className="px-3.5 py-2 text-xs font-medium rounded-lg border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420] flex items-center gap-1.5 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{syncing ? 'Syncing...' : 'Sync Now'}</span>
          </button>

          <button
            type="button"
            onClick={handleExportBackup}
            className="px-3.5 py-2 text-xs font-medium rounded-lg border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420] flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export JSON Backup</span>
          </button>

          <button
            type="button"
            onClick={() => mergeFileInputRef.current?.click()}
            className="px-3.5 py-2 text-xs font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110] hover:opacity-90 flex items-center gap-1.5"
          >
            <GitMerge className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Merge Device Backup</span>
          </button>
          <input
            ref={mergeFileInputRef}
            type="file"
            accept="application/json"
            onChange={(e) => void handleImportBackup(e, 'merge')}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-3.5 py-2 text-xs font-medium rounded-lg border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420] flex items-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Replace from Backup</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            onChange={(e) => void handleImportBackup(e, 'replace')}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => setShowTransferPanel((v) => !v)}
            aria-expanded={showTransferPanel}
            className="px-3.5 py-2 text-xs font-medium rounded-lg border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420] flex items-center gap-1.5"
          >
            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Device Transfer Code</span>
          </button>
        </div>

        {showTransferPanel && (
          <div className="p-4 rounded-xl bg-[#FAF9F6] dark:bg-[#141413] border border-[#E7E5E0] dark:border-[#2A2A27] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-medium text-[#1C1917] dark:text-[#F5F5F0]">
                Direct Device-to-Device Snapshot Transfer
              </p>
              <button
                type="button"
                onClick={() => void handleCopyTransferCode()}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] hover:bg-white dark:hover:bg-[#1A1A18] flex items-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Copy This Device&apos;s Snapshot</span>
              </button>
            </div>
            <div>
              <label
                htmlFor="transfer-snapshot-input"
                className="block text-xs text-[#78716C] dark:text-[#A8A29E] mb-1"
              >
                Paste a transfer code (<code className="font-mono">ALDER1:...</code>) or JSON backup from another device
              </label>
              <textarea
                id="transfer-snapshot-input"
                rows={3}
                value={transferInput}
                onChange={(e) => setTransferInput(e.target.value)}
                placeholder="Paste ALDER1:... code here"
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-[#1A1A18] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleApplyTransferCode('merge')}
                className="px-3.5 py-1.5 text-xs font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110]"
              >
                Merge Snapshot
              </button>
              <button
                type="button"
                onClick={() => void handleApplyTransferCode('replace')}
                className="px-3.5 py-1.5 text-xs font-medium rounded-lg border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
              >
                Replace Ledger
              </button>
            </div>
          </div>
        )}

        <div className="pt-4 border-t border-[#ECEAE4] dark:border-[#262623] flex flex-wrap items-center gap-3">
          {!confirmClear ? (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-[#FECACA] dark:border-[#5C2626] text-[#B91C1C] dark:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#2B1717]"
            >
              Clear All Data
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  await clearAllWorkspaceData();
                  setIncomeTarget('0');
                  setConfirmClear(false);
                  showNotice('All financial records reset to ₹0 locally and across signed-in devices.');
                }}
                className="px-3.5 py-2 text-xs font-medium rounded-lg bg-[#B91C1C] text-white"
              >
                Confirm Erase
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="px-3 py-2 text-xs text-[#57534E] dark:text-[#A8A29E]"
              >
                Cancel
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => void signOut()}
            className="ml-auto px-3.5 py-2 text-xs font-medium rounded-lg text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] flex items-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </div>
      </section>
    </div>
  );
}
