import React from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';

/**
 * Engagement-preview capture main (dev only): the harness always
 * presents the verified account, installs the fetch backstop,
 * then renders the harness page. The surface comes from
 * ?screen= (see EngHarnessPage).
 */
(window as unknown as { __ENG_AUTH__?: string }).__ENG_AUTH__ = 'verified';

import { installEngBackstop } from './engBackstop';

installEngBackstop();

import { EngHarnessPage } from './EngHarnessPage';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <React.StrictMode>
      <EngHarnessPage />
    </React.StrictMode>,
  );
}
