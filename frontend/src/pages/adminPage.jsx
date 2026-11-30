import { useEffect, useState } from 'react';
import { Navigate } from 'react-router';
import { useAuth } from '../context/useAuth';
import { API_BASE } from '../services/apiBase';
import './adminPage.css';

export default function AdminPage() {
  const { currentUser } = useAuth();
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [invitation, setInvitation] = useState(null);
  const [inviteError, setInviteError] = useState('');
  const [inviting, setInviting] = useState(false);
  async function createInvitation(event) {
    event.preventDefault();
    setInviting(true); setInviteError(''); setInvitation(null);
    try {
      const response = await fetch(`${API_BASE}/admin/invitations`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${currentUser.token}` },
        body: JSON.stringify({ email: inviteEmail }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || data.message || 'Unable to create invitation.');
      setInvitation(data);
    } catch (err) { setInviteError(err.message); }
    finally { setInviting(false); }
  }
  const token = currentUser?.token;
  const isAdmin = currentUser?.role === 'ADMIN';

  useEffect(() => {
    if (!isAdmin || !token) return;
    const controller = new AbortController();
    setResult(null);
    setError('');
    fetch(`${API_BASE}/admin/overview`, {
      headers: { Authorization: `Bearer ${token}` }, signal: controller.signal,
    }).then(async response => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Unable to load admin data.');
      setResult(data);
    }).catch(err => { if (err.name !== 'AbortError') setError(err.message); });
    return () => controller.abort();
  }, [isAdmin, token]);

  if (!isAdmin) return <Navigate to="/" replace />;
  const users = result?.users.filter(user => `${user.username} ${user.email}`.toLowerCase().includes(query.toLowerCase())) || [];
  return <section className="admin-page">
    <h1>Admin</h1>
    <form onSubmit={createInvitation} className="admin-user">
      <h2>Invite an admin</h2>
      <p>Create a single-use invitation valid for seven days. Share the code with the person you invite.</p>
      <label>Invitation email <input type="email" required value={inviteEmail} onChange={event => setInviteEmail(event.target.value)} /></label>
      <button type="submit" disabled={inviting}>{inviting ? 'Creating…' : 'Create invitation'}</button>
      {inviteError && <p role="alert">{inviteError}</p>}
      {invitation && <div role="status">
        <p>Invitation for {invitation.email}. Expires {new Date(invitation.expiresAt).toLocaleString()}.</p>
        <label>Invitation code <input readOnly value={invitation.code} onFocus={event => event.target.select()} /></label>
        <p>Ask them to sign up using this email and code. Save the code now; it is only shown here once.</p>
      </div>}
    </form>
    <p>View all accounts and their planned and logged meals.</p>
    {error && <p role="alert">{error}</p>}
    {!result && !error && <p role="status">Loading users and meals…</p>}
    {result && <>
      <p>{result.users.length} accounts · {result.meals.length} meals</p>
      <label>Search users <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Username or email" /></label>
      {!users.length && <p>No users found.</p>}
      {users.map(user => {
        const meals = result.meals.filter(meal => meal.userId === user.id);
        return <article className="admin-user" key={user.id}>
          <h2>{user.username} <small>{user.role === 'ADMIN' ? 'Admin' : 'User'}</small></h2>
          <p>{user.email}</p>
          {!meals.length ? <p>No meals yet.</p> : <div className="admin-table-scroll"><table>
            <caption>Meals for {user.username}</caption>
            <thead><tr><th>Date</th><th>Meal slot</th><th>Recipe</th><th>Status</th></tr></thead>
            <tbody>{meals.map(meal => <tr key={`${meal.status}-${meal.id}`}><td>{meal.date}</td><td>{meal.slot}</td><td>{meal.recipeName || 'Untitled meal'}</td><td>{meal.status}</td></tr>)}</tbody>
          </table></div>}
        </article>;
      })}
    </>}
  </section>;
}
