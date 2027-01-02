import { useEffect, useState } from 'react';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:8080';

export default function App() {
  const [route, setRoute] = useState(() => window.location.pathname.toLowerCase());
  const [currentUser, setCurrentUser] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem('squad_user') || 'null');
    } catch {
      return null;
    }
  });

  const navigate = (path) => {
    window.history.pushState({}, '', path);
    setRoute(path.toLowerCase());
  };

  useEffect(() => {
    const onPop = () => setRoute(window.location.pathname.toLowerCase());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const handleUserAuthenticated = (userObj) => {
    sessionStorage.setItem('squad_user', JSON.stringify(userObj));
    setCurrentUser(userObj);
    navigate('/');
  };

  const handleUserLogout = () => {
    sessionStorage.removeItem('squad_user');
    setCurrentUser(null);
  };

  if (route === '/admin') return <AdminPortal onNavigate={navigate} />;
  if (route === '/user') return <UserRegisterPage onSuccess={handleUserAuthenticated} onNavigate={navigate} />;
  if (!currentUser) return <UserLoginPage onSuccess={handleUserAuthenticated} onNavigate={navigate} />;

  return <MainSquadApp currentUser={currentUser} onLogout={handleUserLogout} />;
}

function MainSquadApp({ currentUser, onLogout }) {
  const isAdminUser = !!currentUser?.isAdmin;
  const [activeTab, setActiveTab] = useState(isAdminUser ? 'roles' : 'by-role');
  const [focusedPlayerId, setFocusedPlayerId] = useState(null);
  const [roles, setRoles] = useState([]);
  const [players, setPlayers] = useState([]);
  const [selections, setSelections] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeAction, setActiveAction] = useState(null);
  const [popupModal, setPopupModal] = useState(null);
  const [confirmModal, setConfirmModal] = useState(null);

  const isBusy = activeAction !== null;

  const showPopup = (message, title = 'Notice', type = 'error') => {
    setPopupModal({ title, message, type });
  };

  const showConfirm = (message, onConfirm, title = 'Confirm Action') => {
    setConfirmModal({ title, message, onConfirm });
  };

  const loadAll = async () => {
    try {
      const [rolesRes, playersRes, selRes] = await Promise.all([
        fetch(API_URL + '/api/roles'),
        fetch(API_URL + '/api/players'),
        fetch(API_URL + '/api/selections'),
      ]);
      setRoles(await rolesRes.json());
      setPlayers(await playersRes.json());
      setSelections(await selRes.json());
    } finally {
      setLoading(false);
    }
  };

  const runAction = async (actionKey, fn) => {
    if (isBusy) return;
    setActiveAction(actionKey);
    try {
      await fn();
    } finally {
      setActiveAction(null);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  return (
    <div style={{ maxWidth: 960, margin: '2rem auto', padding: '0 1rem', fontFamily: 'system-ui, sans-serif' }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, borderBottom: '2px solid #e5e7eb', paddingBottom: 12, marginBottom: 24 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.4rem' }}>Squad &amp; Role Manager</h1>
          <div style={{ fontSize: '0.82rem', color: '#475569', marginTop: 2 }}>
            Signed in as <strong>{currentUser.username}</strong> (ID: {currentUser.token}) ·{' '}
            <button type="button" onClick={onLogout} style={{ background: 'none', border: 'none', color: '#dc2626', cursor: 'pointer', padding: 0, textDecoration: 'underline', fontSize: '0.82rem' }}>
              Logout
            </button>
          </div>
        </div>
        <nav style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {isAdminUser && (
            <>
              <button disabled={isBusy} onClick={() => setActiveTab('roles')} style={tabBtnStyle(activeTab === 'roles')}>
                1. Roles &amp; Attributes
              </button>
              <button disabled={isBusy} onClick={() => { setFocusedPlayerId(null); setActiveTab('players'); }} style={tabBtnStyle(activeTab === 'players')}>
                2. Players &amp; Ratings
              </button>
            </>
          )}
          <button disabled={isBusy} onClick={() => setActiveTab('by-role')} style={tabBtnStyle(activeTab === 'by-role')}>
            3. Players by Role
          </button>
          <button disabled={isBusy} onClick={() => setActiveTab('selections')} style={tabBtnStyle(activeTab === 'selections')}>
            4. Selections &amp; Teams
          </button>
        </nav>
      </header>

      {loading && <p>Connecting to .NET 10 backend...</p>}

      {!loading && activeTab === 'roles' && isAdminUser && (
        <RolesScreen
          roles={roles}
          onRefresh={loadAll}
          isBusy={isBusy}
          activeAction={activeAction}
          runAction={runAction}
          showPopup={showPopup}
          showConfirm={showConfirm}
        />
      )}

      {!loading && activeTab === 'players' && isAdminUser && (
        <PlayersScreen
          players={players}
          roles={roles}
          focusedPlayerId={focusedPlayerId}
          onClearFocus={() => setFocusedPlayerId(null)}
          onRefresh={loadAll}
          isBusy={isBusy}
          activeAction={activeAction}
          runAction={runAction}
          showPopup={showPopup}
          showConfirm={showConfirm}
        />
      )}

      {!loading && activeTab === 'by-role' && (
        <PlayersByRoleScreen
          roles={roles}
          players={players}
          selections={selections}
          onRefresh={loadAll}
          isBusy={isBusy}
          activeAction={activeAction}
          runAction={runAction}
          showPopup={showPopup}
          currentUser={currentUser}
        />
      )}

      {!loading && activeTab === 'selections' && (
        <SelectionsScreen
          selections={selections}
          roles={roles}
          players={players}
          onRefresh={loadAll}
          isBusy={isBusy}
          activeAction={activeAction}
          runAction={runAction}
          showPopup={showPopup}
          showConfirm={showConfirm}
          currentUser={currentUser}
        />
      )}

      {isBusy && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 999 }}>
          <div style={{ background: '#fff', borderRadius: 12, padding: '20px 28px', boxShadow: '0 20px 40px rgba(0,0,0,0.25)', display: 'flex', alignItems: 'center', gap: 12, fontSize: '1.05rem', fontWeight: 700, color: '#1e3a8a' }}>
            <span style={{ fontSize: '1.3rem' }}>⏳</span>
            <span>Saving changes, please wait...</span>
          </div>
        </div>
      )}

      {popupModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 16 }}>
          <div style={{ background: '#fff', borderRadius: 12, maxWidth: 420, width: '100%', padding: 20, boxShadow: '0 20px 40px rgba(0,0,0,0.25)', borderTop: `5px solid ${popupModal.type === 'success' ? '#16a34a' : '#dc2626'}` }}>
            <h3 style={{ marginTop: 0, color: popupModal.type === 'success' ? '#166534' : '#991b1b' }}>{popupModal.title}</h3>
            <p style={{ fontSize: '0.95rem', color: '#334155', lineHeight: 1.5, marginBottom: 18 }}>{popupModal.message}</p>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" autoFocus onClick={() => setPopupModal(null)} style={primaryBtnStyle}>OK</button>
            </div>
          </div>
        </div>
      )}

      {confirmModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 16 }}>
          <div style={{ background: '#fff', borderRadius: 12, maxWidth: 420, width: '100%', padding: 20, boxShadow: '0 20px 40px rgba(0,0,0,0.25)', borderTop: '5px solid #dc2626' }}>
            <h3 style={{ marginTop: 0, color: '#991b1b' }}>{confirmModal.title}</h3>
            <p style={{ fontSize: '0.95rem', color: '#334155', lineHeight: 1.5, marginBottom: 18 }}>{confirmModal.message}</p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" onClick={() => setConfirmModal(null)} style={secondaryBtnStyle}>Cancel</button>
              <button type="button" autoFocus onClick={() => { const action = confirmModal.onConfirm; setConfirmModal(null); action(); }} style={{ ...primaryBtnStyle, background: '#dc2626' }}>
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}


