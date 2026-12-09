import React, { useMemo, useState } from 'react';
import { Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import type { JournalEntry } from '../types/finance';
import { useFinance } from '../context/FinanceContext';
import { formatCurrency, formatIndianDate, getTodayIstIso } from '../utils/finance';

const ENTRY_CATEGORIES: { value: JournalEntry['category']; label: string }[] = [
  { value: 'activity', label: 'Daily Activity' },
  { value: 'purchase', label: 'Purchase Note' },
  { value: 'milestone', label: 'Milestone' },
  { value: 'reflection', label: 'Reflection' },
];

export function JournalView() {
  const { workspace, upsertJournalEntry, deleteJournalEntry } = useFinance();
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<'all' | JournalEntry['category']>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<JournalEntry | null>(null);

  const [date, setDate] = useState(() => getTodayIstIso());
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState<JournalEntry['category']>('activity');
  const [mood, setMood] = useState<JournalEntry['mood']>('positive');
  const [relatedAmount, setRelatedAmount] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [error, setError] = useState<string | null>(null);

  const entries = useMemo(() => {
    if (!workspace) return [];
    const q = search.trim().toLowerCase();
    return [...workspace.journal]
      .filter((entry) => {
        if (catFilter !== 'all' && entry.category !== catFilter) return false;
        if (q) {
          return (
            entry.title.toLowerCase().includes(q) ||
            entry.content.toLowerCase().includes(q) ||
            entry.tags.some((t) => t.toLowerCase().includes(q))
          );
        }
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  }, [workspace, search, catFilter]);

  if (!workspace) return null;
  const { currency, hideBalances } = workspace.settings;

  const openNew = () => {
    setEditing(null);
    setDate(getTodayIstIso());
    setTitle('');
    setContent('');
    setCategory('activity');
    setMood('positive');
    setRelatedAmount('');
    setTagsInput('');
    setError(null);
    setModalOpen(true);
  };

  const openEdit = (entry: JournalEntry) => {
    setEditing(entry);
    setDate(entry.date);
    setTitle(entry.title);
    setContent(entry.content);
    setCategory(entry.category);
    setMood(entry.mood);
    setRelatedAmount(entry.relatedAmount ? String(entry.relatedAmount) : '');
    setTagsInput(entry.tags.join(', '));
    setError(null);
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (title.trim().length < 2) {
      setError('Enter an entry title.');
      return;
    }
    if (content.trim().length < 4) {
      setError('Write a brief note for this journal entry.');
      return;
    }
    const amt = relatedAmount ? Number(relatedAmount) : undefined;
    if (amt !== undefined && (!Number.isFinite(amt) || amt < 0)) {
      setError('Related amount must be a valid positive number.');
      return;
    }

    const tags = tagsInput
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 6);

    upsertJournalEntry({
      id: editing?.id,
      date,
      title: title.trim(),
      content: content.trim(),
      category,
      mood,
      relatedAmount: amt,
      tags,
    });
    setModalOpen(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-[#1C1917] dark:text-[#F5F5F0]">
            Activity Journal
          </h2>
          <p className="text-sm text-[#78716C] dark:text-[#A8A29E] mt-1">
            Capture daily activities, purchase context, financial milestones, and personal reflections.
          </p>
        </div>

        <button
          type="button"
          onClick={openNew}
          className="px-3.5 py-2 text-xs font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110] hover:bg-[#292524] dark:hover:bg-[#E7E5E0] transition-colors flex items-center gap-1.5 self-start sm:self-auto whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>New Entry</span>
        </button>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="relative flex-1">
          <Search
            className="w-4 h-4 text-[#78716C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search journal entries"
            placeholder="Search journal entries or tags..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] text-[#1C1917] dark:text-[#F5F5F0]"
          />
        </div>

        <div
          role="tablist"
          aria-label="Filter journal by category"
          className="inline-flex p-1 rounded-lg bg-[#ECEAE4] dark:bg-[#1F1F1C] overflow-x-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={catFilter === 'all'}
            onClick={() => setCatFilter('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              catFilter === 'all'
                ? 'bg-white dark:bg-[#2E2E2A] text-[#1C1917] dark:text-[#F5F5F0] shadow-xs'
                : 'text-[#57534E] dark:text-[#A8A29E]'
            }`}
          >
            All
          </button>
          {ENTRY_CATEGORIES.map((c) => (
            <button
              key={c.value}
              type="button"
              role="tab"
              aria-selected={catFilter === c.value}
              onClick={() => setCatFilter(c.value)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                catFilter === c.value
                  ? 'bg-white dark:bg-[#2E2E2A] text-[#1C1917] dark:text-[#F5F5F0] shadow-xs'
                  : 'text-[#57534E] dark:text-[#A8A29E]'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      {/* Journal Timeline */}
      {entries.length === 0 ? (
        <div className="p-12 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] text-center space-y-3">
          <p className="text-sm text-[#78716C] dark:text-[#A8A29E]">
            {workspace.journal.length === 0
              ? 'No journal entries yet. Start by documenting a daily activity, purchase note, or milestone.'
              : 'No journal entries match your current filters.'}
          </p>
          <button
            type="button"
            onClick={openNew}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110]"
          >
            Write First Entry
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {entries.map((entry) => {
            const catLabel =
              ENTRY_CATEGORIES.find((c) => c.value === entry.category)?.label ?? entry.category;
            return (
              <article
                key={entry.id}
                className="p-6 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] space-y-3"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-1">
                    <p className="text-xs text-[#78716C] dark:text-[#A8A29E] font-mono tabular-nums">
                      {formatIndianDate(entry.date)} · {catLabel} · {entry.mood}
                      {entry.relatedAmount !== undefined && (
                        <> · {formatCurrency(entry.relatedAmount, currency, hideBalances)}</>
                      )}
                    </p>
                    <h3 className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
                      {entry.title}
                    </h3>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEdit(entry)}
                      aria-label={`Edit '${entry.title}'`}
                      className="p-2 rounded-lg text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420]"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteJournalEntry(entry.id)}
                      aria-label={`Delete '${entry.title}'`}
                      className="p-2 rounded-lg text-[#78716C] hover:text-[#B91C1C] dark:hover:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#2B1717]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <p className="text-sm text-[#44403C] dark:text-[#D6D3D1] leading-relaxed max-w-3xl">
                  {entry.content}
                </p>

                {entry.tags.length > 0 && (
                  <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">
                    {entry.tags.map((t) => `#${t}`).join('  ')}
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Journal Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="journal-modal-title"
        >
          <div className="w-full max-w-lg rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] shadow-xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E7E5E0] dark:border-[#2A2A27]">
              <h3 id="journal-modal-title" className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
                {editing ? 'Edit Journal Entry' : 'New Journal Entry'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close journal modal"
                className="p-1.5 rounded-lg text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-6 space-y-4">
              <div>
                <label htmlFor="jr-title" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                  Headline
                </label>
                <input
                  id="jr-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="What happened today?"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="jr-date" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                    Date
                  </label>
                  <input
                    id="jr-date"
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
                  />
                </div>
                <div>
                  <label htmlFor="jr-cat" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                    Entry Type
                  </label>
                  <select
                    id="jr-cat"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as JournalEntry['category'])}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
                  >
                    {ENTRY_CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="jr-mood" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                    Tone
                  </label>
                  <select
                    id="jr-mood"
                    value={mood}
                    onChange={(e) => setMood(e.target.value as JournalEntry['mood'])}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
                  >
                    <option value="positive">Positive</option>
                    <option value="neutral">Neutral</option>
                    <option value="mindful">Mindful</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="jr-content" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                  Notes & Reflection
                </label>
                <textarea
                  id="jr-content"
                  rows={4}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="Write details about purchases, decisions, or important activities..."
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] resize-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="jr-amount" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                    Related Amount (₹ INR, optional)
                  </label>
                  <input
                    id="jr-amount"
                    type="number"
                    min="0"
                    step="0.01"
                    value={relatedAmount}
                    onChange={(e) => setRelatedAmount(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-3.5 py-2 text-sm font-mono tabular-nums rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
                  />
                </div>
                <div>
                  <label htmlFor="jr-tags" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                    Tags (comma separated)
                  </label>
                  <input
                    id="jr-tags"
                    type="text"
                    value={tagsInput}
                    onChange={(e) => setTagsInput(e.target.value)}
                    placeholder="audit, milestone, dining"
                    className="w-full px-3.5 py-2 text-sm rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
                  />
                </div>
              </div>

              {error && <p className="text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{error}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-sm rounded-lg text-[#57534E] dark:text-[#A8A29E]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110]"
                >
                  Save Entry
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
