import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  Plus,
  Trash2,
  LogOut,
  PiggyBank,
  Calendar,
  Check,
  Loader2,
  Palette,
  Archive,
  ArchiveRestore,
  ChevronDown,
  ChevronRight,
  ChevronLeft
} from 'lucide-react';
import './App.css';
import {
  auth,
  db,
  googleProvider,
  hasValidConfig,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  doc,
  setDoc,
  onSnapshot
} from './firebase';
import AuthModal from './AuthModal';

const COLOR_PALETTE = [
  '#10b981', // Emerald Mint
  '#06b6d4', // Cyan Wave
  '#0ea5e9', // Sky Blue
  '#6366f1', // Indigo Purple
  '#a855f7', // Violet
  '#ec4899', // Hot Pink
  '#f43f5e', // Rose Red
  '#f59e0b', // Amber Orange
  '#eab308', // Gold Yellow
  '#8b5cf6'  // Deep Purple
];

const MONTH_KEY_REGEX = /^\d{4}-\d{2}$/;

const getCurrentMonthKey = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

const formatMonthLabel = (monthKey) => {
  if (!monthKey || !MONTH_KEY_REGEX.test(monthKey)) return 'Unknown Month';
  const [year, month] = monthKey.split('-').map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric'
  });
};

const getCutoffMonth = (cutoff, fallbackMonth) => {
  if (cutoff?.month && MONTH_KEY_REGEX.test(cutoff.month)) {
    return cutoff.month;
  }
  return fallbackMonth;
};

const getCutoffTotals = (cutoff) => {
  const netSalary = Number(cutoff.salaryNetPay) || 0;
  const savings = (cutoff.items || [])
    .filter(i => i.category === 'Savings' || !!i.fundId)
    .reduce((s, i) => s + (Number(i.amount) || 0), 0);
  const allocated = (cutoff.items || []).reduce((s, i) => s + (Number(i.amount) || 0), 0);
  return {
    netSalary,
    savings,
    allocated,
    left: netSalary - allocated
  };
};

