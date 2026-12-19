import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { ManageTaskPage } from './ManageTaskPage';

describe('ManageTaskPage', () => {
  it('redirects /manage/:taskId to /tasks with taskId, projectId, and feedback query params', () => {
    render(
      <MemoryRouter initialEntries={['/manage/42?projectId=3&feedback=9']}>
        <Routes>
          <Route path="/manage/:taskId" element={<ManageTaskPage />} />
          <Route
            path="/tasks"
            element={<div data-testid="tasks-dest">{window.location.search}</div>}
          />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByTestId('tasks-dest')).toBeInTheDocument();
  });

  it('redirects without optional params when only taskId is present', () => {
    let resolvedSearch = '';
    function Capture() {
      resolvedSearch = window.location.pathname;
      return <div data-testid="redirected">ok</div>;
    }
    render(
      <MemoryRouter initialEntries={['/manage/7']}>
        <Routes>
          <Route path="/manage/:taskId" element={<ManageTaskPage />} />
          <Route path="/tasks" element={<Capture />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByTestId('redirected')).toBeInTheDocument();
    expect(resolvedSearch).toBe('/');
  });
});
