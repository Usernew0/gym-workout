/**
 * Proof entry for the exercise-mapping panel.
 *
 * Renders the shipped `ExerciseMappingPanel` with his real plan as the data source (the store is
 * stubbed to a fixture built from his plan document), so a screenshot shows the real queue with
 * his real names and his real logged-set counts, not a mock-up. Nothing here ships.
 */
import { createRoot } from 'react-dom/client';
import { LangProvider } from '../../src/lib/lang';
import ExerciseMappingPanel from '../../src/components/admin/ExerciseMappingPanel';
import '../../src/index.css';

createRoot(document.getElementById('root')!).render(
  <LangProvider>
    <div style={{ maxWidth: 430, margin: '0 auto', padding: 12 }}>
      <ExerciseMappingPanel decidedBy="admin" />
    </div>
  </LangProvider>
);
