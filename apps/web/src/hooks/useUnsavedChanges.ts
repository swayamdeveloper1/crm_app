import { useEffect, useState } from 'react';

export function useUnsavedChanges() {
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!dirty) return;
    const onLeave = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onLeave);
    return () => window.removeEventListener('beforeunload', onLeave);
  }, [dirty]);

  const guard = (event: { preventDefault: () => void }) => {
    if (dirty && !window.confirm('You have unsaved changes. Leave this form?')) event.preventDefault();
  };

  return {
    dirty,
    markDirty: () => setDirty(true),
    clearDirty: () => setDirty(false),
    guard
  };
}
