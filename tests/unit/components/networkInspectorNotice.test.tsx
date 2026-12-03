import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { InspectorNotice } from '@/components/network/InspectorNotice';

// The page lives in #root (main.tsx); the notice must sit outside it so the page can be made inert.
let root: HTMLDivElement;
let host: HTMLDivElement;
let opener: HTMLButtonElement;

beforeEach(() => {
  root = document.createElement('div');
  root.id = 'root';
  opener = document.createElement('button');
  opener.textContent = 'opener';
  root.appendChild(opener);
  // React empties the element it renders into: give it its own, beside the opener.
  host = document.createElement('div');
  root.appendChild(host);
  document.body.appendChild(root);
  opener.focus();
});

afterEach(() => {
  root.remove();
});

function renderNotice(extra: { onRetry?: () => void } = {}) {
  const onClose = vi.fn();
  const view = render(<InspectorNotice text="No commitment with this state ID is certified on Testnet." onClose={onClose} {...extra} />, { container: host });
  return { ...view, onClose };
}

describe('InspectorNotice', () => {
  it('takes focus, and makes the page behind inert while it stays open', () => {
    const { unmount } = renderNotice();
    const dialog = screen.getByRole('dialog');
    expect(root.contains(dialog)).toBe(false);
    expect(root.inert).toBe(true);
    expect(dialog.contains(document.activeElement)).toBe(true);
    unmount();
    expect(root.inert).toBe(false);
    expect(document.activeElement).toBe(opener);
  });

  it('keeps Tab between its own buttons', () => {
    renderNotice({ onRetry: vi.fn() });
    const dialog = screen.getByRole('dialog');
    const retry = screen.getByRole('button', { name: 'Retry' });
    const close = screen.getByRole('button', { name: 'Close' });
    close.focus();
    fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(document.activeElement).toBe(retry);
    fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(close);
  });

  it('closes on Escape', () => {
    const { onClose } = renderNotice();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('announces its text, which changes while it stays open', () => {
    renderNotice();
    expect(screen.getByText('No commitment with this state ID is certified on Testnet.').closest('[aria-live="polite"]')).toBeTruthy();
  });
});
