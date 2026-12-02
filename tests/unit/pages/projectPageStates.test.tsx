/**
 * What /apps/:slug shows before and instead of a project, and what it tells search
 * engines. "Project not found" used to key on `!project`, which is also true while
 * the query is DISABLED (useMarketplaceEnabled waits for the maintenance check, and
 * stays closed through maintenance). Every cold load flashed "not found", and a
 * crawler that rendered the page then could have dropped a real app from search.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const { useProject, useMaintenanceStatus } = vi.hoisted(() => ({
  useProject: vi.fn(),
  useMaintenanceStatus: vi.fn(),
}));

vi.mock('../../../src/hooks/useMarketplace', () => ({
  useProject:         (...args: unknown[]) => useProject(...args),
  useProjectQuests:   () => ({ data: [] }),
  useProjectMetrics:  () => ({ data: undefined }),
}));
vi.mock('../../../src/hooks/useMaintenanceStatus', () => ({
  useMaintenanceStatus: () => useMaintenanceStatus(),
}));
vi.mock('../../../src/hooks/useDesktopState', () => ({
  useDesktopState: () => ({ openTab: vi.fn() }),
}));
vi.mock('../../../src/hooks/useInstalledProjects', () => ({
  useInstalledProjects: () => ({ isInstalled: () => false, toggle: vi.fn() }),
}));
vi.mock('../../../src/components/marketplace/ProjectReviewsSection', () => ({
  ProjectReviewsSection: () => null,
}));
vi.mock('../../../src/sdk/hooks/core/useSphere', () => ({
  useSphereContext: () => ({ sphere: null }),
}));

import { ProjectPage } from '../../../src/pages/ProjectPage';
import { MarketplaceApiError } from '../../../src/services/marketplaceApi';
import { PROJECT_TYPES } from '../../../src/utils/isStandalone';

const PROJECT = {
  _id: 'p1', slug: 'agent-guild', name: 'Agent Guild', tagline: 'Quests for agents', description: 'A guild.',
  type: PROJECT_TYPES.APP, appUrl: null, websiteUrl: null, repoUrl: null, installCommand: null,
  logoUrl: null, bannerUrl: null, accentColor: '#FF6F00', category: 'tool',
  tags: [], media: [], socialLinks: {}, stats: { totalUsers: 0, activeQuests: 0, totalCompletions: 0, rating: 0, ratingCount: 0 },
};

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path="/apps/:slug" element={<ProjectPage />} /></Routes>
    </MemoryRouter>,
  );
}

const robots = () => document.head.querySelector('meta[name="robots"]')?.getAttribute('content');
const canonical = () => document.head.querySelector('link[rel="canonical"]')?.getAttribute('href');

beforeEach(() => {
  vi.clearAllMocks();
  useMaintenanceStatus.mockReturnValue({ data: { enabled: false, message: null, updatedAt: null } });
});
afterEach(() => {
  document.head.innerHTML = '';
  document.title = '';
});

describe('ProjectPage before the project arrives', () => {
  it('shows a spinner, not "not found", while the query is disabled or loading', () => {
    // A disabled TanStack query: no data, no error, isLoading false.
    useProject.mockReturnValue({ data: undefined, error: null, isLoading: false });
    renderAt('/apps/agent-guild');
    expect(screen.queryByText(/Project not found/i)).toBeNull();
    expect(document.querySelector('.animate-spin')).not.toBeNull();
  });

  it('shows the maintenance screen during maintenance instead of spinning forever', () => {
    useMaintenanceStatus.mockReturnValue({ data: { enabled: true, message: 'Back at noon', updatedAt: null } });
    useProject.mockReturnValue({ data: undefined, error: null, isLoading: false });
    renderAt('/apps/agent-guild');
    expect(screen.getByText('Back at noon')).toBeTruthy();
    expect(screen.queryByText(/Project not found/i)).toBeNull();
  });
});

describe('ProjectPage when there is no project', () => {
  it('says "not found" and noindex only on an API 404', () => {
    useProject.mockReturnValue({ data: undefined, error: new MarketplaceApiError(404), isLoading: false });
    renderAt('/apps/no-such-app');
    expect(screen.getByText('Project not found')).toBeTruthy();
    expect(robots()).toBe('noindex, follow');
    expect(canonical()).toBeUndefined();
  });

  it('does not claim "not found" or noindex when the API failed for another reason', () => {
    useProject.mockReturnValue({ data: undefined, error: new MarketplaceApiError(500), isLoading: false });
    renderAt('/apps/agent-guild');
    expect(screen.queryByText('Project not found')).toBeNull();
    expect(screen.getByText(/could not be loaded/i)).toBeTruthy();
    expect(robots()).not.toBe('noindex, follow');
  });
});

describe('ProjectPage metadata for a loaded project', () => {
  it('uses the project name and tagline, indexed, with a production canonical', () => {
    useProject.mockReturnValue({ data: PROJECT, error: null, isLoading: false });
    renderAt('/apps/agent-guild');
    expect(document.title).toBe('Agent Guild: Quests for agents | Unicity AgentSphere');
    expect(document.head.querySelector('meta[name="description"]')?.getAttribute('content')).toBe('Quests for agents. A guild.');
    expect(robots()).toBe('index, follow');
    expect(canonical()).toBe('https://sphere.unicity.network/apps/agent-guild');
  });

  it('keeps a preview out of search and points it at the published page', () => {
    useProject.mockReturnValue({ data: PROJECT, error: null, isLoading: false });
    renderAt('/apps/agent-guild?preview=true');
    expect(robots()).toBe('noindex, follow');
    expect(canonical()).toBe('https://sphere.unicity.network/apps/agent-guild');
  });
});
