import { createRoot } from 'react-dom/client';
import { LangProvider } from '../../src/lib/lang';
import { GymApp } from '../../src/components/gym/GymApp';
import { previewAccounts, previewSettings } from './mocks/data';
import '../../src/index.css';

/**
 * A proof run can hand this entry a scenario through `window.__PREVIEW_SCENARIO`
 * (set before the bundle loads): `{ accounts, settings }`. Without it the preview
 * renders the sample data above, exactly as before.
 *
 * `settings` is the array the member shell actually receives in production: the
 * member-readable `publicSettings/app` mirror as `[{ id: 'app', ...mirror }]`.
 */
const scenario = (globalThis as any).__PREVIEW_SCENARIO || {};
const accounts = scenario.accounts ?? previewAccounts;
const settings = scenario.settings ?? previewSettings;

createRoot(document.getElementById('root')!).render(
  <LangProvider>
    <GymApp
      currentUser={scenario.username ?? 'instinct'}
      userAccounts={accounts}
      adminSettings={settings}
      onLogout={() => {}}
    />
  </LangProvider>,
);
