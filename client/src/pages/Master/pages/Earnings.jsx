import { useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { formatINR } from '../../../utils/formatCurrency';
import { PAGE_SIZE, formatDate, useApi } from '../masterApi';
import { Pager } from '../parts';

/** One line per challenge purchase that paid this Master / Partner. */
export default function Earnings() {
  const { profile } = useOutletContext();
  const isMaster = profile.role === 'master';
  const [page, setPage] = useState(1);
  const { data, error, loading } = useApi(`/earnings?page=${page}&limit=${PAGE_SIZE}`);
  const rows = data?.rows || [];

  return (
    <>
      <h2 className="mp-h2">My earnings</h2>
      <p className="mp-muted mp-note">Payouts are settled with you by the DhanFunded team.</p>

      {error ? (
        <p className="mp-error" role="alert">{error}</p>
      ) : loading ? (
        <p className="mp-muted">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="mp-empty">No earnings yet. You earn when one of your traders buys a challenge.</p>
      ) : (
        <div className="mp-table-wrap">
          <table className="mp-table">
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Trader</th>
                <th scope="col">Challenge</th>
                <th scope="col" className="mp-num">Paid</th>
                <th scope="col" className="mp-num">My %</th>
                <th scope="col" className="mp-num">My ₹</th>
                {isMaster && <th scope="col">Partner</th>}
                {isMaster && <th scope="col" className="mp-num">Partner ₹</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={`${page}-${i}`}>
                  <td data-label="Date" className="mp-nowrap">{formatDate(r.createdAt)}</td>
                  <td data-label="Trader" className="mp-strong">{r.buyerName || '—'}</td>
                  <td data-label="Challenge">
                    <span>
                      {r.challengeName || 'Challenge'}
                      {Number(r.accountSize) > 0 && <span className="mp-muted"> · {formatINR(r.accountSize)}</span>}
                    </span>
                  </td>
                  <td data-label="Paid" className="mp-num">{formatINR(r.baseAmount)}</td>
                  <td data-label="My %" className="mp-num">{r.myPercent ?? 0}%</td>
                  <td data-label="My ₹" className="mp-num mp-strong mp-pos">{formatINR(r.myAmount)}</td>
                  {isMaster && <td data-label="Partner">{r.partnerName || 'Direct'}</td>}
                  {isMaster && (
                    <td data-label="Partner ₹" className="mp-num">
                      {r.partnerName ? formatINR(r.partnerAmount) : '—'}
                    </td>
                  )}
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
