import type { FC } from 'react';
import { Info } from 'lucide-react';
import {
  SWIMORA_CONFIG,
  getPublicScheduleWindows,
  type ScheduleWindow,
} from '../data/swimoraConfig';
import type { PublicCatalogData } from './LetsTalkSheet';

interface ScheduleSectionProps {
  previewDrafts: boolean;
  catalog?: PublicCatalogData | null;
  onCheckAvailability: (windowItem: ScheduleWindow | null) => void;
}

export const ScheduleSection: FC<ScheduleSectionProps> = ({
  previewDrafts,
  catalog,
  onCheckAvailability,
}) => {
  const { schedule } = SWIMORA_CONFIG;
  const visibleWindows = getPublicScheduleWindows(schedule.windows, { previewDrafts });
  const liveBatches = catalog?.batches || [];

  return (
    <section id="schedule" className="section section-white" aria-labelledby="schedule-heading">
      <div className="container">
        <div className="section-header">
          <span className="section-eyebrow">{schedule.eyebrow}</span>
          <h2 id="schedule-heading" className="section-title">
            {schedule.heading}
          </h2>
          <p className="section-lead">{schedule.intro}</p>
        </div>

        <h3 style={{ fontSize: '1.25rem', marginBottom: 14 }}>{schedule.subheading}</h3>

        <div className="indicative-banner" role="note">
          <Info size={18} aria-hidden="true" />
          <span>Indicative timings (IST / Asia/Kolkata) · Please confirm with the SWIMORA team.</span>
        </div>

        {liveBatches.length > 0 && (
          <div style={{ marginBottom: 24 }}>
            <h4 style={{ fontSize: '1rem', marginBottom: 10 }}>Current batch availability labels (IST)</h4>
            <div className="schedule-table-wrap">
              <table className="schedule-table">
                <thead>
                  <tr>
                    <th scope="col">BATCH</th>
                    <th scope="col">TIME (IST)</th>
                    <th scope="col">COACH</th>
                    <th scope="col">STATUS</th>
                  </tr>
                </thead>
                <tbody>
                  {liveBatches.map((b) => (
                    <tr key={b.id}>
                      <td data-label="BATCH"><strong>{b.name}</strong></td>
                      <td data-label="TIME">{b.startTimeLocal} – {b.endTimeLocal}</td>
                      <td data-label="COACH">{b.trainerName}</td>
                      <td data-label="STATUS">
                        <span className={`lt-badge ${b.availabilityLabel.startsWith('Full') ? 'lt-badge-warn' : b.availabilityLabel.startsWith('Limited') ? 'lt-badge-amber' : 'lt-badge-ok'}`}>
                          {b.availabilityLabel}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {visibleWindows.length > 0 && (
          <div className="schedule-table-wrap">
            <table className="schedule-table">
              <thead>
                <tr>
                  <th scope="col">SESSION</th>
                  <th scope="col">TIME</th>
                  <th scope="col">AVAILABILITY</th>
                </tr>
              </thead>
              <tbody>
                {visibleWindows.map((win) => (
                  <tr key={win.id}>
                    <td data-label="SESSION"><strong>{win.sessionGroup}</strong></td>
                    <td data-label="TIME">{win.timeLabel}</td>
                    <td className="schedule-action-cell">
                      <button
                        type="button"
                        className="btn btn-outline-navy"
                        style={{ minHeight: 44, padding: '8px 16px', fontSize: '0.875rem' }}
                        onClick={() => onCheckAvailability(win)}
                      >
                        {schedule.ctaLabel}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="schedule-notes">
          <p>{schedule.disclaimerNote}</p>
          <p><strong>{schedule.privateCoachingNote}</strong></p>
        </div>

        <div style={{ marginTop: 22 }}>
          <button
            type="button"
            className="btn btn-navy"
            onClick={() => onCheckAvailability(null)}
          >
            {schedule.ctaLabel}
          </button>
        </div>
      </div>
    </section>
  );
};