const formatPeso = (amount) =>
  `₱${Math.abs(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function App() {
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(hasValidConfig);
  const [authError, setAuthError] = useState('');
  const [actionLoading, setActionLoading] = useState(false);

  // Clean empty state - No sample dummy data
  const [savingsFunds, setSavingsFunds] = useState([]);
  const [cutoffs, setCutoffs] = useState([]);

  // Month-based cutoff archive & single-table navigation state
  const [currentMonthKey, setCurrentMonthKey] = useState(getCurrentMonthKey);
  const [cutoffView, setCutoffView] = useState('active'); // 'active' | 'archive'
  const [expandedArchiveMonths, setExpandedArchiveMonths] = useState({});
  const [activeCutoffIndex, setActiveCutoffIndex] = useState(0);

  // Savings funds archive state
  const [fundView, setFundView] = useState('active'); // 'active' | 'archive'

  // Keep currentMonthKey fresh if the app stays open across a month boundary
  useEffect(() => {
    const syncMonth = () => {
      const latest = getCurrentMonthKey();
      setCurrentMonthKey((prev) => (prev === latest ? prev : latest));
    };
    const interval = setInterval(syncMonth, 60000);
    window.addEventListener('focus', syncMonth);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', syncMonth);
    };
  }, []);

  // Active color picker popover state: { fundId, rect } or null
  const [colorPickerState, setColorPickerState] = useState(null); // { fundId, top, left }

  // Auto-save Status: 'saved' | 'saving' | 'error'
  const [saveStatus, setSaveStatus] = useState('saved');
  const debounceTimerRef = useRef(null);

  // Close color picker on outside click
  const closeColorPicker = useCallback(() => setColorPickerState(null), []);
  useEffect(() => {
    if (!colorPickerState) return;
    const handler = (e) => {
      if (!e.target.closest('.color-picker-portal') && !e.target.closest('.tile-color-trigger')) {
        closeColorPicker();
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [colorPickerState, closeColorPicker]);

  const handleColorTriggerClick = (e, fundId) => {
    e.stopPropagation();
    if (colorPickerState?.fundId === fundId) {
      setColorPickerState(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const popoverWidth = 220;
    const clampedLeft = Math.max(
      12,
      Math.min(rect.left, window.innerWidth - popoverWidth - 12)
    );
    setColorPickerState({
      fundId,
      top: rect.bottom + window.scrollY + 6,
      left: clampedLeft + window.scrollX,
    });
  };

  // 1. Listen for Firebase Auth state changes
  useEffect(() => {
    if (!hasValidConfig || !auth) {
      setAuthLoading(false);
      return;
    }

    try {
      const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
        setUser(currentUser);
        setAuthLoading(false);
        setAuthError('');
      }, (err) => {
        console.warn("Auth state error:", err);
        setAuthLoading(false);
      });
      return () => unsubscribe();
    } catch (err) {
      console.warn("Failed to attach auth listener:", err);
      setAuthLoading(false);
    }
  }, []);

  // 2. Real-time sync with Firebase Firestore per authenticated user
  useEffect(() => {
    if (!user || !db) {
      setSavingsFunds([]);
      setCutoffs([]);
      return;
    }

    try {
      const userDocRef = doc(db, 'users', user.uid);
      const unsubscribe = onSnapshot(userDocRef, (docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data();
          setSavingsFunds(data.savingsFunds || []);
          setCutoffs(data.cutoffs || []);
        } else {
          setSavingsFunds([]);
          setCutoffs([]);
        }
      }, (error) => {
        console.warn("Firestore sync notification:", error.message);
      });

      return () => unsubscribe();
    } catch (err) {
      console.warn("Firestore listener error:", err);
    }
  }, [user]);

  // Debounced auto-save function to persist changes in real-time
  const triggerAutoSave = (newFunds, newCutoffs) => {
    if (!user || !db) return;
    setSaveStatus('saving');

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = setTimeout(async () => {
      try {
        const userDocRef = doc(db, 'users', user.uid);
        await setDoc(userDocRef, {
          savingsFunds: newFunds,
          cutoffs: newCutoffs,
          updatedAt: new Date().toISOString()
        }, { merge: true });
        setSaveStatus('saved');
      } catch (err) {
        console.error("Auto-save failed:", err);
        setSaveStatus('error');
      }
    }, 400);
  };

  // Helper for friendly error messages
  const parseAuthError = (err) => {
    const code = err.code || '';
    if (code === 'auth/configuration-not-found' || err.message?.includes('configuration-not-found')) {
      return "Hindi pa naka-enable ang Sign-in Provider sa Firebase Console. Pumunta sa Firebase Console > Authentication > Sign-in method, at i-Enable ang 'Email/Password' at 'Google'.";
    }
    if (code === 'auth/email-already-in-use') {
      return "May existing account na gamit ang email na ito. Pakipili ang 'Sign in'.";
    }
    if (code === 'auth/invalid-credential' || code === 'auth/user-not-found' || code === 'auth/wrong-password') {
      return "Mali ang email o password. Paki-check ulit o mag-register kung wala pang account.";
    }
    if (code === 'auth/weak-password') {
      return "Masyadong maikli ang password. Maglagay ng kahit 6 na characters.";
    }
    if (code === 'auth/popup-closed-by-user') {
      return "Na-cancel ang Google sign-in popup.";
    }
    return err.message || 'Authentication failed. Please verify credentials.';
  };

  // Auth Handlers
  const handleEmailAuth = async (email, password, isRegister) => {
    if (!auth) {
      setAuthError("Pakilagay muna ang inyong Firebase credentials sa ibaba.");
      return;
    }
    setActionLoading(true);
    setAuthError('');
    try {
      if (isRegister) {
        await createUserWithEmailAndPassword(auth, email, password);
      } else {
        await signInWithEmailAndPassword(auth, email, password);
      }
    } catch (err) {
      setAuthError(parseAuthError(err));
    } finally {
      setActionLoading(false);
    }
  };

  const handleGoogleAuth = async () => {
    if (!auth || !googleProvider) {
      setAuthError("Pakilagay muna ang inyong Firebase credentials sa ibaba.");
      return;
    }
    setActionLoading(true);
    setAuthError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(parseAuthError(err));
    } finally {
      setActionLoading(false);
    }
  };

  const handleSignOut = async () => {
    if (!auth) return;
    try {
      await signOut(auth);
    } catch (err) {
      console.error("Sign out error:", err);
    }
  };

  const isCutoffArchived = (cutoff) =>
    cutoff.archived === true || getCutoffMonth(cutoff, currentMonthKey) < currentMonthKey;

  // Calculation helpers (only active/current cutoffs count toward fund balances)
  const getFundCutoffAllotment = (fundId) => {
    return cutoffs
      .filter(cutoff => !isCutoffArchived(cutoff))
      .reduce((sum, cutoff) => {
        return sum + (cutoff.items || [])
          .filter(item => item.fundId === fundId && (item.category === 'Savings' || !!item.fundId))
          .reduce((sub, item) => sub + (Number(item.amount) || 0), 0);
      }, 0);
  };

  const getFundTotal = (fund) => {
    const start = Number(fund.startingBalance) || 0;
    const cutoffAllotments = getFundCutoffAllotment(fund.id);
    return start + cutoffAllotments;
  };

  // Savings Funds actions with auto-save
  const handleFundChange = (fundId, field, value) => {
    const updated = savingsFunds.map(f => f.id === fundId ? { ...f, [field]: value } : f);
    setSavingsFunds(updated);
    triggerAutoSave(updated, cutoffs);
  };

  const handleUpdateCurrentTotal = (fund, newTotalInput) => {
    const newTotal = Number(newTotalInput) || 0;
    const cutoffAllotments = getFundCutoffAllotment(fund.id);
    const newStartingBalance = Math.round((newTotal - cutoffAllotments) * 100) / 100;
    const updated = savingsFunds.map(f => f.id === fund.id ? { ...f, startingBalance: newStartingBalance } : f);
    setSavingsFunds(updated);
    triggerAutoSave(updated, cutoffs);
  };

  const handleAddFund = () => {
    const colorIndex = savingsFunds.length % COLOR_PALETTE.length;
    const newFund = {
      id: `fund-${Date.now()}`,
      name: 'New Fund',
      startingBalance: 0,
      goal: 0,
      color: COLOR_PALETTE[colorIndex],
      archived: false
    };
    const updated = [...savingsFunds, newFund];
    setSavingsFunds(updated);
    setFundView('active');
    triggerAutoSave(updated, cutoffs);
  };

  const handleArchiveFund = (fundId) => {
    const updated = savingsFunds.map(f => f.id === fundId ? { ...f, archived: true } : f);
    setSavingsFunds(updated);
    triggerAutoSave(updated, cutoffs);
  };

  const handleRestoreFund = (fundId) => {
    const updated = savingsFunds.map(f => f.id === fundId ? { ...f, archived: false } : f);
    setSavingsFunds(updated);
    triggerAutoSave(updated, cutoffs);
  };

  const handleDeleteFund = (fundId) => {
    const updatedFunds = savingsFunds.filter(f => f.id !== fundId);
    const updatedCutoffs = cutoffs.map(c => ({
      ...c,
      items: (c.items || []).map(item => item.fundId === fundId ? { ...item, fundId: '', category: 'General' } : item)
    }));
    setSavingsFunds(updatedFunds);
    setCutoffs(updatedCutoffs);
    triggerAutoSave(updatedFunds, updatedCutoffs);
  };

  // Cutoff table actions with auto-save
  const handleCutoffFieldChange = (cutoffId, field, value) => {
    const updated = cutoffs.map(c => c.id === cutoffId ? { ...c, [field]: value } : c);
    setCutoffs(updated);
    triggerAutoSave(savingsFunds, updated);
  };

  const handleItemChange = (cutoffId, itemId, field, value) => {
    const updated = cutoffs.map(c => {
      if (c.id !== cutoffId) return c;
      return {
        ...c,
        items: (c.items || []).map(item => {
          if (item.id !== itemId) return item;
          const updatedItem = { ...item, [field]: value };
          if (field === 'category') {
            if (value === 'Savings' && !updatedItem.fundId) {
              const firstActive = savingsFunds.find(f => !f.archived);
              updatedItem.fundId = firstActive?.id || savingsFunds[0]?.id || '';
            } else if (value !== 'Savings') {
              updatedItem.fundId = '';
            }
          }
          return updatedItem;
        })
      };
    });
    setCutoffs(updated);
    triggerAutoSave(savingsFunds, updated);
  };

  const handleAddItem = (cutoffId) => {
    const newItem = {
      id: Date.now().toString(),
      done: false,
      name: '',
      category: 'General',
      fundId: '',
      amount: 0
    };
    const updated = cutoffs.map(c => c.id === cutoffId ? { ...c, items: [...(c.items || []), newItem] } : c);
    setCutoffs(updated);
    triggerAutoSave(savingsFunds, updated);
  };

  const handleDeleteItem = (cutoffId, itemId) => {
    const updated = cutoffs.map(c => c.id === cutoffId ? { ...c, items: (c.items || []).filter(i => i.id !== itemId) } : c);
    setCutoffs(updated);
    triggerAutoSave(savingsFunds, updated);
  };

  const handleAddCutoff = () => {
    const currentMonthActiveCount = cutoffs.filter(
      (c) => !c.archived && getCutoffMonth(c, currentMonthKey) === currentMonthKey
    ).length;
    const newCutoff = {
      id: `cutoff-${Date.now()}`,
      title: `Cutoff — Period ${currentMonthActiveCount + 1}`,
      month: currentMonthKey,
      archived: false,
      salaryNetPay: 0,
      items: []
    };
    const updated = [...cutoffs, newCutoff];
    setCutoffs(updated);
    setCutoffView('active');
    setActiveCutoffIndex(currentMonthActiveCount);
    triggerAutoSave(savingsFunds, updated);
  };

  const handleCutoffMonthChange = (cutoffId, newMonth) => {
    if (!MONTH_KEY_REGEX.test(newMonth)) return;
    const updated = cutoffs.map((c) => {
      if (c.id !== cutoffId) return c;
      const shouldClearManualArchive = newMonth >= currentMonthKey;
      return {
        ...c,
        month: newMonth,
        archived: shouldClearManualArchive ? false : Boolean(c.archived)
      };
    });
    setCutoffs(updated);
    if (newMonth < currentMonthKey) {
      setExpandedArchiveMonths((prev) => ({ ...prev, [newMonth]: true }));
    }
    triggerAutoSave(savingsFunds, updated);
  };

  const handleArchiveCutoff = (cutoffId) => {
    let archivedMonth = currentMonthKey;
    const updated = cutoffs.map((c) => {
      if (c.id !== cutoffId) return c;
      archivedMonth = getCutoffMonth(c, currentMonthKey);
      return { ...c, month: archivedMonth, archived: true };
    });
    setCutoffs(updated);
    setExpandedArchiveMonths((prev) => ({ ...prev, [archivedMonth]: true }));
    triggerAutoSave(savingsFunds, updated);
  };

  const handleRestoreCutoff = (cutoffId) => {
    const updated = cutoffs.map((c) => {
      if (c.id !== cutoffId) return c;
      const existingMonth = getCutoffMonth(c, currentMonthKey);
      const restoredMonth = existingMonth < currentMonthKey ? currentMonthKey : existingMonth;
      return { ...c, month: restoredMonth, archived: false };
    });
    setCutoffs(updated);
    triggerAutoSave(savingsFunds, updated);
  };

  const handleDeleteCutoff = (cutoffId) => {
    const updated = cutoffs.filter(c => c.id !== cutoffId);
    setCutoffs(updated);
    triggerAutoSave(savingsFunds, updated);
  };

  const toggleArchiveMonth = (monthKey) => {
    setExpandedArchiveMonths((prev) => {
      const isCurrentlyOpen = prev[monthKey] ?? (monthKey === mostRecentArchivedMonth);
      return { ...prev, [monthKey]: !isCurrentlyOpen };
    });
  };

  const activeFunds = savingsFunds.filter((f) => !f.archived);
  const archivedFunds = savingsFunds.filter((f) => Boolean(f.archived));
  const displayedFunds = fundView === 'active' ? activeFunds : archivedFunds;

  const activeCutoffs = cutoffs.filter((c) => !isCutoffArchived(c));
  const archivedCutoffs = cutoffs.filter((c) => isCutoffArchived(c));

  const safeActiveCutoffIndex =
    activeCutoffs.length > 0 ? Math.min(activeCutoffIndex, activeCutoffs.length - 1) : 0;
  const currentActiveCutoff = activeCutoffs[safeActiveCutoffIndex] || null;

  const archivedGroups = Object.entries(
    archivedCutoffs.reduce((groups, cutoff) => {
      const monthKey = getCutoffMonth(cutoff, currentMonthKey);
      if (!groups[monthKey]) groups[monthKey] = [];
      groups[monthKey].push(cutoff);
      return groups;
    }, {})
  )
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([monthKey, items]) => {
      const totals = items.reduce(
        (acc, c) => {
          const t = getCutoffTotals(c);
          return {
            netSalary: acc.netSalary + t.netSalary,
            savings: acc.savings + t.savings,
            allocated: acc.allocated + t.allocated,
            left: acc.left + t.left
          };
        },
        { netSalary: 0, savings: 0, allocated: 0, left: 0 }
      );
      return {
        monthKey,
        label: formatMonthLabel(monthKey),
        isPastMonth: monthKey < currentMonthKey,
        cutoffs: items,
        totals
      };
    });

  const mostRecentArchivedMonth = archivedGroups[0]?.monthKey || null;

  const renderCutoffCard = (cutoff, isArchived = false) => {
    const { netSalary, savings: cutoffSavings, allocated: cutoffTotalAllocated, left: amountLeft } =
      getCutoffTotals(cutoff);
    const cutoffMonth = getCutoffMonth(cutoff, currentMonthKey);
    const restoreLabel =
      cutoffMonth < currentMonthKey
        ? `Restore to ${formatMonthLabel(currentMonthKey)}`
        : 'Restore to active';

    return (
      <div key={cutoff.id} className={`cutoff-card ${isArchived ? 'is-archived' : ''}`}>
        {/* Header */}
        <div className="cutoff-header-row">
          <div className="cutoff-title-wrap">
            <span className={`cutoff-accent-badge ${isArchived ? 'archived' : ''}`} />
            <input
              className="cutoff-title-input"
              placeholder="Cutoff Date / Name..."
              value={cutoff.title}
              onChange={(e) => handleCutoffFieldChange(cutoff.id, 'title', e.target.value)}
            />
          </div>

          <div className="cutoff-meta-controls">
            {/* Month Assignment */}
            <label className="cutoff-month-wrap" title="Cutoff month (months before the current month are archived automatically)">
              <Calendar size={12} className="cutoff-month-icon" />
              <input
                type="month"
                className="cutoff-month-input"
                value={cutoffMonth}
                onChange={(e) => handleCutoffMonthChange(cutoff.id, e.target.value)}
              />
            </label>

            {/* Salary Net Pay Field */}
            <div className="cutoff-salary-input-wrap" title="Net salary received for this cutoff period">
              <span className="salary-label">Net Pay:</span>
              <span className="salary-currency">₱</span>
              <input
                type="number"
                step="0.01"
                className="cutoff-salary-input"
                placeholder="0.00"
                value={cutoff.salaryNetPay === 0 ? '' : cutoff.salaryNetPay}
                onChange={(e) => handleCutoffFieldChange(cutoff.id, 'salaryNetPay', Number(e.target.value) || 0)}
              />
            </div>

            <div className="cutoff-header-actions">
              <button className="btn-table-action" onClick={() => handleAddItem(cutoff.id)}>
                <Plus size={13} /> Add item
              </button>
              {isArchived ? (
                <button
                  className="btn-icon-archive restore"
                  title={restoreLabel}
                  onClick={() => handleRestoreCutoff(cutoff.id)}
                >
                  <ArchiveRestore size={14} />
                </button>
              ) : (
                <button
                  className="btn-icon-archive"
                  title="Archive cutoff"
                  onClick={() => handleArchiveCutoff(cutoff.id)}
                >
                  <Archive size={14} />
                </button>
              )}
              <button
                className="btn-icon-del"
                title="Delete cutoff"
                onClick={() => handleDeleteCutoff(cutoff.id)}
              >
                <Trash2 size={14} />
              </button>
            </div>
          </div>
        </div>

        {/* Table */}
        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th style={{ width: '38px', textAlign: 'center' }}></th>
                <th>Item</th>
                <th style={{ width: '135px' }}>Category</th>
                <th style={{ width: '200px' }}>Savings Target</th>
                <th style={{ width: '130px', textAlign: 'right' }}>Amount</th>
                <th style={{ width: '36px' }}></th>
              </tr>
            </thead>
            <tbody>
              {(cutoff.items || []).map(item => {
                const assignedFund = savingsFunds.find(f => f.id === item.fundId);
                const isSavings = item.category === 'Savings';

                return (
                  <tr key={item.id} className={isSavings ? 'row-is-savings' : ''}>
                    <td style={{ textAlign: 'center' }}>
                      <input
                        type="checkbox"
                        className="row-check"
                        checked={item.done}
                        onChange={(e) => handleItemChange(cutoff.id, item.id, 'done', e.target.checked)}
                      />
                    </td>

                    <td>
                      <input
                        type="text"
                        className="row-input-text"
                        placeholder="Expense or allotment description..."
                        value={item.name}
                        onChange={(e) => handleItemChange(cutoff.id, item.id, 'name', e.target.value)}
                        style={{
                          textDecoration: item.done ? 'line-through' : 'none',
                          opacity: item.done ? 0.45 : 1
                        }}
                      />
                    </td>

                    <td>
                      <div className={`cat-badge cat-${item.category} cat-select-wrapper`}>
                        <select
                          value={item.category}
                          onChange={(e) => handleItemChange(cutoff.id, item.id, 'category', e.target.value)}
                        >
                          <option value="Savings">Savings</option>
                          <option value="Rent">Rent</option>
                          <option value="Utilities">Utilities</option>
                          <option value="Food">Food</option>
                          <option value="Transpo">Transpo</option>
                          <option value="General">General</option>
                        </select>
                      </div>
                    </td>

                    <td>
                      {isSavings ? (
                        <div
                          className="assigned-fund-pill"
                          style={{ '--target-color': assignedFund?.color || '#10b981' }}
                        >
                          <span
                            className="tile-icon-dot"
                            style={{ background: assignedFund?.color || '#10b981' }}
                          />
                          <select
                            value={item.fundId}
                            onChange={(e) => handleItemChange(cutoff.id, item.id, 'fundId', e.target.value)}
                          >
                            {activeFunds.map(f => (
                              <option key={f.id} value={f.id}>
                                {f.name}
                              </option>
                            ))}
                            {assignedFund?.archived && (
                              <option value={assignedFund.id}>
                                {assignedFund.name} (Archived)
                              </option>
                            )}
                          </select>
                        </div>
                      ) : (
                        <span className="dash-muted">—</span>
                      )}
                    </td>

                    <td style={{ textAlign: 'right' }}>
                      <input
                        type="number"
                        step="0.01"
                        className="row-amount-input"
                        placeholder="0.00"
                        value={item.amount === 0 ? '' : item.amount}
                        onChange={(e) => handleItemChange(cutoff.id, item.id, 'amount', Number(e.target.value) || 0)}
                      />
                    </td>

                    <td style={{ textAlign: 'center' }}>
                      <button
                        className="btn-del-row"
                        title="Delete row"
                        onClick={() => handleDeleteItem(cutoff.id, item.id)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <button className="btn-quick-add" onClick={() => handleAddItem(cutoff.id)}>
            <Plus size={13} /> Add item
          </button>

          {/* Cutoff Summary Strip */}
          <div className="cutoff-summary-strip">
            <div className="strip-item">
              <span>Net Salary:</span>
              <span className="strip-val">{formatPeso(netSalary)}</span>
            </div>

            <div className="strip-item savings-highlight">
              <span>Savings Allotted:</span>
              <span className="strip-val green">{formatPeso(cutoffSavings)}</span>
            </div>

            <div className="strip-item">
              <span>Total Allocated:</span>
              <span className="strip-val">{formatPeso(cutoffTotalAllocated)}</span>
            </div>

            <div className="strip-item remaining-highlight">
              <span>Amount Left:</span>
              <span className={`strip-val ${amountLeft >= 0 ? 'positive' : 'negative'}`}>
                {amountLeft < 0 ? '-' : ''}{formatPeso(amountLeft)}
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const totalAllSavings = activeFunds.reduce((sum, f) => sum + getFundTotal(f), 0);
  const totalArchivedSavings = archivedFunds.reduce((sum, f) => sum + getFundTotal(f), 0);

  // If not logged in or Firebase credentials not configured yet, show the AuthModal with the credentials setup drawer
  if (!user && !authLoading) {
    return (
      <AuthModal
        onLogin={handleEmailAuth}
        onGoogleLogin={handleGoogleAuth}
        error={authError}
        loading={actionLoading}
        hasConfig={hasValidConfig}
      />
    );
  }

  return (
    <div className="app-layout">
      {/* Top Navigation */}
      <header className="top-nav">
        <div className="brand-wrap">
          <div className="brand-dot" />
          <span className="brand-name">Allotment</span>
          <span className="brand-tag">v2</span>

          {/* Real-time Auto-save Cloud Indicator */}
          {user && (
            <div className={`autosave-status-pill ${saveStatus}`}>
              {saveStatus === 'saving' ? (
                <>
                  <Loader2 size={12} className="spinning-icon" />
                  <span>Saving...</span>
                </>
              ) : saveStatus === 'saved' ? (
                <>
                  <Check size={12} />
                  <span>Saved</span>
                </>
              ) : (
                <span>Error saving</span>
              )}
            </div>
          )}
        </div>

        <div className="nav-right-area">
          <div className="nav-right-metric">
            <span className="metric-label">Total Across Funds:</span>
            <span className="metric-val">₱{totalAllSavings.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          </div>

          {user && (
            <div className="nav-user-badge">
              <div className="user-avatar-circle">
                {(user.email || user.displayName || 'U')[0].toUpperCase()}
              </div>
              <span className="user-email-text" title={user.email}>
                {user.email || user.displayName}
              </span>
              <button
                className="btn-signout"
                title="Sign out of Firebase"
                onClick={handleSignOut}
              >
                <LogOut size={14} />
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Main Container */}
      <main className="content-container">
        {/* Title Intro */}
        <div className="page-intro">
          <h1 className="page-title">Budget & Savings Allotment</h1>
          <p className="page-description">Manage salary cutoffs and track individual savings funds.</p>
        </div>

        {/* SECTION 1: SAVINGS BREAKDOWN (Frosted Glass Cards with Interactive Hex & Swatch Color Picker) */}
        <section>
          <div className="section-header cutoffs-section-header">
            <div className="cutoffs-heading-group">
              <span className="section-label">Savings Funds Breakdown</span>
              {fundView === 'archive' && archivedFunds.length > 0 && (
                <span className="current-month-pill">
                  Archived Total: {formatPeso(totalArchivedSavings)}
                </span>
              )}
            </div>

            <div className="cutoffs-controls-group">
              <div className="cutoff-view-tabs" role="tablist" aria-label="Savings funds view">
                <button
                  type="button"
                  role="tab"
                  aria-selected={fundView === 'active'}
                  className={`cutoff-tab-btn ${fundView === 'active' ? 'active' : ''}`}
                  onClick={() => setFundView('active')}
                >
                  <span>Active</span>
                  <span className="tab-count-badge">{activeFunds.length}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={fundView === 'archive'}
                  className={`cutoff-tab-btn ${fundView === 'archive' ? 'active' : ''}`}
                  onClick={() => setFundView('archive')}
                >
                  <Archive size={12} />
                  <span>Archive</span>
                  <span className="tab-count-badge">{archivedFunds.length}</span>
                </button>
              </div>

              <button className="btn-ghost-add" onClick={handleAddFund}>
                <Plus size={13} /> Add Fund
              </button>
            </div>
          </div>

          {displayedFunds.length === 0 ? (
            <div className="empty-box-placeholder">
              {fundView === 'active' ? (
                <>
                  <PiggyBank size={28} color="#6366f1" />
                  <p>No active savings funds yet. Set up your emergency fund, travel fund, or investment buckets.</p>
                  <button className="btn-empty-action" onClick={handleAddFund}>
                    <Plus size={13} /> Create Your First Fund
                  </button>
                </>
              ) : (
                <>
                  <Archive size={28} color="#6366f1" />
                  <p>No archived savings funds yet. Click the archive icon on any fund card to move it here.</p>
                </>
              )}
            </div>
          ) : (
            <div className="savings-grid">
              {displayedFunds.map(fund => {
                const currentTotal = getFundTotal(fund);
                const cutoffAllotted = getFundCutoffAllotment(fund.id);
                const pct = fund.goal > 0 ? Math.min(100, Math.round((currentTotal / fund.goal) * 100)) : 0;
                const fundColor = fund.color || '#10b981';

                return (
                  <div
                    key={fund.id}
                    className={`savings-tile ${fund.archived ? 'is-archived' : ''}`}
                    style={{ '--tile-color': fundColor }}
                  >
                    <div className="tile-top">
                      <div className="tile-name-wrap">
                        {/* Interactive Color Dot Picker */}
                        <button
                          type="button"
                          className="tile-color-trigger"
                          title="Click to change card color or enter hex"
                          onClick={(e) => handleColorTriggerClick(e, fund.id)}
                        >
                          <span className="tile-icon-dot" />
                        </button>

                        {/* Portal color picker is rendered at body level — see bottom of component */}

                        <input
                          className="tile-name-input"
                          placeholder="Fund Name..."
                          value={fund.name}
                          onChange={(e) => handleFundChange(fund.id, 'name', e.target.value)}
                        />
                      </div>

                      <div className="tile-top-actions">
                        <button
                          type="button"
                          className="tile-action-icon-btn"
                          title="Change card color"
                          onClick={(e) => handleColorTriggerClick(e, fund.id)}
                        >
                          <Palette size={13} />
                        </button>
                        {fund.archived ? (
                          <button
                            type="button"
                            className="tile-action-icon-btn restore"
                            title="Restore fund to active"
                            onClick={() => handleRestoreFund(fund.id)}
                          >
                            <ArchiveRestore size={13} />
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="tile-action-icon-btn archive"
                            title="Archive fund"
                            onClick={() => handleArchiveFund(fund.id)}
                          >
                            <Archive size={13} />
                          </button>
                        )}
                        <button
                          type="button"
                          className="tile-action-icon-btn delete"
                          title="Delete fund"
                          onClick={() => handleDeleteFund(fund.id)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>

                    {/* Directly editable current fund amount */}
                    <div className="tile-balance-section">
                      <div className="tile-balance-header">
                        <span className="tile-label-small">Current Amount</span>
                        {cutoffAllotted > 0 && (
                          <span className="tile-allotment-note" title="Total allotted from current cutoffs">
                            (+₱{cutoffAllotted.toLocaleString('en-US', { minimumFractionDigits: 2 })})
                          </span>
                        )}
                      </div>
                      <div className="tile-amount-display">
                        <span className="tile-currency">₱</span>
                        <input
                          type="number"
                          step="0.01"
                          className="tile-amount-input"
                          placeholder="0.00"
                          value={currentTotal === 0 ? '' : currentTotal}
                          onChange={(e) => handleUpdateCurrentTotal(fund, e.target.value)}
                        />
                      </div>
                    </div>

                    {/* Goal Row */}
                    <div className="tile-goal-row">
                      <span>Target Goal</span>
                      <div>
                        <span>₱</span>
                        <input
                          type="number"
                          className="tile-goal-input"
                          value={fund.goal === 0 ? '' : fund.goal}
                          placeholder="0"
                          onChange={(e) => handleFundChange(fund.id, 'goal', Number(e.target.value) || 0)}
                        />
                      </div>
                    </div>

                    {/* Progress Line */}
                    <div className="tile-bar" title={`${pct}% reached`}>
                      <div className="tile-bar-fill" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* SECTION 2: CUTOFF TABLES (Frosted Glass Container) */}
        <section className="cutoffs-list">
          <div className="section-header cutoffs-section-header">
            <div className="cutoffs-heading-group">
              <span className="section-label">Paycheck Cut-Offs</span>
              <span className="current-month-pill" title="Current active month">
                <Calendar size={12} />
                {formatMonthLabel(currentMonthKey)}
              </span>
            </div>

            <div className="cutoffs-controls-group">
              <div className="cutoff-view-tabs" role="tablist" aria-label="Cutoff view">
                <button
                  type="button"
                  role="tab"
                  aria-selected={cutoffView === 'active'}
                  className={`cutoff-tab-btn ${cutoffView === 'active' ? 'active' : ''}`}
                  onClick={() => setCutoffView('active')}
                >
                  <span>Current</span>
                  <span className="tab-count-badge">{activeCutoffs.length}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={cutoffView === 'archive'}
                  className={`cutoff-tab-btn ${cutoffView === 'archive' ? 'active' : ''}`}
                  onClick={() => setCutoffView('archive')}
                >
                  <Archive size={12} />
                  <span>Archive</span>
                  <span className="tab-count-badge">{archivedCutoffs.length}</span>
                </button>
              </div>

              <button className="btn-ghost-add" onClick={handleAddCutoff}>
                <Plus size={13} /> Add Cutoff
              </button>
            </div>
          </div>

          {cutoffView === 'active' ? (
            <>
              {activeCutoffs.length === 0 ? (
                <div className="empty-box-placeholder">
                  <Calendar size={28} color="#6366f1" />
                  <p>No active cut-offs for {formatMonthLabel(currentMonthKey)} yet. Add a cutoff for your 15th or 30th salary.</p>
                  <button className="btn-empty-action" onClick={handleAddCutoff}>
                    <Plus size={13} /> Add Cutoff for {formatMonthLabel(currentMonthKey)}
                  </button>
                </div>
              ) : (
                <>
                  <div className="cutoff-carousel-nav">
                    <button
                      type="button"
                      className="cutoff-nav-arrow"
                      aria-label="Previous cutoff"
                      disabled={safeActiveCutoffIndex === 0}
                      onClick={() => setActiveCutoffIndex(Math.max(0, safeActiveCutoffIndex - 1))}
                    >
                      <ChevronLeft size={16} />
                    </button>

                    <div className="cutoff-nav-center">
                      <div className="cutoff-nav-current-label">
                        <span className="cutoff-nav-title">{currentActiveCutoff.title || 'Untitled Cutoff'}</span>
                        <span className="cutoff-nav-counter">
                          {safeActiveCutoffIndex + 1} / {activeCutoffs.length}
                        </span>
                      </div>

                      {activeCutoffs.length > 1 && (
                        <div className="cutoff-nav-dots" role="tablist" aria-label="Switch cutoff period">
                          {activeCutoffs.map((c, idx) => (
                            <button
                              key={c.id}
                              type="button"
                              role="tab"
                              aria-selected={idx === safeActiveCutoffIndex}
                              className={`cutoff-nav-pill ${idx === safeActiveCutoffIndex ? 'active' : ''}`}
                              onClick={() => setActiveCutoffIndex(idx)}
                            >
                              {c.title || `Period ${idx + 1}`}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      className="cutoff-nav-arrow"
                      aria-label="Next cutoff"
                      disabled={safeActiveCutoffIndex >= activeCutoffs.length - 1}
                      onClick={() =>
                        setActiveCutoffIndex(Math.min(activeCutoffs.length - 1, safeActiveCutoffIndex + 1))
                      }
                    >
                      <ChevronRight size={16} />
                    </button>
                  </div>

                  {currentActiveCutoff && renderCutoffCard(currentActiveCutoff, false)}
                </>
              )}

              <button className="btn-add-cutoff-outline" onClick={handleAddCutoff}>
                <Plus size={14} /> Add Cutoff Period
              </button>
            </>
          ) : (
            <>
              {archivedGroups.length === 0 ? (
                <div className="empty-box-placeholder">
                  <Archive size={28} color="#6366f1" />
                  <p>No archived cut-offs yet. Cut-offs from months before {formatMonthLabel(currentMonthKey)} move here automatically, or click the archive icon on any cutoff.</p>
                </div>
              ) : (
                <>
                  <div className="archive-info-note">
                    <Archive size={13} />
                    <span>
                      Cut-offs before <strong>{formatMonthLabel(currentMonthKey)}</strong> or manually archived are grouped by month here and are not counted in your Savings Funds balances.
                    </span>
                  </div>

                  {archivedGroups.map((group) => {
                    const isExpanded =
                      expandedArchiveMonths[group.monthKey] ?? (group.monthKey === mostRecentArchivedMonth);

                    return (
                      <div key={group.monthKey} className="archive-month-group">
                        <button
                          type="button"
                          className="archive-month-header"
                          onClick={() => toggleArchiveMonth(group.monthKey)}
                          aria-expanded={isExpanded}
                        >
                          <div className="archive-month-title-row">
                            {isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                            <span className="archive-month-name">{group.label}</span>
                            <span className="archive-month-count">
                              {group.cutoffs.length} {group.cutoffs.length === 1 ? 'cutoff' : 'cutoffs'}
                            </span>
                            {!group.isPastMonth && (
                              <span className="archive-manual-tag">Archived</span>
                            )}
                          </div>

                          <div className="archive-month-metrics">
                            <span className="archive-metric">
                              <span className="archive-metric-label">Net</span>
                              <span className="archive-metric-val">{formatPeso(group.totals.netSalary)}</span>
                            </span>
                            <span className="archive-metric savings">
                              <span className="archive-metric-label">Saved</span>
                              <span className="archive-metric-val">{formatPeso(group.totals.savings)}</span>
                            </span>
                            <span className="archive-metric">
                              <span className="archive-metric-label">Allocated</span>
                              <span className="archive-metric-val">{formatPeso(group.totals.allocated)}</span>
                            </span>
                            <span className={`archive-metric ${group.totals.left >= 0 ? 'positive' : 'negative'}`}>
                              <span className="archive-metric-label">Left</span>
                              <span className="archive-metric-val">
                                {group.totals.left < 0 ? '-' : ''}{formatPeso(group.totals.left)}
                              </span>
                            </span>
                          </div>
                        </button>

                        {isExpanded && (
                          <div className="archive-month-body">
                            {group.cutoffs.map((cutoff) => renderCutoffCard(cutoff, true))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </>
              )}
            </>
          )}
        </section>
      </main>

      {/* Color Picker Portal — rendered at document.body level to escape card overflow/stacking contexts */}
      {colorPickerState && (() => {
        const activeFund = savingsFunds.find(f => f.id === colorPickerState.fundId);
        if (!activeFund) return null;
        const fundColor = activeFund.color || '#10b981';
        return createPortal(
          <div
            className="color-picker-portal"
            style={{
              position: 'absolute',
              top: colorPickerState.top,
              left: colorPickerState.left,
              zIndex: 9999,
            }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="tile-color-popover" style={{ position: 'static', animation: 'fadeInPop 0.15s ease-out' }}>
              <div className="popover-title">Card Color</div>
              <div className="popover-swatches-grid">
                {COLOR_PALETTE.map(colorOption => (
                  <button
                    type="button"
                    key={colorOption}
                    className={`color-dot-choice ${fundColor.toLowerCase() === colorOption.toLowerCase() ? 'selected' : ''}`}
                    style={{ background: colorOption }}
                    onClick={() => {
                      handleFundChange(activeFund.id, 'color', colorOption);
                    }}
                  />
                ))}
              </div>
              <div className="hex-input-row">
                <span className="hex-label">HEX</span>
                <input
                  type="text"
                  className="hex-text-field"
                  placeholder="#10b981"
                  value={activeFund.color || ''}
                  onChange={(e) => {
                    let val = e.target.value;
                    if (val && !val.startsWith('#')) val = '#' + val;
                    handleFundChange(activeFund.id, 'color', val);
                  }}
                />
                <input
                  type="color"
                  className="native-color-picker"
                  title="Open color wheel"
                  value={activeFund.color && activeFund.color.startsWith('#') && activeFund.color.length === 7 ? activeFund.color : '#10b981'}
                  onChange={(e) => handleFundChange(activeFund.id, 'color', e.target.value)}
                />
              </div>
            </div>
          </div>,
          document.body
        );
      })()}
    </div>
  );
}
