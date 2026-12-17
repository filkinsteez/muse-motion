import { useCallback, useState } from 'react';
import { api, type ProjectSummary } from '../api';

const byName = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

export function groupProjects(list: ProjectSummary[]) {
  const visible = list.filter((project) => !project.dev);
  const active = visible.filter((project) => !project.archived);
  const archived = visible.filter((project) => project.archived);
  // Numbered cuts follow delivery order. Other projects stay in recent-first order.
  active.sort((a, b) => {
    const numberedA = /^\d+[a-z]?\s/i.test(a.name);
    const numberedB = /^\d+[a-z]?\s/i.test(b.name);
    if (numberedA !== numberedB) return numberedA ? -1 : 1;
    if (numberedA) return byName.compare(a.name, b.name);
    return (b.updatedAt || '').localeCompare(a.updatedAt || '');
  });
  archived.sort((a, b) => byName.compare(a.name, b.name));
  return { active, archived };
}

export function useProjectList() {
  const [projects, setProjects] = useState<ReturnType<typeof groupProjects> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(() => {
    api.listProjects().then((list) => {
      setProjects(groupProjects(list));
      setError(null);
    }).catch((e: Error) => setError(e.message));
  }, []);
  return { projects, error, refresh };
}
