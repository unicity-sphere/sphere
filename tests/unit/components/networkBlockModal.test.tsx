import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import BlockModal, { type BlockModalState } from '@/components/network/block/BlockModal';
import { GatewayError, parseBlockDetail, parseBlockRecords, type GatewayClient } from '@/modules/network-status/gatewayClient';
import { loadTrustBase } from '@/modules/network-status/verify/trustBase';
import { inspectProof } from '@/modules/network-status/verify/proof';
import type { BlockDetail } from '@/modules/network-status/types';
import blockFixture from '../modules/network-status/fixtures/inspect_block_testnet2.json';
import emptyFixture from '../modules/network-status/fixtures/inspect_empty_block_testnet2.json';
import recordsFixture from '../modules/network-status/fixtures/inspect_records_testnet2.json';
import proofFixture from '../modules/network-status/fixtures/inspect_proof_testnet2.json';

vi.mock('@/modules/network-status/verify/trustBase', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/modules/network-status/verify/trustBase')>();
  const trustBaseJson = (await import('../modules/network-status/fixtures/trustbase_testnet2.json')).default;
  const context = actual.verifyContextFromJson(trustBaseJson);
  return { ...actual, loadTrustBase: async () => context };
});

const SHARDS = ['000', '001', '010', '011', '100', '101', '110', '111'];
const FULL = parseBlockDetail(blockFixture.result, '000'); // #8464891, one record
const EMPTY = parseBlockDetail(emptyFixture.result, '000'); // #8464890
const RECORDS = parseBlockRecords(recordsFixture.result);

function fakeClient(blocks: Record<number, () => Promise<BlockDetail | null>>) {
  const calls: string[] = [];
  const client: GatewayClient = {
    baseUrl: 'https://gateway.test',
    getShards: async () => SHARDS,
    getBlock: async () => null,
    getNetworkStatus: async () => null,
    getBlockDetail: async (shardId, index) => {
      calls.push(`block:${shardId}:${index}`);
      const answer = blocks[index];
      return answer ? answer() : null;
    },
    getBlockRecords: async (shardId, index) => {
      calls.push(`records:${shardId}:${index}`);
      return RECORDS;
    },
    getInclusionProof: async (stateId) => {
      calls.push(`proof:${stateId}`);
      return proofFixture.result;
    },
    getRecordBlock: async () => ({ status: null, block: null }),
  };
  return { client, calls };
}

const open = (index: number, stateId?: string): BlockModalState => ({ kind: 'open', link: { network: 'testnet2', shardId: '000', index, ...(stateId ? { stateId } : {}) } });

function renderModal(state: BlockModalState, client: GatewayClient, extra: { newestIndex?: number | null; onNavigate?: () => void; onClose?: () => void } = {}) {
  const props = { shardIds: SHARDS, newestIndex: null, onNavigate: vi.fn(), onClose: vi.fn(), ...extra };
  const view = render(<BlockModal state={state} client={client} {...props} />);
  return { ...view, props, rerenderWith: (next: BlockModalState) => view.rerender(<BlockModal state={next} client={client} {...props} />) };
}

