import { useEffect, useState } from 'react';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:8080';

export default function App() {
  const [activeTab, setActiveTab] = useState('roles');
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

  return (
    <div style={{ maxWidth: 820, margin: '2rem auto', padding: '0 1rem', fontFamily: 'system-ui, sans-serif' }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid #e5e7eb', paddingBottom: 12, marginBottom: 24 }}>
        <h1 style={{ margin: 0, fontSize: '1.4rem' }}>Squad &amp; Role Manager</h1>
        <nav style={{ display: 'flex', gap: 8 }}>
          <button onClick={() => setActiveTab('roles')} style={tabBtnStyle(activeTab === 'roles')}>
            1. Roles &amp; Attributes
          </button>
          <button onClick={() => setActiveTab('players')} style={tabBtnStyle(activeTab === 'players')}>
            2. Players &amp; Ratings
          </button>
        </nav>
      </header>

      {loading ? (
        <p>Connecting to .NET 10 backend (may take ~30s on free tier cold start)...</p>
      ) : activeTab === 'roles' ? (
        <RolesScreen roles={roles} onRefresh={loadAll} />
      ) : (
        <PlayersScreen players={players} roles={roles} onRefresh={loadAll} />
      )}
    </div>
  );
}

function RolesScreen({ roles, onRefresh }) {
  const [roleName, setRoleName] = useState('');
  const [attrInput, setAttrInput] = useState('');
  const [draftAttrs, setDraftAttrs] = useState([]);
  const [extraAttrByRole, setExtraAttrByRole] = useState({});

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
        {roles.map((role) => (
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
          </div>
        ))}
      </div>
    </div>
  );
}
function PlayersScreen({ players, roles, onRefresh }) {
  const [playerName, setPlayerName] = useState('');
  const [selectedRoleByPlayer, setSelectedRoleByPlayer] = useState({});
  const [draftScores, setDraftScores] = useState({});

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
    alert('Ratings saved!');
  };

  const removePlayerRole = async (playerRoleId) => {
    await fetch(API_URL + '/api/player-roles/' + playerRoleId, { method: 'DELETE' });
    onRefresh();
  };

  const deletePlayer = async (playerId) => {
    await fetch(API_URL + '/api/players/' + playerId, { method: 'DELETE' });
    onRefresh();
  };

  return (
    <div>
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

      <h3>Players ({players.length})</h3>
      {players.length === 0 && <p style={{ color: '#6b7280' }}>No players added yet.</p>}

      <div style={{ display: 'grid', gap: 16 }}>
        {players.map((player) => {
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
                  {player.roles.map((pr) => (
                    <div key={pr.playerRoleId} style={{ background: '#f9fafb', padding: 12, borderRadius: 8, border: '1px solid #e5e7eb' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                        <span style={{ fontWeight: 700, color: '#1d4ed8' }}>Role: {pr.roleName}</span>
                        <button onClick={() => removePlayerRole(pr.playerRoleId)} style={dangerBtnStyle}>Remove Role</button>
                      </div>

                      {pr.attributes.length === 0 ? (
                        <p style={{ color: '#6b7280', margin: 0, fontSize: '0.9rem' }}>This role has no attributes.</p>
                      ) : (
                        <>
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
                        </>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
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