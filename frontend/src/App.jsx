import { useEffect, useState } from 'react';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:8080';

export default function App() {
  const [activeTab, setActiveTab] = useState('roles');
  const [focusedPlayerId, setFocusedPlayerId] = useState(null);
  const [roles, setRoles] = useState([]);
  const [players, setPlayers] = useState([]);
  const [loading, setLoading] = useState(true);

  const loadAll = async () => {
    try {
      const [rolesRes, playersRes] = await Promise.all([
        fetch(API_URL + '/api/roles'),
        fetch(API_URL + '/api/players'),
      ]);
      setRoles(await rolesRes.json());
      setPlayers(await playersRes.json());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleSelectPlayerFromRoleView = (playerId) => {
    setFocusedPlayerId(playerId);
    setActiveTab('players');
  };

  return (
    <div style={{ maxWidth: 920, margin: '2rem auto', padding: '0 1rem', fontFamily: 'system-ui, sans-serif' }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, borderBottom: '2px solid #e5e7eb', paddingBottom: 12, marginBottom: 24 }}>
        <h1 style={{ margin: 0, fontSize: '1.4rem' }}>Squad &amp; Role Manager</h1>
        <nav style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button onClick={() => setActiveTab('roles')} style={tabBtnStyle(activeTab === 'roles')}>
            1. Roles &amp; Attributes
          </button>
          <button onClick={() => { setFocusedPlayerId(null); setActiveTab('players'); }} style={tabBtnStyle(activeTab === 'players')}>
            2. Players &amp; Ratings
          </button>
          <button onClick={() => setActiveTab('by-role')} style={tabBtnStyle(activeTab === 'by-role')}>
            3. Players by Role
          </button>
        </nav>
      </header>

      {loading ? (
        <p>Connecting to .NET 10 backend (may take ~30s on free tier cold start)...</p>
      ) : activeTab === 'roles' ? (
        <RolesScreen roles={roles} onRefresh={loadAll} />
      ) : activeTab === 'players' ? (
        <PlayersScreen
          players={players}
          roles={roles}
          focusedPlayerId={focusedPlayerId}
          onClearFocus={() => setFocusedPlayerId(null)}
          onRefresh={loadAll}
        />
      ) : (
        <PlayersByRoleScreen
          roles={roles}
          players={players}
          onSelectPlayer={handleSelectPlayerFromRoleView}
        />
      )}
    </div>
  );
}

function RolesScreen({ roles, onRefresh }) {
  const [roleName, setRoleName] = useState('');
  const [attrInput, setAttrInput] = useState('');
  const [draftAttrs, setDraftAttrs] = useState([]);
  const [extraAttrByRole, setExtraAttrByRole] = useState({});
  const [selectedLinkByRole, setSelectedLinkByRole] = useState({});

  const addDraftAttr = () => {
    const trimmed = attrInput.trim();
    if (!trimmed || draftAttrs.includes(trimmed)) return;
    setDraftAttrs([...draftAttrs, trimmed]);
    setAttrInput('');
  };

  const removeDraftAttr = (name) => {
    setDraftAttrs(draftAttrs.filter((a) => a !== name));
  };

  const createRole = async (e) => {
    e.preventDefault();
    if (!roleName.trim()) return;
    await fetch(API_URL + '/api/roles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: roleName, attributes: draftAttrs }),
    });
    setRoleName('');
    setDraftAttrs([]);
    onRefresh();
  };

  const addAttributeToExistingRole = async (roleId) => {
    const name = (extraAttrByRole[roleId] || '').trim();
    if (!name) return;
    await fetch(API_URL + '/api/roles/' + roleId + '/attributes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    });
    setExtraAttrByRole({ ...extraAttrByRole, [roleId]: '' });
    onRefresh();
  };

  const addRoleLink = async (sourceRoleId) => {
    const targetRoleId = Number(selectedLinkByRole[sourceRoleId]);
    if (!targetRoleId) return;
    await fetch(API_URL + '/api/roles/' + sourceRoleId + '/links', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetRoleId }),
    });
    setSelectedLinkByRole({ ...selectedLinkByRole, [sourceRoleId]: '' });
    onRefresh();
  };

  const removeRoleLink = async (linkId) => {
    await fetch(API_URL + '/api/role-links/' + linkId, { method: 'DELETE' });
    onRefresh();
  };

  const deleteRole = async (roleId) => {
    await fetch(API_URL + '/api/roles/' + roleId, { method: 'DELETE' });
    onRefresh();
  };

  return (
    <div>
      <section style={cardStyle}>
        <h2 style={{ marginTop: 0 }}>Create New Role</h2>
        <form onSubmit={createRole}>
          <div style={{ marginBottom: 12 }}>
            <label style={{ display: 'block', fontWeight: 600, marginBottom: 4 }}>Role Name</label>
            <input
              value={roleName}
              onChange={(e) => setRoleName(e.target.value)}
              placeholder="e.g., Striker, Goalkeeper, Team Lead"
              style={inputStyle}
            />
          </div>

          <div style={{ marginBottom: 12 }}>
            <label style={{ display: 'block', fontWeight: 600, marginBottom: 4 }}>Assign Attributes</label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                value={attrInput}
                onChange={(e) => setAttrInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addDraftAttr();
                  }
                }}
                placeholder="e.g., Pace, Finishing, Passing"
                style={inputStyle}
              />
              <button type="button" onClick={addDraftAttr} style={secondaryBtnStyle}>
                + Add Attribute
              </button>
            </div>
          </div>

          {draftAttrs.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
              {draftAttrs.map((attr) => (
                <span key={attr} style={chipStyle}>
                  {attr}{' '}
                  <button
                    type="button"
                    onClick={() => removeDraftAttr(attr)}
                    style={{ border: 'none', background: 'none', cursor: 'pointer', fontWeight: 'bold' }}
                  >
                    x
                  </button>
                </span>
              ))}
            </div>
          )}

          <button type="submit" style={primaryBtnStyle}>Save Role</button>
        </form>
      </section>

      <h3>Existing Roles ({roles.length})</h3>
      {roles.length === 0 && <p style={{ color: '#6b7280' }}>No roles created yet.</p>}

      <div style={{ display: 'grid', gap: 12 }}>
        {roles.map((role) => {
          const linkedList = role.linkedRoles || [];
          const alreadyLinkedIds = new Set(linkedList.map((l) => l.roleId));
          const linkableRoles = roles.filter((r) => r.id !== role.id && !alreadyLinkedIds.has(r.id));

          return (
            <div key={role.id} style={cardStyle}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: '1.1rem' }}>{role.name}</strong>
                <button onClick={() => deleteRole(role.id)} style={dangerBtnStyle}>Delete Role</button>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '10px 0' }}>
                {role.attributes.length === 0 ? (
                  <span style={{ color: '#6b7280', fontSize: '0.9rem' }}>No attributes yet</span>
                ) : (
                  role.attributes.map((a) => (
                    <span key={a.id} style={chipStyle}>{a.name}</span>
                  ))
                )}
              </div>

              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <input
                  value={extraAttrByRole[role.id] || ''}
                  onChange={(e) => setExtraAttrByRole({ ...extraAttrByRole, [role.id]: e.target.value })}
                  placeholder="Add another attribute..."
                  style={{ ...inputStyle, padding: '6px 10px', fontSize: '0.9rem' }}
                />
                <button onClick={() => addAttributeToExistingRole(role.id)} style={secondaryBtnStyle}>
                  Add
                </button>
              </div>

              {/* Link multiple roles for one-way bonus */}
              <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid #e5e7eb' }}>
                <div style={{ fontSize: '0.9rem', fontWeight: 600, marginBottom: 6 }}>
                  Linked Bonus Roles (one-way sum added to {role.name}):
                </div>

                {linkedList.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                    {linkedList.map((lnk) => (
                      <span key={lnk.linkId} style={{ ...chipStyle, background: '#dcfce7', color: '#166534' }}>
                        + {lnk.RoleName || lnk.roleName}{' '}
                        <button
                          type="button"
                          onClick={() => removeRoleLink(lnk.linkId)}
                          style={{ border: 'none', background: 'none', cursor: 'pointer', fontWeight: 'bold', color: '#166534' }}
                        >
                          x
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <div style={{ display: 'flex', gap: 8 }}>
                  <select
                    value={selectedLinkByRole[role.id] || ''}
                    onChange={(e) => setSelectedLinkByRole({ ...selectedLinkByRole, [role.id]: e.target.value })}
                    style={{ ...inputStyle, padding: '6px 10px', fontSize: '0.9rem' }}
                  >
                    <option value="">-- Select role to link --</option>
                    {linkableRoles.map((r) => (
                      <option key={r.id} value={r.id}>{r.name}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => addRoleLink(role.id)}
                    disabled={!selectedLinkByRole[role.id]}
                    style={secondaryBtnStyle}
                  >
                    + Link Role
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}



function SnapshotHistoryPanel({ historyList }) {
  return (
    <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px dashed #cbd5e1' }}>
      <strong style={{ fontSize: '0.9rem', color: '#334155' }}>
        Previous Snapshots (Before Changes)
      </strong>
      {historyList.length === 0 ? (
        <p style={{ fontSize: '0.85rem', color: '#6b7280', margin: '6px 0 0' }}>
          No changes recorded yet. Saving updated ratings will archive the previous scores here.
        </p>
      ) : (
        <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
          {historyList.map((snap) => (
            <div key={snap.id} style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 6, padding: 8, fontSize: '0.85rem' }}>
              <div style={{ fontWeight: 600, color: '#475569', marginBottom: 4 }}>
                Changed on: {new Date(snap.changedAt).toLocaleString()}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {snap.items.map((item, idx) => (
                  <span key={idx} style={{ background: '#f1f5f9', padding: '2px 8px', borderRadius: 4 }}>
                    {item.attributeName}: <strong>{item.score}</strong>
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function PlayersScreen({ players, roles, focusedPlayerId, onClearFocus, onRefresh }) {
  const [playerName, setPlayerName] = useState('');
  const [selectedRoleByPlayer, setSelectedRoleByPlayer] = useState({});
  const [draftScores, setDraftScores] = useState({});
  const [openHistoryByPR, setOpenHistoryByPR] = useState({});

  const visiblePlayers = focusedPlayerId
    ? players.filter((p) => p.id === focusedPlayerId)
    : players;

  const createPlayer = async (e) => {
    e.preventDefault();
    if (!playerName.trim()) return;
    await fetch(API_URL + '/api/players', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: playerName }),
    });
    setPlayerName('');
    onRefresh();
  };

  const assignRole = async (playerId) => {
    const roleId = Number(selectedRoleByPlayer[playerId]);
    if (!roleId) return;
    await fetch(API_URL + '/api/players/' + playerId + '/roles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roleId }),
    });
    setSelectedRoleByPlayer({ ...selectedRoleByPlayer, [playerId]: '' });
    onRefresh();
  };

  const getScoreValue = (playerRole, attr) => {
    return draftScores[playerRole.playerRoleId]?.[attr.attributeId] ?? attr.score;
  };

  const handleScoreChange = (playerRoleId, attributeId, value) => {
    const num = Math.max(1, Math.min(10, Number(value) || 1));
    setDraftScores((prev) => ({
      ...prev,
      [playerRoleId]: {
        ...(prev[playerRoleId] || {}),
        [attributeId]: num,
      },
    }));
  };

  const saveRatings = async (playerRole) => {
    const payload = playerRole.attributes.map((attr) => ({
      attributeId: attr.attributeId,
      score: getScoreValue(playerRole, attr),
    }));

    await fetch(API_URL + '/api/player-roles/' + playerRole.playerRoleId + '/ratings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    onRefresh();
    alert('Ratings saved and snapshot recorded!');
  };

  const removePlayerRole = async (playerRoleId) => {
    await fetch(API_URL + '/api/player-roles/' + playerRoleId, { method: 'DELETE' });
    onRefresh();
  };

  const deletePlayer = async (playerId) => {
    await fetch(API_URL + '/api/players/' + playerId, { method: 'DELETE' });
    if (focusedPlayerId === playerId) onClearFocus();
    onRefresh();
  };

  const toggleHistory = (playerRoleId) => {
    setOpenHistoryByPR((prev) => ({
      ...prev,
      [playerRoleId]: !prev[playerRoleId],
    }));
  };

  return (
    <div>
      {focusedPlayerId ? (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#eff6ff', border: '1px solid #bfdbfe', padding: '10px 14px', borderRadius: 8, marginBottom: 16 }}>
          <span>Showing selected player from Role Leaderboard</span>
          <button onClick={onClearFocus} style={secondaryBtnStyle}>Show All Players</button>
        </div>
      ) : (
        <section style={cardStyle}>
          <h2 style={{ marginTop: 0 }}>Add New Player</h2>
          <form onSubmit={createPlayer} style={{ display: 'flex', gap: 8 }}>
            <input
              value={playerName}
              onChange={(e) => setPlayerName(e.target.value)}
              placeholder="Player name..."
              style={inputStyle}
            />
            <button type="submit" style={primaryBtnStyle}>Add Player</button>
          </form>
        </section>
      )}

      <h3>Players ({visiblePlayers.length})</h3>
      {visiblePlayers.length === 0 && <p style={{ color: '#6b7280' }}>No players found.</p>}

      <div style={{ display: 'grid', gap: 16 }}>
        {visiblePlayers.map((player) => {
          const assignedIds = new Set(player.roles.map((r) => r.roleId));
          const availableRoles = roles.filter((r) => !assignedIds.has(r.id));

          return (
            <div key={player.id} style={cardStyle}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <strong style={{ fontSize: '1.2rem' }}>{player.name}</strong>
                <button onClick={() => deletePlayer(player.id)} style={dangerBtnStyle}>Delete Player</button>
              </div>

              <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
                <select
                  value={selectedRoleByPlayer[player.id] || ''}
                  onChange={(e) => setSelectedRoleByPlayer({ ...selectedRoleByPlayer, [player.id]: e.target.value })}
                  style={inputStyle}
                >
                  <option value="">-- Select role to assign --</option>
                  {availableRoles.map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </select>
                <button
                  onClick={() => assignRole(player.id)}
                  disabled={!selectedRoleByPlayer[player.id]}
                  style={secondaryBtnStyle}
                >
                  Assign Role
                </button>
              </div>

              {player.roles.length === 0 ? (
                <p style={{ color: '#6b7280', margin: 0 }}>No roles assigned to this player yet.</p>
              ) : (
                <div style={{ display: 'grid', gap: 12 }}>
                  {player.roles.map((pr) => {
                    const historyList = pr.history || [];
                    const isHistoryOpen = !!openHistoryByPR[pr.playerRoleId];

                    return (
                      <div key={pr.playerRoleId} style={{ background: '#f9fafb', padding: 12, borderRadius: 8, border: '1px solid #e5e7eb' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                          <span style={{ fontWeight: 700, color: '#1d4ed8' }}>Role: {pr.roleName}</span>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button type="button" onClick={() => toggleHistory(pr.playerRoleId)} style={secondaryBtnStyle}>
                              {isHistoryOpen ? 'Hide History' : 'History (' + historyList.length + ')'}
                            </button>
                            <button onClick={() => removePlayerRole(pr.playerRoleId)} style={dangerBtnStyle}>
                              Remove Role
                            </button>
                          </div>
                        </div>

                        {pr.attributes.length === 0 ? (
                          <p style={{ color: '#6b7280', margin: 0, fontSize: '0.9rem' }}>This role has no attributes.</p>
                        ) : (
                          <div>
                            <div style={{ display: 'grid', gap: 8, marginBottom: 10 }}>
                              {pr.attributes.map((attr) => {
                                const val = getScoreValue(pr, attr);
                                return (
                                  <div key={attr.attributeId} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                                    <span style={{ minWidth: 140 }}>{attr.attributeName}</span>
                                    <input
                                      type="range"
                                      min="1"
                                      max="10"
                                      value={val}
                                      onChange={(e) => handleScoreChange(pr.playerRoleId, attr.attributeId, e.target.value)}
                                      style={{ flex: 1 }}
                                    />
                                    <input
                                      type="number"
                                      min="1"
                                      max="10"
                                      value={val}
                                      onChange={(e) => handleScoreChange(pr.playerRoleId, attr.attributeId, e.target.value)}
                                      style={{ width: 54, padding: 4, textAlign: 'center' }}
                                    />
                                  </div>
                                );
                              })}
                            </div>
                            <button onClick={() => saveRatings(pr)} style={primaryBtnStyle}>
                              Save {pr.roleName} Ratings
                            </button>
                          </div>
                        )}

                        {isHistoryOpen && <SnapshotHistoryPanel historyList={historyList} />}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function PlayersByRoleScreen({ roles, players, onSelectPlayer }) {
  const [selectedRoleId, setSelectedRoleId] = useState(null);
  const [sortBy, setSortBy] = useState('total');
  const [sortDir, setSortDir] = useState('desc');

  const activeRole = roles.find((r) => r.id === selectedRoleId) || roles[0] || null;

  if (!activeRole) {
    return <p style={{ color: '#6b7280' }}>No roles created yet. Create a role in Tab 1 first.</p>;
  }

  const linkedRoles = activeRole.linkedRoles || [];
  const linkedNames = linkedRoles.map((l) => l.roleName || l.RoleName).join(' + ');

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

      return {
        playerId: p.id,
        playerName: p.name,
        attributes: pr.attributes,
        bonus,
        total: baseSum + bonus,
      };
    })
    .filter(Boolean);

  const handleHeaderSort = (key) => {
    if (sortBy === key) {
      setSortDir(sortDir === 'desc' ? 'asc' : 'desc');
    } else {
      setSortBy(key);
      setSortDir(key === 'name' ? 'asc' : 'desc');
    }
  };

  const sortedPlayers = [...playersInRole].sort((a, b) => {
    let comparison = 0;
    if (sortBy === 'name') {
      comparison = a.playerName.localeCompare(b.playerName);
    } else if (sortBy === 'total') {
      comparison = a.total - b.total;
    } else if (sortBy === 'bonus') {
      comparison = a.bonus - b.bonus;
    } else {
      const aVal = a.attributes.find((attr) => attr.attributeId === Number(sortBy))?.score ?? 0;
      const bVal = b.attributes.find((attr) => attr.attributeId === Number(sortBy))?.score ?? 0;
      comparison = aVal - bVal;
    }
    return sortDir === 'asc' ? comparison : -comparison;
  });

  const sortIndicator = (key) => {
    if (sortBy !== key) return '';
    return sortDir === 'asc' ? ' ▲' : ' ▼';
  };

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
        {roles.map((r) => {
          const isSelected = r.id === activeRole.id;
          return (
            <button
              key={r.id}
              onClick={() => { setSelectedRoleId(r.id); setSortBy('total'); setSortDir('desc'); }}
              style={tabBtnStyle(isSelected)}
            >
              {r.name}
            </button>
          );
        })}
      </div>

      <div style={{ ...cardStyle, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <strong style={{ fontSize: '1.15rem' }}>{activeRole.name}</strong>
          <span style={{ color: '#6b7280', marginLeft: 8 }}>({sortedPlayers.length} players)</span>
          {linkedRoles.length > 0 && (
            <span style={{ ...chipStyle, marginLeft: 10, background: '#dcfce7', color: '#166534' }}>
              + Bonus from {linkedNames}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <label style={{ fontSize: '0.9rem', fontWeight: 600 }}>Order by:</label>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            style={{ padding: '6px 10px', borderRadius: 6, border: '1px solid #9ca3af' }}
          >
            <option value="total">Total Score</option>
            <option value="name">Player Name</option>
            {linkedRoles.length > 0 && <option value="bonus">Bonus ({linkedNames})</option>}
            {activeRole.attributes.map((attr) => (
              <option key={attr.id} value={String(attr.id)}>{attr.name}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setSortDir(sortDir === 'desc' ? 'asc' : 'desc')}
            style={secondaryBtnStyle}
          >
            {sortDir === 'desc' ? 'High -> Low' : 'Low -> High'}
          </button>
        </div>
      </div>

      {sortedPlayers.length === 0 ? (
        <p style={{ color: '#6b7280' }}>No players assigned to {activeRole.name} yet.</p>
      ) : (
        <div style={{ overflowX: 'auto', border: '1px solid #d1d5db', borderRadius: 10 }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', background: '#fff' }}>
            <thead>
              <tr style={{ background: '#f3f4f6', borderBottom: '2px solid #e5e7eb', textAlign: 'left' }}>
                <th onClick={() => handleHeaderSort('name')} style={thStyle}>
                  Player Name{sortIndicator('name')}
                </th>
                {activeRole.attributes.map((attr) => (
                  <th key={attr.id} onClick={() => handleHeaderSort(String(attr.id))} style={thStyle}>
                    {attr.name}{sortIndicator(String(attr.id))}
                  </th>
                ))}
                {linkedRoles.length > 0 && (
                  <th onClick={() => handleHeaderSort('bonus')} style={{ ...thStyle, color: '#166534' }}>
                    Bonus ({linkedNames}){sortIndicator('bonus')}
                  </th>
                )}
                <th onClick={() => handleHeaderSort('total')} style={thStyle}>
                  Total{sortIndicator('total')}
                </th>
              </tr>
            </thead>
            <tbody>
              {sortedPlayers.map((row) => (
                <tr key={row.playerId} style={{ borderBottom: '1px solid #e5e7eb' }}>
                  <td style={tdStyle}>
                    <button
                      type="button"
                      onClick={() => onSelectPlayer(row.playerId)}
                      style={{ background: 'none', border: 'none', color: '#2563eb', fontWeight: 700, cursor: 'pointer', padding: 0, textDecoration: 'underline', fontSize: '0.95rem' }}
                    >
                      {row.playerName}
                    </button>
                  </td>
                  {activeRole.attributes.map((attr) => {
                    const match = row.attributes.find((a) => a.attributeId === attr.id);
                    return (
                      <td key={attr.id} style={tdStyle}>
                        {match ? match.score : '-'}
                      </td>
                    );
                  })}
                  {linkedRoles.length > 0 && (
                    <td style={{ ...tdStyle, color: '#166534', fontWeight: 600 }}>
                      +{row.bonus}
                    </td>
                  )}
                  <td style={{ ...tdStyle, fontWeight: 700 }}>{row.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}



const cardStyle = {
  border: '1px solid #d1d5db',
  borderRadius: 10,
  padding: 16,
  marginBottom: 16,
  background: '#fff',
};

const inputStyle = {
  flex: 1,
  width: '100%',
  boxSizing: 'border-box',
  padding: '8px 12px',
  borderRadius: 6,
  border: '1px solid #9ca3af',
};

const chipStyle = {
  background: '#e0e7ff',
  color: '#1e3a8a',
  padding: '4px 10px',
  borderRadius: 999,
  fontSize: '0.85rem',
  fontWeight: 600,
};

const primaryBtnStyle = {
  background: '#2563eb',
  color: '#fff',
  border: 'none',
  padding: '8px 16px',
  borderRadius: 6,
  cursor: 'pointer',
  fontWeight: 600,
};

const secondaryBtnStyle = {
  background: '#f3f4f6',
  color: '#111827',
  border: '1px solid #9ca3af',
  padding: '8px 14px',
  borderRadius: 6,
  cursor: 'pointer',
  fontWeight: 600,
  whiteSpace: 'nowrap',
};

const dangerBtnStyle = {
  background: '#fee2e2',
  color: '#991b1b',
  border: '1px solid #fca5a5',
  padding: '4px 10px',
  borderRadius: 6,
  cursor: 'pointer',
  fontSize: '0.85rem',
};

const tabBtnStyle = (active) => ({
  padding: '8px 14px',
  borderRadius: 6,
  border: active ? '2px solid #2563eb' : '1px solid #d1d5db',
  background: active ? '#eff6ff' : '#fff',
  color: active ? '#1d4ed8' : '#374151',
  fontWeight: 600,
  cursor: 'pointer',
});

const thStyle = {
  padding: '10px 14px',
  cursor: 'pointer',
  userSelect: 'none',
  fontSize: '0.9rem',
  fontWeight: 700,
};

const tdStyle = {
  padding: '10px 14px',
  fontSize: '0.95rem',
};