describe('BlockModal', () => {
  it('shows an empty block without asking for its records, and verifies its certificate', async () => {
    const { client, calls } = fakeClient({ 8464890: async () => EMPTY });
    renderModal(open(8464890), client);
    expect(await screen.findByText(/No commitments/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Shard 0 · Block #8,464,890/ })).toBeTruthy();
    const certificate = screen.getByRole('region', { name: 'Block certificate' });
    expect(await within(certificate).findByText('Verified')).toBeTruthy();
    expect(calls.some((c) => c.startsWith('records:'))).toBe(false);
  });

  it('lists a block’s commitments and verifies a commitment’s proof when it is expanded', async () => {
    const { client, calls } = fakeClient({ 8464891: async () => FULL });
    renderModal(open(8464891), client);
    const card = await screen.findByRole('button', { name: /Commitment #1/ });
    expect(calls.some((c) => c.startsWith('proof:'))).toBe(false);
    fireEvent.click(card);
    const proof = await screen.findByRole('region', { name: 'Inclusion proof' });
    // The proof's own badge, and the badge of the certificate that signs the root it leads to.
    expect(await within(proof).findAllByText('Verified')).toHaveLength(2);
    expect(calls.filter((c) => c.startsWith('proof:'))).toEqual([`proof:${RECORDS[0].stateId}`]);
  });

  it('opens on the commitment a link names: expanded, in view, and its proof verified', async () => {
    const scrolled: Element[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    try {
      const { client, calls } = fakeClient({ 8464891: async () => FULL });
      renderModal(open(8464891, RECORDS[0].stateId), client);
      const card = await screen.findByRole('button', { name: /Commitment #1/ });
      expect(card.getAttribute('aria-expanded')).toBe('true');
      const proof = await screen.findByRole('region', { name: 'Inclusion proof' });
      expect(await within(proof).findAllByText('Verified')).toHaveLength(2);
      expect(calls.filter((c) => c.startsWith('proof:'))).toEqual([`proof:${RECORDS[0].stateId}`]);
      expect(scrolled).toEqual([card.closest('li')]);
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it('says so when the block does not list the commitment a link names', async () => {
    const other = 'ab'.repeat(32);
    const { client, calls } = fakeClient({ 8464891: async () => FULL, 8464890: async () => EMPTY });
    const { rerenderWith } = renderModal(open(8464891, other), client);
    expect(await screen.findByText(`This block does not list state ${other}.`)).toBeTruthy();
    expect((await screen.findByRole('button', { name: /Commitment #1/ })).getAttribute('aria-expanded')).toBe('false');
    expect(calls.some((c) => c.startsWith('proof:'))).toBe(false);
    rerenderWith(open(8464890, other));
    expect(await screen.findByText(`This block does not list state ${other}.`)).toBeTruthy();
  });

  it('opens a commitment a later link names in the block already shown', async () => {
    const { client } = fakeClient({ 8464891: async () => FULL });
    const { rerenderWith } = renderModal(open(8464891), client);
    const card = await screen.findByRole('button', { name: /Commitment #1/ });
    expect(card.getAttribute('aria-expanded')).toBe('false');
    rerenderWith(open(8464891, RECORDS[0].stateId));
    expect(card.getAttribute('aria-expanded')).toBe('true');
  });

  it('stepping to another block leaves the named commitment behind', async () => {
    const { client } = fakeClient({ 8464891: async () => FULL });
    const { props } = renderModal(open(8464891, RECORDS[0].stateId), client);
    await screen.findByRole('button', { name: /Commitment #1/ });
    fireEvent.click(screen.getByRole('button', { name: 'Next block' }));
    expect(props.onNavigate).toHaveBeenLastCalledWith({ network: 'testnet2', shardId: '000', index: 8464892 });
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(props.onNavigate).toHaveBeenLastCalledWith({ network: 'testnet2', shardId: '000', index: 8464890 });
  });

  it('shows a commitment’s state ID and transaction hash in full', async () => {
    const { client } = fakeClient({ 8464891: async () => FULL });
    renderModal(open(8464891), client);
    const card = await screen.findByRole('button', { name: /Commitment #1/ });
    expect(within(card).getByText(RECORDS[0].stateId)).toBeTruthy();
    expect(within(card).getByText(RECORDS[0].transactionHash)).toBeTruthy();
  });

  it('shows every sibling of the Merkle path in full', async () => {
    const { client } = fakeClient({ 8464891: async () => FULL });
    renderModal(open(8464891), client);
    fireEvent.click(await screen.findByRole('button', { name: /Commitment #1/ }));
    const proof = await screen.findByRole('region', { name: 'Inclusion proof' });
    await within(proof).findAllByText('Verified');
    const { siblings } = (await inspectProof(await loadTrustBase('testnet2'), RECORDS[0], FULL.index, proofFixture.result)).path!;
    expect(siblings.length).toBeGreaterThan(1);
    for (const sibling of siblings) expect(within(proof).getByText(sibling)).toBeTruthy();
  });

  it('shows the block certificate’s structure with every field named, and collapses a node', async () => {
    const { client } = fakeClient({ 8464891: async () => FULL });
    renderModal(open(8464891), client);
    const certificate = await screen.findByRole('region', { name: 'Block certificate' });
    fireEvent.click(within(certificate).getByRole('button', { name: 'Show structure' }));
    expect(within(certificate).getByText('shardConfigurationHash')).toBeTruthy();
    expect(within(certificate).getByText('dcf8c1decc62018d313776b56d906b49c8f2fa2dc722e6d7b8fc935e8ef9ce48')).toBeTruthy();
    expect(within(certificate).getByText(/matches the schema/)).toBeTruthy();
    expect(within(certificate).getByText('roundNumber')).toBeTruthy();
    // Every byte string can be copied, a one-byte shard id included.
    expect(within(certificate).getByRole('button', { name: 'Copy shard' })).toBeTruthy();
    fireEvent.click(within(certificate).getByRole('button', { name: 'Collapse inputRecord' }));
    expect(within(certificate).queryByText('roundNumber')).toBeNull();
    fireEvent.click(within(certificate).getByRole('button', { name: 'Hide structure' }));
    expect(within(certificate).queryByText('shardConfigurationHash')).toBeNull();
  });

  it('shows the inclusion proof’s structure', async () => {
    const { client } = fakeClient({ 8464891: async () => FULL });
    renderModal(open(8464891), client);
    fireEvent.click(await screen.findByRole('button', { name: /Commitment #1/ }));
    const proof = await screen.findByRole('region', { name: 'Inclusion proof' });
    await within(proof).findAllByText('Verified');
    fireEvent.click(within(proof).getByRole('button', { name: 'Show structure' }));
    expect(within(proof).getByText('certificationData')).toBeTruthy();
    expect(within(proof).getByText('lockScript')).toBeTruthy();
  });

  it('offers the raw proof with the expanded commitment', async () => {
    const { client } = fakeClient({ 8464891: async () => FULL });
    renderModal(open(8464891), client);
    fireEvent.click(await screen.findByRole('button', { name: /Commitment #1/ }));
    const proof = await screen.findByRole('region', { name: 'Inclusion proof' });
    fireEvent.click(await within(proof).findByRole('button', { name: 'Show raw proof' }));
    expect(within(proof).getByText(proofFixture.result)).toBeTruthy();
  });

  it('shows times outside the JavaScript date range as numbers instead of crashing', async () => {
    const huge = { ...RECORDS[0], referenceTime: Number.MAX_SAFE_INTEGER, expiresAt: '18446744073709551615' };
    const { client } = fakeClient({ 8464891: async () => ({ ...FULL, createdAt: Number.MAX_SAFE_INTEGER }) });
    client.getBlockRecords = async () => [huge];
    renderModal(open(8464891), client);
    fireEvent.click(await screen.findByRole('button', { name: /Commitment #1/ }));
    expect(await screen.findByText(String(Number.MAX_SAFE_INTEGER))).toBeTruthy();
    expect(screen.getByText('18446744073709551615')).toBeTruthy();
  });

  it('keeps Tab inside the dialog and gives focus back when it closes', async () => {
    const opener = document.createElement('button');
    opener.textContent = 'opener';
    document.body.appendChild(opener);
    opener.focus();
    const { client } = fakeClient({ 8464890: async () => EMPTY });
    const { unmount } = renderModal(open(8464890), client);
    await screen.findByText(/No commitments/);
    const dialog = screen.getByRole('dialog');
    const focusable = [...dialog.querySelectorAll<HTMLElement>('button:not([disabled]), a[href]')];
    focusable.at(-1)!.focus();
    fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(document.activeElement).toBe(focusable[0]);
    fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(focusable.at(-1));
    unmount();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it('says a block does not exist yet when the gateway reports it missing', async () => {
    const { client } = fakeClient({});
    renderModal(open(5), client);
    expect(await screen.findByText('Shard 0 has no block #5 yet.')).toBeTruthy();
  });

  it('keeps a gateway failure apart from a missing block, and retries', async () => {
    let attempts = 0;
    const { client } = fakeClient({
      8464890: async () => {
        attempts++;
        if (attempts === 1) throw new GatewayError('timeout', 'get_block timed out');
        return EMPTY;
      },
    });
    renderModal(open(8464890), client);
    expect(await screen.findByText(/Couldn’t reach the gateway/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText(/No commitments/)).toBeTruthy();
    expect(attempts).toBe(2);
  });

  it('never paints an older block’s answer over the block now shown', async () => {
    let releaseFull!: (block: BlockDetail) => void;
    const { client } = fakeClient({
      8464891: () => new Promise<BlockDetail>((resolve) => (releaseFull = resolve)),
      8464890: async () => EMPTY,
    });
    const { rerenderWith } = renderModal(open(8464891), client);
    rerenderWith(open(8464890));
    expect(await screen.findByText(/No commitments/)).toBeTruthy();
    await act(async () => releaseFull(FULL));
    expect(screen.queryByRole('button', { name: /Commitment #1/ })).toBeNull();
    expect(screen.getByRole('heading', { name: /Block #8,464,890/ })).toBeTruthy();
  });

  it('explains an invalid link and asks the gateway nothing', async () => {
    const { client, calls } = fakeClient({});
    renderModal({ kind: 'invalid', reason: "This link is for mainnet, which this deployment doesn't offer." }, client);
    expect(screen.getByText("This link is for mainnet, which this deployment doesn't offer.")).toBeTruthy();
    expect(calls).toEqual([]);
  });

  it('closes on Escape and steps blocks with the arrow keys', async () => {
    const { client } = fakeClient({ 8464890: async () => EMPTY });
    const { props } = renderModal(open(8464890), client);
    await screen.findByText(/No commitments/);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(props.onNavigate).toHaveBeenLastCalledWith({ network: 'testnet2', shardId: '000', index: 8464891 });
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(props.onNavigate).toHaveBeenLastCalledWith({ network: 'testnet2', shardId: '000', index: 8464889 });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('offers no next block past the newest one the page knows of', async () => {
    const { client } = fakeClient({ 8464890: async () => EMPTY });
    const { props } = renderModal(open(8464890), client, { newestIndex: 8464890 });
    await screen.findByText(/No commitments/);
    expect((screen.getByRole('button', { name: 'Next block' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(props.onNavigate).not.toHaveBeenCalled();
  });
});
