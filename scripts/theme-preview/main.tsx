import { createRoot } from 'react-dom/client';
import { LangProvider } from '../../src/lib/lang';
import { GymApp } from '../../src/components/gym/GymApp';
import { previewAccounts, previewSettings } from './mocks/data';
import '../../src/index.css';

createRoot(document.getElementById('root')!).render(
  <LangProvider>
    <GymApp
      currentUser="instinct"
      userAccounts={previewAccounts}
      adminSettings={previewSettings}
      onLogout={() => {}}
    />
  </LangProvider>,
);
