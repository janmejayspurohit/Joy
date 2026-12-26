import type { ReactElement } from 'react';
import type { PreviewResult, StoredAnswer } from '../../../core/preview.ts';
import { shortTime } from './shortTime.ts';

function words({ feedback, images = [] }: PreviewResult): string {
  const screenshots = images.length ? `${images.length} screenshot${images.length > 1 ? 's' : ''}` : '';
  return [feedback && `“${feedback}”`, screenshots].filter(Boolean).join(' · ');
}

// What was answered before, newest first.
export function PastAnswers({ answers }: { answers: StoredAnswer[] }): ReactElement {
  return <section className="past-answers">
    <h3>What you answered</h3>
    <ol>
      {answers.map(({ time, result }) => {
        const picked = result.status === 'selected' && `Picked ${result.files.map(({ position, name }) => `${position}. ${name}`).join(', ')}`;
        const said = words(result);
        return <li key={time}>
          <time>{shortTime(time)}</time>
          <p>{picked && <b>{picked}</b>}{picked && said && ' · '}{said}</p>
        </li>;
      })}
    </ol>
  </section>;
}
