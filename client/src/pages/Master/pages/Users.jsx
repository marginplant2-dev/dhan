import { useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { PAGE_SIZE, formatDate, useApi } from '../masterApi';
import { Pager } from '../parts';

/** The traders who joined this Master / Partner. Name and join date only. */
export default function Users() {
  const { profile } = useOutletContext();
  const isMaster = profile.role === 'master';
  const [page, setPage] = useState(1);
  const { data, error, loading } = useApi(`/users?page=${page}&limit=${PAGE_SIZE}`);
  const users = data?.users || [];

  return (
    <>
      <h2 className="mp-h2">Traders {data && <span className="mp-muted">({data.total ?? 0})</span>}</h2>

      {error ? (
        <p className="mp-error" role="alert">{error}</p>
      ) : loading ? (
        <p className="mp-muted">Loading…</p>
      ) : users.length === 0 ? (
        <p className="mp-empty">No traders yet. People who sign up through your link show up here.</p>
      ) : (
        <div className="mp-table-wrap">
          <table className="mp-table">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Joined</th>
                {isMaster && <th scope="col">Partner</th>}
              </tr>
            </thead>
            <tbody>
              {users.map((u, i) => (
                <tr key={`${page}-${i}`}>
                  <td data-label="Name" className="mp-strong">{u.name || '—'}</td>
                  <td data-label="Joined">{formatDate(u.joinedAt)}</td>
                  {isMaster && <td data-label="Partner">{u.partnerName || 'Direct'}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Pager page={page} total={data?.total} pageSize={PAGE_SIZE} onPage={setPage} />
    </>
  );
}
