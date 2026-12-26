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
  Palette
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

export default function App() {
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(hasValidConfig);
  const [authError, setAuthError] = useState('');
  const [actionLoading, setActionLoading] = useState(false);

  // Clean empty state - No sample dummy data
  const [savingsFunds, setSavingsFunds] = useState([]);
  const [cutoffs, setCutoffs] = useState([]);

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
    setColorPickerState({
      fundId,
      top: rect.bottom + window.scrollY + 6,
      left: rect.left + window.scrollX,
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

  // Calculation helpers
  const getFundCutoffAllotment = (fundId) => {
    return cutoffs.reduce((sum, cutoff) => {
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
      color: COLOR_PALETTE[colorIndex]
    };
    const updated = [...savingsFunds, newFund];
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
              updatedItem.fundId = savingsFunds[0]?.id || '';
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
    const newCutoff = {
      id: `cutoff-${Date.now()}`,
      title: `Cutoff — Period ${cutoffs.length + 1}`,
      salaryNetPay: 0,
      items: []
    };
    const updated = [...cutoffs, newCutoff];
    setCutoffs(updated);
    triggerAutoSave(savingsFunds, updated);
  };

  const handleDeleteCutoff = (cutoffId) => {
    const updated = cutoffs.filter(c => c.id !== cutoffId);
    setCutoffs(updated);
    triggerAutoSave(savingsFunds, updated);
  };

  const totalAllSavings = savingsFunds.reduce((sum, f) => sum + getFundTotal(f), 0);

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
    <div className="app-layout" onClick={() => setOpenColorPickerFundId(null)}>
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
          <div className="section-header">
            <span className="section-label">Savings Funds Breakdown</span>
            <button className="btn-ghost-add" onClick={handleAddFund}>
              <Plus size={13} /> Add Fund
            </button>
          </div>

          {savingsFunds.length === 0 ? (
            <div className="empty-box-placeholder">
              <PiggyBank size={28} color="#6366f1" />
              <p>No savings funds created yet. Set up your emergency fund, travel fund, or investment buckets.</p>
              <button className="btn-empty-action" onClick={handleAddFund}>
                <Plus size={13} /> Create Your First Fund
              </button>
            </div>
          ) : (
            <div className="savings-grid">
              {savingsFunds.map(fund => {
                const currentTotal = getFundTotal(fund);
                const cutoffAllotted = getFundCutoffAllotment(fund.id);
                const pct = fund.goal > 0 ? Math.min(100, Math.round((currentTotal / fund.goal) * 100)) : 0;
                const fundColor = fund.color || '#10b981';
                const isColorPickerOpen = colorPickerState?.fundId === fund.id;

                return (
                  <div 
                    key={fund.id} 
                    className="savings-tile"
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
                          <span className="tile-allotment-note" title="Total allotted from cutoffs below">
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
          <div className="section-header" style={{ marginBottom: 0 }}>
            <span className="section-label">Paycheck Cut-Offs</span>
            <button className="btn-ghost-add" onClick={handleAddCutoff}>
              <Plus size={13} /> Add Cutoff
            </button>
          </div>

          {cutoffs.length === 0 ? (
            <div className="empty-box-placeholder">
              <Calendar size={28} color="#6366f1" />
              <p>No paycheck cut-offs added yet. Add a cutoff for your 15th or 30th salary.</p>
              <button className="btn-empty-action" onClick={handleAddCutoff}>
                <Plus size={13} /> Add First Cutoff Period
              </button>
            </div>
          ) : (
            cutoffs.map(cutoff => {
              const netSalary = Number(cutoff.salaryNetPay) || 0;
              const cutoffSavings = (cutoff.items || [])
                .filter(i => i.category === 'Savings' || !!i.fundId)
                .reduce((s, i) => s + (Number(i.amount) || 0), 0);

              const cutoffTotalAllocated = (cutoff.items || []).reduce((s, i) => s + (Number(i.amount) || 0), 0);
              const amountLeft = netSalary - cutoffTotalAllocated;

              return (
                <div key={cutoff.id} className="cutoff-card">
                  {/* Header */}
                  <div className="cutoff-header-row">
                    <div className="cutoff-title-wrap">
                      <span className="cutoff-accent-badge" />
                      <input
                        className="cutoff-title-input"
                        placeholder="Cutoff Date / Name..."
                        value={cutoff.title}
                        onChange={(e) => handleCutoffFieldChange(cutoff.id, 'title', e.target.value)}
                      />
                    </div>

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
                      <button 
                        className="btn-icon-del" 
                        title="Delete cutoff"
                        onClick={() => handleDeleteCutoff(cutoff.id)}
                      >
                        <Trash2 size={14} />
                      </button>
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
                                      {savingsFunds.map(f => (
                                        <option key={f.id} value={f.id}>
                                          {f.name}
                                        </option>
                                      ))}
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
                        <span className="strip-val">₱{netSalary.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                      </div>

                      <div className="strip-item savings-highlight">
                        <span>Savings Allotted:</span>
                        <span className="strip-val green">₱{cutoffSavings.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                      </div>

                      <div className="strip-item">
                        <span>Total Allocated:</span>
                        <span className="strip-val">₱{cutoffTotalAllocated.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                      </div>

                      <div className="strip-item remaining-highlight">
                        <span>Amount Left:</span>
                        <span className={`strip-val ${amountLeft >= 0 ? 'positive' : 'negative'}`}>
                          {amountLeft < 0 ? '-' : ''}₱{Math.abs(amountLeft).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}

          <button className="btn-add-cutoff-outline" onClick={handleAddCutoff}>
            <Plus size={14} /> Add Cutoff Period
          </button>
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
