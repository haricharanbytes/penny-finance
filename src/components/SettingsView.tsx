import React, { useRef, useState } from 'react';
import { CheckCircle2, Download, Plus, Trash2, Upload, Shield, LogOut } from 'lucide-react';
import type { CurrencyCode, TransactionType } from '../types/finance';
import { useFinance } from '../context/FinanceContext';
import { CURRENCY_META, validateWorkspaceImport } from '../utils/finance';
import { updateAccountPassword } from '../utils/authStore';

const SWATCH_COLORS = ['#44403C', '#15803D', '#0F766E', '#0369A1', '#4F46E5', '#6D28D9', '#B45309', '#BE185D'];

export function SettingsView() {
  const {
    account,
    workspace,
    updateProfile,
    updateSettings,
    addCategory,
    deleteCategory,
    importWorkspace,
    resetToDemoData,
    clearAllWorkspaceData,
    signOut,
  } = useFinance();

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [name, setName] = useState(workspace?.profile.name ?? '');
  const [email, setEmail] = useState(workspace?.profile.email ?? '');
  const [incomeTarget, setIncomeTarget] = useState(
    String(workspace?.profile.monthlyIncomeTarget ?? 6500)
  );
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Custom Category state
  const [catName, setCatName] = useState('');
  const [catType, setCatType] = useState<TransactionType>('expense');
  const [catColor, setCatColor] = useState(SWATCH_COLORS[0]);

  // Password change
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  if (!workspace || !account) return null;

  const showNotice = (msg: string) => {
    setErrorMsg(null);
    setStatusMsg(msg);
    window.setTimeout(() => setStatusMsg(null), 4000);
  };

  const handleProfileSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      setErrorMsg('Display name must be at least 2 characters.');
      return;
    }
    updateProfile({
      name: name.trim(),
      email: email.trim(),
      monthlyIncomeTarget: Math.max(0, Number(incomeTarget) || 0),
    });
    showNotice('Profile preferences saved.');
  };

  const handleAddCategory = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = catName.trim();
    if (clean.length < 2) {
      setErrorMsg('Category name must be at least 2 characters.');
      return;
    }
    if (workspace.categories.some((c) => c.name.toLowerCase() === clean.toLowerCase() && c.type === catType)) {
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
    link.download = `alder-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showNotice('Downloaded complete JSON workspace backup.');
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = validateWorkspaceImport(JSON.parse(text));
      if (!parsed) {
        setErrorMsg('Invalid backup file format. Please select a valid Alder JSON export.');
        return;
      }
      importWorkspace(parsed);
      setName(parsed.profile.name);
      setEmail(parsed.profile.email);
      setIncomeTarget(String(parsed.profile.monthlyIncomeTarget));
      showNotice('Workspace restored successfully from backup.');
    } catch {
      setErrorMsg('Could not read the selected JSON file.');
    } finally {
      e.target.value = '';
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await updateAccountPassword(account.id, currentPw, newPw);
    if (!res.ok) {
      setErrorMsg(res.error ?? 'Failed to update password.');
      return;
    }
    setCurrentPw('');
    setNewPw('');
    showNotice('Account password updated securely.');
  };

  const customCategories = workspace.categories.filter((c) => c.isCustom);

  return (
    <div className="space-y-8 max-w-4xl">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight text-[#1C1917] dark:text-[#F5F5F0]">
          Settings & Preferences
        </h2>
        <p className="text-sm text-[#78716C] dark:text-[#A8A29E] mt-1">
          Configure your profile, currency, appearance, custom categories, backups, and privacy controls.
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
        <h3 className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">Profile</h3>
        <form onSubmit={handleProfileSave} className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="set-name" className="block text-xs font-medium text-[#57534E] dark:text-[#A8A29E] mb-1">
              Display Name
            </label>
            <input
              id="set-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
            />
          </div>
          <div>
            <label htmlFor="set-email" className="block text-xs font-medium text-[#57534E] dark:text-[#A8A29E] mb-1">
              Email
            </label>
            <input
              id="set-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
            />
          </div>
          <div>
            <label htmlFor="set-target" className="block text-xs font-medium text-[#57534E] dark:text-[#A8A29E] mb-1">
              Monthly Income Target ({workspace.settings.currency})
            </label>
            <input
              id="set-target"
              type="number"
              min="0"
              value={incomeTarget}
              onChange={(e) => setIncomeTarget(e.target.value)}
              className="w-full px-3.5 py-2 text-sm font-mono tabular-nums rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
            />
          </div>
          <div className="sm:col-span-3 flex justify-end">
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110]"
            >
              Save Profile
            </button>
          </div>
        </form>
      </section>

      {/* Appearance & Currency */}
      <section className="p-6 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] space-y-5">
        <h3 className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
          Display & Regional
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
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
            <label htmlFor="set-currency" className="block text-xs font-medium text-[#57534E] dark:text-[#A8A29E] mb-2">
              Currency
            </label>
            <select
              id="set-currency"
              value={workspace.settings.currency}
              onChange={(e) => updateSettings({ currency: e.target.value as CurrencyCode })}
              className="w-full px-3 py-2 text-sm rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
            >
              {(Object.keys(CURRENCY_META) as CurrencyCode[]).map((code) => (
                <option key={code} value={code}>
                  {code} — {CURRENCY_META[code].label}
                </option>
              ))}
            </select>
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
              placeholder="e.g., Pet Care, Photography, Royalties"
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
              <div key={cat.id} className="py-2.5 flex items-center justify-between text-sm">
                <span className="flex items-center gap-2.5">
                  <span
                    className="w-2.5 h-2.5 rounded-xs"
                    style={{ backgroundColor: cat.color }}
                    aria-hidden="true"
                  />
                  <span className="font-medium text-[#1C1917] dark:text-[#F5F5F0]">{cat.name}</span>
                  <span className="text-xs text-[#78716C] dark:text-[#A8A29E]">· {cat.type}</span>
                </span>
                <button
                  type="button"
                  onClick={() => deleteCategory(cat.id)}
                  aria-label={`Delete custom category '${cat.name}'`}
                  className="p-1.5 rounded-lg text-[#78716C] hover:text-[#B91C1C] dark:hover:text-[#FCA5A5]"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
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
            Privacy & Security
          </h3>
        </div>

        <label className="flex items-center justify-between gap-4 cursor-pointer">
          <div>
            <p className="text-sm font-medium text-[#1C1917] dark:text-[#F5F5F0]">
              Privacy Mode (Hide Monetary Balances)
            </p>
            <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">
              Mask dollar amounts across dashboards and tables when sharing your screen.
            </p>
          </div>
          <input
            type="checkbox"
            checked={workspace.settings.hideBalances}
            onChange={(e) => updateSettings({ hideBalances: e.target.checked })}
            className="w-4 h-4 rounded border-[#D6D3D1]"
          />
        </label>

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
              value={currentPw}
              onChange={(e) => setCurrentPw(e.target.value)}
              placeholder={account.isDemo ? 'Optional in demo' : 'Current password'}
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
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              placeholder="Minimum 6 characters"
              className="w-full px-3 py-2 text-sm rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 text-xs font-medium rounded-lg border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420]"
          >
            Update Password
          </button>
        </form>
      </section>

      {/* Data Backup & Controls */}
      <section className="p-6 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] space-y-4">
        <div>
          <h3 className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
            Data Backup & Account Controls
          </h3>
          <p className="text-xs text-[#78716C] dark:text-[#A8A29E] mt-0.5">
            Export a full JSON snapshot of your workspace, restore from a previous backup, or reset data.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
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
            onClick={() => fileInputRef.current?.click()}
            className="px-3.5 py-2 text-xs font-medium rounded-lg border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420] flex items-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Import JSON Backup</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            onChange={handleImportBackup}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => {
              resetToDemoData();
              showNotice('Restored sample demo dataset.');
            }}
            className="px-3.5 py-2 text-xs font-medium rounded-lg border border-[#D6D3D1] dark:border-[#333330] text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]"
          >
            Load Sample Data
          </button>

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
                onClick={() => {
                  clearAllWorkspaceData();
                  setConfirmClear(false);
                  showNotice('All local records cleared.');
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
            onClick={signOut}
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