function RolesScreen({ roles, onRefresh, isBusy, activeAction, runAction, showPopup, showConfirm }) {
  const [roleName, setRoleName] = useState('');
  const [displayOrder, setDisplayOrder] = useState(0);
  const [isBattingRole, setIsBattingRole] = useState(false);
  const [minPosition, setMinPosition] = useState(1);
  const [maxPosition, setMaxPosition] = useState(11);
  const [hiddenFromSelection, setHiddenFromSelection] = useState(false);
  const [attrInput, setAttrInput] = useState('');
  const [draftAttrs, setDraftAttrs] = useState([]);
  const [extraAttrByRole, setExtraAttrByRole] = useState({});
  const [selectedLinkByRole, setSelectedLinkByRole] = useState({});
  const [orderDraftByRole, setOrderDraftByRole] = useState({});
  const [isBowlingRole, setIsBowlingRole] = useState(false);

  const addDraftAttr = () => {
    const trimmed = attrInput.trim();
    if (!trimmed || draftAttrs.includes(trimmed)) return;
    setDraftAttrs([...draftAttrs, trimmed]);
    setAttrInput('');
  };

  const createRole = (e) => {
    e.preventDefault();
    if (!roleName.trim()) return;
    runAction('create-role', async () => {
      const res = await fetch(API_URL + '/api/roles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: roleName,
          attributes: draftAttrs,
          isBattingRole,
          isBowlingRole,
          minPosition: isBattingRole ? Number(minPosition) : null,
          maxPosition: isBattingRole ? Number(maxPosition) : null,
          hiddenFromSelection,
          displayOrder: Number(displayOrder) || 0,
        }),
      });
      if (!res.ok) {
        showPopup(await res.text(), 'Cannot Create Role', 'error');
        return;
      }
      setRoleName('');
      setDisplayOrder(0);
      setIsBattingRole(false);
      setIsBowlingRole(false);
      setMinPosition(1);
      setMaxPosition(11);
      setHiddenFromSelection(false);
      setDraftAttrs([]);
      await onRefresh();
    });
  };

  const updateRoleOrder = (role) => runAction(`order-${role.id}`, async () => {
    const newOrder = Number(orderDraftByRole[role.id] ?? role.displayOrder ?? 0);
    await fetch(API_URL + '/api/roles/' + role.id + '/order', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayOrder: newOrder }),
    });
    await onRefresh();
  });

  const addAttributeToExistingRole = (roleId) => {
    const name = (extraAttrByRole[roleId] || '').trim();
    if (!name) return;
    runAction(`add-attr-${roleId}`, async () => {
      await fetch(API_URL + '/api/roles/' + roleId + '/attributes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      setExtraAttrByRole({ ...extraAttrByRole, [roleId]: '' });
      await onRefresh();
    });
  };

    const addRoleLink = (sourceRoleId) => {
    const targetRoleId = Number(selectedLinkByRole[sourceRoleId]);
    if (!targetRoleId) return;
    runAction(`link-role-${sourceRoleId}`, async () => {
      const res = await fetch(API_URL + '/api/roles/' + sourceRoleId + '/links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetRoleId }),
      });
      if (!res.ok) {
        showPopup((await res.text()) || 'Unable to link role.', 'Cannot Link Role', 'error');
        return;
      }
      setSelectedLinkByRole({ ...selectedLinkByRole, [sourceRoleId]: '' });
      await onRefresh();
    });
  };


  const removeRoleLink = (linkId) => runAction(`unlink-${linkId}`, async () => {
    await fetch(API_URL + '/api/role-links/' + linkId, { method: 'DELETE' });
    await onRefresh();
  });

  const deleteRole = (roleId) => {
    showConfirm('Delete this role?', () => {
      runAction(`del-role-${roleId}`, async () => {
        await fetch(API_URL + '/api/roles/' + roleId, { method: 'DELETE' });
        await onRefresh();
      });
    }, 'Delete Role');
  };
  return (
    <div>
      <section style={cardStyle}>
        <h2 style={{ marginTop: 0 }}>Create New Role</h2>
        <form onSubmit={createRole}>
          <div style={{ display: 'flex', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: 220 }}>
              <label style={{ display: 'block', fontWeight: 600, marginBottom: 4 }}>Role Name</label>
              <input value={roleName} onChange={(e) => setRoleName(e.target.value)} placeholder="e.g., Opener, Finisher, Bowler" style={inputStyle} />
            </div>
            <div style={{ width: 140 }}>
              <label style={{ display: 'block', fontWeight: 600, marginBottom: 4 }}>Display Order</label>
              <input type="number" value={displayOrder} onChange={(e) => setDisplayOrder(Number(e.target.value) || 0)} style={inputStyle} />
            </div>
          </div>

          <div style={{ marginBottom: 12, padding: 10, background: '#f8fafc', borderRadius: 8, border: '1px solid #e2e8f0', display: 'grid', gap: 10 }}>
                        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={isBattingRole}
                onChange={(e) => {
                  setIsBattingRole(e.target.checked);
                  if (e.target.checked) setIsBowlingRole(false);
                }}
              />
              Is Batting Role (position range 1–11, non-overlapping)
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={isBowlingRole}
                onChange={(e) => {
                  setIsBowlingRole(e.target.checked);
                  if (e.target.checked) setIsBattingRole(false);
                }}
              />
              Is Bowling Role
            </label>
            {isBattingRole && (
              <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600 }}>Min Position (1–11)</label>
                  <input type="number" min="1" max="11" value={minPosition} onChange={(e) => setMinPosition(Math.max(1, Math.min(11, Number(e.target.value) || 1)))} style={{ width: 80, padding: '6px 8px', borderRadius: 6, border: '1px solid #9ca3af' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600 }}>Max Position (1–11)</label>
                  <input type="number" min="1" max="11" value={maxPosition} onChange={(e) => setMaxPosition(Math.max(1, Math.min(11, Number(e.target.value) || 11)))} style={{ width: 80, padding: '6px 8px', borderRadius: 6, border: '1px solid #9ca3af' }} />
                </div>
              </div>
            )}
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, cursor: 'pointer' }}>
              <input type="checkbox" checked={hiddenFromSelection} onChange={(e) => setHiddenFromSelection(e.target.checked)} />
              Hidden from selection screen
            </label>
          </div>

          <div style={{ marginBottom: 12 }}>
            <label style={{ display: 'block', fontWeight: 600, marginBottom: 4 }}>Assign Attributes</label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input value={attrInput} onChange={(e) => setAttrInput(e.target.value)} placeholder="e.g., Timing, Power" style={inputStyle} />
              <button type="button" disabled={isBusy} onClick={addDraftAttr} style={secondaryBtnStyle}>+ Add Attribute</button>
            </div>
          </div>

          {draftAttrs.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
              {draftAttrs.map((attr) => (
                <span key={attr} style={chipStyle}>
                  {attr} <button type="button" disabled={isBusy} onClick={() => setDraftAttrs(draftAttrs.filter((a) => a !== attr))} style={{ border: 'none', background: 'none', cursor: 'pointer', fontWeight: 'bold' }}>x</button>
                </span>
              ))}
            </div>
          )}
          <button type="submit" disabled={isBusy} style={primaryBtnStyle}>{activeAction === 'create-role' ? 'Saving...' : 'Save Role'}</button>
        </form>
      </section>

      <h3>Existing Roles ({roles.length})</h3>
      <div style={{ display: 'grid', gap: 12 }}>
        {roles.map((role) => {
                    const linkedList = role.linkedRoles || role.LinkedRoles || [];
          const alreadyLinkedIds = new Set(linkedList.map((l) => l.roleId ?? l.RoleId));
          const linkableRoles = roles.filter((r) => r.id !== role.id && !alreadyLinkedIds.has(r.id));
          return (
            <div key={role.id} style={cardStyle}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: '1.1rem' }}>{role.name}</strong>
                  <span style={{ ...chipStyle, background: '#e2e8f0', color: '#334155' }}>Order: {role.displayOrder ?? 0}</span>
                  {role.isBattingRole && (
                    <span style={{ ...chipStyle, background: '#fef3c7', color: '#92400e' }}>Batting Role (Pos {role.minPosition}–{role.maxPosition})</span>
                  )}
                  {role.isBowlingRole && (
                    <span style={{ ...chipStyle, background: '#e0f2fe', color: '#075985' }}>Bowling Role</span>
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <input type="number" value={orderDraftByRole[role.id] ?? role.displayOrder ?? 0} onChange={(e) => setOrderDraftByRole({ ...orderDraftByRole, [role.id]: e.target.value })} style={{ width: 64, padding: '4px 6px', borderRadius: 6, border: '1px solid #9ca3af', textAlign: 'center' }} />
                  <button type="button" disabled={isBusy} onClick={() => updateRoleOrder(role)} style={secondaryBtnStyle}>{activeAction === `order-${role.id}` ? 'Saving...' : 'Set Order'}</button>
                  <button disabled={isBusy} onClick={() => deleteRole(role.id)} style={dangerBtnStyle}>{activeAction === `del-role-${role.id}` ? 'Deleting...' : 'Delete Role'}</button>
                </div>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '10px 0' }}>
                {role.attributes.map((a) => <span key={a.id} style={chipStyle}>{a.name}</span>)}
              </div>

              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <input value={extraAttrByRole[role.id] || ''} onChange={(e) => setExtraAttrByRole({ ...extraAttrByRole, [role.id]: e.target.value })} placeholder="Add another attribute..." style={inputStyle} />
                <button disabled={isBusy} onClick={() => addAttributeToExistingRole(role.id)} style={secondaryBtnStyle}>{activeAction === `add-attr-${role.id}` ? 'Adding...' : 'Add'}</button>
              </div>

              <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid #e5e7eb' }}>
                <div style={{ fontSize: '0.9rem', fontWeight: 600, marginBottom: 6 }}>Linked Bonus Roles (one-way sum added to {role.name}):</div>
                {linkedList.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                                        {linkedList.map((lnk) => {
                      const lId = lnk.linkId ?? lnk.LinkId;
                      const lName = lnk.roleName ?? lnk.RoleName;
                      return (
                        <span key={lId} style={{ ...chipStyle, background: '#dcfce7', color: '#166534' }}>
                          + {lName} <button type="button" disabled={isBusy} onClick={() => removeRoleLink(lId)} style={{ border: 'none', background: 'none', cursor: 'pointer', fontWeight: 'bold', color: '#166534' }}>x</button>
                        </span>
                      );
                    })}

                  </div>
                )}
                <div style={{ display: 'flex', gap: 8 }}>
                  <select value={selectedLinkByRole[role.id] || ''} onChange={(e) => setSelectedLinkByRole({ ...selectedLinkByRole, [role.id]: e.target.value })} style={inputStyle}>
                    <option value="">-- Select role to link --</option>
                    {linkableRoles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </select>
                  <button type="button" disabled={isBusy || !selectedLinkByRole[role.id]} onClick={() => addRoleLink(role.id)} style={secondaryBtnStyle}>{activeAction === `link-role-${role.id}` ? 'Linking...' : '+ Link Role'}</button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function PlayersScreen({ players, roles, focusedPlayerId, onClearFocus, onRefresh, isBusy, activeAction, runAction, showPopup, showConfirm }) {
  const [playerName, setPlayerName] = useState('');
  const [selectedRoleByPlayer, setSelectedRoleByPlayer] = useState({});
  const [expandedPlayers, setExpandedPlayers] = useState({});

  const visiblePlayers = focusedPlayerId ? players.filter((p) => p.id === focusedPlayerId) : players;
  const isPlayerExpanded = (playerId) => focusedPlayerId === playerId || !!expandedPlayers[playerId];
  const togglePlayerFold = (playerId) => setExpandedPlayers((prev) => ({ ...prev, [playerId]: !prev[playerId] }));

  const createPlayer = (e) => {
    e.preventDefault();
    if (!playerName.trim()) return;
    runAction('create-player', async () => {
      await fetch(API_URL + '/api/players', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: playerName }),
      });
      setPlayerName('');
      await onRefresh();
    });
  };

  const assignRole = (playerId) => {
    const roleId = Number(selectedRoleByPlayer[playerId]);
    if (!roleId) return;
    runAction(`assign-role-${playerId}`, async () => {
      await fetch(API_URL + '/api/players/' + playerId + '/roles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roleId }),
      });
      setSelectedRoleByPlayer({ ...selectedRoleByPlayer, [playerId]: '' });
      await onRefresh();
    });
  };

  const updateChoice = (playerRoleId, choiceValue) => {
    const choiceType = choiceValue === '' ? null : Number(choiceValue);
    runAction(`choice-${playerRoleId}`, async () => {
      const res = await fetch(`${API_URL}/api/player-roles/${playerRoleId}/choice`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ choiceType }),
      });
      if (!res.ok) {
        showPopup(await res.text(), 'Choice Conflict', 'error');
        return;
      }
      await onRefresh();
    });
  };

  const removePlayerRole = (id) => runAction(`rem-pr-${id}`, async () => {
    await fetch(API_URL + '/api/player-roles/' + id, { method: 'DELETE' });
    await onRefresh();
  });

  const deletePlayer = (id) => {
    showConfirm('Delete this player?', () => {
      runAction(`del-player-${id}`, async () => {
        await fetch(API_URL + '/api/players/' + id, { method: 'DELETE' });
        if (focusedPlayerId === id) onClearFocus();
        await onRefresh();
      });
    }, 'Delete Player');
  };

  return (
    <div>
      {focusedPlayerId ? (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#eff6ff', border: '1px solid #bfdbfe', padding: '10px 14px', borderRadius: 8, marginBottom: 16 }}>
          <span>Showing selected player</span>
          <button disabled={isBusy} onClick={onClearFocus} style={secondaryBtnStyle}>Show All Players</button>
        </div>
      ) : (
        <section style={cardStyle}>
          <h2 style={{ marginTop: 0 }}>Add New Player</h2>
          <form onSubmit={createPlayer} style={{ display: 'flex', gap: 8 }}>
            <input value={playerName} onChange={(e) => setPlayerName(e.target.value)} placeholder="Player name..." style={inputStyle} />
            <button type="submit" disabled={isBusy} style={primaryBtnStyle}>
              {activeAction === 'create-player' ? 'Adding...' : 'Add Player'}
            </button>
          </form>
        </section>
      )}

      <h3>Players ({visiblePlayers.length})</h3>
      <div style={{ display: 'grid', gap: 12 }}>
        {visiblePlayers.map((player) => {
          const assignedIds = new Set(player.roles.map((r) => r.roleId));
          const availableRoles = roles.filter((r) => !assignedIds.has(r.id));
          const isOpen = isPlayerExpanded(player.id);

          return (
            <div key={player.id} style={cardStyle}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <button type="button" onClick={() => togglePlayerFold(player.id)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8, fontSize: '1.15rem', fontWeight: 700, color: '#111827' }}>
                  <span>{isOpen ? '▾' : '▸'}</span>
                  <span>{player.name}</span>
                  <span style={{ fontSize: '0.82rem', fontWeight: 500, color: '#6b7280' }}>({player.roles.length} roles)</span>
                </button>
                <button disabled={isBusy} onClick={() => deletePlayer(player.id)} style={dangerBtnStyle}>
                  {activeAction === `del-player-${player.id}` ? 'Deleting...' : 'Delete Player'}
                </button>
              </div>

              {isOpen && (
                <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid #e5e7eb' }}>
                  <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
                    <select value={selectedRoleByPlayer[player.id] || ''} onChange={(e) => setSelectedRoleByPlayer({ ...selectedRoleByPlayer, [player.id]: e.target.value })} style={inputStyle}>
                      <option value="">-- Select role to assign --</option>
                      {availableRoles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                    </select>
                    <button disabled={isBusy || !selectedRoleByPlayer[player.id]} onClick={() => assignRole(player.id)} style={secondaryBtnStyle}>
                      {activeAction === `assign-role-${player.id}` ? 'Assigning...' : 'Assign Role'}
                    </button>
                  </div>

                  <div style={{ display: 'grid', gap: 10 }}>
                    {player.roles.map((pr) => {
                      const canHaveChoice = pr.isBattingRole || pr.isBowlingRole;
                      const choiceBg = pr.choiceType === 1 ? '#86efac' : pr.choiceType === 2 ? '#dcfce7' : '#f9fafb';
                      return (
                        <div key={pr.playerRoleId} style={{ background: choiceBg, padding: '10px 12px', borderRadius: 8, border: '1px solid #e5e7eb', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <span style={{ fontWeight: 700, color: '#1d4ed8' }}>{pr.roleName}</span>
                            {pr.isBattingRole && <span style={{ ...chipStyle, background: '#fef3c7', color: '#92400e', fontSize: '0.75rem' }}>Batting</span>}
                            {pr.isBowlingRole && <span style={{ ...chipStyle, background: '#e0f2fe', color: '#075985', fontSize: '0.75rem' }}>Bowling</span>}
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            {canHaveChoice && (
                              <select
                                disabled={isBusy}
                                value={pr.choiceType ?? ''}
                                onChange={(e) => updateChoice(pr.playerRoleId, e.target.value)}
                                style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid #9ca3af', fontWeight: 600, background: '#fff' }}
                              >
                                <option value="">No Choice</option>
                                <option value="1">1st Choice</option>
                                <option value="2">2nd Choice</option>
                              </select>
                            )}
                            <button disabled={isBusy} onClick={() => removePlayerRole(pr.playerRoleId)} style={dangerBtnStyle}>
                              {activeAction === `rem-pr-${pr.playerRoleId}` ? 'Removing...' : 'Remove Role'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}


function PlayersByRoleScreen({ roles, players, selections, onRefresh, isBusy, activeAction, runAction, showPopup, currentUser }) {
  const [selectedTab, setSelectedTab] = useState('all');
  const [sortBy, setSortBy] = useState('overall');
  const [sortDir, setSortDir] = useState('desc');
  const [openMenuPlayerId, setOpenMenuPlayerId] = useState(null);
  const [hoveredSelectionId, setHoveredSelectionId] = useState(null);
  const [conflictModal, setConflictModal] = useState(null);
  const [editPlayerModal, setEditPlayerModal] = useState(null);

  const activeSelections = selections.filter((s) => s.isActive);

  if (roles.length === 0) {
    return <p style={{ color: '#6b7280' }}>No roles created yet. Create a role in Tab 1 first.</p>;
  }

  const openUserPlayerEditPopup = (playerId) => {
    if (isBusy) return;
    const player = players.find((p) => p.id === playerId);
    if (!player) return;

    const scoresByPR = {};
    for (const pr of player.roles) {
      scoresByPR[pr.playerRoleId] = {};
      for (const attr of pr.attributes) {
        const myScore = attr.userScores?.[currentUser.token];
        scoresByPR[pr.playerRoleId][attr.attributeId] = myScore !== undefined ? myScore : 0;
      }
    }
    setEditPlayerModal({ player, scoresByPR });
  };

  const saveUserPlayerRatings = (e) => {
    e.preventDefault();
    if (!editPlayerModal) return;
    runAction('save-user-player-ratings', async () => {
      for (const pr of editPlayerModal.player.roles) {
        const attrMap = editPlayerModal.scoresByPR[pr.playerRoleId] || {};
        const payload = pr.attributes.map((attr) => ({
          attributeId: attr.attributeId,
          score: Number(attrMap[attr.attributeId]) || 0,
        }));
        await fetch(`${API_URL}/api/users/${currentUser.token}/player-roles/${pr.playerRoleId}/ratings`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
      }
      setEditPlayerModal(null);
      await onRefresh();
      showPopup('Your attribute ratings have been saved and averages updated!', 'Ratings Saved', 'success');
    });
  };

  const handleHeaderSort = (colKey, defaultDir = 'desc') => {
    if (sortBy === colKey) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(colKey);
      setSortDir(defaultDir);
    }
  };

  const sortIndicator = (colKey) => (sortBy !== colKey ? ' ↕' : sortDir === 'desc' ? ' ▼' : ' ▲');

  const getAttributeFormScore = (player, attr) => {
    return (player.teamAssignments || []).reduce((sum, ta) => {
      const match = (ta.selectionRatings || []).find((sr) => sr.roleAttributeId === attr.attributeId);
      return sum + (match ? match.score : 0);
    }, 0);
  };

  const getPlayerRoleForm = (player, role) => {
    const pr = player.roles.find((r) => r.roleId === role.id);
    if (!pr) return 0;

    let formSum = pr.attributes.reduce((sum, a) => sum + getAttributeFormScore(player, a), 0);
    for (const lnk of role.linkedRoles || []) {
      const linkedPr = player.roles.find((r) => r.roleId === lnk.roleId);
      if (linkedPr) {
        formSum += linkedPr.attributes.reduce((sum, a) => sum + getAttributeFormScore(player, a), 0);
      }
    }
    const perfSum = (player.teamAssignments || []).reduce((sum, ta) => sum + (ta.performance || 0), 0);
    return formSum + perfSum;
  };

  const getPlayerRoleTotal = (player, role) => {
    const pr = player.roles.find((r) => r.roleId === role.id);
    if (!pr) return null;

    const baseSum = pr.attributes.reduce((sum, a) => sum + a.score, 0);
    let linkedBonus = 0;
    for (const lnk of role.linkedRoles || []) {
      const linkedPr = player.roles.find((r) => r.roleId === lnk.roleId);
      if (linkedPr) {
        linkedBonus += linkedPr.attributes.reduce((sum, a) => sum + a.score, 0);
      }
    }
    return Math.round((baseSum + linkedBonus + getPlayerRoleForm(player, role)) * 100) / 100;
  };

  const assignToTeam = (teamId, playerId, replaceTeamPlayerId = null) => {
    const key = replaceTeamPlayerId ? `replace-${replaceTeamPlayerId}` : `assign-${teamId}-${playerId}`;
    runAction(key, async () => {
      const res = await fetch(API_URL + '/api/teams/' + teamId + '/players', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-Name': currentUser.username },
        body: JSON.stringify({
          playerId,
          roleId: selectedTab === 'all' ? null : Number(selectedTab),
          replaceTeamPlayerId,
        }),
      });

      if (res.status === 409) {
        const data = await res.json();
        setConflictModal({
          teamId,
          playerId,
          incomingPlayerName: players.find((p) => p.id === playerId)?.name || 'Player',
          ...data,
        });
        setOpenMenuPlayerId(null);
        setHoveredSelectionId(null);
        return;
      }

      if (!res.ok) {
        showPopup(await res.text(), 'Assignment Failed', 'error');
        return;
      }

      setConflictModal(null);
      setOpenMenuPlayerId(null);
      setHoveredSelectionId(null);
      await onRefresh();
    });
  };
  const renderUserRatingsModal = () =>
    editPlayerModal && (
      <div style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: 16 }}>
        <div style={{ background: '#fff', borderRadius: 12, maxWidth: 520, width: '100%', maxHeight: '85vh', overflowY: 'auto', padding: 20, boxShadow: '0 20px 40px rgba(0,0,0,0.25)' }}>
          <h3 style={{ marginTop: 0 }}>{editPlayerModal.player.name} — Your Ratings ({currentUser.username})</h3>
          <form onSubmit={saveUserPlayerRatings}>
            {editPlayerModal.player.roles.length === 0 ? (
              <p style={{ color: '#6b7280' }}>No roles assigned to this player.</p>
            ) : (
              <div style={{ display: 'grid', gap: 12, marginBottom: 16 }}>
                {editPlayerModal.player.roles.map((pr) => (
                  <div key={pr.playerRoleId} style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: 10 }}>
                    <strong style={{ color: '#1d4ed8', display: 'block', marginBottom: 8 }}>{pr.roleName}</strong>
                    <div style={{ display: 'grid', gap: 8 }}>
                      {pr.attributes.map((attr) => {
                        const val = editPlayerModal.scoresByPR[pr.playerRoleId]?.[attr.attributeId] ?? 0;
                        return (
                          <div key={attr.attributeId} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                            <span>{attr.attributeName} <small style={{ color: '#64748b' }}>(Avg: {attr.score})</small></span>
                            <input
                              type="number"
                              min="0"
                              max="10"
                              value={val}
                              onChange={(e) => {
                                const clamped = Math.max(0, Math.min(10, Number(e.target.value) || 0));
                                setEditPlayerModal({
                                  ...editPlayerModal,
                                  scoresByPR: {
                                    ...editPlayerModal.scoresByPR,
                                    [pr.playerRoleId]: { ...editPlayerModal.scoresByPR[pr.playerRoleId], [attr.attributeId]: clamped },
                                  },
                                });
                              }}
                              style={{ width: 64, padding: 4, textAlign: 'center', borderRadius: 6, border: '1px solid #cbd5e1' }}
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" disabled={isBusy} onClick={() => setEditPlayerModal(null)} style={secondaryBtnStyle}>Cancel</button>
              <button type="submit" disabled={isBusy} style={primaryBtnStyle}>
                {activeAction === 'save-user-player-ratings' ? 'Saving...' : 'Save My Ratings'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );

  if (selectedTab === 'all') {
      const allRows = players.map((p) => {
      const roleTotals = {};
      const roleChoices = {};
      let overallTotal = 0;
      for (const r of roles) {
        const pr = p.roles.find((x) => x.roleId === r.id);
        roleChoices[r.id] = pr?.choiceType ?? null;
        const val = getPlayerRoleTotal(p, r);
        roleTotals[r.id] = val;
        if (val !== null) overallTotal += val;
      }
      return { playerId: p.id, playerName: p.name, roleTotals, roleChoices, overallTotal: Math.round(overallTotal * 100) / 100 };
    });


    const sortedAllRows = [...allRows].sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'name') cmp = a.playerName.localeCompare(b.playerName);
      else if (sortBy === 'overall') cmp = a.overallTotal - b.overallTotal;
      else {
        const aVal = a.roleTotals[Number(sortBy)] ?? -1;
        const bVal = b.roleTotals[Number(sortBy)] ?? -1;
        cmp = aVal - bVal;
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });

    return (
      <div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
          <button onClick={() => { setSelectedTab('all'); setSortBy('overall'); setSortDir('desc'); }} style={tabBtnStyle(true)}>All</button>
          {roles.map((r) => (
            <button key={r.id} onClick={() => { setSelectedTab(r.id); setSortBy('total'); setSortDir('desc'); setOpenMenuPlayerId(null); }} style={tabBtnStyle(false)}>
              {r.name}
            </button>
          ))}
        </div>

        <div style={{ overflowX: 'auto', border: '1px solid #d1d5db', borderRadius: 10 }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', background: '#fff' }}>
            <thead>
              <tr style={{ background: '#f3f4f6', borderBottom: '2px solid #e5e7eb', textAlign: 'left' }}>
                <th onClick={() => handleHeaderSort('name', 'asc')} style={{ ...thStyle, cursor: 'pointer', userSelect: 'none' }}>Player Name{sortIndicator('name')}</th>
                {roles.map((r) => (
                  <th key={r.id} onClick={() => handleHeaderSort(String(r.id), 'desc')} style={{ ...thStyle, cursor: 'pointer', userSelect: 'none' }}>{r.name}{sortIndicator(String(r.id))}</th>
                ))}
                <th onClick={() => handleHeaderSort('overall', 'desc')} style={{ ...thStyle, cursor: 'pointer', userSelect: 'none' }}>Overall Point{sortIndicator('overall')}</th>
              </tr>
            </thead>
            <tbody>
              {sortedAllRows.map((row) => (
                <tr key={row.playerId} style={{ borderBottom: '1px solid #e5e7eb' }}>
                  <td style={tdStyle}>
                    <button type="button" disabled={isBusy} onClick={() => openUserPlayerEditPopup(row.playerId)} style={{ background: 'none', border: 'none', color: '#2563eb', fontWeight: 700, cursor: 'pointer', padding: 0, textDecoration: 'underline' }}>
                      {row.playerName}
                    </button>
                  </td>
                  {roles.map((r) => {
                    const choice = row.roleChoices[r.id];
                    const cellBg = choice === 1 ? '#86efac' : choice === 2 ? '#dcfce7' : 'transparent';

                    return (
                      <td key={r.id} style={{ ...tdStyle, background: cellBg }}>
                        {row.roleTotals[r.id] !== null ? row.roleTotals[r.id] : '-'}
                      </td>
                    );
                  })}

                  <td style={{ ...tdStyle, fontWeight: 700 }}>{row.overallTotal}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {renderUserRatingsModal()}
      </div>
    );
  }
  const activeRole = roles.find((r) => r.id === selectedTab) || roles[0];
  const linkedRoles = activeRole.linkedRoles || [];

  const playersInRole = players
    .map((p) => {
      const pr = p.roles.find((r) => r.roleId === activeRole.id);
      if (!pr) return null;

      const baseSum = pr.attributes.reduce((sum, a) => sum + a.score, 0);
      let bonus = 0;
      for (const lnk of linkedRoles) {
        const linkedPr = p.roles.find((r) => r.roleId === lnk.roleId);
        if (linkedPr) {
          bonus += linkedPr.attributes.reduce((sum, a) => sum + a.score, 0);
        }
      }
      const form = getPlayerRoleForm(p, activeRole);
      const total = Math.round((baseSum + bonus + form) * 100) / 100;

      return { playerId: p.id, playerName: p.name, attributes: pr.attributes, bonus: Math.round(bonus * 100) / 100, form, total };
    })
    .filter(Boolean);

  const sortedPlayers = [...playersInRole].sort((a, b) => {
    let cmp = 0;
    if (sortBy === 'name') cmp = a.playerName.localeCompare(b.playerName);
    else if (sortBy === 'total') cmp = a.total - b.total;
    else if (sortBy === 'bonus') cmp = a.bonus - b.bonus;
    else if (sortBy === 'form') cmp = a.form - b.form;
    else {
      const aVal = a.attributes.find((x) => x.attributeId === Number(sortBy))?.score ?? 0;
      const bVal = b.attributes.find((x) => x.attributeId === Number(sortBy))?.score ?? 0;
      cmp = aVal - bVal;
    }
    return sortDir === 'asc' ? cmp : -cmp;
  });

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
        <button onClick={() => { setSelectedTab('all'); setSortBy('overall'); setSortDir('desc'); setOpenMenuPlayerId(null); }} style={tabBtnStyle(false)}>All</button>
        {roles.map((r) => (
          <button key={r.id} onClick={() => { setSelectedTab(r.id); setSortBy('total'); setSortDir('desc'); setOpenMenuPlayerId(null); }} style={tabBtnStyle(r.id === activeRole.id)}>
            {r.name}
          </button>
        ))}
      </div>

      <div style={{ overflow: 'visible', border: '1px solid #d1d5db', borderRadius: 10 }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', background: '#fff' }}>
          <thead>
            <tr style={{ background: '#f3f4f6', borderBottom: '2px solid #e5e7eb', textAlign: 'left' }}>
              <th onClick={() => handleHeaderSort('name', 'asc')} style={{ ...thStyle, cursor: 'pointer', userSelect: 'none' }}>Player Name{sortIndicator('name')}</th>
              {activeRole.attributes.map((attr) => (
                <th key={attr.id} onClick={() => handleHeaderSort(String(attr.id), 'desc')} style={{ ...thStyle, cursor: 'pointer', userSelect: 'none' }}>{attr.name}{sortIndicator(String(attr.id))}</th>
              ))}
              <th onClick={() => handleHeaderSort('bonus', 'desc')} style={{ ...thStyle, color: '#166534', cursor: 'pointer', userSelect: 'none' }}>Bonus{sortIndicator('bonus')}</th>
              <th onClick={() => handleHeaderSort('form', 'desc')} style={{ ...thStyle, color: '#9a3412', cursor: 'pointer', userSelect: 'none' }}>Form{sortIndicator('form')}</th>
              <th onClick={() => handleHeaderSort('total', 'desc')} style={{ ...thStyle, cursor: 'pointer', userSelect: 'none' }}>Point{sortIndicator('total')}</th>
            </tr>
          </thead>
          <tbody>
            {sortedPlayers.map((row) => {
              const isMenuOpen = openMenuPlayerId === row.playerId;
              return (
                <tr key={row.playerId} style={{ borderBottom: '1px solid #e5e7eb' }}>
                  <td style={{ ...tdStyle, position: 'relative' }}>
                    <button type="button" disabled={isBusy} onClick={() => { setOpenMenuPlayerId(isMenuOpen ? null : row.playerId); setHoveredSelectionId(activeSelections[0]?.id ?? null); }} style={{ background: 'none', border: 'none', color: '#2563eb', fontWeight: 700, cursor: 'pointer', padding: 0, textDecoration: 'underline' }}>
                      {row.playerName} ▾
                    </button>
                    {isMenuOpen && (
                      <div style={{ position: 'absolute', left: 12, top: '100%', zIndex: 30, background: '#fff', border: '1px solid #cbd5e1', borderRadius: 8, boxShadow: '0 8px 20px rgba(0,0,0,0.12)', minWidth: 220, padding: 6 }}>
                        <button type="button" disabled={isBusy} onClick={() => { setOpenMenuPlayerId(null); openUserPlayerEditPopup(row.playerId); }} style={{ display: 'block', width: '100%', textAlign: 'left', padding: '6px 10px', border: 'none', background: '#f8fafc', borderRadius: 4, cursor: 'pointer', fontWeight: 600, marginBottom: 4 }}>
                          Edit Player Ratings →
                        </button>
                        <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#64748b', padding: '4px 8px', borderTop: '1px solid #e2e8f0' }}>Assign to Team:</div>
                        {activeSelections.map((sel) => {
                          const alreadyInSel = sel.teams.some((t) => t.players.some((tp) => tp.playerId === row.playerId));
                          const isExpanded = hoveredSelectionId === sel.id;
                          return (
                            <div key={sel.id} onMouseEnter={() => setHoveredSelectionId(sel.id)} style={{ position: 'relative', borderRadius: 4, background: isExpanded ? '#eff6ff' : 'transparent' }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 10px', fontSize: '0.88rem', fontWeight: 600, cursor: 'pointer' }}>
                                <span>{sel.name} {alreadyInSel ? '(Assigned)' : ''}</span>
                                <span>▸</span>
                              </div>
                              {isExpanded && (
                                <div style={{ position: 'absolute', left: '100%', top: 0, zIndex: 40, background: '#fff', border: '1px solid #cbd5e1', borderRadius: 8, boxShadow: '0 8px 20px rgba(0,0,0,0.12)', minWidth: 190, padding: 6 }}>
                                  {sel.teams.map((t) => (
                                    <button key={t.id} type="button" disabled={isBusy || alreadyInSel} onClick={() => assignToTeam(t.id, row.playerId)} style={{ display: 'block', width: '100%', textAlign: 'left', padding: '6px 10px', border: 'none', background: 'none', cursor: alreadyInSel ? 'not-allowed' : 'pointer', color: alreadyInSel ? '#9ca3af' : '#111827', fontSize: '0.88rem' }}>
                                      {t.name} ({t.players.length}/11)
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </td>
                  {activeRole.attributes.map((attr) => {
                    const match = row.attributes.find((a) => a.attributeId === attr.id);
                    return <td key={attr.id} style={tdStyle}>{match ? match.score : '-'}</td>;
                  })}
                  <td style={{ ...tdStyle, color: '#166534', fontWeight: 600 }}>+{row.bonus}</td>
                  <td style={{ ...tdStyle, color: '#9a3412', fontWeight: 600 }}>+{row.form}</td>
                  <td style={{ ...tdStyle, fontWeight: 700 }}>{row.total}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {conflictModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: 16 }}>
          <div style={{ background: '#fff', borderRadius: 12, maxWidth: 460, width: '100%', padding: 20, boxShadow: '0 20px 40px rgba(0,0,0,0.25)' }}>
            <h3 style={{ marginTop: 0, color: '#991b1b' }}>No Open Batting Position ({conflictModal.minPosition}–{conflictModal.maxPosition})</h3>
            <p style={{ fontSize: '0.95rem', color: '#334155' }}>
              <strong>{conflictModal.incomingPlayerName}</strong> requires a position between <strong>#{conflictModal.minPosition}</strong> and <strong>#{conflictModal.maxPosition}</strong> ({conflictModal.battingRoleName}). Choose a player below to replace, or cancel:
            </p>
            <div style={{ display: 'grid', gap: 8, margin: '14px 0' }}>
              {(conflictModal.occupants || []).map((occ) => {
                const occId = occ.teamPlayerId || occ.TeamPlayerId;
                return (
                  <div key={occId} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: 8 }}>
                    <div>
                      <span style={{ fontWeight: 700, marginRight: 8 }}>#{occ.position || occ.Position}</span>
                      <strong>{occ.playerName || occ.PlayerName}</strong>
                      <span style={{ fontSize: '0.8rem', color: '#64748b', marginLeft: 6 }}>({occ.roleName || occ.RoleName})</span>
                    </div>
                    <button type="button" disabled={isBusy} onClick={() => assignToTeam(conflictModal.teamId, conflictModal.playerId, occId)} style={primaryBtnStyle}>
                      {activeAction === `replace-${occId}` ? 'Replacing...' : 'Replace'}
                    </button>
                  </div>
                );
              })}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" disabled={isBusy} onClick={() => setConflictModal(null)} style={secondaryBtnStyle}>Cancel Selection</button>
            </div>
          </div>
        </div>
      )}
      {renderUserRatingsModal()}
    </div>
  );
}
function SelectionsScreen({ selections, roles, players, onRefresh, isBusy, activeAction, runAction, showPopup, showConfirm, currentUser }) {
  const [selectionName, setSelectionName] = useState('');
  const [teamNameBySelection, setTeamNameBySelection] = useState({});
  const [copyModalSel, setCopyModalSel] = useState(null);
  const [copyName, setCopyName] = useState('');
  const [ratingModal, setRatingModal] = useState(null);
  const [dragInfo, setDragInfo] = useState(null);
  const [dragOverSlot, setDragOverSlot] = useState(null);
  const [expandedSelections, setExpandedSelections] = useState({});
  const [expandedTeams, setExpandedTeams] = useState({});

  const authHeaders = { 'Content-Type': 'application/json', 'X-User-Name': currentUser.username };
  const toggleSelectionFold = (selId) => setExpandedSelections((prev) => ({ ...prev, [selId]: !prev[selId] }));
  const toggleTeamFold = (teamId) => setExpandedTeams((prev) => ({ ...prev, [teamId]: !prev[teamId] }));

  const getRolePointsForPlayer = (playerId, roleId) => {
    if (!roleId) return null;
    const player = players.find((p) => p.id === playerId);
    const role = roles.find((r) => r.id === roleId);
    if (!player || !role) return null;

    const pr = player.roles.find((r) => r.roleId === roleId);
    if (!pr) return null;

    const getAttrWithSel = (attr) => {
      const selSum = (player.teamAssignments || []).reduce((sum, ta) => {
        const m = (ta.selectionRatings || []).find((sr) => sr.roleAttributeId === attr.attributeId);
        return sum + (m ? m.score : 0);
      }, 0);
      return attr.score + selSum;
    };

    const baseSum = pr.attributes.reduce((sum, a) => sum + getAttrWithSel(a), 0);
    let linkedBonus = 0;
    for (const lnk of role.linkedRoles || []) {
      const linkedPr = player.roles.find((r) => r.roleId === lnk.roleId);
      if (linkedPr) {
        linkedBonus += linkedPr.attributes.reduce((sum, a) => sum + getAttrWithSel(a), 0);
      }
    }
    return Math.round((baseSum + linkedBonus) * 100) / 100;
  };

  const handleDropOnSlot = (teamId, targetPos) => {
    setDragOverSlot(null);
    if (isBusy || !dragInfo || dragInfo.teamId !== teamId || dragInfo.fromPos === targetPos) {
      setDragInfo(null);
      return;
    }
    const { teamPlayerId } = dragInfo;
    setDragInfo(null);

    runAction(`move-${teamPlayerId}`, async () => {
      const res = await fetch(API_URL + '/api/teams/' + teamId + '/move-player', {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ teamPlayerId, targetPosition: targetPos }),
      });
      if (!res.ok) {
        showPopup((await res.text()) || 'Cannot move player to this position.', 'Position Not Allowed', 'error');
        return;
      }
      await onRefresh();
    });
  };

  const openSelectionRatingPopup = (tp) => {
    if (isBusy) return;
    const player = players.find((p) => p.id === tp.playerId);
    if (!player) return;

    const visibleRoles = player.roles
      .filter((pr) => {
        const roleMeta = roles.find((r) => r.id === pr.roleId);
        return roleMeta && !roleMeta.hiddenFromSelection;
      })
      .sort((a, b) => {
        const orderA = roles.find((r) => r.id === a.roleId)?.displayOrder ?? 0;
        const orderB = roles.find((r) => r.id === b.roleId)?.displayOrder ?? 0;
        return orderA - orderB || a.roleId - b.roleId;
      });

    const initialScores = {};
    for (const pr of visibleRoles) {
      for (const attr of pr.attributes) {
        const saved = (tp.selectionRatings || []).find((sr) => sr.roleAttributeId === attr.attributeId);
        initialScores[attr.attributeId] = saved ? saved.score : 0;
      }
    }
    setRatingModal({ tp, player, visibleRoles, perf: tp.performance ?? 0, scores: initialScores });
  };

  const saveSelectionRatingPopup = (e) => {
    e.preventDefault();
    if (!ratingModal) return;
    runAction('save-sel-ratings', async () => {
      const ratingsPayload = Object.entries(ratingModal.scores).map(([attrId, score]) => ({
        attributeId: Number(attrId),
        score: Number(score) || 0,
      }));
      await fetch(API_URL + '/api/team-players/' + ratingModal.tp.teamPlayerId + '/selection-ratings', {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ performance: Number(ratingModal.perf) || 0, ratings: ratingsPayload }),
      });
      setRatingModal(null);
      await onRefresh();
    });
  };

  const createSelection = (e) => {
    e.preventDefault();
    if (!selectionName.trim()) return;
    runAction('create-sel', async () => {
      await fetch(API_URL + '/api/selections', { method: 'POST', headers: authHeaders, body: JSON.stringify({ name: selectionName }) });
      setSelectionName('');
      await onRefresh();
    });
  };

  const toggleActive = (sel) => runAction(`toggle-sel-${sel.id}`, async () => {
    await fetch(API_URL + '/api/selections/' + sel.id + '/status', { method: 'PUT', headers: authHeaders, body: JSON.stringify({ isActive: !sel.isActive }) });
    await onRefresh();
  });

  const deleteSelection = (selectionId) => {
    showConfirm('Delete this selection and all its teams?', () => {
      runAction(`del-sel-${selectionId}`, async () => {
        await fetch(API_URL + '/api/selections/' + selectionId, { method: 'DELETE', headers: authHeaders });
        await onRefresh();
      });
    }, 'Delete Selection');
  };

  const submitCopySelection = (e) => {
    e.preventDefault();
    if (!copyModalSel || !copyName.trim()) return;
    runAction('copy-sel', async () => {
      await fetch(API_URL + '/api/selections/' + copyModalSel.id + '/copy', { method: 'POST', headers: authHeaders, body: JSON.stringify({ name: copyName.trim() }) });
      setCopyModalSel(null);
      setCopyName('');
      await onRefresh();
    });
  };

  const addTeam = (selectionId) => {
    const name = (teamNameBySelection[selectionId] || '').trim();
    if (!name) return;
    runAction(`add-team-${selectionId}`, async () => {
      await fetch(API_URL + '/api/selections/' + selectionId + '/teams', { method: 'POST', headers: authHeaders, body: JSON.stringify({ name }) });
      setTeamNameBySelection({ ...teamNameBySelection, [selectionId]: '' });
      await onRefresh();
    });
  };

  const deleteTeam = (teamId) => {
    showConfirm('Delete this team?', () => {
      runAction(`del-team-${teamId}`, async () => {
        await fetch(API_URL + '/api/teams/' + teamId, { method: 'DELETE', headers: authHeaders });
        await onRefresh();
      });
    }, 'Delete Team');
  };

  const removePlayerFromTeam = (teamPlayerId) => runAction(`rem-tp-${teamPlayerId}`, async () => {
    await fetch(API_URL + '/api/team-players/' + teamPlayerId, { method: 'DELETE', headers: authHeaders });
    await onRefresh();
  });

  const slots = Array.from({ length: 11 }, (_, i) => i + 1);
  return (
    <div>
      <section style={cardStyle}>
        <h2 style={{ marginTop: 0 }}>Create New Selection</h2>
        <form onSubmit={createSelection} style={{ display: 'flex', gap: 8 }}>
          <input value={selectionName} onChange={(e) => setSelectionName(e.target.value)} placeholder="Selection name..." style={inputStyle} />
          <button type="submit" disabled={isBusy} style={primaryBtnStyle}>
            {activeAction === 'create-sel' ? 'Creating...' : 'Create Selection'}
          </button>
        </form>
      </section>

      <h3>Selections ({selections.length})</h3>
      <div style={{ display: 'grid', gap: 12 }}>
        {selections.map((sel) => {
          const isSelOpen = !!expandedSelections[sel.id];
          return (
            <div key={sel.id} style={{ ...cardStyle, opacity: sel.isActive ? 1 : 0.72 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <button type="button" onClick={() => toggleSelectionFold(sel.id)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8, fontSize: '1.15rem', fontWeight: 700, color: '#111827' }}>
                    <span>{isSelOpen ? '▾' : '▸'}</span>
                    <span>{sel.name}</span>
                  </button>
                  <span style={{ ...chipStyle, background: sel.isActive ? '#dcfce7' : '#f3f4f6', color: sel.isActive ? '#166534' : '#4b5563' }}>
                    {sel.isActive ? 'Active' : 'Inactive'}
                  </span>
                  <span style={{ fontSize: '0.82rem', color: '#6b7280' }}>({sel.teams.length} teams)</span>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button disabled={isBusy} onClick={() => { setCopyModalSel(sel); setCopyName(sel.name + ' (Copy)'); }} style={secondaryBtnStyle}>Copy</button>
                  <button disabled={isBusy} onClick={() => toggleActive(sel)} style={secondaryBtnStyle}>
                    {activeAction === `toggle-sel-${sel.id}` ? 'Updating...' : (sel.isActive ? 'Mark Inactive' : 'Mark Active')}
                  </button>
                  <button disabled={isBusy} onClick={() => deleteSelection(sel.id)} style={dangerBtnStyle}>
                    {activeAction === `del-sel-${sel.id}` ? 'Deleting...' : 'Delete Selection'}
                  </button>
                </div>
              </div>
              {isSelOpen && (
                <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid #e5e7eb' }}>
                  <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
                    <input value={teamNameBySelection[sel.id] || ''} onChange={(e) => setTeamNameBySelection({ ...teamNameBySelection, [sel.id]: e.target.value })} placeholder="New team name..." style={inputStyle} />
                    <button disabled={isBusy} onClick={() => addTeam(sel.id)} style={secondaryBtnStyle}>
                      {activeAction === `add-team-${sel.id}` ? 'Adding...' : '+ Add Team'}
                    </button>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: 12, alignItems: 'start' }}>
                    {sel.teams.map((team) => {
                      const isTeamOpen = !!expandedTeams[team.id];
                      return (
                        <div key={team.id} style={{ background: '#f9fafb', border: '1px solid #e5e7eb', borderRadius: 8, padding: 12 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                            <button type="button" onClick={() => toggleTeamFold(team.id)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: '0.98rem', color: '#111827' }}>
                              <span>{isTeamOpen ? '▾' : '▸'}</span>
                              <span>{team.name} ({team.players.length}/11)</span>
                            </button>
                            <button disabled={isBusy} onClick={() => deleteTeam(team.id)} style={{ ...dangerBtnStyle, padding: '2px 6px' }}>
                              {activeAction === `del-team-${team.id}` ? 'Deleting...' : 'Delete Team'}
                            </button>
                          </div>

                          {isTeamOpen && (
                            <div style={{ marginTop: 8 }}>
                              <div style={{ fontSize: '0.75rem', color: '#64748b', marginBottom: 8 }}>
                                Drag &amp; drop players to change or swap positions
                              </div>

                              <div style={{ display: 'grid', gap: 6 }}>
                                {slots.map((pos) => {
                                  const tp = team.players.find((p) => p.position === pos);
                                  const slotKey = `${team.id}-${pos}`;
                                  const isOver = dragOverSlot === slotKey;

                                  if (!tp) {
                                    return (
                                      <div key={pos} onDragOver={(e) => { e.preventDefault(); setDragOverSlot(slotKey); }} onDragLeave={() => setDragOverSlot(null)} onDrop={(e) => { e.preventDefault(); handleDropOnSlot(team.id, pos); }} style={{ display: 'flex', alignItems: 'center', gap: 8, background: isOver ? '#eff6ff' : '#fff', padding: '7px 10px', borderRadius: 6, border: isOver ? '2px dashed #2563eb' : '1px dashed #cbd5e1', color: '#94a3b8', fontSize: '0.88rem' }}>
                                        <strong style={{ minWidth: 26 }}>#{pos}</strong>
                                        <span>— Empty Slot —</span>
                                      </div>
                                    );
                                  }
                                  const slotPlayer = players.find((p) => p.id === tp.playerId);
                                  const battingChoice = slotPlayer?.roles.find((r) => r.roleId === tp.battingRoleId)?.choiceType ?? null;
                                  const selectedChoice = slotPlayer?.roles.find((r) => r.roleId === tp.roleId)?.choiceType ?? null;

                                 const getRoleBadgeStyle = (choice, defaultBg, defaultColor) => {
  if (choice === 1) return { background: '#86efac', color: '#14532d' };
  if (choice === 2) return { background: '#dcfce7', color: '#166534' };
  return { background: defaultBg, color: defaultColor };
};


                                  const battingBadgeColors = getRoleBadgeStyle(battingChoice, '#fef3c7', '#92400e');
                                  const selectedBadgeColors = getRoleBadgeStyle(selectedChoice, '#e0e7ff', '#1e3a8a');

                                  const battingRolePts = getRolePointsForPlayer(tp.playerId, tp.battingRoleId);
                                  const selectedRolePts = getRolePointsForPlayer(tp.playerId, tp.roleId);
                                  const showDistinctSelectedRole = tp.roleId && tp.roleId !== tp.battingRoleId;

                                  return (
                                    <div key={pos} draggable={!isBusy} onDragStart={() => setDragInfo({ teamId: team.id, teamPlayerId: tp.teamPlayerId, fromPos: pos })} onDragEnd={() => { setDragInfo(null); setDragOverSlot(null); }} onDragOver={(e) => { e.preventDefault(); setDragOverSlot(slotKey); }} onDragLeave={() => setDragOverSlot(null)} onDrop={(e) => { e.preventDefault(); handleDropOnSlot(team.id, pos); }} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, background: isOver ? '#eff6ff' : '#fff', padding: '7px 10px', borderRadius: 6, border: isOver ? '2px solid #2563eb' : '1px solid #e2e8f0', cursor: isBusy ? 'not-allowed' : 'grab' }}>
                                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                                        <strong style={{ minWidth: 26, color: '#1e3a8a' }}>⋮⋮ #{pos}</strong>
                                        <div>
                                          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                                            <button type="button" disabled={isBusy} onClick={() => openSelectionRatingPopup(tp)} style={{ background: 'none', border: 'none', color: '#2563eb', fontWeight: 700, cursor: 'pointer', padding: 0, textDecoration: 'underline' }}>
                                              {tp.playerName}
                                            </button>
                                            {tp.battingRoleName && (
                                              <span style={{ ...chipStyle, ...battingBadgeColors, fontSize: '0.75rem', padding: '2px 8px' }}>
                                                {tp.battingRoleName}
                                              </span>
                                            )}
                                            {showDistinctSelectedRole && tp.roleName && (
                                              <span style={{ ...chipStyle, ...selectedBadgeColors, fontSize: '0.75rem', padding: '2px 8px' }}>
                                                {tp.roleName}
                                              </span>
                                            )}
                                          </div>
                                          <div style={{ fontSize: '0.78rem', color: '#475569', marginTop: 3 }}>
                                            {tp.battingRoleName && battingRolePts !== null && (
                                              <span style={{ marginRight: 10 }}>{tp.battingRoleName} Point: <strong>{battingRolePts}</strong></span>
                                            )}
                                            {showDistinctSelectedRole && tp.roleName && selectedRolePts !== null && (
                                              <span style={{ marginRight: 10 }}>{tp.roleName} Point: <strong>{selectedRolePts}</strong></span>
                                            )}
                                            {tp.performance > 0 && (
                                              <span>Perf: <strong>{tp.performance}/10</strong></span>
                                            )}
                                          </div>
                                        </div>
                                      </div>
                                      <button disabled={isBusy} onClick={() => removePlayerFromTeam(tp.teamPlayerId)} style={{ ...dangerBtnStyle, padding: '2px 6px' }}>
                                        {activeAction === `rem-tp-${tp.teamPlayerId}` ? 'Removing...' : 'Remove'}
                                      </button>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {ratingModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: 16 }}>
          <div style={{ background: '#fff', borderRadius: 12, maxWidth: 500, width: '100%', maxHeight: '85vh', overflowY: 'auto', padding: 20, boxShadow: '0 20px 40px rgba(0,0,0,0.25)' }}>
            <h3 style={{ marginTop: 0 }}>{ratingModal.player.name} — Selection Ratings</h3>
            <form onSubmit={saveSelectionRatingPopup}>
              <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 8, padding: 10, marginBottom: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label style={{ fontWeight: 700, color: '#166534' }}>Performance (0–10):</label>
                <input type="number" min="0" max="10" value={ratingModal.perf} onChange={(e) => setRatingModal({ ...ratingModal, perf: Math.max(0, Math.min(10, Number(e.target.value) || 0)) })} style={{ width: 64, padding: 4, textAlign: 'center', borderRadius: 6, border: '1px solid #86efac' }} />
              </div>

              {ratingModal.visibleRoles.length === 0 ? (
                <p style={{ color: '#6b7280', fontSize: '0.9rem' }}>No visible roles assigned to this player.</p>
              ) : (
                <div style={{ display: 'grid', gap: 12, marginBottom: 16 }}>
                  {ratingModal.visibleRoles.map((pr) => (
                    <div key={pr.playerRoleId} style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: 10 }}>
                      <strong style={{ color: '#1d4ed8', display: 'block', marginBottom: 8 }}>{pr.roleName}</strong>
                      <div style={{ display: 'grid', gap: 8 }}>
                        {pr.attributes.map((attr) => (
                          <div key={attr.attributeId} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                            <span>{attr.attributeName}</span>
                            <input type="number" min="0" max="10" value={ratingModal.scores[attr.attributeId] ?? 0} onChange={(e) => { const val = Math.max(0, Math.min(10, Number(e.target.value) || 0)); setRatingModal({ ...ratingModal, scores: { ...ratingModal.scores, [attr.attributeId]: val } }); }} style={{ width: 64, padding: 4, textAlign: 'center', borderRadius: 6, border: '1px solid #cbd5e1' }} />
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" disabled={isBusy} onClick={() => setRatingModal(null)} style={secondaryBtnStyle}>Cancel</button>
                <button type="submit" disabled={isBusy} style={primaryBtnStyle}>
                  {activeAction === 'save-sel-ratings' ? 'Saving...' : 'Save Selection Ratings'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {copyModalSel && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: 16 }}>
          <div style={{ background: '#fff', borderRadius: 12, maxWidth: 420, width: '100%', padding: 20, boxShadow: '0 20px 40px rgba(0,0,0,0.25)' }}>
            <h3 style={{ marginTop: 0 }}>Copy Selection: {copyModalSel.name}</h3>
            <form onSubmit={submitCopySelection}>
              <label style={{ display: 'block', fontWeight: 600, marginBottom: 6 }}>New Selection Name</label>
              <input autoFocus value={copyName} onChange={(e) => setCopyName(e.target.value)} style={{ ...inputStyle, marginBottom: 14 }} />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" disabled={isBusy} onClick={() => setCopyModalSel(null)} style={secondaryBtnStyle}>Cancel</button>
                <button type="submit" disabled={isBusy || !copyName.trim()} style={primaryBtnStyle}>
                  {activeAction === 'copy-sel' ? 'Copying...' : 'Create Copy'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function AdminPortal({ onNavigate }) {
  const [isAdminAuth, setIsAdminAuth] = useState(false);
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [users, setUsers] = useState([]);
  const [logGroups, setLogGroups] = useState([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const loadAdminData = async () => {
    try {
      const [uRes, lRes] = await Promise.all([
        fetch(API_URL + '/api/admin/users'),
        fetch(API_URL + '/api/admin/logs'),
      ]);
      if (uRes.ok) {
        const uData = await uRes.json();
        setUsers(Array.isArray(uData) ? uData : []);
      }
      if (lRes.ok) {
        const lData = await lRes.json();
        setLogGroups(Array.isArray(lData) ? lData : []);
      }
    } catch {
      // ignore network error
    }
  };

  const handleAdminLogin = async (e) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(API_URL + '/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      if (!res.ok) {
        setMsg({ text: 'Invalid admin username or password.', isError: true });
        return;
      }
      setIsAdminAuth(true);
      setPassword('');
      await loadAdminData();
    } finally {
      setBusy(false);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    if (!newPassword.trim()) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(API_URL + '/api/admin/password', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newPassword }),
      });
      if (!res.ok) {
        setMsg({ text: await res.text(), isError: true });
        return;
      }
      setNewPassword('');
      setMsg({ text: 'Admin password updated successfully.', isError: false });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateToken = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(API_URL + '/api/admin/tokens', { method: 'POST' });
      if (!res.ok) {
        setMsg({ text: 'Failed to generate unique token.', isError: true });
        return;
      }
      const created = await res.json();
      setMsg({ text: `New 6-digit token created: ${created.token}`, isError: false });
      await loadAdminData();
    } finally {
      setBusy(false);
    }
  };

  const toggleUserAdmin = async (u) => {
    setBusy(true);
    try {
      await fetch(`${API_URL}/api/admin/users/${u.token}/admin-role`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isAdmin: !u.isAdmin }),
      });
      await loadAdminData();
    } finally {
      setBusy(false);
    }
  };

  const toggleUserStatus = async (u) => {
    setBusy(true);
    try {
      await fetch(`${API_URL}/api/admin/users/${u.token}/status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !u.isActive }),
      });
      await loadAdminData();
    } finally {
      setBusy(false);
    }
  };

  const deleteUser = async (token) => {
    setBusy(true);
    try {
      await fetch(`${API_URL}/api/admin/users/${token}`, { method: 'DELETE' });
      await loadAdminData();
    } finally {
      setBusy(false);
    }
  };

  const deleteLogsForDate = async (dateStr) => {
    setBusy(true);
    try {
      await fetch(`${API_URL}/api/admin/logs/${dateStr}`, { method: 'DELETE' });
      await loadAdminData();
    } finally {
      setBusy(false);
    }
  };
  if (!isAdminAuth) {
    return (
      <div style={{ maxWidth: 420, margin: '4rem auto', padding: '0 1rem', fontFamily: 'system-ui, sans-serif' }}>
        <div style={cardStyle}>
          <h2 style={{ marginTop: 0 }}>Admin Login</h2>
          {msg && (
            <div style={{ padding: '8px 12px', borderRadius: 6, marginBottom: 12, background: msg.isError ? '#fee2e2' : '#dcfce7', color: msg.isError ? '#991b1b' : '#166534', fontSize: '0.9rem' }}>
              {msg.text}
            </div>
          )}
          <form onSubmit={handleAdminLogin} style={{ display: 'grid', gap: 12 }}>
            <div>
              <label style={{ display: 'block', fontWeight: 600, marginBottom: 4 }}>Username</label>
              <input value={username} onChange={(e) => setUsername(e.target.value)} style={inputStyle} />
            </div>
            <div>
              <label style={{ display: 'block', fontWeight: 600, marginBottom: 4 }}>Password</label>
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Default: admin" style={inputStyle} />
            </div>
            <button type="submit" disabled={busy} style={primaryBtnStyle}>{busy ? 'Signing in...' : 'Login as Admin'}</button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 960, margin: '2rem auto', padding: '0 1rem', fontFamily: 'system-ui, sans-serif' }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid #e5e7eb', paddingBottom: 12, marginBottom: 20 }}>
        <h1 style={{ margin: 0, fontSize: '1.4rem' }}>Admin Console</h1>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" onClick={() => onNavigate('/')} style={secondaryBtnStyle}>Go to Main Page</button>
          <button type="button" onClick={() => setIsAdminAuth(false)} style={dangerBtnStyle}>Admin Logout</button>
        </div>
      </header>

      {msg && (
        <div style={{ padding: '10px 14px', borderRadius: 8, marginBottom: 16, background: msg.isError ? '#fee2e2' : '#dcfce7', color: msg.isError ? '#991b1b' : '#166534', fontWeight: 600 }}>
          {msg.text}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16, marginBottom: 20 }}>
        <section style={cardStyle}>
          <h3 style={{ marginTop: 0 }}>Reset Admin Password</h3>
          <form onSubmit={handleResetPassword} style={{ display: 'flex', gap: 8 }}>
            <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="New admin password..." style={inputStyle} />
            <button type="submit" disabled={busy || !newPassword.trim()} style={primaryBtnStyle}>{busy ? 'Saving...' : 'Reset'}</button>
          </form>
        </section>

        <section style={cardStyle}>
          <h3 style={{ marginTop: 0 }}>Create User Token</h3>
          <p style={{ fontSize: '0.88rem', color: '#475569', marginTop: 0 }}>
            Generates a unique 6-digit ID token for a user to register at <strong>/user</strong>.
          </p>
          <button type="button" disabled={busy} onClick={handleCreateToken} style={primaryBtnStyle}>
            {busy ? 'Generating...' : '+ Create User Token'}
          </button>
        </section>
      </div>

      <h3>All Users &amp; Tokens ({users.length})</h3>
      <div style={{ overflowX: 'auto', border: '1px solid #d1d5db', borderRadius: 10 }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', background: '#fff' }}>
          <thead>
            <tr style={{ background: '#f3f4f6', borderBottom: '2px solid #e5e7eb', textAlign: 'left' }}>
              <th style={thStyle}>Token (ID)</th>
              <th style={thStyle}>Username</th>
              <th style={thStyle}>Role Access</th>
              <th style={thStyle}>Status</th>
              <th style={thStyle}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.token} style={{ borderBottom: '1px solid #e5e7eb' }}>
                <td style={{ ...tdStyle, fontFamily: 'monospace', fontWeight: 700, fontSize: '1.05rem' }}>{u.token}</td>
                <td style={tdStyle}>{u.username || <span style={{ color: '#9ca3af' }}>— Unused Token —</span>}</td>
                <td style={tdStyle}>
                  <span style={{ ...chipStyle, background: u.isAdmin ? '#ede9fe' : '#f3f4f6', color: u.isAdmin ? '#5b21b6' : '#4b5563' }}>
                    {u.isAdmin ? 'Admin (All Screens)' : 'Standard (Screens 3–4)'}
                  </span>
                </td>
                <td style={tdStyle}>
                  <span style={{ ...chipStyle, background: u.isActive ? '#dcfce7' : '#fee2e2', color: u.isActive ? '#166534' : '#991b1b' }}>
                    {u.isActive ? 'Active' : 'Inactive'}
                  </span>
                </td>
                <td style={{ ...tdStyle, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button type="button" disabled={busy} onClick={() => toggleUserAdmin(u)} style={secondaryBtnStyle}>
                    {u.isAdmin ? 'Remove Admin' : 'Make Admin'}
                  </button>
                  <button type="button" disabled={busy} onClick={() => toggleUserStatus(u)} style={secondaryBtnStyle}>
                    {u.isActive ? 'Mark Inactive' : 'Mark Active'}
                  </button>
                  <button type="button" disabled={busy} onClick={() => deleteUser(u.token)} style={dangerBtnStyle}>
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3 style={{ marginTop: 28 }}>
        Activity Logs — Screen 3 &amp; Screen 4 ({(logGroups || []).reduce((s, g) => s + (g.items || []).length, 0)})
      </h3>
      {(logGroups || []).length === 0 ? (
        <p style={{ color: '#6b7280' }}>No Screen 4 activity recorded yet.</p>
      ) : (
        <div style={{ display: 'grid', gap: 14 }}>
          {(logGroups || []).map((grp) => (
            <div key={grp.date} style={cardStyle}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <strong>Date: {grp.date} ({(grp.items || []).length} actions)</strong>
                <button type="button" disabled={busy} onClick={() => deleteLogsForDate(grp.date)} style={dangerBtnStyle}>
                  Delete {grp.date} Logs
                </button>
              </div>
              <div style={{ display: 'grid', gap: 6 }}>
                {(grp.items || []).map((item) => (
                  <div key={item.id} style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 6, padding: '6px 10px', fontSize: '0.88rem', display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                    <span><strong>{item.username}</strong>: {item.actionText}</span>
                    <span style={{ color: '#64748b', whiteSpace: 'nowrap' }}>{new Date(item.createdAt).toLocaleTimeString()}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}


function UserRegisterPage({ onSuccess, onNavigate }) {
  const [token, setToken] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleRegister = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await fetch(API_URL + '/api/users/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, username, password }),
      });
      if (!res.ok) {
        setError(await res.text());
        return;
      }
      onSuccess(await res.json());
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ maxWidth: 420, margin: '4rem auto', padding: '0 1rem', fontFamily: 'system-ui, sans-serif' }}>
      <div style={cardStyle}>
        <h2 style={{ marginTop: 0 }}>Create User Account</h2>
        <p style={{ fontSize: '0.88rem', color: '#475569' }}>
          Enter the 6-digit token provided by Admin along with your desired username and password.
        </p>
        {error && (
          <div style={{ padding: '8px 12px', borderRadius: 6, marginBottom: 12, background: '#fee2e2', color: '#991b1b', fontSize: '0.9rem' }}>
            {error}
          </div>
        )}
        <form onSubmit={handleRegister} style={{ display: 'grid', gap: 12 }}>
          <div>
            <label style={{ display: 'block', fontWeight: 600, marginBottom: 4 }}>6-Digit Token (ID)</label>
            <input maxLength={6} value={token} onChange={(e) => setToken(e.target.value.replace(/\D/g, ''))} placeholder="e.g., 482910" style={inputStyle} />
          </div>
          <div>
            <label style={{ display: 'block', fontWeight: 600, marginBottom: 4 }}>Username</label>
            <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Choose username..." style={inputStyle} />
          </div>
          <div>
            <label style={{ display: 'block', fontWeight: 600, marginBottom: 4 }}>Password</label>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Choose password..." style={inputStyle} />
          </div>
          <button type="submit" disabled={busy} style={primaryBtnStyle}>
            {busy ? 'Creating Account...' : 'Create Account & Enter'}
          </button>
        </form>
        <div style={{ marginTop: 14, textAlign: 'center', fontSize: '0.88rem' }}>
          Already registered?{' '}
          <button type="button" onClick={() => onNavigate('/')} style={{ background: 'none', border: 'none', color: '#2563eb', cursor: 'pointer', textDecoration: 'underline', padding: 0 }}>
            Sign in here
          </button>
        </div>
      </div>
    </div>
  );
}
function UserLoginPage({ onSuccess, onNavigate }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleLogin = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await fetch(API_URL + '/api/users/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      if (!res.ok) {
        setError(await res.text());
        return;
      }
      onSuccess(await res.json());
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ maxWidth: 420, margin: '4rem auto', padding: '0 1rem', fontFamily: 'system-ui, sans-serif' }}>
      <div style={cardStyle}>
        <h2 style={{ marginTop: 0 }}>Squad &amp; Role Manager — Login</h2>
        {error && (
          <div style={{ padding: '8px 12px', borderRadius: 6, marginBottom: 12, background: '#fee2e2', color: '#991b1b', fontSize: '0.9rem' }}>
            {error}
          </div>
        )}
        <form onSubmit={handleLogin} style={{ display: 'grid', gap: 12 }}>
          <div>
            <label style={{ display: 'block', fontWeight: 600, marginBottom: 4 }}>Username</label>
            <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Enter username..." style={inputStyle} />
          </div>
          <div>
            <label style={{ display: 'block', fontWeight: 600, marginBottom: 4 }}>Password</label>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Enter password..." style={inputStyle} />
          </div>
          <button type="submit" disabled={busy} style={primaryBtnStyle}>
            {busy ? 'Signing in...' : 'Login'}
          </button>
        </form>
        <div style={{ marginTop: 14, textAlign: 'center', fontSize: '0.88rem' }}>
          Have a 6-digit token?{' '}
          <button type="button" onClick={() => onNavigate('/user')} style={{ background: 'none', border: 'none', color: '#2563eb', cursor: 'pointer', textDecoration: 'underline', padding: 0 }}>
            Create User Account
          </button>
        </div>
      </div>
    </div>
  );
}
const styleTag = document.getElementById('disabled-btn-style') || Object.assign(document.createElement('style'), { id: 'disabled-btn-style' });
styleTag.textContent = 'button:disabled { opacity: 0.55 !important; cursor: not-allowed !important; }';
document.head.appendChild(styleTag);

const cardStyle = { border: '1px solid #d1d5db', borderRadius: 10, padding: 16, marginBottom: 16, background: '#fff' };
const inputStyle = { flex: 1, width: '100%', boxSizing: 'border-box', padding: '8px 12px', borderRadius: 6, border: '1px solid #9ca3af' };
const chipStyle = { background: '#e0e7ff', color: '#1e3a8a', padding: '4px 10px', borderRadius: 999, fontSize: '0.85rem', fontWeight: 600 };
const primaryBtnStyle = { background: '#2563eb', color: '#fff', border: 'none', padding: '8px 16px', borderRadius: 6, cursor: 'pointer', fontWeight: 600 };
const secondaryBtnStyle = { background: '#f3f4f6', color: '#111827', border: '1px solid #9ca3af', padding: '8px 14px', borderRadius: 6, cursor: 'pointer', fontWeight: 600, whiteSpace: 'nowrap' };
const dangerBtnStyle = { background: '#fee2e2', color: '#991b1b', border: '1px solid #fca5a5', padding: '4px 10px', borderRadius: 6, cursor: 'pointer', fontSize: '0.85rem' };
const thStyle = { padding: '10px 14px', fontSize: '0.9rem', fontWeight: 700 };
const tdStyle = { padding: '10px 14px', fontSize: '0.95rem' };
const tabBtnStyle = (active) => ({
  padding: '8px 14px',
  borderRadius: 6,
  border: active ? '2px solid #2563eb' : '1px solid #d1d5db',
  background: active ? '#eff6ff' : '#fff',
  color: active ? '#1d4ed8' : '#374151',
  fontWeight: 600,
  cursor: 'pointer',
});
